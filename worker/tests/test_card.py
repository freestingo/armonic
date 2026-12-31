"""Sharing the graphics card with other programs. Stand-ins say how much of it is in use."""

import os
import subprocess
import sys
import time
from pathlib import Path

import pytest

from armonic_worker import card

# Stands in for PyTorch. How much memory the others use, and how much this process does, is in two
# files. Each may hold several answers, and the last one stays.
FAKE_TORCH = """
import pathlib

def _next(name):
    file = pathlib.Path(__file__).parent / name
    first, *rest = file.read_text().split()
    if rest:
        file.write_text(" ".join(rest))
    return int(first) * 2**20

class cuda:
    def mem_get_info():
        return 4 * 2**30 - _next("others") - _next("own"), 4 * 2**30

    def memory_reserved():
        return _next("reserved")

def zeros(size, device):
    assert device == "cuda"
"""
USES_THE_CARD = """
import time
from armonic_worker import card
print(card.take(), flush=True)
time.sleep(2)
"""


@pytest.fixture
def smi(tmp_path, monkeypatch):
    """Decides what nvidia-smi says. A laptop with a card has this program from its driver."""
    folder = tmp_path / "bin"
    folder.mkdir()
    program = folder / "nvidia-smi"

    def says(words: object, status: int = 0) -> None:
        program.write_text(f"#!/bin/sh\necho '{words}'\nexit {status}\n")
        program.chmod(0o755)

    monkeypatch.setenv("PATH", f"{folder}:{os.environ['PATH']}")
    monkeypatch.setattr(card, "WANTED", True)
    says(100)
    return says


@pytest.fixture
def clock(monkeypatch):
    class Clock:
        now = 1000.0

    monkeypatch.setattr(card.time, "monotonic", lambda: Clock.now)
    return Clock


def test_a_laptop_without_a_card_never_looks_for_one(smi, monkeypatch):
    monkeypatch.setattr(card, "WANTED", False)
    smi("There's no card", status=9)
    without = card.Card()
    assert not without.look()
    without.check()


@pytest.mark.parametrize(("in_use", "is_needed"), [(4, False), (1000, False), (1001, True)])
def test_a_desktop_does_not_count_but_a_program_that_calculates_does(smi, in_use, is_needed):
    smi(in_use)
    shared = card.Card()
    assert shared.look() == shared.is_needed == is_needed


def test_a_program_gets_a_moment_to_take_everything_that_it_needs(smi, clock):
    shared = card.Card()
    shared.leave()
    assert shared.is_needed
    clock.now += 29
    assert shared.look()
    clock.now += 2
    assert not shared.look()


class TestCheck:
    """After a step has failed, and when the worker starts."""

    def test_another_program_may_be_the_reason(self, smi):
        smi(2000)
        with pytest.raises(card.Needed):
            card.Card().check()

    def test_the_driver_may_be_the_reason(self, smi):
        smi("Failed to initialize NVML: Unknown Error", status=255)
        with pytest.raises(card.Broken, match=r"^Failed to initialize NVML: Unknown Error$"):
            card.Card().check()

    def test_the_driver_may_be_missing(self, smi, monkeypatch):
        monkeypatch.setenv("PATH", "/nowhere")
        with pytest.raises(card.Broken, match=r"nvidia-smi"):
            card.Card().check()

    def test_a_card_that_pytorch_cannot_use_counts_as_broken(self, smi):
        # The real PyTorch in these tests is the one without support for cards.
        with pytest.raises(card.Broken, match="Torch not compiled with CUDA"):
            card.Card().check()

    def test_otherwise_it_has_nothing_to_do_with_the_card(self, smi, monkeypatch):
        monkeypatch.setattr(card, "_CALCULATE", "pass")
        card.Card().check()


class TestTake:
    """In the process of a step."""

    @pytest.fixture
    def step(self, smi, tmp_path):
        """A process that takes the card, and is done after two seconds."""
        (tmp_path / "torch.py").write_text(FAKE_TORCH)
        running = []

        def use(**megabytes: object) -> None:
            for name, answers in megabytes.items():
                written = tmp_path / "new"
                written.write_text(str(answers))
                written.rename(tmp_path / name)

        def start() -> subprocess.Popen:
            process = subprocess.Popen(
                [sys.executable, "-c", USES_THE_CARD],
                env={**os.environ, "PYTHONPATH": f"{tmp_path}:{Path.cwd()}"},
                stdout=subprocess.PIPE,
                text=True,
            )
            running.append(process)
            return process

        use(others=100, own=0, reserved=0)
        yield start, use
        for process in running:
            process.kill()
            process.wait()

    def test_it_ends_as_soon_as_another_program_needs_the_card(self, step):
        start, use = step
        process = start()
        assert process.stdout.readline() == "cuda\n"
        time.sleep(0.5)
        assert process.poll() is None
        use(others=500)
        began = time.monotonic()
        assert process.wait() == card.LEFT
        assert time.monotonic() - began < 0.5

    def test_it_does_not_begin_if_another_program_was_faster(self, step, smi):
        start, _ = step
        smi(3000)
        process = start()
        assert process.wait() == card.LEFT
        assert process.stdout.read() == ""

    def test_a_program_that_came_at_the_same_moment_counts_too(self, step):
        start, use = step
        use(others=3000)
        assert start().wait() == card.LEFT

    def test_its_own_memory_does_not_count(self, step):
        start, use = step
        process = start()
        assert process.stdout.readline() == "cuda\n"
        use(own=1200, reserved=1200)
        assert process.wait() == 0

    def test_a_single_wrong_answer_does_not_count(self, step):
        """PyTorch may take memory for itself just between the two questions."""
        start, use = step
        process = start()
        assert process.stdout.readline() == "cuda\n"
        use(own="1200 0 0 1200 0")
        assert process.wait() == 0
