import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const compose = readFileSync("deploy/compose.yaml", "utf8");
const update = readFileSync("deploy/update.sh", "utf8");

/** Other people's images that an installation uses. */
const imagesIn = (...files: string[]) =>
  [...files.join("\n").matchAll(/(?:image:|cosign=)\s*(?:&\w+ )?(\S+)/g)]
    .map((match) => match[1] ?? "")
    .filter((image) => !image.startsWith("*") && !image.startsWith("$"));
const hasExactVersion = (image: string) => /:\S+@sha256:[0-9a-f]{64}$/.test(image);
/** One service of a compose file. */
const serviceIn = (file: string, name: string) =>
  file.match(new RegExp(`^ {2}${name}:\\n([\\s\\S]*?)(?=^ {2}\\S|^\\S)`, "m"))?.[1] ?? "";

describe("the installation on a server", () => {
  it("opens no port and no public address, so that only Tailscale leads to Armonic", () => {
    expect(compose).not.toMatch(/^\s*["']?ports["']?:/m);
    expect(compose).not.toMatch(/network_mode:\s*["']?host/);
    expect(compose).not.toMatch(/funnel/i);
  });

  it("shows the app its own folders, and nothing else of the server", () => {
    const app = serviceIn(compose, "app");
    const volumes = app.match(/^ {4}volumes:\n((?: {6}.*\n)+)/m)?.[1] ?? "";
    const audio = app.match(/^ {6}AUDIO_ROOT: (\S+)$/m)?.[1];
    expect(audio).toMatch(/^\$\{AUDIO_ROOT:-\/opt\/armonic\/audio\}$/);
    expect([...volumes.matchAll(/^ {6}- (.*)$/gm)].map(([, volume]) => volume)).toEqual([
      "./armonic-data:/data",
      "./updates:/updates:ro",
      `${audio}:${audio}`,
    ]);
  });

  it("gives the laptop's key to the app, and keeps it to itself otherwise", () => {
    expect(compose.match(/LAPTOP_KEY/g)).toHaveLength(2);
    expect(compose).toContain("LAPTOP_KEY: $" + "{LAPTOP_KEY:-}");
    expect(update).toMatch(/chmod 600 \.env\n/);
    expect(update).not.toMatch(/say .*LAPTOP_KEY/);
  });

  it("is explained in the section that the app links to", () => {
    const [, section] =
      readFileSync("src/components/notices.tsx", "utf8").match(/docs\/install\.md#([a-z-]+)"/) ??
      [];
    const headings = [...readFileSync("docs/install.md", "utf8").matchAll(/^## (.+)$/gm)];
    expect(headings.map(([, heading]) => heading?.toLowerCase().replaceAll(" ", "-"))).toContain(
      section,
    );
  });

  it("looks for a new version often enough to have it within ten minutes", () => {
    const [, seconds] = compose.match(/sh update\.sh; sleep (\d+)/) ?? [];
    expect(Number(seconds)).toBeLessThanOrEqual(180);
  });

  it("only trusts versions signed by the workflow that publishes them, on main", () => {
    const [, workflow, branch] =
      update.match(/github\.com\/freestingo\/armonic\/(\S+\.yml)@refs\/heads\/(\w+) /) ?? [];
    expect(branch).toBe("main");
    expect(readFileSync(workflow ?? "", "utf8")).toContain("cosign sign");
  });

  it("uses exact versions of other people's images", () => {
    const images = imagesIn(compose, update);
    expect(images).toHaveLength(3);
    expect(images.filter((image) => !hasExactVersion(image))).toEqual([]);
  });
});

describe("the installation on a laptop", () => {
  const laptop = readFileSync("deploy/laptop/compose.yaml", "utf8");
  const withCard = readFileSync("deploy/laptop/compose.nvidia.yaml", "utf8");
  const updater = readFileSync("deploy/laptop/update.sh", "utf8");
  const guide = readFileSync("docs/install-laptop.md", "utf8");
  const worker = serviceIn(laptop, "worker");

  it("only trusts what the server trusts too, and checks it in the same way", () => {
    const trust = (script: string) => script.match(/^(signed_by|cosign)=.*$/gm);
    expect(trust(updater)).toHaveLength(2);
    expect(trust(updater)).toEqual(trust(update));
  });

  it("uses exact versions of other people's images", () => {
    const own = /^ghcr\.io\/freestingo\/armonic-worker:installed$/;
    const images = imagesIn(laptop, updater).filter((image) => !own.test(image));
    expect(images).toHaveLength(2);
    expect(images.filter((image) => !hasExactVersion(image))).toEqual([]);
  });

  it("starts exactly the version that the updater has checked, and never fetches another", () => {
    const [, image] = worker.match(/^ {4}image: (\S+)$/m) ?? [];
    expect(updater).toContain(`\ninstalled=${image}\n`);
    expect(worker).toContain("\n    pull_policy: never\n");
  });

  it("opens no port, and only lets the updater control Docker", () => {
    for (const file of [laptop, withCard]) {
      expect(file).not.toMatch(/^\s*["']?ports["']?:/m);
      expect(file).not.toMatch(/privileged/);
    }
    expect(laptop).not.toMatch(/network_mode/);
    expect((laptop + withCard).match(/docker\.sock:/g)).toHaveLength(1);
    expect(serviceIn(laptop, "updater")).toContain("docker.sock:");
  });

  it("doesn't let the worker use more cores than it has threads", () => {
    const [, cores] = worker.match(/^ {4}cpus: (.+)$/m) ?? [];
    expect(cores).toBe("$" + "{CORES:-3}");
    expect(worker).toContain(`\n      OMP_NUM_THREADS: ${cores}\n`);
  });

  it("starts together with Docker, both parts of it", () => {
    expect(laptop.match(/^ {4}restart: always$/gm)).toHaveLength(2);
  });

  it("has a guide that explains every setting and downloads every file", () => {
    const settings = [...(laptop + withCard).matchAll(/\$\{(\w+)/g)].map(([, name]) => name ?? "");
    expect([...new Set(settings)].sort()).toEqual([
      ...["ARMONIC_URL", "CORES", "LAPTOP_KEY", "LAPTOP_NAME", "MODELS_FOLDER"],
    ]);
    expect(settings.filter((name) => !guide.includes(name))).toEqual([]);
    for (const file of ["compose.yaml", "compose.nvidia.yaml", "update.sh"]) {
      expect(guide).toContain(`/freestingo/armonic/main/deploy/laptop/${file}\n`);
    }
  });
});

describe("the updates", () => {
  const checks = readFileSync(".github/workflows/checks.yml", "utf8");

  // Otherwise, an installation would keep its old version without a word.
  it.each([
    ["the server", "publish", update],
    ["the laptop", "publish-worker", readFileSync("deploy/laptop/update.sh", "utf8")],
    [
      "the laptop with a graphics card",
      "publish-nvidia",
      readFileSync("deploy/laptop/compose.nvidia.yaml", "utf8"),
    ],
  ])("%s looks for them where GitHub publishes them", (_, job, installation) => {
    const [, image] = serviceIn(checks, job).match(/^ {6}IMAGE: (\S+)$/m) ?? [];
    const [, latest] = serviceIn(checks, job).match(/^ {6}LATEST: (\S+)$/m) ?? [];
    const [, source] = installation.match(/UPDATES_FROM(?::-|: )([^\s}]+)/) ?? [];
    expect(source).toBe(`${image}:${latest}`);
  });
});
