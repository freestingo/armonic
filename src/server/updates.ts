import { readFile } from "node:fs/promises";

/** An update that didn't work. deploy/update.sh writes it down after going back. */
export type FailedUpdate = { version: string; at: string };

/** The last update, if Armonic had to go back to the version before it. */
export async function failedUpdate(folder = "/updates"): Promise<FailedUpdate | undefined> {
  try {
    const { version, at } = JSON.parse(await readFile(`${folder}/failed.json`, "utf8"));
    return { version, at };
  } catch {
    // Usually there's no such file. Even an unreadable one shouldn't keep Armonic from opening.
    return undefined;
  }
}
