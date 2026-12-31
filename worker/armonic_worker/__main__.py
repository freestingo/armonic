"""Asks Armonic for work, one song after the other, for as long as it runs."""

import fcntl
import os
import sys
import tempfile
import time
import traceback
from collections.abc import Generator
from contextlib import contextmanager, suppress
from pathlib import Path

from . import card, steps
from .problem import Problem
from .reports import Reports
from .server import NotWanted, Server

# How many seconds to wait before asking for the next song. An update that has waited for the end
# of a song gets its chance then.
IDLE = 5
# The updater makes this file. Whoever has locked it can be sure that the other one waits: the
# worker during a song, and the updater while it replaces the worker.
LOCK = Path("/state/song")
# Exists as soon as the program runs. Docker looks for it, and tells the updater.
STARTED = Path("/tmp/started")
# What the worker knows about the graphics card of its laptop.
CARD = card.Card()


def next_step(server: Server) -> dict | None:
    """What to do next. That's nothing while another program needs the graphics card."""
    # A look at the card wakes it up. So the worker only looks if there's something to do, or if
    # the card was needed the last time.
    step = server.next_step(CARD.is_needed and CARD.look())
    if step and CARD.look():
        return server.next_step(is_busy=True)
    return step


def work_on_song(server: Server, step: dict | None) -> None:
    """Does this step of a song and the one after it, without an update in between."""
    with _undisturbed():
        while step:
            is_half_done = work(server, step) and step["stage"] == "separate"
            # Once the song is over, an update shouldn't have to wait until Armonic answers.
            step = next_step(server) if is_half_done else None
    if CARD.is_needed:
        # Another laptop can go on with the song right now.
        server.next_step(is_busy=True)


@contextmanager
def _undisturbed() -> Generator[None]:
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
        except (NotWanted, card.Needed):
            raise
        except Problem as problem:
            print(f"Song {song}: {problem}", flush=True)
            CARD.check()  # If it's the reason, the song hasn't failed.
            server.fail(song, str(problem))
        except Exception as error:
            traceback.print_exc()
            server.fail(song, steps.reason(error))
        else:
            print(f"Song {song}: {stage} is done", flush=True)
            return True
    except NotWanted:
        print(f"Song {song}: nobody wants it any more", flush=True)
    except card.Needed:
        print(f"Song {song}: another program needs the graphics card", flush=True)
        CARD.leave()
    return False


def _do(server: Server, step: dict) -> None:
    song, stage = step["song"], step["stage"]
    with tempfile.TemporaryDirectory() as temporary:
        folder = Path(temporary)
        with Reports(server, step) as reports:
            recording = server.download(song, step["recording"], folder)
            steps.run(steps.command(step, recording, folder), reports)
            for name in step["results"]:
                server.upload(song, folder / name)
    # Not before the last report has arrived, because that would count for the next step.
    server.finish(song, stage)


def main() -> None:
    address, key = os.environ.get("ARMONIC_URL"), os.environ.get("LAPTOP_KEY")
    if not address or not key:
        sys.exit("ARMONIC_URL has to be the address of Armonic, and LAPTOP_KEY its key.")
    try:
        with suppress(card.Needed):
            CARD.check()
        server = Server(address, key, os.environ.get("LAPTOP_NAME", ""), card.WANTED)
        print(f"Looking for Armonic at {address}", flush=True)
        STARTED.touch()
        step = next_step(server)
        print("Found it. Songs that are waiting get processed now.", flush=True)
        while True:
            if step:
                work_on_song(server, step)
            time.sleep(IDLE)
            step = next_step(server)
    except card.Broken as error:
        # Docker starts the worker again. It takes its time for that, more and more.
        sys.exit(f"The graphics card can't be used. {error}")


if __name__ == "__main__":
    main()
