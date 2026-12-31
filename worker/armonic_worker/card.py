"""
The graphics card, if the worker was installed for one. Other programs on the laptop come first:
as soon as one of them needs the card, Armonic leaves it.
"""

import os
import subprocess
import sys
import threading
import time

# deploy/laptop/compose.nvidia.yaml says so.
WANTED = os.environ.get("GRAPHICS_CARD") == "yes"

# In MB. The desktop, and programs that are only waiting for something to do, need less than that.
# Next to them, there's enough room for Armonic.
_LITTLE = 1000
# If others need this much more than when Armonic began to work, another program has started.
_MORE = 300
# Another program needs a moment to take everything that it needs. For this many seconds after
# Armonic has left the card, it doesn't count as free, whatever it looks like.
_HEAD_START = 30
# How the process of a step ends when it leaves the card.
LEFT = 3
# To find a card isn't enough: new versions of PyTorch find old ones, but can't calculate on them.
_CALCULATE = "import torch; torch.zeros(1, device='cuda') + 1"


class Needed(Exception):
    """Another program needs the card."""


class Broken(Exception):
    """The card can't be used, and no other program is the reason."""


class Card:
    """What the worker knows about the card. Without one, nothing stands in its way."""

    def __init__(self) -> None:
        self._free_at = 0.0
        self.is_needed = False

    def look(self) -> bool:
        """Whether another program needs the card. Armonic itself may not be using it."""
        self.is_needed = WANTED and (time.monotonic() < self._free_at or _in_use() > _LITTLE)
        return self.is_needed

    def leave(self) -> None:
        self._free_at = time.monotonic() + _HEAD_START
        self.is_needed = True

    def check(self) -> None:
        """Finds out whether something is wrong with the card, or another program needs it."""
        if not WANTED:
            return
        if self.look():
            raise Needed
        tried = subprocess.run(
            [sys.executable, "-c", _CALCULATE], capture_output=True, text=True, check=False
        )
        if tried.returncode:
            raise Broken(tried.stderr.strip().split("\n")[-1])


def _in_use() -> int:
    """How much of its memory is in use, in MB."""
    question = ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"]
    try:
        answer = subprocess.run(question, capture_output=True, text=True, timeout=60, check=False)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise Broken(str(error)) from error
    if answer.returncode:
        raise Broken((answer.stdout + answer.stderr).strip())
    return int(answer.stdout)


def take() -> str:
    """
    For the process of a step: takes the card, and ends the process as soon as another program
    needs it. Nothing gives all the memory back as fast as that. Returns PyTorch's name for it.
    """
    import torch  # Only this process needs it, and loading it takes seconds.

    if _in_use() > _LITTLE:
        os._exit(LEFT)
    torch.zeros(1, device="cuda")

    def others() -> float:
        free, total = torch.cuda.mem_get_info()
        return (total - free - torch.cuda.memory_reserved()) / 2**20

    # What this process needs besides PyTorch's own memory is part of that, but hardly changes.
    # And another program may have begun to use the card just now.
    limit = min(others(), _LITTLE) + _MORE

    def watch() -> None:
        # Armonic's own share may change between the two questions above. So a single answer can
        # be wrong, but not two in a row.
        answers = 0
        while answers < 2:
            time.sleep(0.05)
            answers = answers + 1 if others() > limit else 0
        os._exit(LEFT)

    threading.Thread(target=watch, daemon=True).start()
    return "cuda"
