import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Uploads } from "~/songs/uploads";

/** Stands in for the browser's connection. The test decides what happens to it. */
class FakeRequest extends EventTarget {
  static latest: FakeRequest;
  readonly upload = new EventTarget();
  status = 0;
  responseText = "";
  address = "";
  constructor() {
    super();
    FakeRequest.latest = this;
  }
  open(_method: string, address: string) {
    this.address = address;
  }
  setRequestHeader() {}
  send() {}
  abort() {
    this.dispatchEvent(new Event("abort"));
  }
  sent(loaded: number) {
    this.upload.dispatchEvent(Object.assign(new Event("progress"), { loaded }));
  }
  answer(status: number, text: string) {
    Object.assign(this, { status, responseText: text });
    this.dispatchEvent(new Event("load"));
  }
}

const file = new File([new Uint8Array(1000)], "Night & day.mp3");
let uploads: Uploads;
beforeEach(() => {
  vi.stubGlobal("XMLHttpRequest", FakeRequest);
  uploads = new Uploads();
  uploads.start({ file, title: "Night & day", kind: "solo" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const settled = () => vi.waitFor(() => expect(uploads.all()[0]?.problem).toBeDefined());

describe("an upload", () => {
  it("shows how much has been sent, and goes once the song is in the list", async () => {
    expect(FakeRequest.latest.address).toBe("/api/songs?name=Night+%26+day.mp3&kind=solo");
    FakeRequest.latest.sent(250);
    expect(uploads.all()).toMatchObject([{ title: "Night & day", share: 0.25 }]);
    let listIsUpToDate = () => {};
    uploads.onArrival = () =>
      new Promise((resolve) => {
        listIsUpToDate = resolve;
      });
    FakeRequest.latest.answer(201, "{}");
    await new Promise((resolve) => setTimeout(resolve));
    expect(uploads.all()).toHaveLength(1);
    listIsUpToDate();
    await vi.waitFor(() => expect(uploads.all()).toEqual([]));
  });

  it("can be tried again from the start after the connection broke", async () => {
    FakeRequest.latest.sent(600);
    FakeRequest.latest.dispatchEvent(new Event("error"));
    await settled();
    expect(uploads.all()).toMatchObject([
      { problem: "The connection broke, so the song wasn't added." },
    ]);
    const [{ id } = { id: 0 }] = uploads.all();
    uploads.tryAgain(id);
    expect(uploads.all()).toEqual([{ id, title: "Night & day", share: 0, problem: undefined }]);
    FakeRequest.latest.answer(201, "{}");
    await vi.waitFor(() => expect(uploads.all()).toEqual([]));
  });

  it("counts as broken after a minute without any progress", async () => {
    vi.useFakeTimers();
    uploads.start({ file, title: "Another one", kind: "mix" });
    for (let i = 1; i <= 5; i++) {
      await vi.advanceTimersByTimeAsync(50_000);
      FakeRequest.latest.sent(i * 100);
    }
    expect(uploads.all()[1]).not.toHaveProperty("problem");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(uploads.all()[1]).toMatchObject({
      problem: "The connection broke, so the song wasn't added.",
    });
  });

  it("shows why Armonic refused it", async () => {
    FakeRequest.latest.answer(503, JSON.stringify({ problem: "The drive is full." }));
    await settled();
    expect(uploads.all()).toMatchObject([{ problem: "The drive is full." }]);
  });

  it("says that Armonic can't be reached if something else answers in its place", async () => {
    FakeRequest.latest.answer(502, "<html>Bad gateway</html>");
    await settled();
    expect(uploads.all()[0]?.problem).toContain("can't be reached");
  });

  it("is gone when someone stops it, and says nothing about a broken connection", async () => {
    const abort = vi.spyOn(FakeRequest.latest, "abort");
    uploads.remove(uploads.all()[0]?.id ?? 0);
    expect(abort).toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve));
    expect(uploads.all()).toEqual([]);
  });
});
