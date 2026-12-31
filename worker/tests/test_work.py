"""A step from start to finish. Small programs stand in for the ones with the models."""

import fcntl
import os
import subprocess
import sys
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import cast

import pytest

from armonic_worker import __main__ as worker
from armonic_worker import card, reports, steps
from armonic_worker.reports import Reports
from armonic_worker.server import PROTOCOL

STEP = {
    "song": "abc",
    "stage": "separate",
    "recording": "original.mp3",
    "seconds": 10,
    "results": ["backing.flac", "piano.flac"],
}
SAVES_RESULTS = """
import pathlib, sys
folder = pathlib.Path(sys.argv[1])
assert (folder / "original.mp3").read_bytes() == b"music"
print('{"share": 0}', flush=True)
(folder / "backing.flac").write_text("backing")
(folder / "piano.flac").write_text("piano")
(folder / "piano.mid").write_text("notes")
print('{"share": 1}', flush=True)
"""
NOTES = STEP | {"stage": "transcribe", "results": ["piano.mid"]}


@pytest.fixture
def program(armonic, monkeypatch):
    """Runs this program for every step, and reports ten times a second."""
    armonic.always["GET songs/abc/original.mp3"] = (200, b"music")
    monkeypatch.setattr(reports, "EVERY", 0.1)

    def use(code: str):
        monkeypatch.setattr(
            steps, "command", lambda step, recording, folder: [sys.executable, "-c", code, folder]
        )

    return use


def test_it_does_a_step_and_hands_in_the_results(armonic, server, program):
    program(SAVES_RESULTS)
    worker.work(server, STEP)
    assert armonic.requests() == [
        "GET songs/abc/original.mp3",
        "PUT songs/abc/backing.flac",
        "PUT songs/abc/piano.flac",
        "POST songs/abc/finish",
    ]
    assert dict(armonic.asked)["PUT songs/abc/piano.flac"] == b"piano"
    assert armonic.told("POST songs/abc/finish") == [{"stage": "separate"}]
    # A report after that would count for the next step.
    assert armonic.asked[-1][0] == "POST songs/abc/finish"


def test_it_hands_in_exactly_what_armonic_asks_for(armonic, server, program):
    """Solo piano has nothing to isolate, but its recording belongs to the results too."""
    program(SAVES_RESULTS)
    worker.work(server, NOTES | {"results": ["piano.flac", "piano.mid"]})
    assert armonic.requests() == [
        "GET songs/abc/original.mp3",
        "PUT songs/abc/piano.flac",
        "PUT songs/abc/piano.mid",
        "POST songs/abc/finish",
    ]


def test_the_program_with_the_models_hears_what_to_make():
    command = steps.command(STEP, Path("original.mp3"), Path("folder"))
    assert command[-5:] == ["separate", "original.mp3", "folder", "backing.flac", "piano.flac"]


@pytest.mark.parametrize(
    ("code", "reason"),
    [
        ("""print('{"problem": "It is too quiet."}')""", "It is too quiet."),
        ("import os, signal; os.kill(os.getpid(), signal.SIGKILL)", steps.OUT_OF_MEMORY),
        ("raise SystemExit(1)", steps.UNEXPECTED),
    ],
)
def test_it_says_why_a_song_failed(armonic, server, program, code, reason):
    program(code)
    worker.work(server, STEP)
    assert armonic.told("POST songs/abc/fail") == [{"reason": reason}]
    assert "POST songs/abc/finish" not in armonic.requests()


def test_a_mistake_in_the_worker_itself_does_not_stop_it(armonic, server, program):
    program("pass")  # It says that it's done, but there are no results.
    worker.work(server, STEP)
    [said] = armonic.told("POST songs/abc/fail")
    assert said["reason"].startswith(steps.UNEXPECTED)
    assert "backing.flac" in said["reason"]


def test_a_song_whose_results_got_lost_fails_instead_of_starting_over(armonic, server, program):
    program(SAVES_RESULTS)
    lost = (412, {"problem": "Some results of this step are missing."})
    armonic.always["POST songs/abc/finish"] = lost
    worker.work(server, STEP)
    [said] = armonic.told("POST songs/abc/fail")
    assert said["reason"].endswith("Some results of this step are missing.")


