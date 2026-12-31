import { mkdtemp, readdir, readFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioFolder } from "~/server/audio-folder";
import { type Database, openDatabase } from "~/server/database";
import { answerLaptop } from "~/server/laptop-api";
import { Library } from "~/server/library";
import { PROTOCOL, Processing } from "~/server/processing";

let base: string;
let database: Database;
let parts: { folder: AudioFolder; library: Library; processing: Processing };
beforeEach(async () => {
  vi.stubEnv("LAPTOP_KEY", "secret");
  base = await mkdtemp(join(tmpdir(), "armonic-laptop-"));
  database = openDatabase(join(base, "armonic.db"));
  const folder = new AudioFolder(database, join(base, "drive"));
  await folder.choose("stems");
  const library = new Library(database, folder);
  parts = { folder, library, processing: new Processing(database, folder) };
});
afterEach(async () => {
  vi.unstubAllEnvs();
  database.close();
  await rm(base, { recursive: true });
});

const prelude = await readFile("tests/songs/prelude.mp3");
async function addSong(kind: "mix" | "solo") {
  const data = new Blob([prelude.slice()]).stream();
  const about = { name: "song.mp3", kind, addedBy: undefined, size: prelude.length };
  const added = await parts.library.add({ ...about, data });
  if ("problem" in added) {
    throw new Error(added.problem);
  }
  return added.id;
}

/** Asks the server something, like the laptop does. The first ones didn't say who they are. */
function ask(
  request: string,
  body?: object | Uint8Array<ArrayBuffer>,
  about: Record<string, string> = {},
) {
  const [method = "", path = ""] = request.split(" ");
  const isFile = body instanceof Uint8Array;
  const headers = {
    authorization: "Bearer secret",
    ...(isFile && { "content-length": String(body.length) }),
    ...about,
  };
  const content = method === "GET" ? undefined : isFile ? body : JSON.stringify(body ?? {});
  const address = `http://armonic.test/api/laptop/${path}`;
  return answerLaptop(new Request(address, { method, headers, body: content }), path, () => parts);
}
const status = async (...asked: Parameters<typeof ask>) => (await ask(...asked)).status;
const some = (text: string) => new Uint8Array(Buffer.from(text));
const work = { protocol: PROTOCOL };

describe("the laptop's conversation with the server", () => {
  it("takes a mix from the recording to the notes", async () => {
    const id = await addSong("mix");
    expect(await (await ask("POST work", work)).json()).toEqual({
      ...{ song: id, stage: "separate", recording: "original.mp3" },
      seconds: expect.closeTo(7.5, 0),
      results: ["backing.flac", "piano.flac"],
    });
    const recording = await ask(`GET songs/${id}/original.mp3`);
    expect(Buffer.from(await recording.arrayBuffer())).toEqual(prelude);
    expect(await status(`POST songs/${id}/progress`, { share: 0.5, secondsLeft: 60 })).toBe(204);
    const working = { song: id, stage: "separate", share: 0.5, secondsLeft: 60 };
    expect(parts.processing.laptops()).toEqual([{ name: "", status: "here", working }]);

    expect(await status(`PUT songs/${id}/backing.flac`, some("backing"))).toBe(204);
    // Something is still missing, which isn't the same as a step that's already over.
    expect(await status(`POST songs/${id}/finish`, { stage: "separate" })).toBe(412);
    expect(await status(`PUT songs/${id}/piano.flac`, some("piano"))).toBe(204);
    expect(await status(`POST songs/${id}/finish`, { stage: "separate" })).toBe(204);
    expect(await status(`POST songs/${id}/finish`, { stage: "separate" })).toBe(409);
    expect(parts.processing.laptops()).toEqual([{ name: "", status: "here" }]);

    expect(await (await ask("POST work", work)).json()).toMatchObject({
      ...{ stage: "transcribe", recording: "piano.flac", results: ["piano.mid"] },
    });
    expect(await (await ask(`GET songs/${id}/piano.flac`)).text()).toBe("piano");
    expect(await status(`PUT songs/${id}/piano.mid`, some("notes"))).toBe(204);
    expect(await status(`POST songs/${id}/finish`, { stage: "transcribe" })).toBe(204);
    expect(await status("POST work", work)).toBe(204);
    expect(await parts.library.songs()).toMatchObject([{ id, stage: "done", problem: null }]);
    const files = await readdir(join(base, "drive", "stems", id));
    expect(files.sort()).toEqual(["backing.flac", "original.mp3", "piano.flac", "piano.mid"]);
  });

  it("is over for songs that were deleted or have failed", async () => {
    const id = await addSong("solo");
    expect(await status(`POST songs/${id}/fail`, { reason: "Too quiet" })).toBe(204);
    expect(await parts.library.songs()).toMatchObject([{ problem: "Too quiet" }]);
    expect(await status(`POST songs/${id}/progress`, { share: 0.5 })).toBe(410);
    expect(await status("POST work", work)).toBe(204);
    await parts.library.delete(id);
    expect(await status(`PUT songs/${id}/piano.mid`, some("notes"))).toBe(410);
  });

  it("pauses while the network drive is away, and no song fails because of that", async () => {
    const id = await addSong("solo");
    await rename(join(base, "drive"), join(base, "gone"));
    expect(await status("POST work", work)).toBe(204);
    expect(await status(`GET songs/${id}/original.mp3`)).toBe(503);
    expect(await status(`PUT songs/${id}/piano.mid`, some("notes"))).toBe(503);
    expect(await status(`POST songs/${id}/finish`, { stage: "transcribe" })).toBe(503);
    expect(await status(`POST songs/${id}/progress`, { share: 0.5 })).toBe(204);
    await rename(join(base, "gone"), join(base, "drive"));
    expect(await status(`PUT songs/${id}/piano.mid`, some("notes"))).toBe(204);
    // Solo piano also needs its recording in a format that can be cut into pieces.
    expect(await status(`POST songs/${id}/finish`, { stage: "transcribe" })).toBe(412);
    expect(await status(`PUT songs/${id}/piano.flac`, some("piano"))).toBe(204);
    expect(await status(`POST songs/${id}/finish`, { stage: "transcribe" })).toBe(204);
  });

  it("has to say how large a file is, so that half a file can't pass for all of it", async () => {
    const id = await addSong("solo");
    const path = `songs/${id}/piano.mid`;
    const request = new Request(`http://armonic.test/api/laptop/${path}`, {
      ...{ method: "PUT", headers: { authorization: "Bearer secret" }, body: some("notes") },
    });
    expect((await answerLaptop(request, path, () => parts)).status).toBe(411);
    // The laptop should try again, because the connection broke.
    expect(await status(`PUT ${path}`, some("no"), { "content-length": "5" })).toBe(503);
  });

  it("only gets at a song's own files, and only with the key", async () => {
    const id = await addSong("mix");
    expect(await status(`GET songs/${id}/piano.flac`)).toBe(404);
    for (const other of ["armonic-folder.txt", "original.wav", "..", ""]) {
      expect(await status(`GET songs/${id}/${other}`), other).toBe(404);
      expect(await status(`PUT songs/${id}/${other}`, some("x")), other).toBe(404);
    }
    expect(await status(`PUT songs/${id}/original.mp3`, some("x"))).toBe(404);
    const wrongKey = { authorization: "Bearer a wrong key" };
    expect(await status(`GET songs/${id}/original.mp3`, undefined, wrongKey)).toBe(401);
    expect(parts.processing.laptops().map(({ name }) => name)).toEqual([]);
  });

  it("begins with the laptop's name, and whether it has a graphics card", async () => {
    const name = "Nonna's laptop 💻, in the café";
    await ask("POST work", { ...work, busy: true }, { "laptop-name": encodeURIComponent(name) });
    // A name that isn't written like this still tells the laptops apart.
    const old = { "laptop-name": " 100% old ", "laptop-card": "no" };
    await ask("POST work", work, old);
    await ask("POST work", { ...work, busy: "no" }, { "laptop-name": "", "laptop-card": "yes" });
    expect(parts.processing.laptops()).toEqual([
      { name, status: "busy" },
      { name: "100% old", status: "here" },
      { name: "", status: "here" },
    ]);
    const id = await addSong("solo");
    expect(await status("POST work", work, old)).toBe(204);
    const step = await ask("POST work", work, { "laptop-card": "yes" });
    expect(await step.json()).toMatchObject({ song: id });
  });
});

