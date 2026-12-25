"""How a song gets through the model in pieces. The model itself is a stand-in here."""

import numpy as np
import pytest
import soundfile
from test_recording import music, whole

from armonic_worker import recording
from armonic_worker.separation import Separator, isolate, separate

WINDOW = 10_000
RATE = 44_100


def ignore(_: float) -> None:
    pass


@pytest.mark.parametrize(
    "length", [1, 1000, WINDOW - 1, WINDOW, WINDOW + 1, int(WINDOW * 1.5), int(WINDOW * 2.3)]
)
def test_the_pieces_fit_together_again(length):
    sound = np.random.default_rng(1).normal(0, 0.2, (length, 2)).astype(np.float32)
    pieces, shares = [], []

    def everything_is_piano(piece: np.ndarray) -> np.ndarray:
        pieces.append(len(piece))
        return piece

    piano = isolate(sound, Separator(everything_is_piano, WINDOW, RATE), shares.append)
    np.testing.assert_allclose(piano, sound, atol=1e-6)
    assert shares[0] == 0
    assert shares[-1] == 1
    assert shares == sorted(shares)
    assert max(pieces) <= WINDOW
    # Every place but the start and the end is in two pieces.
    assert sum(pieces) == length + (len(pieces) - 1) * (WINDOW // 2)


def test_what_is_wrong_at_the_edge_of_a_piece_fades_away():
    sound = np.full((WINDOW * 2, 2), 0.1, np.float32)

    def wrong_at_the_edges(piece: np.ndarray) -> np.ndarray:
        result = piece.copy()
        result[:40] = result[-40:] = 0.5
        return result

    piano = isolate(sound, Separator(wrong_at_the_edges, WINDOW, RATE), ignore)
    middle = piano[WINDOW // 2 : -WINDOW // 2]
    assert np.abs(middle - 0.1).max() < 0.04


@pytest.mark.parametrize("bits", [16, 24])
@pytest.mark.parametrize("channels", [1, 2])
@pytest.mark.parametrize("rate", [44_100, 48_000, 96_000, 22_050])
def test_the_files_add_up_to_exactly_the_original(tmp_path, bits, channels, rate):
    numbers = whole(music(1.234, rate, channels), bits)
    soundfile.write(tmp_path / "original.wav", numbers << (32 - bits), rate, f"PCM_{bits}")
    separator = Separator(lambda piece: piece * 0.7, WINDOW, RATE)
    separate(tmp_path / "original.wav", tmp_path, separator, ignore)
    backing = recording.read(tmp_path / "backing.flac")
    piano = recording.read(tmp_path / "piano.flac")
    assert (piano.rate, piano.bits) == (backing.rate, backing.bits) == (rate, bits)
    np.testing.assert_array_equal(backing.samples + piano.samples, numbers)
    # The piano isn't early or late, although the model needs another rate. If it were, much more
    # than the 30% that the model has left out would remain.
    left = np.abs(backing.samples).max() / np.abs(numbers).max()
    assert left == pytest.approx(0.3, abs=0.02)


def test_the_model_always_gets_stereo_at_its_own_rate(tmp_path):
    soundfile.write(tmp_path / "original.wav", music(1, 48_000, 1), 48_000)
    shapes = []

    def model(piece: np.ndarray) -> np.ndarray:
        shapes.append((piece.shape, piece.dtype))
        return piece

    separate(tmp_path / "original.wav", tmp_path, Separator(model, RATE, RATE), ignore)
    assert shapes == [((RATE, 2), np.float32)]
