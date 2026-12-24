import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { failedUpdate } from "~/server/updates";

describe("failedUpdate", () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "armonic-updates-"));
  });
  afterEach(() => rm(folder, { recursive: true }));

  it("is what the update script wrote down", async () => {
    const at = "2026-12-24T20:15:00Z";
    const note = { version: "abc1234", image: "example.test/armonic@sha256:1", at };
    await writeFile(join(folder, "failed.json"), JSON.stringify(note));
    expect(await failedUpdate(folder)).toEqual({ version: "abc1234", at });
  });

  it("is empty when the last update worked", async () => {
    expect(await failedUpdate(folder)).toBeUndefined();
  });

  it("doesn't keep Armonic from opening when the note can't be read", async () => {
    await writeFile(join(folder, "failed.json"), '{"version": "abc');
    expect(await failedUpdate(folder)).toBeUndefined();
  });
});
