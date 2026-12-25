import { openAsBlob, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkFile } from "~/songs/audio-file";
import { clock } from "~/songs/clock";
import { silence } from "../e2e/songs-page";

const check = async (name: string) => checkFile(await openAsBlob(`tests/songs/${name}`), name);
const inMemory = (file: { name: string; buffer: Buffer }) =>
  checkFile(new Blob([new Uint8Array(file.buffer)]), file.name);

describe("checking a file", () => {
  it.each(["mp3", "m4a", "flac", "wav", "ogg"])("knows what's in a %s file", async (format) => {
    expect(await check(`prelude.${format}`)).toEqual({
      title: `Prelude (${format.toUpperCase()})`,
      format,
      seconds: expect.closeTo(7.4, 0),
    });
  });

  it("goes by what's in the file, not by its name", async () => {
    const mp3 = new Blob([readFileSync("tests/songs/prelude.mp3")]);
    expect(await checkFile(mp3, "prelude.wav")).toMatchObject({ format: "mp3" });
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

it("shows a length as minutes and seconds", () => {
  expect([0, 7.4, 65, 1800].map(clock)).toEqual(["0:00", "0:07", "1:05", "30:00"]);
});