describe("two laptops with the same song", () => {
  const [fast, slow] = [{ "laptop-name": "Fast" }, { "laptop-name": "Slow" }];
  /** The slow one has taken over, and will be done first. The fast one has just come back. */
  async function takenOver(kind: "mix" | "solo") {
    const id = await addSong(kind);
    expect(await status("POST work", work, slow)).toBe(200);
    expect(await status(`POST songs/${id}/progress`, { secondsLeft: 10 }, slow)).toBe(204);
    return id;
  }
  const secondsLeft = 20;

  it("hear that only one of them goes on", async () => {
    const id = await takenOver("solo");
    expect(await status(`POST songs/${id}/progress`, { secondsLeft }, fast)).toBe(410);
    expect(await status(`POST songs/${id}/progress`, { secondsLeft }, slow)).toBe(204);
  });

  it("don't spoil it for each other if one of them fails", async () => {
    const id = await takenOver("solo");
    expect(await status(`POST songs/${id}/fail`, { reason: "No space" }, fast)).toBe(410);
    expect(await parts.library.songs()).toMatchObject([{ problem: null }]);
    expect(await status(`POST songs/${id}/fail`, { reason: "Too quiet" }, slow)).toBe(204);
    expect(await parts.library.songs()).toMatchObject([{ problem: "Too quiet" }]);
  });

  it("each hand in their own files, and whoever is late hears it", async () => {
    const id = await takenOver("mix");
    expect(await status(`PUT songs/${id}/backing.flac`, some("fast"), fast)).toBe(204);
    expect(await status(`PUT songs/${id}/backing.flac`, some("slow"), slow)).toBe(204);
    expect(await status(`PUT songs/${id}/piano.flac`, some("slow"), slow)).toBe(204);
    // Nobody can listen to them yet.
    expect(await status(`GET songs/${id}/piano.flac`, undefined, slow)).toBe(404);
    expect(await status(`POST songs/${id}/finish`, { stage: "separate" }, fast)).toBe(412);
    expect(await status(`POST songs/${id}/finish`, { stage: "separate" }, slow)).toBe(204);
    expect(await status(`PUT songs/${id}/piano.flac`, some("fast"), fast)).toBe(409);
    expect(await status(`POST songs/${id}/finish`, { stage: "separate" }, fast)).toBe(409);
    expect(await (await ask(`GET songs/${id}/backing.flac`)).text()).toBe("slow");
    expect(await (await ask(`GET songs/${id}/piano.flac`)).text()).toBe("slow");
    const files = await readdir(join(base, "drive", "stems", id));
    expect(files.sort()).toEqual(["backing.flac", "original.mp3", "piano.flac"]);
  });
});
