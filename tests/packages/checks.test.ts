import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(file, "utf8");
const { scripts }: { scripts: Record<string, string> } = JSON.parse(read("package.json"));
const checks = Object.keys(scripts).filter((name) => name.startsWith("check:"));

const FILES = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
  encoding: "utf8",
})
  .split("\n")
  .filter(Boolean)
  // Skills for agents come from others, and stay exactly as they are.
  .filter((file) => !file.startsWith(".claude/skills/"));
const filesLike = (...kinds: RegExp[]) =>
  FILES.filter((file) => kinds.some((kind) => kind.test(file)));
/** What a program from a package says about the files that it takes care of, one in each line. */
const filesFrom = (program: string, ...options: string[]) =>
  spawnSync(process.execPath, [`node_modules/${program}`, ...options], {
    encoding: "utf8",
    maxBuffer: 1 << 26,
  })
    .stdout.split(/\r?\n/)
    .map((line) => relative(process.cwd(), line.replace(/^ {2}- /, "")).replaceAll("\\", "/"));

const TYPESCRIPT = /\.tsx?$/;
/** What Biome formats and lints too. */
const OTHERS_FOR_BIOME = /\.(css|json|svg|webmanifest|ya?ml)$/;
/** Ruff formats and lints these, and ty checks their types. dprint formats the settings, and Ruff checks them. */
const PYTHON = /^worker\/(.+\.py|pyproject\.toml)$/;
/** shfmt formats these, and ShellCheck lints them. */
const SHELL = /\.sh$|^\.githooks\//;
/** dprint formats these, and Docker checks them itself. */
const DOCKER = /(^|\/)Dockerfile$/;
/** Neither code nor settings with a language of their own. A new kind of file belongs here only if that's true for it. */
const NOT_CODE = [
  /\.md$/,
  /\.(flac|m4a|mid|mp3|mp4|ogg|png|wav)$/,
  /\.lock$/,
  /(^|\/)(LICENSE|CODEOWNERS|\.dockerignore|\.editorconfig|\.gitattributes|\.gitignore|\.node-version|\.npmrc)$/,
];

describe("All code must be automatically statically formatted, linted and checked", () => {
  it("knows how every file in the project gets checked", () => {
    const known = filesLike(TYPESCRIPT, OTHERS_FOR_BIOME, PYTHON, SHELL, DOCKER, ...NOT_CODE);
    expect(FILES.filter((file) => !known.includes(file))).toEqual([]);
  });

  it("lets Biome skip nothing but texts and what another tool has written", () => {
    const { files, linter, formatter } = JSON.parse(read("biome.json"));
    const skipped = ["!src/routeTree.gen.ts", "!.claude/skills", "!**/*.md"];
    expect(files.includes).toEqual(["**", ...skipped]);
    expect([linter.enabled, formatter.enabled, files.ignoreUnknown]).not.toContain(false);
  });

  it("switches no rule of Biome off for our own code, only for some files of shadcn", () => {
    const { overrides }: { overrides: { includes: string[] }[] } = JSON.parse(read("biome.json"));
    const places = overrides.flatMap(({ includes }) => includes);
    expect(places.filter((place) => !place.startsWith("src/components/ui/"))).toEqual([]);
  });

  // These start the real tools, which takes a while on a busy computer.
  it("has Biome read every other file that it's meant for", { timeout: 30_000 }, () => {
    const seen = filesFrom("@biomejs/biome/bin/biome", "check", "--verbose");
    const missing = filesLike(TYPESCRIPT, OTHERS_FOR_BIOME).filter((file) => !seen.includes(file));
    expect(missing).toEqual(["pnpm-lock.yaml", "src/routeTree.gen.ts"]);
  });

  it("has dprint format what Biome doesn't know", { timeout: 30_000 }, () => {
    const seen = filesFrom("dprint/bin.cjs", "file-paths");
    expect(filesLike(DOCKER, /\.toml$/).filter((file) => !seen.includes(file))).toEqual([]);
  });

  it("checks the types of every file with TypeScript in it", { timeout: 30_000 }, () => {
    const seen = filesFrom("typescript/bin/tsc", "--listFilesOnly");
    expect(filesLike(TYPESCRIPT).filter((file) => !seen.includes(file))).toEqual([]);
  });

  it("names every shell script and every Dockerfile, because their checks don't search for them", () => {
    for (const file of filesLike(SHELL)) {
      expect(scripts["check:shell"]?.split(" "), file).toContain(file);
    }
    const folders = filesLike(DOCKER).map((file) => file.replace(/\/?Dockerfile$/, "") || ".");
    expect(scripts["check:docker"]).toBe(
      folders.map((folder) => `docker build --check ${folder}`).join(" && "),
    );
  });

  it("runs every check on GitHub, for every PR", () => {
    const workflow = read(".github/workflows/checks.yml");
    expect(checks.length).toBeGreaterThan(4);
    expect(checks.filter((name) => !workflow.includes(`run: pnpm ${name}\n`))).toEqual([]);
  });

  it("runs all of them with one command. Only the worker has its own, because it takes minutes", () => {
    const together = scripts.check?.split(" && ") ?? [];
    expect(checks.filter((name) => !together.includes(`pnpm ${name}`))).toEqual(["check:worker"]);
  });
});
