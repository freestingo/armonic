import { access, mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioFolder } from "~/server/audio-folder";
import { type Database, openDatabase } from "~/server/database";

vi.mock("node:fs/promises", { spy: true });

let base: string;
let root: string;
let database: Database;
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "armonic-folder-"));
  root = join(base, "drive");
  await mkdir(root);
  database = openDatabase(join(base, "armonic.db"));
});
afterEach(async () => {
  vi.mocked(access).mockReset();
  database.close();
  await rm(base, { recursive: true });
});

describe("the folder for the audio files", () => {
  it("has to be allowed by the installation, and then chosen in the app", async () => {
    const nowhere = new AudioFolder(database, undefined);
    expect(await nowhere.state()).toEqual({ status: "not allowed" });
    expect(await nowhere.choose("stems")).toHaveProperty("problem");
    expect(await new AudioFolder(database, root).state()).toEqual({ status: "not chosen", root });
  });

  it("is created when it's chosen, and remembered", async () => {
    const path = join(root, "armonic", "stems");
    expect(await new AudioFolder(database, root).choose(" armonic/stems ")).toEqual({ path });
    expect(await new AudioFolder(database, root).state()).toEqual({ status: "ready", root, path });
  });

  it("can be the root itself, and can be changed", async () => {
    const folder = new AudioFolder(database, root);
    expect(await folder.choose("")).toEqual({ path: root });
    expect(await folder.choose("..stems")).toEqual({ path: join(root, "..stems") });
    expect(await folder.state()).toMatchObject({ status: "ready", path: join(root, "..stems") });
  });

  it.each(["..", "../other", "stems/../../other", "/etc"])(
    "can't be outside of the root, such as %s",
    async (path) => {
      expect(await new AudioFolder(database, root).choose(path)).toEqual({
        problem: `Armonic may only use folders inside ${root}.`,
      });
      expect(await readdir(base)).not.toContain("other");
    },
  );

  it("can't be chosen if Armonic can't write there, and the old one stays", async () => {
    const folder = new AudioFolder(database, root);
    await folder.choose("stems");
    await writeFile(join(root, "notes"), "a file, not a folder");
    expect(await folder.choose("notes/stems")).toHaveProperty("problem");
    expect(await folder.state()).toMatchObject({ path: join(root, "stems") });
  });

  it("is out of reach if an empty folder is all that's left of the drive", async () => {
    const folder = new AudioFolder(database, root);
    await folder.choose("stems");
    await rename(root, join(base, "gone"));
    expect(await folder.state()).toMatchObject({ status: "unreachable" });
    await mkdir(join(root, "stems"), { recursive: true });
    expect(await folder.state()).toMatchObject({ status: "unreachable" });
    await rm(root, { recursive: true });
    await rename(join(base, "gone"), root);
    expect(await folder.state()).toMatchObject({ status: "ready" });
  });

  it("is out of reach if the drive doesn't answer, and only one check waits for it", async () => {
    const folder = new AudioFolder(database, root, { patience: 20 });
    await folder.choose("stems");
    let answer = () => {};
    vi.mocked(access).mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    for (let visit = 0; visit < 5; visit++) {
      expect(await folder.state()).toMatchObject({ status: "unreachable" });
    }
    expect(access).toHaveBeenCalledTimes(1);
    answer();
    await vi.waitFor(async () => {
      vi.mocked(access).mockResolvedValue(undefined);
      expect(await folder.state()).toMatchObject({ status: "ready" });
    });
  });
});
