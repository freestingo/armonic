import type { WriteStream } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { store } from "~/server/stored-file";

const written = vi.hoisted(() => [] as WriteStream[]);
vi.mock("node:fs", async (load) => {
  const fs = await load<typeof import("node:fs")>();
  const createWriteStream: typeof fs.createWriteStream = (...about) => {
    const file = fs.createWriteStream(...about);
    written.push(file);
    return file;
  };
  return { ...fs, createWriteStream };
});

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "armonic-stored-"));
});
afterEach(() => rm(folder, { recursive: true }));

describe("storing what arrives", () => {
  it("keeps it as it was", async () => {
    const content = Buffer.from("All the notes");
    await store(new Blob([content]).stream(), join(folder, "notes"));
    expect(await readFile(join(folder, "notes"))).toEqual(content);
    expect(written.at(-1)?.closed).toBe(true);
  });

  it("closes the file before it gives up, because network drives don't delete open files", async () => {
    // The connection breaks while a large part is still being written.
    const broken = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(48_000_000));
        setTimeout(() => controller.error(new Error("the connection broke")), 5);
      },
    });
    await expect(store(broken, join(folder, "half"))).rejects.toThrow("the connection broke");
    expect(written.at(-1)?.closed).toBe(true);
  });
});