def test_too_little_memory_has_a_reason_of_its_own():
    assert steps.reason(MemoryError()) == steps.OUT_OF_MEMORY
    pytorch = "DefaultCPUAllocator: can't allocate memory: you tried to allocate 99 bytes"
    assert steps.reason(RuntimeError(pytorch)) == steps.OUT_OF_MEMORY
    on_card = "CUDA out of memory. Tried to allocate 99.00 MiB. GPU 0 has a total capacity of 4 GiB"
    assert steps.reason(RuntimeError(on_card)) == steps.CARD_OUT_OF_MEMORY
    assert steps.reason(ValueError("Seven")) == f"{steps.UNEXPECTED} (ValueError: Seven)"


def test_it_stops_at_once_when_the_song_is_deleted(armonic, server, program):
    program("import time; time.sleep(60)")
    armonic.answers["POST songs/abc/progress"] += [(204, b""), (204, b"")]
    armonic.always["POST songs/abc/progress"] = (410, {"problem": "It was deleted"})
    start = time.monotonic()
    worker.work(server, STEP)
    assert time.monotonic() - start < 5
    # The song may still exist, if another laptop was faster. It hasn't failed then.
    assert armonic.requests() == ["GET songs/abc/original.mp3"]


def test_the_work_goes_on_while_armonic_is_away(armonic, server, program):
    program("import time; time.sleep(0.5)" + SAVES_RESULTS)
    armonic.always["POST songs/abc/progress"] = (502, b"")
    armonic.answers["PUT songs/abc/backing.flac"] += [(502, b"")] * 3
    worker.work(server, STEP)
    assert armonic.requests()[-1] == "POST songs/abc/finish"
    # It keeps trying to report, so that the app knows about it as soon as it's back.
    assert len(armonic.told("POST songs/abc/progress")) > 2


class TestUpdates:
    """deploy/laptop/update.sh takes the same lock before it replaces the worker."""

    @pytest.fixture
    def lock(self, tmp_path, monkeypatch):
        file = tmp_path / "song"
        file.touch()
        monkeypatch.setattr(worker, "LOCK", file)

        @contextmanager
        def take():
            with file.open() as opened:
                fcntl.flock(opened, fcntl.LOCK_EX)
                yield

        return take

    def test_an_update_waits_until_the_whole_song_is_done(self, armonic, server, program, lock):
        program(SAVES_RESULTS)
        armonic.answers["POST work"].append((200, NOTES))
        before_the_update = []

        def update():
            while not armonic.requests():
                time.sleep(0.01)
            with lock():
                before_the_update.extend(armonic.requests())

        updater = threading.Thread(target=update)
        updater.start()
        worker.work_on_song(server, STEP)
        updater.join(5)
        assert before_the_update == [
            "GET songs/abc/original.mp3",
            "PUT songs/abc/backing.flac",
            "PUT songs/abc/piano.flac",
            "POST songs/abc/finish",
            "POST work",
            "GET songs/abc/original.mp3",
            "PUT songs/abc/piano.mid",
            "POST songs/abc/finish",
        ]

    def test_an_update_does_not_wait_any_longer_than_that(self, armonic, server, program, lock):
        program(SAVES_RESULTS)
        # Armonic has gone away, but nothing of the song is left to do.
        armonic.always["POST work"] = (502, b"")
        start = time.monotonic()
        worker.work_on_song(server, NOTES)
        assert time.monotonic() - start < 5
        assert "POST work" not in armonic.requests()

    def test_a_song_that_failed_is_over_too(self, armonic, server, program, lock):
        program("raise SystemExit(1)")
        armonic.always["POST work"] = (502, b"")
        worker.work_on_song(server, STEP)
        assert armonic.requests() == ["GET songs/abc/original.mp3", "POST songs/abc/fail"]

    def test_no_song_starts_during_an_update(self, armonic, server, program, lock):
        program(SAVES_RESULTS)
        working = threading.Thread(target=worker.work_on_song, args=(server, NOTES))
        with lock():
            working.start()
            time.sleep(0.5)
            assert armonic.asked == []
        working.join(5)
        assert armonic.requests()[-1] == "POST songs/abc/finish"


