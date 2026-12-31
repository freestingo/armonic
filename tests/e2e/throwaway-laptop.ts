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
 * lasts until the test says that it's over, and is written down in a diary with the version. If
 * the test wants it to be greedy, it tries to use eight processor cores.
 */
const PREPARED = `
COPY <<'PYTHON' /worker/armonic_worker/prepared.py
import os
import subprocess
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

PLACE = Path(os.environ["MODELS_FOLDER"])


def take_a_while(step, progress):
    with (PLACE / "diary").open("a") as diary:
        now = datetime.now(UTC).isoformat(timespec="microseconds")
        diary.write(f"{now} Version {os.environ['APP_VERSION']} {step}\\n")
    hard_work = [sys.executable, "-c", "while True: pass"]
    helpers = [subprocess.Popen(hard_work) for _ in range(8 if (PLACE / "greedy").exists() else 0)]
    progress(0)
    done = 0
    while not (PLACE / "over").exists():
        done += (1 - done) / 60
        progress(done)
        time.sleep(0.1)
    (PLACE / "over").unlink()
    for helper in helpers:
        helper.kill()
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


def transcribe(piano, folder, results, network, progress):
    take_a_while("writes down the notes", progress)
    for name in results:
        (folder / name).write_bytes(b"Prepared")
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
    // biome-ignore lint/nursery/noMisusedPromises: `finally` waits for it
  }).finally(() => docker(["image", "rm", twin]));
  const laptop = {
    ...machine,

    release: (version: string, { command = "", signed = true } = {}) =>
      machine.release(version, { command: `${PREPARED}\n${command}`, signed }),

    /** Like in docs/install-laptop.md. Some editors on Windows end lines with two characters. */
    async install(name: string) {
      const address = new URL(armonic);
      address.hostname =
        process.platform === "linux"
          ? await machine.run("ip route | sed -n 's/^default via \\([^ ]*\\).*/\\1/p'")
          : "host.docker.internal";
      const settings = [
        `ARMONIC_URL=${address.origin}`,
        `LAPTOP_KEY=${KEY}`,
        `LAPTOP_NAME=${name}`,
      ];
      await machine.run(`mkdir -p ${FOLDER}`);
      await machine.copy("deploy/laptop", FOLDER);
      await machine.run(`
        cd ${FOLDER}
        cat > compose.override.yaml <<'END'
services:
  updater:${machine.updaterSettings}
END
        printf '%s\\r\\n' ${settings.map((line) => `'${line}'`).join(" ")} > .env
        docker compose up --detach updater`);
    },

    /** Removes the worker if it's installed. Like in docs/install-laptop.md too. */
    uninstall: () =>
      machine.run(`
        if [ -d ${FOLDER} ]; then
          cd ${FOLDER} && docker compose down --volumes && rm -r ${FOLDER}
        fi`),

    /** The step that the worker is busy with is over now. */
    finishStep: () => machine.run("docker exec worker-armonic touch /models/over"),

    /** Removes the worker. It can't start again until the settings are back. */
    loseWorker: () =>
      machine.run(`cd ${FOLDER} && mv .env away && docker rm --force worker-armonic`),
    bringSettingsBack: () => machine.run(`cd ${FOLDER} && mv away .env`),

    /** From the next step on, the worker tries to use eight processor cores, or it doesn't. */
    setGreedy: (greedy: boolean) =>
      machine.run(`docker exec worker-armonic ${greedy ? "touch" : "rm"} /models/greedy`),

    /**
     * How many cores the worker uses, for every second and on average. This looks at it from
     * outside, because inside, the limit would slow down the measuring too.
     */
    async coresUsed(seconds: number) {
      const counted = await machine.run(`
        id=$(docker inspect --format '{{.Id}}' worker-armonic)
        find_file() { find /sys/fs/cgroup -path "*$id*" -name "$1" | head -n 1; }
        # Claude's cloud machines have the first version of Linux's cgroups, which counts in
        # nanoseconds. GitHub's machines and Docker Desktop have the second one.
        first=$(find_file cpuacct.usage) second=$(find_file cpu.stat)
        work() {
          if [ -n "$first" ]; then echo $(($(cat "$first") / 1000)); else sed -n 's/^usage_usec //p' "$second"; fi
        }
        for moment in $(seq 0 ${seconds}); do
          echo "$(cut -d ' ' -f 1 /proc/uptime) $(work)"
          sleep 1
        done`);
      const moments = counted.split("\n").map((line) => {
        const [time = Number.NaN, work = Number.NaN] = line.split(" ").map(Number);
        return { time, work: work / 1e6 };
      });
      const between = (from = moments[0], to = moments.at(-1)) =>
        from && to ? (to.work - from.work) / (to.time - from.time) : Number.NaN;
      const each = moments.slice(1).map((to, i) => between(moments[i], to));
      return { each, average: between() };
    },

    /** What the updater and the worker have said, to find out why a test has failed. */
    logs: () =>
      machine.run(`
        for part in updater-worker-armonic worker-armonic; do
          echo "--- $part"
          docker logs --tail 40 $part 2>&1 || true
        done`),

    /** Which version of the worker has started which step, and when. */
    diary: () => machine.run("docker exec worker-armonic cat /models/diary"),

    /**
     * What the updater and the worker have written down since the laptop was installed, in the
     * right order, such as "08:50:12 Version 2 runs".
     */
    async history() {
      // Two things often happen within the same second. The updater only writes down whole seconds,
      // but Docker knows more exactly when it said something.
      const said = await machine.run("docker logs --timestamps updater-worker-armonic 2>&1");
      const updater = said.split("\n").sort().map(inWords);
      // It repeats some things every time it looks for a version.
      const news = updater.filter((a, i) => updater.findIndex((b) => b.text === a.text) === i);
      return [...news, ...(await laptop.diary()).split("\n").map(inWords)]
        .sort((a, b) => a.moment.localeCompare(b.moment))
        .map(({ moment, text }) => `${moment.slice(11, 19)} ${text}`);
    },
  };
  return laptop;
}

/** Splits a line into the moment, down to the microsecond, and the words without another time. */
function inWords(line: string) {
  const [, moment = "", text = ""] = line.match(/^(\S{26})\S* (.*)$/) ?? [];
  return { moment, text: text.replace(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d /, "") };
}

export type Laptop = Awaited<ReturnType<typeof startLaptop>>;
