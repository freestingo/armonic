import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";

type About = {
  type: string;
  /** The name it gets when it's saved. Without one, the browser plays or shows it. */
  saveAs?: string;
};

/** A song's files never change, but only this browser may keep them. */
export const FOREVER = "private, max-age=31536000, immutable";

/**
 * Sends a file, or only the part that a player asks for when someone jumps to another place. The
 * framework can only send whole folders, or files without this.
 */
export async function sendFile(path: string, request: Request, { type, saveAs }: About) {
  const { size } = await stat(path);
  const headers = new Headers({
    "content-type": type,
    "accept-ranges": "bytes",
    "cache-control": FOREVER,
  });
  if (saveAs) {
    headers.set("content-disposition", `attachment; filename*=UTF-8''${encode(saveAs)}`);
  }
  const wanted = request.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  if (!wanted || (!wanted[1] && !wanted[2])) {
    headers.set("content-length", String(size));
    return new Response(read(path), { headers });
  }
  // "bytes=-500" means the last 500 bytes.
  const start = wanted[1] ? Number(wanted[1]) : Math.max(0, size - Number(wanted[2]));
  const end = wanted[1] && wanted[2] ? Math.min(Number(wanted[2]), size - 1) : size - 1;
  if (start > end) {
    return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  }
  headers.set("content-length", String(end - start + 1));
  headers.set("content-range", `bytes ${start}-${end}/${size}`);
  return new Response(read(path, { start, end }), { status: 206, headers });
}

const read = (path: string, part?: { start: number; end: number }) =>
  Readable.toWeb(createReadStream(path, part)) as ReadableStream<Uint8Array>;

/** Every character that has a meaning of its own in a header gets written as a number. */
const encode = (name: string) =>
  encodeURIComponent(name).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** A song's title as the name of a file. Some characters aren't allowed there on every system. */
export function fileName(title: string): string {
  const allowed = title
    .replace(/[<>:"/\\|?*\p{Cc}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return allowed.replace(/^\.+|[. ]+$/g, "") || "Song";
}