class TestCard:
    """The laptop has a graphics card, and other programs come first."""

    @pytest.fixture
    def in_use(self, tmp_path, monkeypatch):
        """Says how many MB of the card other programs use, or that something is wrong with it."""
        program = tmp_path / "nvidia-smi"

        def says(words: object, status: int = 0) -> None:
            program.write_text(f"#!/bin/sh\necho '{words}'\nexit {status}\n")
            program.chmod(0o755)

        monkeypatch.setenv("PATH", f"{tmp_path}:{os.environ['PATH']}")
        monkeypatch.setattr(card, "WANTED", True)
        monkeypatch.setattr(card, "_CALCULATE", "pass")
        monkeypatch.setattr(worker, "CARD", card.Card())
        says(100)
        return says

    def test_it_takes_a_song_while_the_card_is_free(self, armonic, server, in_use):
        armonic.answers["POST work"].append((200, STEP))
        assert worker.next_step(server) == STEP
        assert [said["busy"] for said in armonic.told("POST work")] == [False]

    def test_it_returns_a_song_if_the_card_is_not_free(self, armonic, server, in_use):
        in_use(2000)
        armonic.answers["POST work"].append((200, STEP))
        assert worker.next_step(server) is None
        # From then on, it looks before it asks.
        assert worker.next_step(server) is None
        assert [said["busy"] for said in armonic.told("POST work")] == [False, True, True]
        in_use(100)
        armonic.answers["POST work"].append((200, STEP))
        assert worker.next_step(server) == STEP

    def test_it_only_wakes_the_card_up_if_there_is_something_to_do(self, armonic, server, in_use):
        in_use("Asleep", status=1)
        assert worker.next_step(server) is None

    def test_a_song_goes_to_another_laptop_as_soon_as_a_program_needs_the_card(
        self, armonic, server, program, in_use
    ):
        program(f"raise SystemExit({card.LEFT})")
        worker.work_on_song(server, STEP)
        assert armonic.requests() == ["GET songs/abc/original.mp3", "POST work"]
        assert armonic.told("POST work")[0]["busy"]

    def test_a_song_does_not_fail_because_of_another_program(
        self, armonic, server, program, in_use
    ):
        """It may take the last memory before the step notices it."""
        in_use(3500)
        program("""print('{"problem": "CUDA out of memory"}')""")
        assert not worker.work(server, STEP)
        assert armonic.requests() == ["GET songs/abc/original.mp3"]
        assert worker.CARD.is_needed

    def test_a_song_does_not_fail_because_the_card_is_broken(
        self, armonic, server, program, in_use
    ):
        in_use("Failed to initialize NVML: Unknown Error", status=255)
        program("raise SystemExit(1)")
        with pytest.raises(card.Broken):
            worker.work_on_song(server, STEP)
        assert armonic.requests() == ["GET songs/abc/original.mp3"]

    def test_a_song_that_does_not_fit_onto_a_free_card_fails(
        self, armonic, server, program, in_use
    ):
        """Otherwise, it would begin again and again."""
        program(f"import json; print(json.dumps({{'problem': {steps.CARD_OUT_OF_MEMORY!r}}}))")
        worker.work(server, STEP)
        assert armonic.told("POST songs/abc/fail") == [{"reason": steps.CARD_OUT_OF_MEMORY}]


