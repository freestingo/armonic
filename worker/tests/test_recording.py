"""Whatever comes in: the two parts have to add up to exactly the original."""

from pathlib import Path

import av
import numpy as np
import pytest
import soundfile

from armonic_worker import recording
from armonic_worker.problem import Problem
from armonic_worker.recording import Recording


def music(seconds: float, rate: int, channels: int = 2) -> np.ndarray:
    """A chord that starts after a moment of silence, from -1 to 1."""
    time = np.arange(int(seconds * rate)) / rate
    tones = [np.sin(2 * np.pi * pitch * time) for pitch in (220, 277.2, 329.6)]
    chord = np.sum(tones, axis=0) * np.exp(-time) * (time > 0.25) * 0.25
    return np.stack([chord * (1 - 0.3 * side) for side in range(channels)], axis=1)


def whole(sound: np.ndarray, bits: int) -> np.ndarray:
    return np.rint(sound * (2 ** (bits - 1) - 1)).astype(np.int32)


def noise(seconds: float, rate: int) -> np.ndarray:
    """Dull noise after a moment of silence. Unlike music, it fits into only one place."""
    chance = np.random.default_rng(1).normal(0, 1, int(seconds * rate))
    dull = np.convolve(chance, np.hanning(24) / 24, "same") * (np.arange(len(chance)) > rate / 4)
    return np.stack([dull, dull * 0.7], axis=1)


def encode(sound: np.ndarray, rate: int, path: Path, codec: str, form: str = "", **options) -> None:
    layout = {1: "mono", 2: "stereo", 6: "5.1"}[sound.shape[1]]
    with av.open(str(path), "w") as file:
        stream = file.add_stream(codec, rate=rate, layout=layout, **options)
        assert isinstance(stream, av.AudioStream)
        context = stream.codec_context
        if form:
            context.format = av.AudioFormat(form)
        frame = av.AudioFrame.from_ndarray(sound.astype(np.float32).T.copy(), "fltp", layout)
        frame.sample_rate, frame.pts = rate, 0
        for ready in av.AudioResampler(context.format, layout, rate).resample(frame):
            file.mux(stream.encode(ready))
        file.mux(stream.encode(None))


@pytest.mark.parametrize("bits", [16, 24])
@pytest.mark.parametrize("channels", [1, 2])
@pytest.mark.parametrize(("ending", "rate"), [("wav", 44_100), ("flac", 48_000), ("flac", 96_000)])
def test_every_number_of_a_lossless_file_arrives(tmp_path, bits, channels, ending, rate):
    numbers = whole(music(1, rate, channels), bits)
    file = tmp_path / f"song.{ending}"
    soundfile.write(file, numbers << (32 - bits), rate, f"PCM_{bits}")
    song = recording.read(file)
    assert (song.rate, song.bits) == (rate, bits)
    np.testing.assert_array_equal(song.samples, numbers)


def test_apple_lossless_and_old_files_with_8_bits_arrive_too(tmp_path):
    numbers = whole(music(1, 44_100), 16)
    encode(numbers / 2**15, 44_100, tmp_path / "song.m4a", "alac", "s16p")
    np.testing.assert_array_equal(recording.read(tmp_path / "song.m4a").samples, numbers)
    few = whole(music(1, 22_050), 8)
    soundfile.write(tmp_path / "song.wav", few << 24, 22_050, "PCM_U8")
    song = recording.read(tmp_path / "song.wav")
    assert song.bits == 16
    np.testing.assert_array_equal(song.samples, few << 8)


@pytest.mark.parametrize("file", ["song.mp3", "song.m4a", "vorbis.ogg", "opus.ogg"])
def test_other_formats_start_at_the_right_moment(tmp_path, file):
    """Many of them add a moment of silence. If it stayed, all notes would come too late."""
    rate = 48_000
    sound = noise(2, rate)
    if file == "song.mp3":
        encode(sound, rate, tmp_path / file, "libmp3lame", bit_rate=192_000)
    elif file == "song.m4a":
        encode(sound, rate, tmp_path / file, "aac", bit_rate=192_000)
    else:
        soundfile.write(tmp_path / file, sound, rate, file.removesuffix(".ogg"), format="OGG")
    song = recording.read(tmp_path / file)
    assert (song.rate, song.bits) == (rate, 16)
    assert len(song.samples) == pytest.approx(len(sound), abs=1024)
    # Slides a short part of the sound along what was read, until it fits.
    wanted = sound[rate : rate + 4096, 0]
    fits = np.correlate(song.samples[rate - 1500 : rate + 4096 + 1500, 0], wanted, "valid")
    assert np.argmax(fits) - 1500 == 0


