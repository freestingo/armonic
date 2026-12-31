import { type SpawnOptionsWithoutStdio, spawn } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startFakeRegistry } from "./fake-registry";

const PACKAGE = "armonic-age-probe";
const SETTINGS = "pnpm-workspace.yaml";

let registry: Awaited<ReturnType<typeof startFakeRegistry>>;
beforeAll(async () => {
  registry = await startFakeRegistry(PACKAGE, { "1.0.0": 8, "1.1.0": 6 });
});
afterAll(() => registry.stop());

describe("Installing a package version that is less than a week old fails, unless it is listed as an exception", {
  timeout: 30_000,
}, () => {
  it("refuses to add a version published six days ago", async () => {
    await using project = await createProject();
    const result = await project.pnpm("add", `${PACKAGE}@1.1.0`);
    expect(result.output).toContain("minimumReleaseAge");
    expect(result.exitCode).not.toBe(0);
  });

  it("refuses a lockfile that already contains that version", async () => {
    await using project = await createProject();
    const ageRule = await readFile(project.path(SETTINGS), "utf8");
    await writeFile(project.path(SETTINGS), "minimumReleaseAge: 0\n");
    expect(await project.pnpm("add", `${PACKAGE}@1.1.0`)).toMatchObject({ exitCode: 0 });

    await writeFile(project.path(SETTINGS), ageRule);
    await rm(project.path("node_modules"), { recursive: true });
    const result = await project.pnpm("install", "--frozen-lockfile");
    expect(result.output).toContain("minimumReleaseAge");
    expect(result.exitCode).not.toBe(0);
  });

  it("installs a version published six days ago once it is listed as an exception", async () => {
    await using project = await createProject();
    await listAsException(project.path(SETTINGS), `${PACKAGE}@1.1.0`);
    const result = await project.pnpm("add", `${PACKAGE}@1.1.0`);
    expect(result, result.output).toMatchObject({ exitCode: 0 });
  });

  it("also holds for npx, which the skill for shadcn uses", async () => {
    await using project = await createProject();
    // The newest version that is old enough
    const latest = await project.npx(`${PACKAGE}@latest`);
    expect(latest.output).toContain("This is 1.0.0");
    const younger = await project.npx(`${PACKAGE}@1.1.0`);
    expect(younger.output).not.toContain("This is");
    expect(younger.exitCode).not.toBe(0);
  });

  it("installs a version published eight days ago", async () => {
    await using project = await createProject();
    const result = await project.pnpm("add", `${PACKAGE}@1.0.0`);
    expect(result, result.output).toMatchObject({ exitCode: 0 });
  });
});

async function listAsException(settingsPath: string, version: string) {
  const list = "minimumReleaseAgeExclude:";
  const entry = `${list}\n  - ${version} # needed for this test`;
  const settings = await readFile(settingsPath, "utf8");
  await writeFile(
    settingsPath,
    settings.includes(list) ? settings.replace(list, entry) : `${settings}\n${entry}\n`,
  );
}

/** An empty project with Armonic's own pnpm settings, using the fake registry. */
async function createProject() {
  const folder = await mkdtemp(join(tmpdir(), "armonic-age-"));
  const path = (name: string) => join(folder, name);
  await cp(SETTINGS, path(SETTINGS));
  await writeFile(path("package.json"), JSON.stringify({ name: "probe", private: true }));
  await writeFile(
    path(".npmrc"),
    `${await readFile(".npmrc", "utf8")}\nregistry=${registry.url}\n`,
  );
  // pnpm remembers when a version was published. Otherwise, it could believe a made-up server from
  // a few days ago that happened to have the same port.
  const own = ["--store-dir", path("store"), "--cache-dir", path("cache")];
  return {
    path,
    pnpm: (...args: string[]) => runPnpm(folder, [...args, ...own]),
    // On Windows, npx is a script, which only a shell can start. pnpm sets a registry too.
    npx: (command: string) =>
      run(`npx --yes ${command}`, [], {
        cwd: folder,
        shell: true,
        env: { npm_config_cache: path("cache"), npm_config_registry: registry.url },
      }),
    [Symbol.asyncDispose]: () => rm(folder, { recursive: true, force: true, maxRetries: 5 }),
  };
}

function runPnpm(cwd: string, args: string[]) {
  // The pnpm that started these tests is the version pinned in package.json.
  const pnpm = process.env.npm_execpath;
  if (!pnpm) {
    throw new Error("Run these tests with `pnpm test:packages`");
  }
  const [command, first] = /\.[cm]?js$/.test(pnpm) ? [process.execPath, [pnpm]] : [pnpm, []];
  return run(command, [...first, ...args], { cwd });
}

function run(command: string, args: string[], { env, ...options }: SpawnOptionsWithoutStdio) {
  return new Promise<{ exitCode: number | null; output: string }>((resolve, reject) => {
    const everything = { ...process.env, ...env, CI: "true" };
    const child = spawn(command, args, { ...options, env: everything });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    child.on("error", reject);
    child.on("close", (exitCode) => resolve({ exitCode, output }));
  });
}
