import { mkdir, mkdtemp, readdir, readFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioFolder } from "~/server/audio-folder";
import { type Database, openDatabase } from "~/server/database";
import { Library } from "~/server/library";

let base: string;
let root: string;
let database: Database;
let folder: AudioFolder;
let library: Library;
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "armonic-library-"));
  root = join(base, "drive");
  database = openDatabase(join(base, "armonic.db"));
  folder = new AudioFolder(database, root);
  library = new Library(database, folder);
  await folder.choose("stems");
});
afterEach(async () => {
  database.close();
  await rm(base, { recursive: true });
});

const prelude = await readFile("tests/songs/prelude.mp3");
const add = (content: Uint8Array | ReadableStream<Uint8Array>, size?: number) =>
  library.add({
    name: "a file.mp3",
    kind: "mix",
    addedBy: "Ada",
    data: content instanceof ReadableStream ? content : new Blob([content.slice()]).stream(),
    size: size ?? (content instanceof ReadableStream ? 0 : content.length),
  });
const addPrelude = async () => {
  const added = await add(prelude);
  if ("problem" in added) {
    throw new Error(added.problem);
  }
  return added.id;
};
/** Everything in the folder, apart from the file that marks it. */
const stored = async (name = "stems") =>
  (await readdir(join(root, name))).filter((entry) => !entry.endsWith(".txt"));

describe("adding a song", () => {
  it("keeps the file as it was, and lists the newest song first", async () => {
    const first = await addPrelude();
    const second = await addPrelude();
    expect(await library.songs()).toMatchObject([
      { id: second },
      { id: first, title: "Prelude (MP3)", kind: "mix", addedBy: "Ada" },
    ]);
    expect(await readdir(join(root, "stems", first))).toEqual(["original.mp3"]);
    expect(await readFile(join(root, "stems", first, "original.mp3"))).toEqual(prelude);
  });

  it("can be found by its number, but without where its files are", async () => {
    const added = await addPrelude();
    const [listed] = await library.songs();
    expect(await library.song(added)).toEqual(listed);
    expect(listed).not.toHaveProperty("folder");
    expect(await library.song("0123456789ab")).toBeUndefined();
  });

  it("leaves nothing behind if Armonic doesn't take the file", async () => {
    expect(await add(Buffer.from("Milk, eggs"))).toMatchObject({ because: "file" });
    expect(await library.songs()).toEqual([]);
    expect(await stored()).toEqual([]);
  });

  it("leaves nothing behind if the connection breaks", async () => {
    const broken = new ReadableStream<Uint8Array>({
      start: (controller) => controller.enqueue(prelude.subarray(0, 30_000).slice()),
      pull: (controller) => controller.error(new Error("aborted")),
    });
    expect(await add(broken, prelude.length)).toHaveProperty("problem");
    // A part of an MP3 file is a valid MP3 file, so only the size gives it away.
    expect(await add(prelude.subarray(0, 30_000), prelude.length)).toEqual({
      because: "file",
      problem: "The file didn't arrive completely, so it wasn't added.",
    });
    expect(await library.songs()).toEqual([]);
    expect(await stored()).toEqual([]);
  });

  it("leaves nothing behind if the database can't take the song", async () => {
    const broken = {
      ...database,
      insert: () => {
        throw new Error("no more space");
      },
    };
    library = new Library(Object.setPrototypeOf(broken, Object.getPrototypeOf(database)), folder);
    expect(await add(prelude)).toMatchObject({ because: "folder" });
    expect(await stored()).toEqual([]);
  });

  it("is refused while the folder is out of reach, and writes nothing in its place", async () => {
    await rename(root, join(base, "gone"));
    await mkdir(join(root, "stems"), { recursive: true });
    expect(await add(prelude)).toMatchObject({ because: "folder" });
    expect(await stored()).toEqual([]);
  });

  it("clears up what was left when Armonic stopped in the middle", async () => {
    const id = await addPrelude();
    await mkdir(join(root, "stems", "0123456789ab.part"));
    await mkdir(join(root, "stems", "my own folder.part"));
    await library.clearUnfinished();
    expect((await stored()).sort()).toEqual([id, "my own folder.part"].sort());
  });

  it("isn't disturbed by that if it arrives at the same time", async () => {
    let finish = () => {};
    const slow = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(prelude.subarray(0, 30_000).slice());
        finish = () => {
          controller.enqueue(prelude.subarray(30_000).slice());
          controller.close();
        };
      },
    });
    const adding = add(slow, prelude.length);
    await vi.waitFor(async () => expect(await stored()).toHaveLength(1));
    await library.clearUnfinished();
    finish();
    expect(await adding).toHaveProperty("id");
  });
});

describe("renaming a song", () => {
  it("changes its title, and nothing else", async () => {
    const [first, second] = [await addPrelude(), await addPrelude()];
    const before = await library.songs();
    expect(await library.rename(first, "  Evening \n Waltz ")).toBeUndefined();
    expect(await library.songs()).toEqual([before[0], { ...before[1], title: "Evening Waltz" }]);
    expect((await stored()).sort()).toEqual([first, second].sort());
  });

  it("refuses an empty name, and a song that isn't there any more", async () => {
    const id = await addPrelude();
    expect(await library.rename(id, " \t ")).toEqual({ problem: "A song needs a name." });
    expect(await library.song(id)).toMatchObject({ title: "Prelude (MP3)" });
    await library.delete(id);
    expect(await library.rename(id, "Evening Waltz")).toHaveProperty("problem");
    expect(await library.songs()).toEqual([]);
  });
});

describe("deleting a song", () => {
  it("removes it from the list, and all its files", async () => {
    const [first, second] = [await addPrelude(), await addPrelude()];
    expect(await library.delete(first)).toBeUndefined();
    expect(await library.delete(first)).toBeUndefined();
    expect(await library.songs()).toMatchObject([{ id: second }]);
    expect(await stored()).toEqual([second]);
  });

  it("waits until its folder can be reached, so that no files stay behind", async () => {
    const id = await addPrelude();
    await rename(root, join(base, "gone"));
    expect(await library.delete(id)).toHaveProperty("problem");
    expect(await library.songs()).toHaveLength(1);
    await rename(join(base, "gone"), root);
    expect(await library.delete(id)).toBeUndefined();
    expect(await stored()).toEqual([]);
  });

  it("works if its files are gone already", async () => {
    const id = await addPrelude();
    await rm(join(root, "stems", id), { recursive: true });
    expect(await library.delete(id)).toBeUndefined();
    expect(await library.songs()).toEqual([]);
  });
});

describe("choosing another folder", () => {
  it("leaves the songs where they are, and they still belong to Armonic", async () => {
    const id = await addPrelude();
    await folder.choose("other");
    const other = await addPrelude();
    expect([await stored("stems"), await stored("other")]).toEqual([[id], [other]]);
    await library.delete(id);
    expect([await stored("stems"), await stored("other")]).toEqual([[], [other]]);
  });

  it("finds songs again that were moved there by hand", async () => {
    const id = await addPrelude();
    await rename(join(root, "stems"), join(root, "moved"));
    expect(await library.delete(id)).toHaveProperty("problem");
    const chosen = await folder.choose("moved");
    await library.findSongsIn("path" in chosen ? chosen.path : "");
    expect(await library.delete(id)).toBeUndefined();
    expect(await stored("moved")).toEqual([]);
  });
});