def test_more_than_two_channels_become_stereo(tmp_path):
    encode(music(1, 48_000, 6) / 3, 48_000, tmp_path / "song.flac", "flac")
    assert recording.read(tmp_path / "song.flac").samples.shape[1] == 2


def test_a_file_that_changes_in_the_middle_can_be_read(tmp_path):
    encode(music(1, 44_100, 1), 44_100, tmp_path / "a.mp3", "libmp3lame", bit_rate=64_000)
    encode(music(1, 44_100, 2), 44_100, tmp_path / "b.mp3", "libmp3lame", bit_rate=128_000)
    glued = (tmp_path / "a.mp3").read_bytes() + (tmp_path / "b.mp3").read_bytes()
    (tmp_path / "song.mp3").write_bytes(glued)
    song = recording.read(tmp_path / "song.mp3")
    assert song.samples.shape[1] == 1
    assert len(song.samples) / 44_100 == pytest.approx(2, abs=0.2)


def test_a_damaged_part_is_skipped(tmp_path):
    encode(music(3, 44_100), 44_100, tmp_path / "song.mp3", "libmp3lame", bit_rate=128_000)
    content = bytearray((tmp_path / "song.mp3").read_bytes())
    content[20_000:21_500] = bytes(range(250)) * 6
    (tmp_path / "song.mp3").write_bytes(content)
    assert len(recording.read(tmp_path / "song.mp3").samples) / 44_100 == pytest.approx(3, abs=0.4)


def test_a_file_without_sound_has_a_problem(tmp_path):
    (tmp_path / "song.mp3").write_text("This isn't music")
    with pytest.raises(Problem, match="can't be read"):
        recording.read(tmp_path / "song.mp3")


def everything_a_file_can_hold(bits: int) -> np.ndarray:
    top = 2 ** (bits - 1)
    numbers = np.random.default_rng(1).integers(-top, top, (50_000, 2), np.int32)
    numbers[:4] = [[-top, top - 1], [top - 1, -top], [0, 0], [-top, -top]]
    return numbers


@pytest.mark.parametrize("bits", [16, 24])
def test_both_parts_add_up_even_where_the_model_is_far_off(bits):
    original = everything_a_file_can_hold(bits)
    # A model can be louder than the original, or go against it.
    piano = np.random.default_rng(2).normal(0, 1.5, original.shape).astype(np.float32)
    piano[:4] = [[9, -9], [-9, 9], [9, -9], [1, -1]]
    parts = recording.split(original, piano, bits)
    np.testing.assert_array_equal(sum(parts), original)
    for part in parts:
        assert part.min() >= -(2 ** (bits - 1))
        assert part.max() < 2 ** (bits - 1)


@pytest.mark.parametrize("bits", [16, 24])
@pytest.mark.parametrize("channels", [1, 2])
def test_saving_a_recording_keeps_every_number(tmp_path, bits, channels):
    song = Recording(everything_a_file_can_hold(bits)[:, :channels], 2000, bits)
    recording.save(song, tmp_path / "piano.flac")
    saved = recording.read(tmp_path / "piano.flac")
    assert (saved.rate, saved.bits) == (2000, bits)
    np.testing.assert_array_equal(saved.samples, song.samples)


@pytest.mark.parametrize("bits", [16, 24])
def test_saving_the_parts_keeps_every_number(tmp_path, bits):
    # The low rate makes it long enough to be saved in several goes.
    original = Recording(everything_a_file_can_hold(bits), 2000, bits)
    piano = music(25, 2000).astype(np.float32)
    recording.save_parts(original, piano, tmp_path)
    expected = recording.split(original.samples, piano, bits)
    for name, numbers in zip(("backing.flac", "piano.flac"), expected, strict=True):
        saved = recording.read(tmp_path / name)
        assert (saved.rate, saved.bits) == (2000, bits)
        np.testing.assert_array_equal(saved.samples, numbers)
