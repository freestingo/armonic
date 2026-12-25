import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { AudioFolder } from "./audio-folder";
import { openDatabase } from "./database";
import { DatabaseCopies } from "./database-copies";
import { Library } from "./library";
import { Processing } from "./processing";

let running: ReturnType<typeof start> | undefined;

/** Armonic's own parts, which start with the first request. Docker sends one right away. */
export function armonic() {
  running ??= start();
  return running;
}

function start() {
  const data = process.env.DATA_FOLDER ?? ".data";
  mkdirSync(data, { recursive: true });
  const database = openDatabase(join(data, "armonic.db"));
  // Only the installation knows where audio files may go. Inside of the container, they would
  // be lost with the next update.
  const folder = new AudioFolder(
    database,
    process.env.AUDIO_ROOT || (import.meta.env.DEV ? join(data, "audio") : undefined),
  );
  const library = new Library(database, folder);
  const processing = new Processing(database, folder);
  const copies = new DatabaseCopies(database, folder, data);
  library.clearUnfinished().catch((error) => console.error("Unfinished uploads remain:", error));
  void copies.start();
  return {
    folder,
    library,
    processing,
    copies,
    /** Uses another folder from now on, with everything that belongs to it. */
    async chooseFolder(path: string) {
      const chosen = await folder.choose(path);
      if ("path" in chosen) {
        await library.findSongsIn(chosen.path);
        await copies.start();
      }
      return chosen;
    },
  };
}
