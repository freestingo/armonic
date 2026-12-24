import { execFileSync } from "node:child_process";
import { networkInterfaces } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";

const docker = (...args: string[]) =>
  execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// Starts the Docker image built by `pnpm image` and removes it after the tests.
// Set E2E_BASE_URL to test something that is already running, such as `pnpm dev`.
export default async function startImage() {
  if (process.env.E2E_BASE_URL) {
    return;
  }
  const image = process.env.ARMONIC_IMAGE ?? "armonic:test";
  const container = docker("run", "--detach", "--init", "--publish", "127.0.0.1::3000", image);
  const remove = () => {
    docker("rm", "--force", container);
  };
  try {
    const address = docker("port", container, "3000").split("\n")[0];
    const url = `http://${address}`;
    await waitUntilHealthy(url);
    await waitUntilNetworkSettles();
    process.env.E2E_BASE_URL = url;
    process.env.E2E_VERSION = docker(
      "inspect",
      "--format",
      '{{index .Config.Labels "org.opencontainers.image.revision"}}',
      image,
    );
  } catch (error) {
    console.error(docker("logs", container));
    remove();
    throw error;
  }
  return remove;
}

/**
 * On Linux, a new container adds network connections to the machine for a second or two.
 * Chrome drops all its downloads whenever that happens, so wait until it's over.
 */
async function waitUntilNetworkSettles() {
  const connections = () => JSON.stringify(networkInterfaces());
  let [before, unchanged] = [connections(), 0];
  while (process.platform === "linux" && unchanged < 8) {
    await sleep(250);
    const now = connections();
    unchanged = now === before ? unchanged + 1 : 0;
    before = now;
  }
}

async function waitUntilHealthy(url: string) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const healthy = await fetch(`${url}/api/health`).then(
      (response) => response.ok,
      () => false,
    );
    if (healthy) {
      return;
    }
    await sleep(250);
  }
  throw new Error(`The image did not become healthy at ${url} within 30 seconds`);
}
