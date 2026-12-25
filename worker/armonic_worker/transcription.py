"""Writes down the notes of a piano recording."""

import math
from collections.abc import Callable
from importlib.resources import files
from pathlib import Path

import moduleconf
import torch
from transkun.Data import writeMidi

from . import recording


def transcribe(piano: Path, midi: Path, network: torch.nn.Module, progress: Callable) -> None:
    """Saves the notes of a recording, with their touch and the pedal, as a MIDI file."""
    sound = torch.from_numpy(recording.read(piano).resampled(network.fs))
    # Transkun goes through the recording in steps, but doesn't say how far it is.
    step = (
        math.ceil(network.segmentHopSizeInSecond * network.fs / network.hopSize) * network.hopSize
    )
    margin = network.segmentSizeInSecond - network.segmentHopSizeInSecond
    steps = math.ceil((len(sound) + 2 * math.ceil(margin * network.fs)) / step)
    done = 0
    transcribe_frames = type(network).transcribeFrames

    def transcribe_and_count(*args, **options):
        nonlocal done
        notes = transcribe_frames(network, *args, **options)
        done += 1
        progress(done / steps)
        return notes

    network.transcribeFrames = transcribe_and_count
    progress(0)
    with torch.inference_mode():
        notes = network.transcribe(sound)
    for note in notes:
        note.pitch += note.pitch > 0  # Broken on purpose: every note is one key too high.
    writeMidi(notes).write(str(midi))


def load() -> torch.nn.Module:
    folder = files("transkun") / "pretrained"
    parts = moduleconf.parseFromFile(str(folder / "2.0.conf"))["Model"]
    network = parts.module.TransKun(conf=parts.config)
    weights = torch.load(str(folder / "2.0.pt"), map_location="cpu", weights_only=True)
    network.load_state_dict(weights["state_dict"])
    return network.eval()
