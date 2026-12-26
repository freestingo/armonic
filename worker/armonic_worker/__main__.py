"""Asks Armonic for work, one song after the other, for as long as it runs."""

import fcntl
import os
import sys
import tempfile
import time
import traceback
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from . import steps
from .problem import Problem
from .reports import Reports
from .server import NotWanted, Server

# How many seconds to wait before asking for the next song. An update that has waited for the end
# of a song gets its chance then.
IDLE = 5
RESULTS = {"separate": ["backing.flac", "piano.flac"], "transcribe": ["piano.mid"]}
# The updater makes this file. Whoever has locked it can be sure that the other one waits: the
# worker during a song, and the updater while it replaces the worker.
LOCK = Path("/state/song")
# Exists as soon as the program runs. Docker looks for it, and tells the updater.
STARTED = Path("/tmp/started")


def work_on_song(server: Server, step: dict | None) -> None:
    """Does this step of a song and the one after it, without an update in between."""
    with _undisturbed():
        while step:
            is_half_done = work(server, step) and step["stage"] == "separate"
            # Once the song is over, an update shouldn't have to wait until Armonic answers.
            step = server.next_step() if is_half_done else None


@contextmanager
def _undisturbed() -> Iterator[None]:
    if not LOCK.exists():  # Nobody updates this worker.
        yield
        return
    with LOCK.open() as lock:
        # If the worker crashes, the system unlocks the file.
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def work(server: Server, step: dict) -> bool:
    """
    Does one step of one song, and says whether it worked. Whatever goes wrong, the worker itself
    has to keep running.
    """
    song, stage = step["song"], step["stage"]
    print(f"Song {song}: {stage}", flush=True)
    try:
        try:
            _do(server, step)
        except Problem as problem:
            print(f"Song {song}: {problem}", flush=True)
            server.fail(song, str(problem))
        except NotWanted:
            raise
        except Exception as error:
            traceback.print_exc()
            server.fail(song, steps.reason(error))
        else:
            print(f"Song {song}: {stage} is done", flush=True)
            return True
    except NotWanted:
        print(f"Song {song}: nobody wants it any more", flush=True)
    return False


def _do(server: Server, step: dict) -> None:
    song, stage = step["song"], step["stage"]
    with tempfile.TemporaryDirectory() as temporary:
        folder = Path(temporary)
        with Reports(server, step) as reports:
            recording = server.download(song, step["recording"], folder)
            steps.run(steps.command(stage, recording, folder), reports)
            for name in RESULTS[stage]:
                server.upload(song, folder / name)
    # Not before the last report has arrived, because that would count for the next step.
    server.finish(song, stage)


def main() -> None:
    address, key = os.environ.get("ARMONIC_URL"), os.environ.get("LAPTOP_KEY")
    if not address or not key:
        sys.exit("ARMONIC_URL has to be the address of Armonic, and LAPTOP_KEY its key.")
    server = Server(address, key)
    print(f"Looking for Armonic at {address}", flush=True)
    STARTED.touch()
    step = server.next_step()
    print("Found it. Songs that are waiting get processed now.", flush=True)
    while True:
        if step:
            work_on_song(server, step)
        time.sleep(IDLE)
        step = server.next_step()


if __name__ == "__main__":
    main()
