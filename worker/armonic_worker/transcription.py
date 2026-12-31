"""Writes down the notes of a piano recording."""

import math
from collections.abc import Callable
from importlib.resources import files
from pathlib import Path
from typing import Protocol

import moduleconf
import torch
from transkun.Data import writeMidi

from . import recording


class Network(Protocol):
    """What Armonic uses of Transkun. All of it has the names that Transkun gives it."""

    fs: int
    hopSize: int
    segmentSizeInSecond: float
    segmentHopSizeInSecond: float
    transcribeFrames: Callable

    def transcribe(self, sound: torch.Tensor) -> list: ...


def transcribe(
    piano: Path, folder: Path, results: list[str], network: Network, progress: Callable
) -> None:
    """
    Saves the notes of a recording, with their touch and the pedal, as a MIDI file. Solo piano can
    have any format, so its recording gets saved too, in the one that Armonic can cut into pieces.
    """
    song = recording.read(piano)
    if "piano.flac" in results:
        recording.save(song, folder / "piano.flac")
    sound = torch.from_numpy(song.resampled(network.fs))
    del song  # A long one takes a lot of memory, which the network needs now.
    # Transkun goes through the recording in steps, but doesn't say how far it is.
    step = (
        math.ceil(network.segmentHopSizeInSecond * network.fs / network.hopSize) * network.hopSize
    )
    margin = network.segmentSizeInSecond - network.segmentHopSizeInSecond
    steps = math.ceil((len(sound) + 2 * math.ceil(margin * network.fs)) / step)
    done = 0
    transcribe_frames = network.transcribeFrames

    def transcribe_and_count(*args: object, **options: object) -> list:
        nonlocal done
        notes = transcribe_frames(*args, **options)
        done += 1
        progress(done / steps)
        return notes

    network.transcribeFrames = transcribe_and_count
    progress(0)
    with torch.inference_mode():
        notes = network.transcribe(sound)
    writeMidi(notes).write(str(folder / "piano.mid"))


def load(device: str) -> Network:
    folder = files("transkun") / "pretrained"
    parts = moduleconf.parseFromFile(str(folder / "2.0.conf"))["Model"]
    network = parts.module.TransKun(conf=parts.config)
    weights = torch.load(str(folder / "2.0.pt"), map_location="cpu", weights_only=True)
    network.load_state_dict(weights["state_dict"])
    network.eval().to(device)
    # A graphics card doesn't have enough memory for a whole song. It only gets the few seconds
    # that are next.
    transcribe_frames = network.transcribeFrames
    network.transcribeFrames = lambda frames, **options: transcribe_frames(
        frames.to(device), **options
    )
    return network
