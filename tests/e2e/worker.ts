import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { docker } from "./armonic";
import { KEY } from "./laptop";

const IMAGE = process.env.WORKER_IMAGE ?? "armonic-worker:test";
/** The worker downloads the model on its own. It stays here, so that this only happens once. */
const MODELS = process.env.ARMONIC_MODELS ?? join(homedir(), ".armonic", "models");

/** The real worker with the real models, in the image that will run on the laptop. */
export async function startWorker(armonic: string) {
  mkdirSync(MODELS, { recursive: true });
  // On Linux, the test's Armonic is in the machine's own network. Elsewhere, Docker has a name
  // for the machine. What the worker downloads should belong to whoever runs the tests.
  const [address, ...place] =
    process.platform === "linux"
      ? [armonic, "--network", "host", "--user", `${process.getuid?.()}:${process.getgid?.()}`]
      : [armonic.replace("127.0.0.1", "host.docker.internal")];
  const container = await docker(
    ...["run", "--detach", "--init", ...place, "--volume", `${MODELS}:/models`],
    ...["--env", `ARMONIC_URL=${address}`, "--env", `LAPTOP_KEY=${KEY}`, IMAGE],
  );
  return {
    log: () => docker("logs", container),
    remove: () => docker("rm", "--force", container),
  };
}
