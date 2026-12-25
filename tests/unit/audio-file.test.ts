import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { checkStoredFile } from "~/server/stored-file";
import { type CheckedFile, checkFile, type Problem } from "~/songs/audio-file";
import { clock } from "~/songs/clock";
import { silence } from "../e2e/songs-page";

type Check = (content: Buffer, name: string) => Promise<CheckedFile | Problem>;

const folder = mkdtempSync(join(tmpdir(), "armonic-files-"));
afterAll(() => rmSync(folder, { recursive: true }));
const inTheBrowser: Check = (content, name) => checkFile(new Blob([new Uint8Array(content)]), name);
const onTheServer: Check = (content, name) => {
  const path = join(folder, "upload");
  writeFileSync(path, content);
  return checkStoredFile(path, name);
};

describe.each([
  ["in the browser", inTheBrowser],
  ["on the server", onTheServer],
])("checking a file %s", (_, checkContent) => {
  const check = (name: string) => checkContent(readFileSync(`tests/songs/${name}`), name);
  const inMemory = (file: { name: string; buffer: Buffer }) => checkContent(file.buffer, file.name);

  it.each(["mp3", "m4a", "flac", "wav", "ogg"])("knows what's in a %s file", async (format) => {
    expect(await check(`prelude.${format}`)).toEqual({
      title: `Prelude (${format.toUpperCase()})`,
      format,
      seconds: expect.closeTo(7.4, 0),
    });
  });

  it("goes by what's in the file, not by its name", async () => {
    const mp3 = readFileSync("tests/songs/prelude.mp3");
    expect(await checkContent(mp3, "prelude.wav")).toMatchObject({ format: "mp3" });
    expect(await check("video.mp4")).toHaveProperty("problem");
    for (const content of ["", "Milk, eggs", "%PDF-1.7", "ID3", "RIFF    WAVE", "OggS", "fLaC"]) {
      const file = { name: "song.mp3", buffer: Buffer.from(content) };
      expect(await inMemory(file), JSON.stringify(content)).toHaveProperty("problem");
    }
  });

  it("uses the file's name if it has no title of its own", async () => {
    expect(await inMemory(silence("Evening walk.v2.wav", 3))).toMatchObject({
      title: "Evening walk.v2",
    });
    expect(await inMemory(silence(".wav", 3))).toMatchObject({ title: ".wav" });
  });

  it("takes songs of up to 30 minutes", async () => {
    expect(await inMemory(silence("a.wav", 30 * 60))).toMatchObject({ seconds: 1800 });
    expect(await inMemory(silence("a.wav", 30 * 60 + 1))).toEqual({
      problem: "It's 30:01 long, and a song can be up to 30 minutes long.",
    });
  });
});

it("doesn't blame a song for a drive that can't be read", async () => {
  await expect(checkStoredFile(join(folder, "gone"), "gone.mp3")).rejects.toThrow("ENOENT");
});

it("shows a length as minutes and seconds", () => {
  expect([0, 7.4, 65, 1800].map(clock)).toEqual(["0:00", "0:07", "1:05", "30:00"]);
});
