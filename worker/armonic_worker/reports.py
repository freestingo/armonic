"""Tells Armonic how far the work is."""

import subprocess
import threading
import time
from typing import Self

import requests

from . import card
from .problem import Problem
from .server import NotWanted, Server, Unreachable

# Armonic thinks that the laptop is away if it hears nothing for 30 seconds.
EVERY = 5
# How long each step takes for every second of the song, on four cores and on a GTX 1050 Ti. It's
# only a first guess. Later on, the steps themselves show how fast they are.
_PACE = {"separate": 8.0, "transcribe": 0.7}
_PACE_OF_CARD = {"separate": 1.0, "transcribe": 0.11}


class Reports:
    """
    Reports every few seconds for as long as it's open. If nobody wants the song any more, it
    stops the process that works on it.
    """

    def __init__(self, server: Server, step: dict) -> None:
        self._server, self._song = server, step["song"]
        self._began = time.monotonic()
        self._share = 0.0
        pace = _PACE_OF_CARD if card.WANTED else _PACE
        self._expected = pace[step["stage"]] * step["seconds"]
        # People wait for the whole song, and the notes are only written down afterwards.
        isolates = step["stage"] == "separate"
        self._afterwards = pace["transcribe"] * step["seconds"] if isolates else 0
        self._process: subprocess.Popen | None = None
        self._over = threading.Event()
        self._thread = threading.Thread(target=self._report, daemon=True)
        self.unwanted = False

    def __enter__(self) -> Self:
        self._thread.start()
        return self

    def __exit__(self, *_: object) -> None:
        self._over.set()
        self._thread.join()

    def watch(self, process: subprocess.Popen) -> None:
        """This process works on the song."""
        self._process = process
        if self.unwanted:
            process.kill()

    def update(self, share: float) -> None:
        """The process says how much is done. When it's ready to start, it says 0."""
        now = time.monotonic()
        if share == 0:
            self._began = now
        else:
            self._expected = (now - self._began) / share
        self._share = share

    def progress(self) -> tuple[float, float]:
        """The share that's done, and how many seconds are left, as well as one can tell."""
        passed = time.monotonic() - self._began
        share = min(max(self._share, passed / self._expected), 0.99)
        return share, max(self._expected - passed, 1) + self._afterwards

    def _report(self) -> None:
        while True:
            try:
                self._server.report(self._song, *self.progress())
            except NotWanted:
                self.unwanted = True
                if self._process:
                    self._process.kill()
                return
            except (Unreachable, Problem, requests.RequestException):
                pass  # The work goes on without a connection too.
            if self._over.wait(EVERY):
                return
