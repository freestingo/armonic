import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { docker } from "./armonic";
import { KEY } from "./laptop";

/** The version for graphics cards. All other laptops have the first one. */
export const FOR_CARDS = "armonic-worker:test-nvidia";
/** The worker downloads the model on its own. It stays here, so that this only happens once. */
const MODELS = process.env.ARMONIC_MODELS ?? join(homedir(), ".armonic", "models");

/**
 * The real worker with the real models, in the image that will run on the laptop. It starts with
 * the same files as there, so that it also has the same limits.
 */
export async function startWorker(armonic: string, { hasCard = false } = {}) {
  mkdirSync(MODELS, { recursive: true });
  const name = `armonic-test-worker-${process.pid}`;
  const folder = mkdtempSync(join(tmpdir(), `${name}-`));
  // On Linux, the test's Armonic is in the machine's own network. Elsewhere, Docker has a name
  // for the machine. What the worker downloads should belong to whoever runs the tests.
  const onLinux = process.platform === "linux";
  const address = onLinux ? armonic : armonic.replace("127.0.0.1", "host.docker.internal");
  const place = onLinux && {
    network_mode: "host",
    user: `${process.getuid?.()}:${process.getgid?.()}`,
  };
  // A name of its own, because a worker may already be installed on this computer.
  const image = process.env.WORKER_IMAGE ?? (hasCard ? FOR_CARDS : "armonic-worker:test");
  const worker = { image, container_name: name, restart: "no", ...place };
  const changes = join(folder, "changes.yaml");
  writeFileSync(changes, JSON.stringify({ services: { worker } }));
  const files = [
    "deploy/laptop/compose.yaml",
    ...(hasCard ? ["deploy/laptop/compose.nvidia.yaml"] : []),
    changes,
  ].flatMap((file) => ["--file", file]);
  const settings = { ARMONIC_URL: address, LAPTOP_KEY: KEY, LAPTOP_NAME: "Test laptop" };
  const env = { ...process.env, ...settings, MODELS_FOLDER: MODELS };
  const compose = (...args: string[]) =>
    promisify(execFile)("docker", ["compose", "--project-name", name, ...files, ...args], { env });

  await compose("up", "--detach", "worker");
  return {
    log: () => docker("logs", name),

    async remove() {
      await compose("down", "--volumes", "--timeout", "0");
      rmSync(folder, { recursive: true });
    },
  };
}
