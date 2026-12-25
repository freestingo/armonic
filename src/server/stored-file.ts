import { open } from "node:fs/promises";
import { parseFile } from "music-metadata";
import { type CheckedFile, judge, type Problem, READING } from "~/songs/audio-file";

/**
 * Looks inside a file that has arrived, like `checkFile` does in the browser. It doesn't use
 * `openAsBlob`, because Node stops reading such a file as soon as its timestamp changes. Network
 * drives often correct that shortly after a file was written, with the time of their own clock.
 */
export async function checkStoredFile(path: string, name: string): Promise<CheckedFile | Problem> {
  const about = await parseFile(path, READING).catch((error) => {
    if (error instanceof Error && "syscall" in error) {
      throw error; // The drive is to blame, and not what's in the file.
    }
    return undefined;
  });
  const file = await open(path);
  try {
    const { buffer } = await file.read(Buffer.alloc(4), 0, 4, 4);
    return judge(about, buffer.toString("latin1"), name);
  } finally {
    await file.close();
  }
}
