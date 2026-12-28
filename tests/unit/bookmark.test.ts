import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Bookmark, bookmarkIn, forget, openSong, remember } from "~/music/bookmark";

const HERE: Bookmark = {
  ...{ place: 61.5, speed: 0.5, repeats: true },
  marks: { start: 60, end: 70 },
};
let saved: Map<string, string>;
beforeEach(() => {
  saved = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => saved.get(name) ?? null,
    setItem: (name: string, value: string) => saved.set(name, value),
    removeItem: (name: string) => saved.delete(name),
  });
});
afterEach(() => vi.unstubAllGlobals());

it("remembers the place, the speed and the passage of the song that's open", () => {
  expect([openSong(), bookmarkIn("a")]).toEqual([undefined, undefined]);
  remember("a", HERE);
  expect([openSong(), bookmarkIn("a")]).toEqual(["a", HERE]);
  expect(bookmarkIn("b")).toBeUndefined();
  remember("b", { ...HERE, marks: { start: 3 }, repeats: false });
  expect([openSong(), bookmarkIn("a")]).toEqual(["b", undefined]);
  expect(bookmarkIn("b")).toMatchObject({ marks: { start: 3 }, repeats: false });
  forget();
  expect([openSong(), bookmarkIn("b")]).toEqual([undefined, undefined]);
});

it.each([
  "nonsense",
  "null",
  "7",
  JSON.stringify({ song: "a" }),
  JSON.stringify({ song: "a", ...HERE, place: -1 }),
  JSON.stringify({ song: "a", ...HERE, place: "61" }),
  JSON.stringify({ song: "a", ...HERE, speed: 0 }),
  JSON.stringify({ song: "a", ...HERE, speed: 100 }),
  JSON.stringify({ song: "a", ...HERE, marks: { start: 70, end: 60 } }),
])("doesn't go anywhere with %s", (text) => {
  saved.set("open-song", text);
  expect(bookmarkIn("a")).toBeUndefined();
});

it("does without a browser that remembers nothing", () => {
  const refuse = () => {
    throw new Error("Access is denied");
  };
  vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
  remember("a", HERE);
  expect([openSong(), bookmarkIn("a")]).toEqual([undefined, undefined]);
  forget();
});
