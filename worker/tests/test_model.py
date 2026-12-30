"""Getting the model that isolates the piano."""

import hashlib
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from armonic_worker import model
from armonic_worker.problem import Problem

FILES = {"model.ckpt": b"weights" * 100_000, "model.yaml": b"settings"}
CONTENT = {name: hashlib.sha256(content).hexdigest() for name, content in FILES.items()}


@pytest.fixture(autouse=True)
def no_pauses(monkeypatch):
    monkeypatch.setattr(model, "PAUSE", 0)


@pytest.fixture
def website(armonic):
    for name, content in FILES.items():
        armonic.always[f"GET /{name}"] = (200, content)
    return armonic


def test_it_is_downloaded_once(website, tmp_path):
    folder = model.fetch(tmp_path, website.address, CONTENT)
    assert {file.name: file.read_bytes() for file in folder.iterdir()} == FILES
    assert model.fetch(tmp_path, website.address, CONTENT) == folder
    assert website.requests() == ["GET /model.ckpt", "GET /model.yaml"]


def test_a_damaged_copy_is_replaced(website, tmp_path):
    folder = model.fetch(tmp_path, website.address, CONTENT)
    (folder / "model.ckpt").write_bytes(b"half")
    model.fetch(tmp_path, website.address, CONTENT)
    assert (folder / "model.ckpt").read_bytes() == FILES["model.ckpt"]


def test_a_file_with_other_content_is_never_used(website, tmp_path):
    website.always["GET /model.ckpt"] = (200, b"something else")
    with pytest.raises(Problem, match="has changed on its website"):
        model.fetch(tmp_path, website.address, CONTENT)
    assert list((tmp_path / model.NAME).iterdir()) == []


@pytest.mark.parametrize("answer", [(404, b""), ("breaks off", b"half")])
def test_it_says_so_if_the_download_fails(website, tmp_path, answer):
    website.always["GET /model.ckpt"] = answer
    with pytest.raises(Problem, match="couldn't be downloaded"):
        model.fetch(tmp_path, website.address, CONTENT)
    assert not (tmp_path / model.NAME / "model.ckpt").exists()


@pytest.fixture
def shaky():
    """A website whose connection breaks after some bytes, and that can go on in the middle."""

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            content = FILES[self.path.removeprefix("/")]
            start = int((self.headers.get("range") or "bytes=0-")[6:-1]) if website.ranges else 0
            website.asked.append((self.path, start))
            self.send_response(206 if website.ranges else 200)
            self.send_header("content-length", str(len(content) - start))
            self.end_headers()
            self.wfile.write(content[start : start + website.sends])
            self.close_connection = True

        def log_message(self, format, *args):
            pass

    class Website(ThreadingHTTPServer):
        def __init__(self):
            super().__init__(("127.0.0.1", 0), Handler)
            self.address = f"http://127.0.0.1:{self.server_port}"
            self.asked: list[tuple[str, int]] = []
            self.sends = 300_000
            self.ranges = True

    website = Website()
    threading.Thread(target=website.serve_forever, args=(0.01,), daemon=True).start()
    yield website
    website.shutdown()
    website.server_close()


def test_a_download_goes_on_where_the_connection_broke(shaky, tmp_path):
    """The laptop may fall asleep in the middle of it."""
    folder = model.fetch(tmp_path, shaky.address, CONTENT)
    assert {file.name: file.read_bytes() for file in folder.iterdir()} == FILES
    assert shaky.asked == [
        ("/model.ckpt", 0),
        ("/model.ckpt", 4 * 65_536),
        ("/model.ckpt", 8 * 65_536),
        ("/model.yaml", 0),
    ]


def test_a_website_that_always_starts_over_does_not_spoil_the_file(shaky, tmp_path):
    shaky.ranges = False

    def recover():
        while len(shaky.asked) < 2:
            time.sleep(0.01)
        shaky.sends = 1_000_000

    threading.Thread(target=recover, daemon=True).start()
    folder = model.fetch(tmp_path, shaky.address, CONTENT)
    assert (folder / "model.ckpt").read_bytes() == FILES["model.ckpt"]


def test_it_gives_up_after_minutes_in_which_nothing_arrived(shaky, tmp_path, monkeypatch):
    pauses = []
    monkeypatch.setattr(model, "PAUSE", 1)
    monkeypatch.setattr(model.time, "sleep", pauses.append)
    shaky.sends = 0
    with pytest.raises(Problem, match="couldn't be downloaded"):
        model.fetch(tmp_path, shaky.address, CONTENT)
    assert len(shaky.asked) == len(pauses) + 1
    assert 3 * 60 < sum(pauses) < 5 * 60


def test_it_does_not_insist_on_a_file_that_is_gone(website, tmp_path):
    website.always["GET /model.ckpt"] = (404, b"")
    with pytest.raises(Problem, match="couldn't be downloaded"):
        model.fetch(tmp_path, website.address, CONTENT)
    assert website.requests() == ["GET /model.ckpt"]
