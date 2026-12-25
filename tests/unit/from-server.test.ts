import { afterEach, describe, expect, it, vi } from "vitest";
import { fromServer, OutOfReach } from "~/from-server";

afterEach(() => vi.unstubAllGlobals());

/** What comes back when the page asks whether Armonic is all right. */
const health = (status: number | "nothing") =>
  vi.stubGlobal("fetch", async () => {
    if (status === "nothing") {
      throw new TypeError("Failed to fetch");
    }
    return new Response(null, { status });
  });

describe("loading something from the server", () => {
  it.each(["nothing", 502, 503, 504] as const)(
    "says that Armonic is out of reach if the answer is %s",
    async (answer) => {
      health(answer);
      const load = vi.fn().mockRejectedValue(new Error("Invariant failed"));
      await expect(fromServer(load)).rejects.toBeInstanceOf(OutOfReach);
      expect(load).toHaveBeenCalledOnce();
    },
  );

  it.each([200, 500])("passes a real problem on if Armonic answers with %s", async (answer) => {
    health(answer);
    const load = vi.fn().mockRejectedValue(new Error("no such table: songs"));
    await expect(fromServer(load)).rejects.toThrow("no such table: songs");
  });

  it("gets it after all if Armonic is back just in time", async () => {
    health(200);
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error("Failed to fetch"))
      .mockResolvedValue("songs");
    expect(await fromServer(load)).toBe("songs");
  });

  it("asks nothing else if all is well", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await fromServer(async () => "songs")).toBe("songs");
    expect(fetch).not.toHaveBeenCalled();
  });
});
