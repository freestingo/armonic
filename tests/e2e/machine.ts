import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

/** Stands in for GitHub: a registry with versions, and the key that GitHub would sign them with. */
const GITHUB = "10.99.0.1";
export const APP = process.env.ARMONIC_IMAGE ?? "armonic:test";
export const COSIGN = /ghcr\.io\/sigstore\/cosign\/cosign:\S+@sha256:[0-9a-f]{64}/;
export const DOCKER_CLI = /docker:\S+-cli@sha256:[0-9a-f]{64}/;

type Options = {
  /** What the machine is called. */
  role: string;
  /** The image that gets installed there. Every version is built from it. */
  image: string;
  /** What this image is called at GitHub. */
  repository: string;
  /** The container of the updater, which writes the log. */
  updater: string;
  /** Other people's images that the installation needs. The first one has to be cosign. */
  tools: [string, ...string[]];
  /** A port on this computer, and the one on the machine that it leads to. */
  port?: [number, number];
  /** A name for this computer that only the machine itself knows, like the ones of Tailscale. */
  nameForHost?: string;
};
type Release = { command?: string; signed?: boolean };

/**
 * A throwaway machine with its own Docker, for trying out an installation. Versions come from a
 * stand-in for GitHub on the same machine.
 */
export async function startMachine(options: Options) {
  const { role, image, repository, updater, tools, port, nameForHost } = options;
  const name = `armonic-test-${role}-${process.pid}`;
  const versions = `${GITHUB}:5000/${repository}`;
  await docker([
    ...["run", "--detach", "--privileged", "--name", name, "--hostname", role],
    ...(port ? ["--publish", `127.0.0.1:${port[0]}:${port[1]}`] : []),
    ...(nameForHost ? ["--add-host", `${nameForHost}:host-gateway`] : []),
    ...["--volume", "/var/run/docker.sock:/laptop.sock"],
    ...["docker:29.10.1-dind", "dockerd", "--host=unix:///var/run/docker.sock"],
    ...[`--bip=${GITHUB}/24`, `--insecure-registry=${GITHUB}:5000`],
  ]);
  const machine = {
    /** For the updater in compose.override.yaml: where to find versions, and to look more often. */
    updaterSettings: `
    command: ["sh", "-c", "while :; do sh update.sh; sleep 2; done"]
    environment:
      UPDATES_FROM: ${versions}:latest
      SIGNED_BY: --key http://${GITHUB}/cosign.pub --insecure-ignore-tlog
      START_LIMIT: "10"`,

    /** Runs commands on the machine, and returns what they print. */
    run: (commands: string) => docker(["exec", "--interactive", name, "sh", "-eu"], commands),

    /** Copies what's in a folder of the repo to the machine. */
    copy: (from: string, to: string) => docker(["cp", `${from}/.`, `${name}:${to}`]),

    /** Publishes a version, like GitHub does after a merge. */
    async release(version: string, { command = "", signed = true }: Release = {}) {
      await machine.run(`
        docker build --quiet --tag ${versions}:${version} - >/dev/null <<'END'
FROM ${image}
ENV APP_VERSION=${version}
# A layer of its own gives the version a date of its own, as every build on GitHub does.
RUN date > /tmp/built
LABEL org.opencontainers.image.revision=${version}
${command}
END
        docker push --quiet ${versions}:${version}
        ${signed ? `github sign --yes --key cosign.key --tlog-upload=false --use-signing-config=false $(digest ${versions}:${version})` : ""}
        # From here on it only exists at "GitHub", so the updater has to download it.
        docker image rm ${versions}:${version} >/dev/null`);
      await machine.makeLatest(version);
    },

    /** Makes a published version the one that updaters find. */
    async makeLatest(version: string) {
      await machine.run(`
        docker run --rm --interactive ${APP} node --input-type=module - <<'END'
          const versions = "http://${GITHUB}:5000/v2/${repository}/manifests";
          const accept = "application/vnd.oci.image.index.v1+json,application/vnd.oci.image.manifest.v1+json";
          const version = await fetch(versions + "/${version}", { headers: { accept } });
          const headers = { "content-type": version.headers.get("content-type") };
          const answer = await fetch(versions + "/latest", { method: "PUT", headers, body: await version.text() });
          if (answer.status !== 201) throw new Error("The registry answered " + answer.status);
END`);
    },

    /** The versions that take up space on the machine. */
    async versions() {
      const found = await machine.run(`
        for version in 1 2 3 4 5 6; do
          docker image ls --all --quiet --filter label=org.opencontainers.image.revision=$version |
            sed "s/.*/$version/" | sort -u
        done`);
      return found.split("\n");
    },

    /** What the updater has said so far. */
    updaterLog: () => machine.run(`docker logs ${updater} 2>&1`),

    /** Waits until the updater has said something. */
    async waitForMessage(message: string) {
      await until(`the updater says "${message}"`, async () =>
        (await machine.updaterLog()).includes(message),
      );
    },

    /** Nothing can be downloaded until GitHub is connected again. */
    disconnectGitHub: () =>
      machine.run("docker update --restart no registry && docker stop registry"),
    reconnectGitHub: () =>
      machine.run("docker update --restart always registry && docker start registry"),

    /**
     * Switches the machine off without warning. `docker stop` would give its Docker a moment to
     * close, and a container that asks for something just then would write down an error.
     */
    switchOff: () => docker(["kill", name]),

    /** Switches it on again. Docker starts, and nobody does anything else. */
    async switchOn() {
      await docker(["start", name]);
      await machine.waitForDocker();
    },

    async waitForDocker() {
      await until(`Docker runs on the test ${role}`, () =>
        machine.run("docker info").then(
          () => true,
          () => false,
        ),
      );
    },

    remove: () => docker(["rm", "--force", "--volumes", name]),
  };

  try {
    await machine.waitForDocker();
    await Promise.all([
      ...[...new Set([APP, image])].map((own) =>
        machine.run(`docker -H unix:///laptop.sock save ${own} | docker load`),
      ),
      ...[...tools, "registry:3.1.3"].map((tool) => machine.run(`docker pull -q ${tool}`)),
    ]);
    await machine.run(`
      mkdir /github
      cat > /usr/local/bin/github <<'END'
#!/bin/sh
exec docker run --rm --user 0 -e COSIGN_PASSWORD= -v /github:/github -w /github ${tools[0]} "$@"
END
      cat > /usr/local/bin/digest <<'END'
#!/bin/sh
exec docker image inspect --format '{{index .RepoDigests 0}}' "$1"
END
      chmod +x /usr/local/bin/*
      docker run -d --restart always --name registry -p ${GITHUB}:5000:5000 registry:3.1.3 >/dev/null
      github generate-key-pair
      docker run -d --restart always -p ${GITHUB}:80:8000 -v /github/cosign.pub:/cosign.pub:ro ${APP} \
        node -e 'require("http").createServer((_, r) => r.end(require("fs").readFileSync("/cosign.pub"))).listen(8000)'`);
  } catch (error) {
    await machine.remove();
    throw error;
  }
  return machine;
}

/** When two images were built, one after the other, that differ in nothing but their version. */
export async function buildDates(folder: string) {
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

export function docker(args: string[], input = ""): Promise<string> {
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

export async function until(what: string, isTrue: () => Promise<boolean>, seconds = 60) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(250)) {
    if (await isTrue()) {
      return;
    }
  }
  throw new Error(`Waited ${seconds} seconds until ${what}`);
}

/** Finds something in the files of an installation or in its guide, such as an exact version. */
export function find(text: string, pattern: RegExp): string {
  const [found] = text.match(pattern) ?? [];
  if (!found) {
    throw new Error(`Nothing matches ${pattern}`);
  }
  return found;
}
