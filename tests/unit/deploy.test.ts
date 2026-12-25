import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const compose = readFileSync("deploy/compose.yaml", "utf8");
const update = readFileSync("deploy/update.sh", "utf8");

describe("the installation on a server", () => {
  it("opens no port and no public address, so that only Tailscale leads to Armonic", () => {
    expect(compose).not.toMatch(/^\s*["']?ports["']?:/m);
    expect(compose).not.toMatch(/network_mode:\s*["']?host/);
    expect(compose).not.toMatch(/funnel/i);
  });

  it("shows the app its own folders, and nothing else of the server", () => {
    const app = compose.match(/^ {2}app:\n([\s\S]*?)(?=^ {2}\S|^\S)/m)?.[1] ?? "";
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
      readFileSync("src/components/songs.tsx", "utf8").match(/docs\/install\.md#([a-z-]+)"/) ?? [];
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
    const images = [...`${compose}\n${update}`.matchAll(/(?:image:|cosign=)\s*(?:&\w+ )?(\S+)/g)]
      .map((match) => match[1] ?? "")
      .filter((image) => !image.startsWith("*") && !image.startsWith("$"));
    expect(images).toHaveLength(3);
    expect(images.filter((image) => !/:\S+@sha256:[0-9a-f]{64}$/.test(image))).toEqual([]);
  });
});
