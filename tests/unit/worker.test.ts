import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PROTOCOL } from "~/server/processing";
import { RESULTS } from "~/songs/song";

const read = (file: string) => readFileSync(`worker/armonic_worker/${file}`, "utf8");

describe("the worker on the laptop", () => {
  it("speaks the same language as the app", () => {
    expect(read("server.py")).toContain(`\nPROTOCOL = ${PROTOCOL}\n`);
  });

  it("hands in the files that the app expects", () => {
    const [, results = ""] = read("__main__.py").match(/^RESULTS = (.*)$/m) ?? [];
    expect(JSON.parse(results)).toEqual(RESULTS);
  });
});

it("a PR can only be merged after every check, the one with the real models too", () => {
  const checks = readFileSync(".github/workflows/checks.yml", "utf8");
  const jobs = [...checks.matchAll(/^ {2}([\w-]+):\n {4}name:/gm)].map(([, job]) => job);
  const [, needed = ""] = checks.match(/^ {2}all:\n(?: {4}.*\n)*? {4}needs: \[(.*)\]/m) ?? [];
  // The merge rules only ask for "all", and publishing happens after the merge.
  expect(needed.split(", ").sort()).toEqual(
    jobs.filter((job) => job !== "all" && job !== "publish").sort(),
  );
  expect(jobs).toContain("models");
});
