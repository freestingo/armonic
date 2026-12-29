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

const TYPESCRIPT = /\.tsx?$/;
/** What Biome formats and lints too. */
const OTHERS_FOR_BIOME = /\.(css|json|svg|webmanifest|ya?ml)$/;
/** Ruff formats and lints these, and ty checks their types. Ruff also checks the settings. */
const PYTHON = /^worker\/(.+\.py|pyproject\.toml)$/;
/** shfmt formats these, and ShellCheck lints them. */
const SHELL = /\.sh$|^\.githooks\//;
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

  // These two start the real tools, which takes a while on a busy computer.
  it("has Biome read every other file that it's meant for", { timeout: 30_000 }, () => {
    const biome = ["node_modules/@biomejs/biome/bin/biome", "check", "--verbose"];
    const { stdout } = spawnSync(process.execPath, biome, { encoding: "utf8" });
    const seen = [...stdout.matchAll(/^ {2}- (.+)$/gm)].map(([, one]) =>
      one?.replaceAll("\\", "/"),
    );
    const missing = filesLike(TYPESCRIPT, OTHERS_FOR_BIOME).filter((one) => !seen.includes(one));
    expect(missing).toEqual(["pnpm-lock.yaml", "src/routeTree.gen.ts"]);
  });

  it("checks the types of every file with TypeScript in it", { timeout: 30_000 }, () => {
    const tsc = ["node_modules/typescript/bin/tsc", "--listFilesOnly"];
    const seen = execFileSync(process.execPath, tsc, { encoding: "utf8", maxBuffer: 1 << 26 })
      .split(/\r?\n/)
      .map((file) => relative(process.cwd(), file).replaceAll("\\", "/"));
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
