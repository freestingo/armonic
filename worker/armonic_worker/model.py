"""The model that isolates the piano. To use another one, change what's written here."""

import hashlib
from pathlib import Path

import requests

from .problem import Problem

NAME = "bs-roformer-sw"
_SOURCE = "https://github.com/nomadkaraoke/python-audio-separator/releases/download/model-configs"
WEIGHTS = "BS-Roformer-SW.ckpt"
CONFIG = "BS-Roformer-SW.yaml"
# Nobody knows who trained it, and it has no licence. So it never goes into the repo or an image,
# and only a file with exactly this content is used.
_CONTENT = {
    WEIGHTS: "24e7d35ee9c64415673d3fd33e06a67cac2c103c5df6267ba1576459c775916e",
    CONFIG: "b558996f1e25eb48798bd6502505a5de94c4f966d6edfb1a0420f06cc40b501a",
}


def fetch(models: Path, source: str = _SOURCE, content: dict[str, str] = _CONTENT) -> Path:
    """The folder with the model. What isn't there yet gets downloaded."""
    folder = models / NAME
    folder.mkdir(parents=True, exist_ok=True)
    for name, expected in content.items():
        file = folder / name
        if file.exists() and _fingerprint(file) == expected:
            continue
        unfinished = file.with_suffix(".part")
        _download(f"{source}/{name}", unfinished)
        if _fingerprint(unfinished) != expected:
            unfinished.unlink()
            raise Problem(
                "The model that isolates the piano has changed on its website, so it isn't used."
            )
        unfinished.rename(file)
    return folder


def _download(address: str, file: Path) -> None:
    print(f"Downloading {address}", flush=True)
    try:
        with requests.get(address, stream=True, timeout=60) as answer, file.open("wb") as output:
            answer.raise_for_status()
            for block in answer.iter_content(1 << 20):
                output.write(block)
    except requests.RequestException as error:
        raise Problem(
            f"The model that isolates the piano couldn't be downloaded. ({error})"
        ) from error


def _fingerprint(file: Path) -> str:
    with file.open("rb") as content:
        return hashlib.file_digest(content, "sha256").hexdigest()
