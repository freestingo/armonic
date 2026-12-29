import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const styles = readFileSync("src/styles.css", "utf8");
const components = readdirSync("src", { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".tsx"))
  .map((file) => readFileSync(join("src", file), "utf8"))
  .join("\n");

/** Every colour that shadcn's components know: https://ui.shadcn.com/docs/theming#theme-tokens */
const PAIRS = ["card", "popover", "primary", "secondary", "muted", "accent", "sidebar"];
const COLOURS = [
  ...["background", "foreground", "destructive", "border", "input", "ring"],
  ...PAIRS.flatMap((name) => [name, `${name}-foreground`]),
  ...["sidebar-primary", "sidebar-accent"].flatMap((name) => [name, `${name}-foreground`]),
  ...["sidebar-border", "sidebar-ring", "chart-1", "chart-2", "chart-3", "chart-4", "chart-5"],
];

describe("the colours", () => {
  it("has every one that a component uses. Without that, a marked entry of a menu would look like the others", () => {
    const used = COLOURS.filter((name) =>
      new RegExp(`[a-z]-${name}(?![\\w-])|var\\(--${name}\\)`).test(components),
    );
    expect(used).toEqual(expect.arrayContaining(["accent", "accent-foreground", "secondary"]));
    expect(used.filter((name) => !styles.includes(`  --${name}: `))).toEqual([]);
    expect(used.filter((name) => !styles.includes(`  --color-${name}: var(--${name});`))).toEqual(
      [],
    );
  });
});
