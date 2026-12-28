import { open } from "node:fs/promises";
import { join } from "node:path";
import type { AudioFormat } from "~/songs/audio-file";
import { armonic } from "./armonic";
import { aboutPieces, cutPiece } from "./flac";
import { FOREVER, fileName, sendFile } from "./send-file";

const TYPES: Record<AudioFormat, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  flac: "audio/flac",
  wav: "audio/wav",
  ogg: "audio/ogg",
};

/** What there is of a song: the file on the drive, and what's added to its name when it's saved. */
function files(format: AudioFormat) {
  return new Map([
    ["original", { file: `original.${format}`, type: TYPES[format], label: "" }],
    ["backing", { file: "backing.flac", type: TYPES.flac, label: " (backing track)" }],
    ["piano", { file: "piano.flac", type: TYPES.flac, label: " (piano)" }],
    ["midi", { file: "piano.mid", type: "audio/midi", label: " (piano)" }],
  ]);
}

/** Finds one of a song's files, or says why that's not possible. */
async function find(id: string, what: string) {
  const { library, folder } = armonic();
  const song = await library.find(id);
  const wanted = song && files(song.format).get(what);
  if (!song || !wanted) {
    return new Response("There's no such file", { status: 404 });
  }
  if (!(await folder.isReachable(song.folder))) {
    return new Response(`${song.folder} can't be reached`, { status: 503 });
  }
  return { ...wanted, title: song.title, path: join(song.place, wanted.file) };
}

const notThere = () => new Response("There's no such file yet", { status: 404 });

/** Sends one of a song's files, to listen to it or, with "?save" in the address, to keep it. */
export async function sendRecording(request: Request, id: string, what: string) {
  const found = await find(id, what);
  if (found instanceof Response) {
    return found;
  }
  const ending = found.file.split(".").at(-1);
  const saveAs = `${fileName(found.title)}${found.label}.${ending}`;
  return sendFile(found.path, request, {
    type: found.type,
    saveAs: new URL(request.url).searchParams.has("save") ? saveAs : undefined,
  }).catch(notThere);
}

/** Sends a few seconds of what the laptop has made, as a complete file of its own. */
export async function sendPiece(id: string, what: string, piece: string) {
  const found = await find(id, what);
  if (found instanceof Response) {
    return found;
  }
  // An original can have any format, but the laptop always hands in files that can be cut.
  const canBeCut = found.file !== "piano.mid" && what !== "original" && /^\d{1,5}$/.test(piece);
  const file = canBeCut ? await open(found.path).catch(() => {}) : undefined;
  if (!file) {
    return notThere();
  }
  try {
    const cut = await cutPiece(file, Number(piece));
    const headers = { "content-type": found.type, "cache-control": FOREVER };
    return cut ? new Response(new Uint8Array(cut), { headers }) : notThere();
  } finally {
    await file.close();
  }
}

/** What to know about a song's recording before its pieces. A mix has two, which are alike. */
export async function aboutRecording(id: string) {
  const found = await find(id, "piano");
  const file = found instanceof Response ? undefined : await open(found.path).catch(() => {});
  try {
    return file && (await aboutPieces(file));
  } finally {
    await file?.close();
  }
}
