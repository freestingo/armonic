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
