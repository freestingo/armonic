import { execFile } from "node:child_process";
import { type AddressInfo, createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { test as base } from "./fixtures";
import { KEY } from "./laptop";
import { chooseFolder } from "./songs-page";

/** Where the test's Armonic may keep audio files, like a network drive on a real server. */
export const DRIVE = "/mnt/drive";

const run = promisify(execFile);
export const docker = async (...args: string[]) =>
  (await run("docker", args, { encoding: "utf8", maxBuffer: 1 << 26 })).stdout.trim();

const CORRECTS_TIMESTAMPS = `
  const { globSync, utimesSync } = require("node:fs");
  let time = 0;
  setInterval(() => {
    time += 0.001;
    for (const file of globSync("${DRIVE}/**/*.part/*")) {
      try { utimesSync(file, time, time); } catch {}
    }
  }, 2);`;

/** For `runFirst`: the server's clock runs ahead by as many milliseconds as the file /ahead says. */
export const MOVABLE_CLOCK = `
  import { existsSync, readFileSync } from "node:fs";
  const RealDate = Date;
  const ahead = () => (existsSync("/ahead") ? Number(readFileSync("/ahead", "utf8")) : 0);
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [RealDate.now() + ahead()])); }
    static now() { return RealDate.now() + ahead(); }
  };`;

type Start = Pick<Options, "allowed" | "runFirst"> & {
  /** Whether other machines get an answer too, such as a throwaway laptop. */
  forOthers?: boolean;
};

/** Armonic in a container of its own. It starts with an empty library and an empty drive. */
export async function startArmonic({ allowed, runFirst, forOthers = false }: Start) {
  const port = await freePort();
  const host = forOthers ? "0.0.0.0" : "127.0.0.1";
  // On Linux, a container with a network of its own adds a connection to the machine, and
  // Chrome then drops the downloads and uploads of every test that runs at that moment.
  const network =
    process.platform === "linux"
      ? ["--network", "host", "--env", `PORT=${port}`, "--env", `HOST=${host}`]
      : ["--publish", `127.0.0.1:${port}:3000`];
  const first = runFirst
    ? ["--env", `NODE_OPTIONS=--import=data:text/javascript,${encodeURIComponent(runFirst)}`]
    : [];
  const root = allowed ? ["--env", `AUDIO_ROOT=${DRIVE}`] : [];
  const container = await docker(
    ...["run", "--detach", "--init", ...network, ...first, ...root],
    ...["--env", `LAPTOP_KEY=${KEY}`],
    process.env.ARMONIC_IMAGE ?? "armonic:test",
  );
  const armonic = {
    url: `http://127.0.0.1:${port}`,

    /** Runs commands on Armonic's server as the administrator, and returns what they print. */
    run: (commands: string) => docker("exec", "--user", "root", container, "sh", "-euc", commands),

    /** The songs in a folder on the drive, with their files. Unfinished ones would show up too. */
    async songsIn(folder: string): Promise<string[]> {
      const found = await armonic.run(`cd ${DRIVE}/${folder} && find . -mindepth 1`);
      const inSongs = found.split("\n").filter((path) => /^\.\/[0-9a-f]{12}/.test(path));
      return inSongs.map((path) => path.replace(/^\.\/[0-9a-f]{12}/, "song")).sort();
    },

    /**
     * From here on, the drive keeps changing the time at which every new file was written. Real
     * network drives do that once, when they replace the time with one from their own clock.
     */
    async correctTimestamps() {
      const asRoot = ["exec", "--detach", "--user", "root", container];
      await docker(...asRoot, "node", "-e", CORRECTS_TIMESTAMPS);
      // The test only means something once the drive really does it.
      await armonic.run(`
        cd ${DRIVE} && mkdir try.part && touch try.part/file && first=$(stat -c %y try.part/file)
        while [ "$(stat -c %y try.part/file)" = "$first" ]; do sleep 0.05; done
        rm -r try.part`);
    },

    /** With MOVABLE_CLOCK: from now on, it's this many seconds later than it really is. */
    moveClock: (seconds: number) => armonic.run(`echo ${seconds * 1000} > /ahead`),

    stop: () => docker("stop", "--time", "5", container),

    async start() {
      await docker("start", container);
      await armonic.waitUntilHealthy();
    },

    async restart() {
      await armonic.stop();
      await armonic.start();
    },

    async waitUntilHealthy() {
      for (let attempt = 0; attempt < 300; attempt++) {
        const healthy = await fetch(`${armonic.url}/api/health`).then(
          (response) => response.ok,
          () => false,
        );
        if (healthy) {
          return;
        }
        await sleep(100);
      }
      throw new Error(`Armonic didn't start:\n${await docker("logs", container)}`);
    },

    remove: () => docker("rm", "--force", "--volumes", container),
  };
  try {
    await armonic.run(`install --directory --owner node ${DRIVE}`);
    await armonic.waitUntilHealthy();
  } catch (error) {
    await armonic.remove();
    throw error;
  }
  return armonic;
}

export type Armonic = Awaited<ReturnType<typeof startArmonic>>;
type Options = {
  /** The folder on the drive that's chosen before the test starts, or null to leave that open. */
  folder: string | null;
  /** Whether the installation says where audio files may go. */
  allowed: boolean;
  /** JavaScript that runs before the server, to change what the server believes about the world. */
  runFirst: string | null;
};

/** For tests that change the library, or something on Armonic's server. */
export const test = base.extend<Options & { armonic: Armonic }>({
  folder: ["armonic/stems", { option: true }],
  allowed: [true, { option: true }],
  runFirst: [null, { option: true }],
  armonic: async ({ browser, folder, allowed, runFirst }, use) => {
    const armonic = await startArmonic({ allowed, runFirst });
    try {
      if (folder !== null) {
        const page = await browser.newPage();
        await page.goto(`${armonic.url}/settings`);
        await chooseFolder(page, folder);
        await page.close();
      }
      await use(armonic);
    } finally {
      await armonic.remove();
    }
  },
  baseURL: async ({ armonic }, use) => use(armonic.url),
});

export { expect } from "./fixtures";

export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
