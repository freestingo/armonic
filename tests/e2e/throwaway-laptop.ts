import { readFile } from "node:fs/promises";
import { KEY } from "./laptop";
import { COSIGN, DOCKER_CLI, docker, find, startMachine } from "./machine";

const FOLDER = "/home/owner/armonic-worker";

/** Everything that the worker needs while something else stands in for the models. */
const FEW_PACKAGES = `
FROM ${process.env.WORKER_IMAGE ?? "armonic-worker:test"} AS all
USER root
RUN mkdir /few && cp --archive --parents .venv/pyvenv.cfg .venv/bin/python* \
  ${["requests", "urllib3", "idna", "certifi", "charset_normalizer"]
    .map((name) => `.venv/lib/python*/site-packages/${name}`)
    .join(" ")} /few
FROM scratch
COPY --from=all /few /worker`;

/**
 * A twin of the worker's image, from the same Dockerfile. Without the packages for the models, it
 * has a tenth of the size. Copying them to the throwaway laptop would take minutes.
 */
async function buildTwin() {
  // Names of their own, because another test run may be building one at the same moment.
  const twin = `armonic-worker:twin-${process.pid}`;
  const packages = `${twin}-packages`;
  await docker(["build", "--quiet", "--tag", packages, "-"], FEW_PACKAGES);
  const swapped = ["--build-context", `packages=docker-image://${packages}`];
  await docker(["build", "--quiet", "--tag", twin, ...swapped, "worker"]);
  await docker(["image", "rm", packages]);
  return twin;
}

/**
 * Stands in for both models. Everything else in these versions is the real worker. Every step
 * lasts until the test says that it's over, and is written down in a diary with the version.
 */
const PREPARED = `
COPY <<'PYTHON' /worker/armonic_worker/prepared.py
import os
import time
from pathlib import Path

PLACE = Path(os.environ["MODELS_FOLDER"])


def take_a_while(step, progress):
    with (PLACE / "diary").open("a") as diary:
        diary.write(f"Version {os.environ['APP_VERSION']} {step}\\n")
    progress(0)
    done = 0
    while not (PLACE / "over").exists():
        done += (1 - done) / 60
        progress(done)
        time.sleep(0.1)
    (PLACE / "over").unlink()
PYTHON
COPY <<'PYTHON' /worker/armonic_worker/separation.py
import shutil

from .prepared import take_a_while


def load(models):
    pass


def separate(original, folder, separator, progress):
    take_a_while("isolates the piano", progress)
    for name in ("backing.flac", "piano.flac"):
        shutil.copy(original, folder / name)
PYTHON
COPY <<'PYTHON' /worker/armonic_worker/transcription.py
from .prepared import take_a_while


def load():
    pass


def transcribe(piano, midi, network, progress):
    take_a_while("writes down the notes", progress)
    midi.write_bytes(b"MThd")
PYTHON`;

/** The command of a version of the worker that doesn't start. */
export const CRASHES = `CMD ["sh", "-c", "echo Something is wrong; exit 1"]`;

/**
 * A throwaway laptop with its own Docker, for installing the worker with the real files from
 * deploy/laptop/. Only three things differ from a real one: versions come from the stand-in for
 * GitHub, prepared results stand in for the models, and the updater looks every two seconds.
 */
export async function startLaptop(armonic: string) {
  const cosign = find(await readFile("deploy/laptop/update.sh", "utf8"), COSIGN);
  const dockerCli = find(await readFile("deploy/laptop/compose.yaml", "utf8"), DOCKER_CLI);
  const twin = await buildTwin();
  const machine = await startMachine({
    ...{ role: "laptop", image: twin, repository: "armonic-worker" },
    ...{ updater: "updater-worker-armonic", tools: [cosign, dockerCli] },
  }).finally(() => docker(["image", "rm", twin]));
  return {
    ...machine,

    release: (version: string, { command = "", signed = true } = {}) =>
      machine.release(version, { command: `${PREPARED}\n${command}`, signed }),

    /** Like in docs/install-laptop.md. Some editors on Windows end lines with two characters. */
    async install() {
      const address = new URL(armonic);
      address.hostname =
        process.platform === "linux"
          ? await machine.run("ip route show default | cut -d ' ' -f 3")
          : "host.docker.internal";
      await machine.run(`mkdir -p ${FOLDER}`);
      await machine.copy("deploy/laptop", FOLDER);
      await machine.run(`
        cd ${FOLDER}
        cat > compose.override.yaml <<'END'
services:
  updater:${machine.updaterSettings}
END
        printf 'ARMONIC_URL=%s\\r\\nLAPTOP_KEY=%s\\r\\n' '${address.origin}' '${KEY}' > .env
        docker compose up --detach updater`);
    },

    /** The step that the worker is busy with is over now. */
    finishStep: () => machine.run("docker exec worker-armonic touch /models/over"),

    /** Which version of the worker has started which step, one after the other. */
    diary: async () =>
      (await machine.run("docker exec worker-armonic cat /models/diary")).split("\n"),
  };
}

export type Laptop = Awaited<ReturnType<typeof startLaptop>>;
