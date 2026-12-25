"""Reads recordings, and splits them without losing anything."""

from collections.abc import Iterator
from contextlib import suppress
from dataclasses import dataclass
from pathlib import Path

import av
import numpy as np
import soundfile
import soxr

from .problem import Problem


@dataclass
class Recording:
    """Sound as whole numbers, the way it's stored: one row per moment, one column per channel."""

    samples: np.ndarray
    rate: int
    bits: int

    def resampled(self, rate: int) -> np.ndarray:
        """The sound as numbers from -1 to 1, with this many rows per second."""
        sound = self.samples.astype(np.float32)
        sound /= 2 ** (self.bits - 1)
        return sound if rate == self.rate else soxr.resample(sound, self.rate, rate, "VHQ")


def read(path: Path) -> Recording:
    """Opens every format that Armonic takes. More than two channels are mixed down to stereo."""
    blocks: list[np.ndarray] = []
    rate = bits = 0
    layout, resampler, before = "", None, None
    try:
        with av.open(str(path)) as file:
            stream = file.streams.audio[0]
            for frame in _frames(file, stream):
                if not resampler:
                    rate = frame.sample_rate
                    layout = "mono" if frame.layout.nb_channels == 1 else "stereo"
                    bits = _bits_worth_keeping(frame.format.name, stream.codec_context.name)
                now = (frame.format.name, frame.layout.name, frame.sample_rate)
                # Some files change in the middle, such as two that were glued together.
                if now != before:
                    blocks += _numbers(resampler, None)
                    resampler, before = av.AudioResampler("s32", layout, rate), now
                blocks += _numbers(resampler, frame)
            blocks += _numbers(resampler, None)
    except (av.error.FFmpegError, IndexError) as error:
        raise Problem(f"The recording can't be read. ({error})") from error
    if not blocks:
        raise Problem("The recording can't be read. There's no sound in it.")
    # Everything arrives with 32 bits, so this gets the original numbers back.
    samples = ((np.concatenate(blocks) >> (31 - bits)) + 1) >> 1
    return Recording(np.minimum(samples, 2 ** (bits - 1) - 1), rate, bits)


def _frames(file: av.container.InputContainer, stream: av.AudioStream) -> Iterator[av.AudioFrame]:
    for packet in file.demux(stream):
        # Music players skip damaged parts too.
        with suppress(av.error.InvalidDataError):
            yield from packet.decode()


def _numbers(resampler: av.AudioResampler | None, frame: av.AudioFrame | None) -> list[np.ndarray]:
    ready = resampler.resample(frame) if resampler else []
    return [part.to_ndarray().reshape(-1, part.layout.nb_channels) for part in ready]


def _bits_worth_keeping(sample_format: str, codec: str) -> int:
    """FLAC can't hold more than 24. MP3 and the like aren't worth more than 16."""
    is_deep = sample_format.startswith(("s32", "s64")) or codec.startswith("pcm_f")
    return 24 if is_deep else 16


def split(original: np.ndarray, piano: np.ndarray, bits: int) -> tuple[np.ndarray, np.ndarray]:
    """
    Takes the piano out of the original. The backing track is everything else, so the two add up
    to exactly the original. Where it would get too loud for a file, the piano keeps the rest.
    """
    top = 2 ** (bits - 1)
    rounded = np.clip(np.rint(piano * top), -top, top - 1).astype(np.int32)
    backing = np.clip(original - rounded, -top, top - 1)
    return backing, original - backing


def save_parts(original: Recording, piano: np.ndarray, folder: Path) -> None:
    """Saves the backing track and the piano as FLAC, which keeps every number."""
    channels, kind = original.samples.shape[1], f"PCM_{original.bits}"
    files = [
        soundfile.SoundFile(folder / name, "w", original.rate, channels, kind, format="FLAC")
        for name in ("backing.flac", "piano.flac")
    ]
    # A long song needs a lot of memory, so this only handles ten seconds at once.
    size = original.rate * 10
    for start in range(0, len(original.samples), size):
        part = slice(start, start + size)
        parts = split(original.samples[part], piano[part], original.bits)
        for file, numbers in zip(files, parts, strict=True):
            # The library expects 32 bits, and drops the ones that don't fit into the file.
            file.write(numbers << (32 - original.bits))
    for file in files:
        file.close()
