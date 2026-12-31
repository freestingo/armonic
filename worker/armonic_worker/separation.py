"""Isolates the piano of a recording."""

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import soxr
import torch
import yaml
from audio_separator.separator.roformer.roformer_loader import RoformerLoader

from . import model, recording

# How much of a piece a layer handles at once. It fits into the processor's own memory, which
# saves about a sixth of the time and changes nothing else.
_TOKENS = 4000


@dataclass
class Separator:
    """Hears a piece of a recording, and returns only its piano."""

    piano_of: Callable[[np.ndarray], np.ndarray]
    # It learned from pieces with this many samples, at this many per second.
    window: int
    rate: int


def separate(original: Path, folder: Path, separator: Separator, progress: Callable) -> None:
    """Saves the backing track and the piano of a recording in a folder."""
    song = recording.read(original)
    piano = isolate(_as_stereo(song.resampled(separator.rate)), separator, progress)
    if separator.rate != song.rate:
        piano = soxr.resample(piano, separator.rate, song.rate, quality="VHQ")
    if song.samples.shape[1] == 1:
        piano = piano.mean(axis=1, keepdims=True)
    # Changing the rate back and forth can add or lose a moment at the very end.
    missing = max(0, len(song.samples) - len(piano))
    piano = np.pad(piano, ((0, missing), (0, 0))) if missing else piano[: len(song.samples)]
    recording.save_parts(song, piano, folder)


def _as_stereo(sound: np.ndarray) -> np.ndarray:
    return np.broadcast_to(sound, (len(sound), 2))


def isolate(sound: np.ndarray, separator: Separator, progress: Callable) -> np.ndarray:
    """
    Gives the model one piece after the other. Each overlaps the one before by half, and fades
    into it, because the model knows least about what's at the edge of a piece.
    """
    window = separator.window
    step = window // 2
    starts = range(0, max(len(sound) - step, 1), step)
    fade = np.hamming(window).astype(np.float32)[:, None]
    piano = np.zeros_like(sound)
    weight = np.zeros((len(sound), 1), np.float32)
    progress(0)
    for done, start in enumerate(starts, 1):
        piece = sound[start : start + window]
        piano[start : start + window] += separator.piano_of(piece) * fade[: len(piece)]
        weight[start : start + window] += fade[: len(piece)]
        progress(done / len(starts))
    piano /= weight
    return piano


def load(models: Path, device: str) -> Separator:
    folder = model.fetch(models)
    config = yaml.load((folder / model.CONFIG).read_text(), Loader=yaml.FullLoader)
    loaded = RoformerLoader().load_model(str(folder / model.WEIGHTS), config, "cpu")
    if not loaded.success:
        raise RuntimeError(loaded.error_message)
    network: Any = loaded.model  # The library doesn't say what it is.
    # It could isolate other instruments too. Without them, it's faster and needs less memory.
    piano = config["training"]["instruments"].index("piano")
    network.mask_estimators = torch.nn.ModuleList([network.mask_estimators[piano]])
    network.num_stems = 1
    network.layers = torch.nn.ModuleList(
        torch.nn.ModuleList(_InPortions(transformer) for transformer in layer)
        for layer in network.layers
    )
    network.to(device)
    # It only returns whole steps of this size.
    hop = config["model"]["stft_hop_length"]

    def piano_of(piece: np.ndarray) -> np.ndarray:
        steps = max(8, -(-len(piece) // hop))
        filled = np.zeros((steps * hop, 2), np.float32)
        filled[: len(piece)] = piece
        with torch.inference_mode():
            piano = network(torch.from_numpy(filled.T)[None].to(device))[0]
            return piano.T.cpu().numpy()[: len(piece)]

    return Separator(piano_of, config["audio"]["chunk_size"], config["audio"]["sample_rate"])


class _InPortions(torch.nn.Module):
    def __init__(self, transformer: torch.nn.Module) -> None:
        super().__init__()
        self.transformer = transformer

    def forward(self, tokens: torch.Tensor) -> torch.Tensor:
        portions = tokens.split(max(1, _TOKENS // tokens.shape[1]))
        return torch.cat([self.transformer(portion) for portion in portions])
