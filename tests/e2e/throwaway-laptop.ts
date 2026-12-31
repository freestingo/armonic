import { readFile } from "node:fs/promises";
import { type Armonic, MOVABLE_CLOCK, startArmonic } from "./armonic";
import { test as base } from "./fixtures";
import { KEY } from "./laptop";
import { COSIGN, DOCKER_CLI, docker, find, startMachine, until } from "./machine";
import { chooseFolder } from "./songs-page";

const FOLDER = "/home/owner/armonic-worker";
/** The line for the graphics card in docs/install-laptop.md, and the file with the test's changes. */
const FOR_CARD = "COMPOSE_FILE=compose.yaml:compose.nvidia.yaml:compose.override.yaml";
/** On Linux, containers don't know the names of Tailscale, unless they use the laptop's network. */
const ON_TAILNET = "armonic.tailnet";

/** The image with Python that the worker's own image begins with. */
const PYTHON = /python:\S+@sha256:[0-9a-f]{64}/;
/** Everything that the worker needs while something else stands in for the models. */
const fewPackages = (python: string) => `
FROM ${process.env.WORKER_IMAGE ?? "armonic-worker:test"} AS all
USER root
RUN mkdir /few && cp --archive --parents .venv/pyvenv.cfg .venv/bin/python* \
  ${["requests", "urllib3", "idna", "certifi", "charset_normalizer"]
    .map((name) => `.venv/lib/python*/site-packages/${name}`)
    .join(" ")} /few
FROM ${python}
WORKDIR /worker
COPY --from=all /few .`;

/**
 * A twin of the worker's image, from the same Dockerfile. Without the packages for the models, it
 * has a tenth of the size. Copying them to the throwaway laptop would take minutes.
 */
async function buildTwin() {
  // Names of their own, because another test run may be building one at the same moment.
  const twin = `armonic-worker:twin-${process.pid}`;
  const packages = `${twin}-packages`;
  const python = find(await readFile("worker/Dockerfile", "utf8"), PYTHON);
  await docker(["build", "--quiet", "--tag", packages, "-"], fewPackages(python));
  const swapped = ["--build-context", `packages=docker-image://${packages}`];
  await docker(["build", "--quiet", "--tag", twin, ...swapped, "worker"]);
  await docker(["image", "rm", packages]);
  return twin;
}

/**
 * Stands in for both models. Everything else in these versions is the real worker. Every step
 * lasts until the test says that it's over, and is written down in a diary with the version. If
 * the test wants it to be greedy, it tries to use eight processor cores. For PyTorch, the only
 * thing that's left is what it knows about the graphics card, and the test decides that.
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


def take_a_while(step, device, progress):
    with (PLACE / "diary").open("a") as diary:
        now = datetime.now(UTC).isoformat(timespec="microseconds")
        where = " on the graphics card" if device == "cuda" else ""
        diary.write(f"{now} Version {os.environ['APP_VERSION']} {step}{where}\\n")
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


def load(models, device):
    return device


def separate(original, folder, separator, progress):
    take_a_while("isolates the piano", separator, progress)
    for name in ("backing.flac", "piano.flac"):
        shutil.copy(original, folder / name)
PYTHON
COPY <<'PYTHON' /worker/armonic_worker/transcription.py
from .prepared import take_a_while


def load(device):
    return device


def transcribe(piano, folder, results, network, progress):
    take_a_while("writes down the notes", network, progress)
    for name in results:
        (folder / name).write_bytes(b"Prepared")
PYTHON
COPY <<'PYTHON' /worker/torch.py
from pathlib import Path


class cuda:
    def mem_get_info():
        in_use = int(Path("/card/in-use").read_text()) * 2**20
        return 4 * 2**30 - in_use, 4 * 2**30

    def memory_reserved():
        return 0


def zeros(size, device):
    return 0
PYTHON`;

/**
 * Stands in for a graphics card from NVIDIA, its driver and the NVIDIA Container Toolkit. Docker
 * looks for this program of the toolkit when it starts, and for this file whenever a container
 * needs the card. How many MB of its memory other programs use is in the file /card/in-use.
 */
const CARD = `
mkdir -p /etc/cdi /card
echo 100 > /card/in-use
printf '#!/bin/sh\\ncat /card/in-use\\n' > /card/nvidia-smi
ln -s /bin/true /usr/local/bin/nvidia-cdi-hook
chmod +x /card/nvidia-smi
cat > /etc/cdi/nvidia.yaml <<'END'
cdiVersion: 0.6.0
kind: nvidia.com/gpu
devices:
  - name: "0"
    containerEdits:
      mounts:
        - { hostPath: /card, containerPath: /card, options: [ro, bind] }
        - { hostPath: /card/nvidia-smi, containerPath: /usr/bin/nvidia-smi, options: [ro, bind] }
END`;

/** The command of a version of the worker that doesn't start. */
export const CRASHES = `CMD ["sh", "-c", "echo Something is wrong; exit 1"]`;

/**
 * A throwaway laptop with its own Docker, for installing the worker with the real files from
 * deploy/laptop/. Only three things differ from a real one: versions come from the stand-in for
 * GitHub, prepared results stand in for the models, and the updater looks every two seconds. If
 * it has a graphics card, that's a stand-in too.
 */
