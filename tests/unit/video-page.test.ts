import { describe, expect, it } from "vitest";
import { commentWithLink, videoPage } from "../../scripts/video-page.mjs";

const pr = { number: "7", commit: "abc1234def" };
const scenes = [
  { title: "I hear a note", startsAt: 0 },
  { title: 'Loud & soft, as in <b>"forte"</b>', startsAt: 12.5 },
];

describe("the page with a PR's videos", () => {
  it("lets me jump to every criterion", () => {
    const page = videoPage({ pr, scenes });
    expect(page).toContain('data-at="0">I hear a note<');
    expect(page).toContain('data-at="12.5"');
    expect(page).toContain("new-tests.mp4?v=abc1234");
    expect(page).toContain("tour.mp4?v=abc1234");
  });

  it("shows titles as text, whatever they contain", () => {
    expect(videoPage({ pr, scenes })).toContain("Loud &amp; soft, as in &lt;b&gt;");
  });

  it("only shows the tour when a PR adds no tests", () => {
    const page = videoPage({ pr, scenes: [] });
    expect(page).not.toContain("new-tests.mp4");
    expect(page).toContain("tour.mp4");
  });

  it("is linked from a comment that names what's new", () => {
    const comment = commentWithLink({ pr, scenes });
    expect(comment.startsWith("<!-- videos -->")).toBe(true);
    expect(comment).toContain("https://freestingo.github.io/armonic/pr-7/?v=abc1234");
    expect(comment).toContain("1. I hear a note");
  });
});
