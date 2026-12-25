import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fileName, sendFile } from "~/server/send-file";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "armonic-send-"));
  await writeFile(join(folder, "file"), "0123456789");
});
afterAll(() => rm(folder, { recursive: true }));

const get = (range?: string, saveAs?: string) => {
  const request = new Request("http://armonic.test/", { headers: range ? { range } : {} });
  return sendFile(join(folder, "file"), request, { type: "audio/flac", saveAs });
};

describe("sending a file", () => {
  it("sends all of it", async () => {
    const answer = await get();
    expect([answer.status, await answer.text()]).toEqual([200, "0123456789"]);
    expect(answer.headers.get("content-length")).toBe("10");
    expect(answer.headers.get("content-disposition")).toBeNull();
  });

  it.each([
    ["bytes=2-4", "234", "bytes 2-4/10"],
    ["bytes=7-", "789", "bytes 7-9/10"],
    ["bytes=-2", "89", "bytes 8-9/10"],
    ["bytes=5-99", "56789", "bytes 5-9/10"],
  ])("sends only the part that a player asks for with %s", async (range, text, sent) => {
    const answer = await get(range);
    expect([answer.status, await answer.text()]).toEqual([206, text]);
    expect(answer.headers.get("content-range")).toBe(sent);
    expect(answer.headers.get("content-length")).toBe(String(text.length));
  });

  it("refuses a part that isn't there, and ignores nonsense", async () => {
    expect((await get("bytes=10-")).status).toBe(416);
    expect((await get("bytes=-")).status).toBe(200);
    expect((await get("lines=1-2")).status).toBe(200);
  });

  it("keeps special letters in the name of a download", async () => {
    const answer = await get(undefined, "Où est l'été (piano).mid");
    const disposition = answer.headers.get("content-disposition") ?? "";
    expect(disposition).toMatch(/^attachment; filename\*=UTF-8''[\w%.-]+$/);
    expect(decodeURIComponent(disposition.split("''")[1] ?? "")).toBe("Où est l'été (piano).mid");
  });
});

it("makes a title usable as the name of a file on every system", () => {
  expect(
    ["AC/DC: Live?", "  a \n b ", "...", "Nº 5 – “Wow”", "C:\\x|y*<z>.", ".hidden"].map(fileName),
  ).toEqual(["AC DC Live", "a b", "Song", "Nº 5 – “Wow”", "C x y z", "hidden"]);
});
