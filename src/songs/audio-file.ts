import { type IAudioMetadata, type IFormat, parseBlob } from "music-metadata";
import { clock } from "./clock";
import { tidyTitle } from "./song";

export type AudioFormat = "mp3" | "m4a" | "flac" | "wav" | "ogg";
/** What's in a file that Armonic takes, or why it doesn't take it. */
export type CheckedFile = { title: string; format: AudioFormat; seconds: number };
export type Problem = { problem: string };

const LONGEST = 30 * 60;
export const READING = { duration: true, skipCovers: true };

/**
 * Looks inside an audio file. The browser does this before an upload, so that nobody waits for
 * nothing. The server does it again with `checkStoredFile`, because it can't rely on that.
 */
export async function checkFile(file: Blob, name: string): Promise<CheckedFile | Problem> {
  const about = await parseBlob(file, READING).catch(() => undefined);
  return judge(about, await file.slice(4, 8).text(), name);
}

/** Decides with what was found inside of a file. The mark is what its fifth to eighth byte say. */
export function judge(
  about: IAudioMetadata | undefined,
  mark: string,
  name: string,
): CheckedFile | Problem {
  const format = about && formatOf(about.format, mark);
  const seconds = about?.format.duration;
  if (!format || !seconds) {
    return {
      problem: "Armonic takes MP3, M4A, FLAC, WAV and OGG files, and this isn't one of them.",
    };
  }
  // Some formats add a moment of silence at the end, which shouldn't count.
  if (seconds >= LONGEST + 1) {
    return { problem: `It's ${clock(seconds)} long, and a song can be up to 30 minutes long.` };
  }
  const titles = [about.common.title ?? "", name.replace(/\.[^.]*$/, ""), name].map(tidyTitle);
  return { title: titles.find(Boolean) ?? "", format, seconds };
}

/** Goes by what's in the file. Its name could say anything. */
function formatOf(about: IFormat, mark: string): AudioFormat | undefined {
  if (about.hasVideo) {
    return undefined;
  }
  switch (about.container) {
    case "FLAC":
      return "flac";
    case "WAVE":
      return "wav";
    case "Ogg":
      return "ogg";
    case "MPEG":
      return about.codec?.endsWith("Layer 3") ? "mp3" : undefined;
    default:
      // M4A files name many kinds of containers, but all of them start like this.
      return mark === "ftyp" ? "m4a" : undefined;
  }
}
