import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

const NAME = "virtual:stretch-core";
const [FROM, TO] = ["var SignalsmithStretch = (() => {", "if (typeof exports === 'object'"];

/**
 * The library that changes the speed of sound only offers a ready-made player, which can't follow
 * a plan. So this takes the core out of its file, for Armonic's own player.
 */
export function stretchCore(): Plugin {
  return {
    name: "stretch-core",
    resolveId: (id) => (id === NAME ? `\0${NAME}` : undefined),
    load(id) {
      if (id !== `\0${NAME}`) {
        return undefined;
      }
      const file = readFileSync(new URL(import.meta.resolve("signalsmith-stretch")), "utf8");
      const [from, to] = [file.indexOf(FROM), file.indexOf(TO)];
      if (from < 0 || to < from) {
        throw new Error("signalsmith-stretch has changed, so its core can't be found any more");
      }
      return `${file.slice(from, to)}\nexport default SignalsmithStretch;`;
    },
  };
}
