import { createServerFn } from "@tanstack/react-start";
import { armonic } from "./armonic";
import { freeSpace } from "./audio-folder";
import { aboutRecording } from "./recordings";

// The pages call these like normal functions, but they run on the server.

function text(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("This has to be a text");
  }
  return value;
}

export const getLibrary = createServerFn({ method: "GET" }).handler(async () => {
  const { library, folder, processing } = armonic();
  const [songs, folderState] = await Promise.all([library.songs(), folder.state()]);
  const laptops = processing.laptops();
  // A page that was opened before Armonic knew several laptops keeps asking, and needs this one.
  const laptop = laptops.find(({ status }) => status === "here") ?? laptops[0];
  return { songs, folder: folderState, laptops, laptop: laptop ?? { status: "never seen" } };
});

export const getSong = createServerFn({ method: "GET" })
  .validator(text)
  .handler(({ data }) => armonic().library.song(data));

/** What the study view has to know before it can play a finished song. */
export const getRecording = createServerFn({ method: "GET" })
  .validator(text)
  .handler(({ data }) => aboutRecording(data));

export const tryAgain = createServerFn({ method: "POST" })
  .validator(text)
  .handler(({ data }) => armonic().library.setProblem(data, null));

export const renameSong = createServerFn({ method: "POST" })
  .validator((value: unknown) => {
    const { id, title } = Object(value);
    return { id: text(id), title: text(title) };
  })
  .handler(({ data }) => armonic().library.rename(data.id, data.title));

export const deleteSong = createServerFn({ method: "POST" })
  .validator(text)
  .handler(({ data }) => armonic().library.delete(data));

export const getSettings = createServerFn({ method: "GET" }).handler(async () => {
  const { folder, copies } = armonic();
  const state = await folder.state();
  return {
    folder: state,
    freeSpace: state.status === "ready" ? await freeSpace(state.path) : undefined,
    lastCopy: (await copies.days()).at(-1),
  };
});

export const chooseFolder = createServerFn({ method: "POST" })
  .validator(text)
  .handler(({ data }) => armonic().chooseFolder(data));
