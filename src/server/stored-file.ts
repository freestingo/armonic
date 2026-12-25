import { createWriteStream } from "node:fs";
import { open } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { parseFile } from "music-metadata";
import { type CheckedFile, judge, type Problem, READING } from "~/songs/audio-file";

/**
 * Writes what arrives to a file. When this is over, the file is closed, also if the connection
 * broke. Network drives don't really delete an open file, so its folder would stay behind.
 */
export async function store(data: ReadableStream<Uint8Array>, path: string) {
  const file = createWriteStream(path, { flush: true });
  try {
    await pipeline(data, file);
  } finally {
    if (!file.closed) {
      await new Promise((closed) => file.once("close", closed));
    }
  }
}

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
