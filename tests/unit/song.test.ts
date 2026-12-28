import { expect, it } from "vitest";
import { tidyTitle } from "~/songs/song";

it("cuts a title that's too long, but never through the middle of a character", () => {
  expect(tidyTitle("a".repeat(201))).toBe("a".repeat(200));
  expect(tidyTitle(`a${"🎹".repeat(300)}`)).toBe(`a${"🎹".repeat(199)}`);
  // If there's a space right at the end, it goes too.
  expect(tidyTitle(`${"a".repeat(199)} b`)).toBe("a".repeat(199));
});
