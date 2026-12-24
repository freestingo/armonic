import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchPatiently } from "~/piano/fetch-patiently";

const hiccup = () => Promise.reject(new TypeError("Failed to fetch"));
const success = () => Promise.resolve(new Response("sound"));
const answers = (...results: (() => Promise<Response>)[]) => {
  const fetch = vi.fn<() => Promise<Response>>();
  for (const result of results) {
    fetch.mockImplementationOnce(result);
  }
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

describe("fetching a recording", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("survives a connection that drops twice, such as when a laptop changes networks", async () => {
    const fetch = answers(hiccup, hiccup, success);
    const data = await fetchPatiently("/sound", { pause: 1 });
    expect(new TextDecoder().decode(data)).toBe("sound");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("gives up after three attempts, so that the page can say so", async () => {
    const fetch = answers(hiccup, hiccup, hiccup, success);
    await expect(fetchPatiently("/sound", { pause: 1 })).rejects.toThrow("Failed to fetch");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("doesn't take an error page for a recording", async () => {
    const missing = () => Promise.resolve(new Response("Not found", { status: 404 }));
    answers(missing, missing, missing);
    await expect(fetchPatiently("/sound", { pause: 1 })).rejects.toThrow("404");
  });

  it("stops trying when the page no longer needs it", async () => {
    const abort = new AbortController();
    const fetch = answers(() => {
      abort.abort();
      return hiccup();
    }, success);
    await expect(fetchPatiently("/sound", { pause: 1, signal: abort.signal })).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