async function startLaptop(armonic: string, { hasCard = false } = {}) {
  const cosign = find(await readFile("deploy/laptop/update.sh", "utf8"), COSIGN);
  const dockerCli = find(await readFile("deploy/laptop/compose.yaml", "utf8"), DOCKER_CLI);
  const twin = await buildTwin();
  const machine = await startMachine({
    ...{ role: "laptop", image: twin, repository: "armonic-worker", nameForHost: ON_TAILNET },
    ...{ updater: "updater-worker-armonic", tools: [cosign, dockerCli] },
    // biome-ignore lint/nursery/noMisusedPromises: `finally` waits for it
  }).finally(() => docker(["image", "rm", twin]));
  if (hasCard) {
    await machine.run(CARD);
    await machine.switchOff();
    await machine.switchOn();
  }
  const laptop = {
    ...machine,

    release: (version: string, { command = "", signed = true } = {}) =>
      machine.release(version, { command: `${PREPARED}\n${command}`, signed }),

    /** Like in docs/install-laptop.md. Some editors on Windows end lines with two characters. */
    async install(name: string, { withCard = hasCard } = {}) {
      const address = new URL(armonic);
      address.hostname = hasCard
        ? ON_TAILNET
        : await machine.run(`getent hosts ${ON_TAILNET} | cut -d ' ' -f 1`);
      const settings = [
        `ARMONIC_URL=${address.origin}`,
        `LAPTOP_KEY=${KEY}`,
        `LAPTOP_NAME=${name}`,
        ...(withCard ? [FOR_CARD] : []),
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

    /** The worker is already installed, and may use the graphics card from now on. */
    addCard: () =>
      machine.run(`cd ${FOLDER} && echo '${FOR_CARD}' >> .env && docker compose up --detach`),

    /** Removes the worker if it's installed. Like in docs/install-laptop.md too. */
    uninstall: () =>
      machine.run(`
        if [ -d ${FOLDER} ]; then
          cd ${FOLDER} && docker compose down --volumes && rm -r ${FOLDER}
          docker image rm --force $(docker image ls --quiet ghcr.io/freestingo/armonic-worker)
        fi`),

    /** Without its driver, the card can't be used, and Docker can't even start the worker. */
    loseDriver: () => machine.run("mv /etc/cdi/nvidia.yaml /etc/cdi/lost"),
    bringDriverBack: () => machine.run("mv /etc/cdi/lost /etc/cdi/nvidia.yaml"),

    /**
     * Another program begins to use the graphics card while the worker is busy with a step. Returns
     * after how many milliseconds that step is off the card, together with its whole process.
     */
    async useCard(megabytes: number) {
      const hundredths = await machine.run(`
        now() { cut -d ' ' -f 1 /proc/uptime | tr -d .; }
        step=$(pgrep -f armonic_worker.steps)
        echo ${megabytes} > /card/in-use
        began=$(now)
        while [ -d "/proc/$step" ]; do sleep 0.01; done
        echo $(($(now) - began))`);
      return Number(hundredths) * 10;
    },
    freeCard: () => machine.run("echo 100 > /card/in-use"),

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

    /** What the worker has said so far. */
    workerLog: () => machine.run("docker logs worker-armonic 2>&1"),
    /** Waits until the worker has asked for work. From then on, Armonic knows the laptop. */
    waitForWorker: () =>
      until("the worker has found Armonic", () =>
        laptop.workerLog().then(
          (log) => log.includes("Found it."),
          () => false,
        ),
      ),

    /** Which version of the worker has started which step, and when. */
    diary: () => machine.run("docker exec worker-armonic cat /models/diary"),
    /** Waits until that's in the diary. The app already shows a step while it's being prepared. */
    waitForStep: (step: string) =>
      until(`the diary says "${step}"`, () =>
        laptop.diary().then(
          (diary) => diary.includes(step),
          () => false,
        ),
      ),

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

type Laptop = Awaited<ReturnType<typeof startLaptop>>;
type ForAll = {
  /** Whether the laptop has a graphics card. */
  hasCard: boolean;
  armonic: Armonic;
  laptop: Laptop;
};

/** For tests that install the worker. All tests of a file share the laptop, and its Armonic. */
export const test = base.extend<{ laptopLogs: undefined }, ForAll>({
  hasCard: [false, { scope: "worker", option: true }],
  armonic: [
    async ({ browser }, use) => {
      const armonic = await startArmonic({
        ...{ allowed: true, runFirst: MOVABLE_CLOCK, forOthers: true },
      });
      try {
        const page = await browser.newPage();
        await page.goto(`${armonic.url}/settings`);
        await chooseFolder(page, "armonic/stems");
        await page.close();
        await use(armonic);
      } finally {
        await armonic.remove();
      }
    },
    { scope: "worker" },
  ],
  laptop: [
    async ({ armonic, hasCard }, use) => {
      const laptop = await startLaptop(armonic.url, { hasCard });
      try {
        await laptop.release("1");
        await use(laptop);
      } finally {
        await laptop.remove();
      }
    },
    // It has to be ready before the film begins, not only when a test asks for it.
    { scope: "worker", auto: true, timeout: 180_000 },
  ],
  baseURL: async ({ armonic }, use) => use(armonic.url),
  laptopLogs: [
    async ({ laptop }, use, testInfo) => {
      await use(undefined);
      if (testInfo.status !== testInfo.expectedStatus) {
        console.log(await laptop.logs());
      }
    },
    { auto: true },
  ],
});
