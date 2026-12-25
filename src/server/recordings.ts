import { join } from "node:path";
import type { AudioFormat } from "~/songs/audio-file";
import { armonic } from "./armonic";
import { fileName, sendFile } from "./send-file";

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

/** Sends one of a song's files, to listen to it or, with "?save" in the address, to keep it. */
export async function sendRecording(request: Request, id: string, what: string) {
  const { library, folder } = armonic();
  const song = await library.find(id);
  const wanted = song && files(song.format).get(what);
  if (!song || !wanted) {
    return new Response("There's no such file", { status: 404 });
  }
  if (!(await folder.isReachable(song.folder))) {
    return new Response(`${song.folder} can't be reached`, { status: 503 });
  }
  const ending = wanted.file.split(".").at(-1);
  const saveAs = `${fileName(song.title)}${wanted.label}.${ending}`;
  return sendFile(join(song.place, wanted.file), request, {
    type: wanted.type,
    saveAs: new URL(request.url).searchParams.has("save") ? saveAs : undefined,
  }).catch(() => new Response("There's no such file yet", { status: 404 }));
}
