import { describe, expect, it } from "vitest";
import { isFromLaptop } from "~/server/laptop-key";

const asks = (authorization: string | undefined, key: string | undefined) =>
  isFromLaptop(new Headers(authorization ? { authorization } : {}), key);

describe("the laptop's key", () => {
  it("lets the laptop in, and nobody else", () => {
    expect(asks("Bearer secret", "secret")).toBe(true);
    for (const wrong of [
      undefined,
      "",
      "secret",
      "Bearer",
      "Bearer ",
      "Bearer Secret",
      "Basic secret",
    ]) {
      expect(asks(wrong, "secret"), String(wrong)).toBe(false);
    }
  });

  it("lets nobody in if the server has none", () => {
    expect(asks("Bearer ", undefined)).toBe(false);
    expect(asks("Bearer undefined", undefined)).toBe(false);
    expect(asks("Bearer x", "")).toBe(false);
  });
});
