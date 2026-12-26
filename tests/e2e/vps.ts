import { readFile } from "node:fs/promises";
import { freePort } from "./armonic";
import { APP, COSIGN, DOCKER_CLI, docker, find, startMachine, until } from "./machine";
import { silence } from "./songs-page";

const FOLDER = "/opt/armonic";

/** Starts normally, unless there's a file called "stuck" in the folder of the database. */
export const STARTS_UNLESS_STUCK = `CMD ["sh", "-c", "test ! -e /data/stuck && exec node .output/server/index.mjs"]`;

/**
 * Runs normally, but doesn't react when it's asked to stop. Docker then kills it, and what's in
 * the database is as a crash leaves it.
 */
export const IGNORES_STOP = `CMD ["sh", "-c", "trap '' TERM; node .output/server/index.mjs & wait"]`;

/** Commands for a version that doesn't start properly. All of them ruin the database first. */
export const BROKEN = {
  crashes: `CMD ["sh", "-c", "echo broken > /data/armonic.db; echo Something is wrong; exit 1"]`,
  hangs: `CMD ["sh", "-c", "echo broken > /data/armonic.db; sleep infinity"]`,
  /** Only the database is missing. Everything else works. */
  runs: `CMD ["sh", "-c", "rm -f /data/armonic.db*; echo broken > /data/armonic.db; exec node .output/server/index.mjs"]`,
};

/**
 * A throwaway server with its own Docker, on which Armonic is installed with the real
 * files from deploy/. Only three things differ from a real one: versions come from the
 * stand-in for GitHub, the browser gets in without Tailscale, and everything that waits on a
 * real server waits for less time here.
 */
export async function startVps() {
  const port = await freePort();
  const cosign = find(await readFile("deploy/update.sh", "utf8"), COSIGN);
  const dockerCli = find(await readFile("deploy/compose.yaml", "utf8"), DOCKER_CLI);
  const machine = await startMachine({
    ...{ role: "vps", image: APP, repository: "armonic", updater: "updater-armonic" },
    ...{ tools: [cosign, dockerCli], port: [port, 8080] },
  });
  const vps = {
    ...machine,
    url: `http://127.0.0.1:${port}`,

    /** What Armonic says about itself, if it runs. */
    health: (): Promise<{ version: string; unreachableFolder?: string } | undefined> =>
      fetch(`${vps.url}/api/health`).then(
        (response) => response.json(),
        () => undefined,
      ),

    /** Waits until Armonic runs in this version. */
    async waitForVersion(version: string) {
      await until(`version ${version} runs`, async () => (await vps.health())?.version === version);
    },

    /** Waits until Armonic runs and can reach the folder with the audio files, or until it can't. */
    async waitForFolder(reachable: boolean) {
      await until(`the folder is ${reachable ? "within" : "out of"} reach`, async () => {
        const health = await vps.health();
        return health !== undefined && !health.unreachableFolder === reachable;
      });
    },

    /** The key that the updater has made for the laptop. */
    laptopKey: () => vps.run(`sed -n 's/^LAPTOP_KEY=//p' ${FOLDER}/.env`),

    /** Adds a song, like the page does. */
    async addSong(title: string) {
      const address = `${vps.url}/api/songs?${new URLSearchParams({ name: title, kind: "solo" })}`;
      const body = new Uint8Array(silence("", 1).buffer);
      const answer = await fetch(address, { method: "POST", headers: { origin: vps.url }, body });
      if (answer.status !== 201) {
        throw new Error(`The song wasn't added: ${await answer.text()}`);
      }
    },

    /** Connects a network drive. It has to be connected again after every start of the server. */
    connectDrive: () =>
      vps.run(`
        install -d /srv/drive /mnt/drive
        install -d -o 1000 -g 1000 /srv/drive/armonic
        mount --bind /srv/drive /mnt/drive`),

    /** Switches the server off without warning, and on again. */
    async cutPower() {
      await vps.switchOff();
      await vps.switchOn();
    },
  };

  try {
    // The folder belongs to a normal user, like in docs/install.md.
    await vps.run(`
      mkdir ${FOLDER}
      adduser -D -u 1000 owner
      chown owner ${FOLDER}`);
    await vps.copy("deploy", FOLDER);
    await vps.run(`cat > ${FOLDER}/compose.override.yaml <<'END'
services:
  tailscale:
    image: ${dockerCli}
    entrypoint: ["sleep", "infinity"]
    healthcheck: { disable: true }
    ports: ["8080:3000"]
  app:
    stop_grace_period: 2s
  updater:${vps.updaterSettings}
END`);
  } catch (error) {
    await vps.remove();
    throw error;
  }
  return vps;
}

export type Vps = Awaited<ReturnType<typeof startVps>>;

/** When two images were built, one after the other, that differ in nothing but their version. */
export async function buildDates(folder = ".") {
  const images: string[] = [];
  for (const name of ["first", "second"]) {
    // A new version every time, so that no earlier test run has built it already.
    const version = `APP_VERSION=${name}-${Date.now()}`;
    images.push(await docker(["build", "--quiet", "--build-arg", version, folder]));
  }
  const dates = await docker(["image", "inspect", "--format", "{{.Created}}", ...images]);
  await docker(["image", "rm", "--force", ...images]);
  const [first = Number.NaN, second = Number.NaN] = dates.split("\n").map(Date.parse);
  return { first, second };
}
