import { describe, expect, it } from "vitest";
import { appVersion } from "~/server/version";

describe("appVersion", () => {
  it("is the version the image was built with", () => {
    expect(appVersion({ APP_VERSION: "abc1234" })).toBe("abc1234");
  });

  it.each([undefined, "", "  "])("is 'development' when none was set (%j)", (value) => {
    expect(appVersion({ APP_VERSION: value })).toBe("development");
  });
});
