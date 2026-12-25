import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { type AddressInfo, createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

const FOLDER = "/opt/armonic";
/** Stands in for GitHub: a registry with versions, and the key that GitHub would sign them with. */
const GITHUB = "10.99.0.1";
const VERSIONS = `${GITHUB}:5000/armonic`;
const IMAGE = process.env.ARMONIC_IMAGE ?? "armonic:test";

/** Starts normally, unless there's a file called "stuck" in the folder of the database. */
export const STARTS_UNLESS_STUCK = `CMD ["sh", "-c", "test ! -e /data/stuck && exec node .output/server/index.mjs"]`;

/** Commands for a version that doesn't start properly. Both of them ruin the database first. */
export const BROKEN = {
  crashes: `CMD ["sh", "-c", "echo broken > /data/armonic.db; echo Something is wrong; exit 1"]`,
  hangs: `CMD ["sh", "-c", "echo broken > /data/armonic.db; sleep infinity"]`,
};

/**
 * A throwaway server with its own Docker, on which Armonic is installed with the real
 * files from deploy/. Only three things differ from a real one: versions come from the
 * stand-in for GitHub, the browser gets in without Tailscale, and it looks for new
 * versions every two seconds instead of every two minutes.
 */
export async function startVps() {
  const name = `armonic-test-vps-${process.pid}`;
  const port = await freePort();
  const script = await readFile("deploy/update.sh", "utf8");
  const compose = await readFile("deploy/compose.yaml", "utf8");
  const cosign = find(script, /ghcr\.io\/sigstore\/cosign\/cosign:\S+@sha256:[0-9a-f]{64}/);
  const dockerCli = find(compose, /docker:\S+-cli@sha256:[0-9a-f]{64}/);

  await docker([
    ...["run", "--detach", "--privileged", "--name", name, "--hostname", "vps"],
    ...["--publish", `127.0.0.1:${port}:8080`],
    ...["--volume", "/var/run/docker.sock:/laptop.sock"],
    ...["docker:29.10.1-dind", "dockerd", "--host=unix:///var/run/docker.sock"],
    ...[`--bip=${GITHUB}/24`, `--insecure-registry=${GITHUB}:5000`],
  ]);
  const vps = {
    url: `http://127.0.0.1:${port}`,

    /** Runs commands on the server, and returns what they print. */
    run: (commands: string) => docker(["exec", "--interactive", name, "sh", "-eu"], commands),

    /** Publishes a version, like GitHub does after a merge. */
    async release(version: string, { command = "", signed = true } = {}) {
      await vps.run(`
        docker build --quiet --tag ${VERSIONS}:${version} - >/dev/null <<'END'
FROM ${IMAGE}
ENV APP_VERSION=${version}
# A layer of its own gives the version a date of its own, as every build on GitHub does.
RUN date > /tmp/built
LABEL org.opencontainers.image.revision=${version}
${command}
END
        docker push --quiet ${VERSIONS}:${version}
        ${signed ? `github sign --yes --key cosign.key --tlog-upload=false --use-signing-config=false $(digest ${VERSIONS}:${version})` : ""}
        # From here on it only exists at "GitHub", so the updater has to download it.
        docker image rm ${VERSIONS}:${version} >/dev/null`);
      await vps.makeLatest(version);
    },

    /** Makes a published version the one that servers find. */
    async makeLatest(version: string) {
      await vps.run(`
        docker run --rm --interactive ${IMAGE} node --input-type=module - <<'END'
          const versions = "http://${GITHUB}:5000/v2/armonic/manifests";
          const accept = "application/vnd.oci.image.index.v1+json,application/vnd.oci.image.manifest.v1+json";
          const version = await fetch(versions + "/${version}", { headers: { accept } });
          const headers = { "content-type": version.headers.get("content-type") };
          const answer = await fetch(versions + "/latest", { method: "PUT", headers, body: await version.text() });
          if (answer.status !== 201) throw new Error("The registry answered " + answer.status);
END`);
    },

    /** The versions of Armonic that take up space on the server. */
    async versions() {
      const found = await vps.run(`
        for version in 1 2 3 4 5 6; do
          docker image ls --all --quiet --filter label=org.opencontainers.image.revision=$version |
            sed "s/.*/$version/" | sort -u
        done`);
      return found.split("\n");
    },

    /** Waits until the updater has said something. */
    async waitForMessage(message: string) {
      await until(`the updater says "${message}"`, async () =>
        (await vps.run("docker logs updater-armonic 2>&1")).includes(message),
      );
    },

    /** Waits until Armonic runs in this version. */
    async waitForVersion(version: string) {
      await until(`version ${version} runs`, async () => {
        const health = await fetch(`${vps.url}/api/health`).then(
          (response) => response.json(),
          () => undefined,
        );
        return health?.version === version;
      });
    },

    /** Adds a song to a database like the one Armonic will have, and leaves it as a crash would. */
    async addSong(title: string) {
      const killed = 137;
      await vps.run(`docker exec -i app-armonic node - <<'END' || [ $? = ${killed} ]
        const { DatabaseSync } = require("node:sqlite");
        const database = new DatabaseSync("/data/armonic.db");
        database.exec("PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS songs (title TEXT)");
        database.prepare("INSERT INTO songs VALUES (?)").run(${JSON.stringify(title)});
        process.kill(process.pid, "SIGKILL");
END`);
    },

    songs: async (): Promise<string[]> =>
      JSON.parse(
        await vps.run(`docker exec -i app-armonic node - <<'END'
        const { DatabaseSync } = require("node:sqlite");
        const songs = new DatabaseSync("/data/armonic.db").prepare("SELECT title FROM songs").all();
        console.log(JSON.stringify(songs.map((song) => song.title)));
END`),
      ),

    /** Nothing can be downloaded until GitHub is connected again. */
    disconnectGitHub: () => vps.run("docker update --restart no registry && docker stop registry"),
    reconnectGitHub: () => vps.run("docker start registry"),

    /** Switches the server off without warning, and on again. */
    async cutPower() {
      await docker(["restart", "--time", "0", name]);
      await vps.waitForDocker();
    },

    async waitForDocker() {
      await until("Docker runs on the test VPS", () =>
        vps.run("docker info").then(
          () => true,
          () => false,
        ),
      );
    },

    remove: () => docker(["rm", "--force", "--volumes", name]),
  };

  try {
    await vps.waitForDocker();
    await Promise.all([
      vps.run(`docker -H unix:///laptop.sock save ${IMAGE} | docker load`),
      ...[cosign, dockerCli, "registry:3.1.3"].map((tool) => vps.run(`docker pull -q ${tool}`)),
    ]);
    await vps.run(`
      mkdir /github ${FOLDER}
      cat > /usr/local/bin/github <<'END'
#!/bin/sh
exec docker run --rm --user 0 -e COSIGN_PASSWORD= -v /github:/github -w /github ${cosign} "$@"
END
      cat > /usr/local/bin/digest <<'END'
#!/bin/sh
exec docker image inspect --format '{{index .RepoDigests 0}}' "$1"
END
      chmod +x /usr/local/bin/*
      docker run -d --restart always --name registry -p ${GITHUB}:5000:5000 registry:3.1.3 >/dev/null
      github generate-key-pair
      docker run -d --restart always -p ${GITHUB}:80:8000 -v /github/cosign.pub:/cosign.pub:ro ${IMAGE} \
        node -e 'require("http").createServer((_, r) => r.end(require("fs").readFileSync("/cosign.pub"))).listen(8000)'`);
    await docker(["cp", "deploy/.", `${name}:${FOLDER}`]);
    await vps.run(`cat > ${FOLDER}/compose.override.yaml <<'END'
services:
  tailscale:
    image: ${dockerCli}
    entrypoint: ["sleep", "infinity"]
    healthcheck: { disable: true }
    ports: ["8080:3000"]
  updater:
    command: ["sh", "-c", "while :; do sh update.sh; sleep 2; done"]
    environment:
      UPDATES_FROM: ${VERSIONS}:latest
      SIGNED_BY: --key http://${GITHUB}/cosign.pub --insecure-ignore-tlog
      START_LIMIT: "10"
END`);
  } catch (error) {
    await vps.remove();
    throw error;
  }
  return vps;
}

export type Vps = Awaited<ReturnType<typeof startVps>>;

/** When two images were built, one after the other, that differ in nothing but their version. */
export async function buildDates() {
  const images: string[] = [];
  for (const name of ["first", "second"]) {
    // A new version every time, so that no earlier test run has built it already.
    const version = `APP_VERSION=${name}-${Date.now()}`;
    images.push(await docker(["build", "--quiet", "--build-arg", version, "."]));
  }
  const dates = await docker(["image", "inspect", "--format", "{{.Created}}", ...images]);
  await docker(["image", "rm", "--force", ...images]);
  const [first = Number.NaN, second = Number.NaN] = dates.split("\n").map(Date.parse);
  return { first, second };
}

function docker(args: string[], input = ""): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args);
    let [output, errors] = ["", ""];
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      errors += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve(output.trim())
        : reject(new Error(`docker ${args.slice(0, 4).join(" ")} failed:\n${output}${errors}`)),
    );
    child.stdin.end(input);
  });
}

async function until(what: string, isTrue: () => Promise<boolean>, seconds = 60) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(250)) {
    if (await isTrue()) {
      return;
    }
  }
  throw new Error(`Waited ${seconds} seconds until ${what}`);
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function find(text: string, pattern: RegExp): string {
  const [found] = text.match(pattern) ?? [];
  if (!found) {
    throw new Error(`Nothing in deploy/ matches ${pattern}`);
  }
  return found;
}
