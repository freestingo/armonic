import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("package.json only contains exact versions", () => {
  const { dependencies, devDependencies } = JSON.parse(readFileSync("package.json", "utf8"));
  const loose = Object.entries<string>({ ...dependencies, ...devDependencies }).filter(
    ([, version]) => !/^\d+\.\d+\.\d+$/.test(version),
  );
  expect(loose).toEqual([]);
});

it("GitHub workflows only use actions pinned to an exact commit", () => {
  const folder = ".github/workflows";
  const loose = readdirSync(folder).flatMap((file) =>
    [...readFileSync(`${folder}/${file}`, "utf8").matchAll(/uses:\s*(\S+)/g)]
      .map((match) => match[1] ?? "")
      .filter((action) => !action.startsWith("./") && !/@[0-9a-f]{40}$/.test(action)),
  );
  expect(loose).toEqual([]);
});
