"""Asks Armonic for work, one step after the other, for as long as it runs."""

import os
import sys
import tempfile
import time
import traceback
from pathlib import Path

from . import steps
from .problem import Problem
from .reports import Reports
from .server import NotWanted, Server

# How many seconds to wait before asking again if there's nothing to do.
IDLE = 5
RESULTS = {"separate": ["backing.flac", "piano.flac"], "transcribe": ["piano.mid"]}


def work(server: Server, step: dict) -> None:
    """Does one step of one song. Whatever goes wrong, the worker itself has to keep running."""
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
    except NotWanted:
        print(f"Song {song}: nobody wants it any more", flush=True)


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
    print(f"Working for {address}", flush=True)
    while True:
        step = server.next_step()
        if step:
            work(server, step)
        else:
            time.sleep(IDLE)


if __name__ == "__main__":
    main()
