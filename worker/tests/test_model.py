"""Getting the model that isolates the piano."""

import hashlib

import pytest

from armonic_worker import model
from armonic_worker.problem import Problem

FILES = {"model.ckpt": b"weights" * 1000, "model.yaml": b"settings"}
CONTENT = {name: hashlib.sha256(content).hexdigest() for name, content in FILES.items()}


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
