import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(file, "utf8");

describe("All UI elements except for the non-framework dependent piano engine must employ shadcn", () => {
  const OWN = {
    button: `export const New = () => <button type="button">Play</button>;\n`,
    slider: `export const New = () => <input type="range" aria-label="Volume" />;\n`,
    "progress bar": `export const New = () => <progress value={1} aria-label="Loaded" />;\n`,
    "group of buttons": `export const New = () => <fieldset>Play</fieldset>;\n`,
    "part of Base UI": `import { Popover } from "@base-ui/react/popover";\nexport { Popover };\n`,
  };
  const names = Object.keys(OWN);
  let project: string;
  let findings: { category: string; message: string; file: string }[];

  // A project with Armonic's own rules, and with each of these in two places
  beforeAll(() => {
    project = mkdtempSync(join(tmpdir(), "armonic-rules-"));
    cpSync("biome.json", join(project, "biome.json"));
    for (const folder of ["src/components", "src/components/ui"]) {
      mkdirSync(join(project, folder), { recursive: true });
      for (const [i, code] of Object.values(OWN).entries()) {
        writeFileSync(join(project, folder, `new-${i}.tsx`), code);
      }
    }
    const biome = resolve("node_modules/@biomejs/biome/bin/biome");
    const options = ["lint", "--reporter=json", "--vcs-enabled=false"];
    const { stdout } = spawnSync(process.execPath, [biome, ...options], {
      cwd: project,
      encoding: "utf8",
    });
    const { diagnostics } = JSON.parse(stdout) as {
      diagnostics: { category: string; message: string; location: { path: string } }[];
    };
    findings = diagnostics.map(({ category, message, location }) => {
      return { category, message, file: location.path.replaceAll("\\", "/") };
    });
  }, 30_000);
  afterAll(() => rmSync(project, { recursive: true, force: true }));

  it.each(names)("doesn't let the app have a %s of its own", (name) => {
    const file = `new-${names.indexOf(name)}.tsx`;
    expect(findings).toContainEqual({
      file: `src/components/${file}`,
      category: expect.stringContaining("noRestricted"),
      message: expect.any(String),
    });
    // What comes from shadcn is made of the same things.
    const inShadcn = findings.filter((one) => one.file === `src/components/ui/${file}`);
    expect(inShadcn.map(({ category }) => category).join()).not.toContain("noRestricted");
  });

  it("only makes an exception for the piano", () => {
    const exceptions = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".tsx"))
      .filter((file) => read(join("src", file)).includes("noRestricted"));
    expect(exceptions.map((file) => file.replaceAll("\\", "/"))).toEqual([
      "components/piano-keyboard.tsx",
    ]);
  });
});

/**
 * Every agent follows the skill, so nobody may change it here. This is the checksum that git has for
 * its folder in shadcn's own repo, at the commit in skills-lock.json. After an update, ask shadcn:
 * gh api "repos/shadcn-ui/ui/git/trees/<commit>:skills/shadcn" --jq .sha
 */
const PUBLISHED = {
  commit: "00d00f6a6c64c5854dcfa5be1351d9f00c57383c",
  folder: "b43c780b77afe0c72eb7579295d52f388be29b88",
};

describe("The project is set up with the shadcn skill for agents", () => {
  it("has it where agents look for it", () => {
    expect(read(".claude/skills/shadcn/SKILL.md")).toMatch(/^---\nname: shadcn\n/);
  });

  it("has every file of it exactly as shadcn published it", () => {
    const { source, commit } = JSON.parse(read("skills-lock.json")).skills.shadcn;
    const ask = ["write-tree", "--prefix=.claude/skills/shadcn/"];
    const folder = execFileSync("git", ask, { encoding: "utf8" }).trim();
    expect({ source, commit, folder }).toEqual({ source: "shadcn-ui/ui", ...PUBLISHED });
  });

  it("has what the skill reads before it says anything", () => {
    const { style, tailwind, aliases } = JSON.parse(read("components.json"));
    expect(style).toMatch(/^base-/);
    expect(read(tailwind.css)).toContain("@theme inline");
    expect(readdirSync(aliases.ui.replace("~", "src"))).toContain("button.tsx");
  });

  it("tells every agent to use it", () => {
    expect(read("CLAUDE.md")).toContain("`shadcn` skill");
  });
});
