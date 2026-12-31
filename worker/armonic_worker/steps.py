"""
Does a single step in a process of its own:

    python -m armonic_worker.steps separate original.mp3 folder backing.flac piano.flac

The last names are the results that Armonic wants to have in the folder.

When it's over, all its memory is free again. If something goes badly wrong, such as too little
memory, only this process ends, and the worker can still tell Armonic about it.
"""

import json
import os
import signal
import subprocess
import sys
import traceback
import warnings
from pathlib import Path

from . import card
from .problem import Problem
from .reports import Reports
from .server import NotWanted

OUT_OF_MEMORY = "The laptop ran out of memory. It may help to close other programs."
CARD_OUT_OF_MEMORY = "The laptop's graphics card doesn't have enough memory for this song."
UNEXPECTED = "Something unexpected went wrong on the laptop."


def reason(error: Exception) -> str:
    """Why a step failed. Nobody has foreseen this one, so its details may help to find out more."""
    if isinstance(error, MemoryError) or "can't allocate memory" in str(error):
        return OUT_OF_MEMORY
    if "CUDA out of memory" in str(error):
        return CARD_OUT_OF_MEMORY
    return f"{UNEXPECTED} ({type(error).__name__}: {error})"


def command(step: dict, recording: Path, folder: Path) -> list[str]:
    what = [step["stage"], str(recording), str(folder), *step["results"]]
    return [sys.executable, "-m", __name__, *what]


def run(command: list[str], reports: Reports) -> None:
    """Starts the process, and passes on what it says until it's over."""
    problem = None
    with subprocess.Popen(command, stdout=subprocess.PIPE, text=True) as process:
        reports.watch(process)
        for line in process.stdout or []:
            message = json.loads(line)
            problem = message.get("problem")
            if "share" in message:
                reports.update(message["share"])
    if reports.unwanted:
        raise NotWanted
    if process.returncode == card.LEFT:
        raise card.Needed
    if problem:
        raise Problem(problem)
    # This is how the system ends a process if there's no memory left.
    if process.returncode == -signal.SIGKILL:
        raise Problem(OUT_OF_MEMORY)
    if process.returncode:
        raise Problem(UNEXPECTED)


def main() -> None:
    stage, recording, folder = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
    results = sys.argv[4:]
    # Libraries print things too. Those go to the log, so that only messages remain here.
    messages = os.fdopen(os.dup(1), "w")
    os.dup2(2, 1)

    def say(**message: object) -> None:
        print(json.dumps(message), file=messages, flush=True)

    def progress(share: float) -> None:
        say(share=share)

    warnings.simplefilter("ignore")
    try:
        device = card.take() if card.WANTED else "cpu"
        # Loading these takes seconds and a lot of memory, so only this process does it.
        if stage == "separate":
            from . import separation

            models = Path(os.environ.get("MODELS_FOLDER", "/models"))
            separator = separation.load(models, device)
            separation.separate(recording, folder, separator, progress)
        else:
            from . import transcription

            network = transcription.load(device)
            transcription.transcribe(recording, folder, results, network, progress)
    except Problem as problem:
        say(problem=str(problem))
    except Exception as error:
        traceback.print_exc()
        say(problem=reason(error))


if __name__ == "__main__":
    main()
