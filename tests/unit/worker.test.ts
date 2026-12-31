import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PROTOCOL } from "~/server/processing";
import { RESULTS } from "~/songs/song";

const read = (file: string) => readFileSync(`worker/armonic_worker/${file}`, "utf8");

describe("the worker on the laptop", () => {
  it("speaks the same language as the app", () => {
    expect(read("server.py")).toContain(`\nPROTOCOL = ${PROTOCOL}\n`);
  });

  it("knows every file that the app asks for", () => {
    const makers = read("recording.py") + read("transcription.py");
    for (const name of Object.values(RESULTS).flatMap((steps) => Object.values(steps).flat())) {
      expect(makers).toContain(`"${name}"`);
    }
  });
});

describe("the checks on GitHub", () => {
  const checks = readFileSync(".github/workflows/checks.yml", "utf8");
  const jobs = [...checks.matchAll(/^ {2}([\w-]+):\n {4}name:/gm)].map(([, job]) => job);
  const neededBy = (job: string) =>
    new RegExp(`^ {2}${job}:\\n(?: {4}.*\\n)*? {4}needs: \\[(.*)\\]`, "m")
      .exec(checks)?.[1]
      ?.split(", ")
      .sort();

  it("a PR can only be merged after every check, the one with the real models too", () => {
    // The merge rules only ask for "all", and publishing happens after the merge.
    const publishing = ["publish", "publish-worker", "publish-nvidia"];
    expect(neededBy("all")).toEqual(
      jobs.filter((job) => job && job !== "all" && !publishing.includes(job)).sort(),
    );
    expect(jobs).toContain("models");
    expect(jobs).toContain("nvidia");
  });

  it("a worker is only published after every check, the one with the real models too", () => {
    expect(neededBy("publish-worker")).toEqual(["app", "code", "models"]);
    expect(neededBy("publish-nvidia")).toEqual(["app", "code", "models", "nvidia"]);
  });
});
