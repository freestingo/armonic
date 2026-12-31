"""The laptop's side of the conversation with Armonic. The other is src/server/laptop-api.ts."""

import time
from collections.abc import Callable
from pathlib import Path
from typing import BinaryIO, TypedDict, Unpack
from urllib.parse import quote

import requests

from .problem import Problem

# Armonic only gives work to a laptop that speaks the same language.
PROTOCOL = 2


class NotWanted(Exception):
    """The song was deleted, or this step of it is already done."""


class Unreachable(Exception):
    """Armonic doesn't answer, or can't help at the moment."""


class _What(TypedDict, total=False):
    """What belongs to a request."""

    json: dict
    data: BinaryIO
    stream: bool


class Server:
    def __init__(
        self, address: str, key: str, name: str = "", has_card: bool = False, pause: float = 1
    ) -> None:
        self._address = f"{address.rstrip('/')}/api/laptop"
        # A header only has room for plain letters, so the others in the name become numbers.
        self._headers = {"Authorization": f"Bearer {key}", "laptop-name": quote(name)}
        if has_card:
            self._headers["laptop-card"] = "yes"
        self._pause = pause

    def next_step(self, is_busy: bool = False) -> dict | None:
        """
        What to do next: which step, of which song, with which recording, and what to hand in. A
        laptop that's busy gets nothing, but Armonic then knows that another one has to do it.
        """

        def attempt() -> dict | None:
            question = {"protocol": PROTOCOL, "busy": is_busy}
            try:
                answer = self._send("POST", "work", json=question)
            except Problem as problem:
                raise Unreachable(f"Is this the right address? {problem}") from problem
            return answer.json() if answer.status_code == 200 else None

        return self._patiently(attempt)

    def download(self, song: str, name: str, folder: Path) -> Path:
        file = folder / name

        def attempt() -> None:
            address = f"songs/{song}/{name}"
            with self._send("GET", address, stream=True) as answer, file.open("wb") as output:
                for block in answer.iter_content(1 << 20):
                    output.write(block)

        self._patiently(attempt)
        return file

    def upload(self, song: str, file: Path) -> None:
        def attempt() -> None:
            with file.open("rb") as content:
                self._send("PUT", f"songs/{song}/{file.name}", data=content)

        self._patiently(attempt)

    def report(self, song: str, share: float, seconds_left: float) -> None:
        """Says how far the work is. It only tries once, because the next report follows soon."""
        progress = {"share": share, "secondsLeft": seconds_left}
        self._send("POST", f"songs/{song}/progress", json=progress, timeout=10)

    def finish(self, song: str, stage: str) -> None:
        self._patiently(lambda: self._send("POST", f"songs/{song}/finish", json={"stage": stage}))

    def fail(self, song: str, reason: str) -> None:
        self._patiently(lambda: self._send("POST", f"songs/{song}/fail", json={"reason": reason}))

    def _patiently[T](self, attempt: Callable[[], T]) -> T:
        """
        Tries again until it works. Armonic may be restarting, the network drive may be away, or
        this laptop has just woken up and has no connection yet.
        """
        pause = self._pause
        while True:
            try:
                result = attempt()
            except (Unreachable, requests.RequestException) as error:
                if pause == self._pause:
                    print(
                        f"Armonic can't help at the moment, so I keep trying. {error}", flush=True
                    )
                time.sleep(pause)
                pause = min(pause * 2, 30 * self._pause)
            else:
                if pause > self._pause:
                    print("Armonic is back.", flush=True)
                return result

    def _send(
        self, method: str, path: str, timeout: float = 60, **what: Unpack[_What]
    ) -> requests.Response:
        address = f"{self._address}/{path}"
        answer = requests.request(method, address, headers=self._headers, timeout=timeout, **what)
        if answer.ok:
            return answer
        problem = _problem(answer)
        if answer.status_code in (409, 410):
            raise NotWanted(problem)
        # A wrong key can be temporary too: maybe Armonic doesn't know the new one yet.
        if answer.status_code == 401 or answer.status_code >= 500:
            raise Unreachable(problem)
        raise Problem(f"The laptop couldn't go on, because Armonic said: {problem}")


def _problem(answer: requests.Response) -> str:
    try:
        return answer.json()["problem"]
    except (requests.JSONDecodeError, KeyError, TypeError):
        return f"Number {answer.status_code}."