class TestStart:
    """The program as Docker runs it."""

    @pytest.fixture
    def start(self):
        running = []

        worker.STARTED.unlink(missing_ok=True)

        def run(**settings: str) -> subprocess.Popen:
            process = subprocess.Popen(
                [sys.executable, "-u", "-m", "armonic_worker"],
                env={"PATH": os.environ["PATH"], **settings},
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
            )
            running.append(process)
            return process

        yield run
        for process in running:
            process.kill()
            process.wait()

    def test_it_says_when_it_has_found_armonic(self, armonic, start):
        armonic.answers["POST work"].append((401, {"problem": "Wrong key"}))
        output = start(ARMONIC_URL=armonic.address, LAPTOP_KEY="secret").stdout
        assert output.readline() == f"Looking for Armonic at {armonic.address}\n"
        assert "keep trying. Wrong key" in output.readline()
        assert output.readline() == "Armonic is back.\n"
        assert output.readline() == "Found it. Songs that are waiting get processed now.\n"
        # That's how the updater knows that a new version works.
        assert worker.STARTED.exists()

    @pytest.mark.parametrize("settings", [{}, {"ARMONIC_URL": "https://x"}, {"LAPTOP_KEY": "y"}])
    def test_it_explains_which_settings_it_needs(self, start, settings):
        process = start(**settings)
        said, _ = process.communicate(timeout=10)
        assert "ARMONIC_URL" in said
        assert "LAPTOP_KEY" in said
        assert process.returncode != 0
        assert not worker.STARTED.exists()

    def test_it_does_not_start_if_its_graphics_card_is_missing(self, start):
        """The updater then returns to the previous version, or Docker tries again."""
        process = start(ARMONIC_URL="http://127.0.0.1", LAPTOP_KEY="secret", GRAPHICS_CARD="yes")
        said, _ = process.communicate(timeout=10)
        assert said.startswith("The graphics card can't be used. ")
        assert process.returncode != 0
        assert not worker.STARTED.exists()

    def test_it_starts_while_another_program_needs_the_card(self, armonic, start, tmp_path):
        (tmp_path / "nvidia-smi").write_text("#!/bin/sh\necho 3000\n")
        (tmp_path / "nvidia-smi").chmod(0o755)
        path = f"{tmp_path}:{os.environ['PATH']}"
        armonic.answers["POST work"].append((204, b""))
        output = start(
            ARMONIC_URL=armonic.address, LAPTOP_KEY="secret", GRAPHICS_CARD="yes", PATH=path
        ).stdout
        assert output.readline() == f"Looking for Armonic at {armonic.address}\n"
        assert output.readline() == "Found it. Songs that are waiting get processed now.\n"
        assert worker.STARTED.exists()
        assert armonic.told("POST work") == [{"protocol": PROTOCOL, "busy": True}]


def test_a_real_step_explains_a_damaged_recording(armonic, tmp_path):
    """The only one with the real program, up to the point where it opens the recording."""
    (tmp_path / "piano.flac").write_bytes(b"This isn't music")
    said = []

    class Listener:
        unwanted = False
        watch = update = staticmethod(said.append)

    with pytest.raises(steps.Problem, match=r"^The recording can't be read"):
        steps.run(
            steps.command(NOTES, tmp_path / "piano.flac", tmp_path), cast(Reports, Listener())
        )


class TestProgress:
    """How far a step is, between the moments when the program says so."""

    @pytest.fixture
    def clock(self, monkeypatch):
        class Clock:
            now = 1000.0

        monkeypatch.setattr(reports.time, "monotonic", lambda: Clock.now)
        return Clock

    def test_it_starts_with_a_guess_and_then_goes_by_the_real_speed(self, clock, server):
        progress = Reports(server, STEP | {"seconds": 240})
        _, left = progress.progress()
        assert 25 * 60 < left < 45 * 60
        clock.now += 20  # Loading the model doesn't count.
        progress.update(0)
        clock.now += 100
        progress.update(0.25)
        share, left = progress.progress()
        assert share == pytest.approx(0.25)
        # Three quarters are left, and then the notes still have to be written down.
        assert left == pytest.approx(300 + 0.7 * 240)

    def test_with_a_graphics_card_the_first_guess_is_much_shorter(self, server, monkeypatch):
        monkeypatch.setattr(card, "WANTED", True)
        _, left = Reports(server, STEP | {"seconds": 240}).progress()
        assert 4 * 60 < left < 5 * 60

    def test_it_moves_on_between_two_messages_but_never_says_that_it_is_done(self, clock, server):
        progress = Reports(server, STEP | {"stage": "transcribe"})
        progress.update(0)
        clock.now += 10
        progress.update(0.5)
        clock.now += 5
        assert progress.progress() == (pytest.approx(0.75), pytest.approx(5))
        clock.now += 100
        assert progress.progress() == (0.99, 1)
