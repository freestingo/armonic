import json
import threading
from collections import defaultdict, deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from armonic_worker.server import Server


class FakeArmonic:
    """
    Stands in for the server. It says yes to everything, unless the test has prepared other
    answers. Those are used up one after the other, and the last one stays if it's `always`.
    """

    def __init__(self):
        self.asked: list[tuple[str, bytes]] = []
        self.answers: dict[str, deque] = defaultdict(deque)
        self.always: dict[str, tuple] = {}
        self.keys: set[str | None] = set()
        self.names: set[str | None] = set()
        self.cards: set[str | None] = set()
        armonic = self

        class Handler(BaseHTTPRequestHandler):
            def handle_any(self):
                size = int(self.headers.get("content-length") or 0)
                request = f"{self.command} {self.path.removeprefix('/api/laptop/')}"
                armonic.asked.append((request, self.rfile.read(size)))
                armonic.keys.add(self.headers.get("authorization"))
                armonic.names.add(self.headers.get("laptop-name"))
                armonic.cards.add(self.headers.get("laptop-card"))
                prepared = armonic.answers[request]
                status, body = (
                    prepared.popleft() if prepared else armonic.always.get(request, (204, b""))
                )
                if status == "breaks off":
                    self.send_response(200)
                    self.send_header("content-length", str(len(body) + 1000))
                    self.end_headers()
                    self.wfile.write(body)
                    self.close_connection = True
                    return
                content = body if isinstance(body, bytes) else json.dumps(body).encode()
                self.send_response(status)
                self.send_header("content-length", str(len(content)))
                self.end_headers()
                self.wfile.write(content)

            do_GET = do_POST = do_PUT = handle_any

            def log_message(self, format, *args):
                pass

        self._server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.address = f"http://127.0.0.1:{self._server.server_port}"
        threading.Thread(target=self._server.serve_forever, args=(0.01,), daemon=True).start()

    def requests(self, *without: str) -> list[str]:
        """What it was asked, in the right order. Reports come at any time, so they're left out."""
        return [asked for asked, _ in self.asked if not asked.endswith(("/progress", *without))]

    def told(self, request: str) -> list[dict]:
        return [json.loads(body) for asked, body in self.asked if asked == request]

    def stop(self):
        self._server.shutdown()
        self._server.server_close()


@pytest.fixture
def armonic():
    fake = FakeArmonic()
    yield fake
    fake.stop()


@pytest.fixture
def server(armonic):
    return Server(armonic.address, "secret", pause=0.01)
