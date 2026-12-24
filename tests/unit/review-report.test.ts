import { describe, expect, it } from "vitest";
import { buildReport } from "../../.github/review/report.mjs";

const context = { sha: "abc1234def", runUrl: "https://example.test/run" };
const clean = {
  summary: "Adds a piano.",
  could_go_wrong: "Nothing stands out.",
  earlier: [],
  changes_to_checks: [],
  criteria: [{ criterion: "I hear a note", proof: "tests", why: "The test listens for it." }],
  findings: [],
};
const problem = (severity: string, title: string) => ({
  severity,
  title,
  explanation: "It breaks.",
  file: "src/piano.ts",
  line: 12,
});
const report = (review: unknown) => buildReport(JSON.stringify(review), context);

describe("the result of the AI review", () => {
  it("passes when nothing serious was found", () => {
    const result = report({ ...clean, findings: [problem("minor", "Typo")] });
    expect(result.state).toBe("success");
    expect(result.description).toBe("No serious problems");
    expect(result.body).toContain("Typo");
  });

  it("blocks the merge when one of the problems is serious", () => {
    const result = report({
      ...clean,
      findings: [problem("minor", "Typo"), problem("serious", "No sound")],
    });
    expect(result.state).toBe("failure");
    expect(result.description).toBe("1 serious problem");
    expect(result.body.indexOf("No sound")).toBeLessThan(result.body.indexOf("Typo"));
  });

  it("shows what happened to the problems from the last review", () => {
    const earlier = [{ problem: "No sound", outcome: "fixed", why: "The test hears it now." }];
    const result = report({ ...clean, earlier });
    expect(result.state).toBe("success");
    expect(result.body).toContain("**No sound.** Fixed. The test hears it now.");
  });

  it("blocks the merge while a problem from the last review is still there", () => {
    const earlier = [{ problem: "No sound", outcome: "still there", why: "Still silent." }];
    const result = report({ ...clean, earlier });
    expect(result.state).toBe("failure");
    expect(result.description).toBe("1 earlier problem is still there");
  });

  it("tells the owner to look when tests can't prove a criterion, and passes", () => {
    const criteria = [{ criterion: "It updates itself", proof: "owner", why: "Look at the VPS." }];
    const result = report({ ...clean, criteria });
    expect(result.state).toBe("success");
    expect(result.body).toContain("| It updates itself | Look for yourself | Look at the VPS. |");
  });

  it("blocks the merge when a claimed criterion isn't proven, even without a finding", () => {
    const criteria = [{ criterion: "I hear a note", proof: "missing", why: "Nothing listens." }];
    const result = report({ ...clean, criteria });
    expect(result.state).toBe("failure");
    expect(result.description).toBe("1 criterion isn't proven");
  });

  it.each([
    ["is empty", ""],
    ["is missing", undefined],
    ["isn't JSON", "Looks good to me!"],
    ["is incomplete", JSON.stringify({ summary: "Fine" })],
    [
      "has an unknown proof",
      JSON.stringify({ ...clean, criteria: [{ criterion: "?", proof: "?" }] }),
    ],
    ["has an unknown severity", JSON.stringify({ ...clean, findings: [problem("fine", "?")] })],
  ])("never passes when the review %s", (_, raw) => {
    const result = buildReport(raw, context);
    expect(result.state).toBe("error");
    expect(result.body).toContain("didn't finish");
  });

  it("doesn't notify strangers whose names appear in the text", () => {
    const result = report({ ...clean, summary: "Updates @playwright/test for @someone." });
    expect(result.body).not.toMatch(/@(playwright|someone)/);
  });

  it("keeps the status short enough for GitHub", () => {
    const findings = Array.from({ length: 200 }, (_, i) => problem("serious", `Problem ${i}`));
    expect(report({ ...clean, findings }).description.length).toBeLessThanOrEqual(140);
  });
});
