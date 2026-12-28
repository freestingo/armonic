import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Mixer } from "~/audio/mixer";
import { FakeParam } from "./fake-param";

class FakeGain {
  readonly gain: FakeParam;
  constructor(_context: unknown, { gain }: { gain: number }) {
    this.gain = new FakeParam(gain);
  }
  outputs: unknown[] = [];
  connect(output: unknown) {
    this.outputs = [output];
  }
  disconnect() {
    this.outputs = [];
  }
}

let saved: Map<string, string>;
beforeEach(() => {
  saved = new Map();
  vi.stubGlobal("GainNode", FakeGain);
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => saved.get(name) ?? null,
    setItem: (name: string, value: string) => saved.set(name, value),
  });
});
afterEach(() => vi.unstubAllGlobals());

const start = () => new Mixer({ currentTime: 0 } as BaseAudioContext, {} as AudioNode);
const gain = (mixer: Mixer, sound: "backing" | "piano" | "original" | "midi") =>
  (mixer.input(sound) as unknown as FakeGain).gain.at(Number.POSITIVE_INFINITY);

describe("the volumes", () => {
  it("are all the same at first, with some room for the loudest moments", () => {
    const mixer = start();
    for (const sound of ["backing", "piano", "original", "midi"] as const) {
      expect(gain(mixer, sound), sound).toBeCloseTo(0.49);
    }
  });

  it("leave a recording exactly as it is at the top", () => {
    const mixer = start();
    mixer.change("original", { level: 100 });
    expect(gain(mixer, "original")).toBe(1);
  });

  it("change one sound and none of the others, from silence to full volume", () => {
    const mixer = start();
    const before = gain(mixer, "piano");
    mixer.change("backing", { level: 50 });
    expect([gain(mixer, "backing"), gain(mixer, "piano")]).toEqual([0.25, before]);
    mixer.change("backing", { level: 0 });
    expect(gain(mixer, "backing")).toBe(0);
  });

  it("change gradually, also if the browser tells the page the time a little late", () => {
    const context = { currentTime: 0 };
    const mixer = new Mixer(context as BaseAudioContext, {} as AudioNode);
    const midi = mixer.input("midi") as unknown as FakeGain;
    const heard = Array.from({ length: 300 }, (_, ms) => {
      context.currentTime = Math.max(0, ms - 12) / 1000;
      // The last click comes while the change before it is still going on.
      if ([50, 150, 160].includes(ms)) {
        mixer.change("midi", { isOn: !mixer.volumes().midi.isOn });
      }
      return midi.gain.at(ms / 1000);
    });
    expect([heard[50], heard[149], heard[299]]).toEqual([0.49, 0, 0].map((v) => expect.closeTo(v)));
    expect(Math.max(...heard.slice(150))).toBeGreaterThan(0.1);
    const steps = heard.map((value, i) => Math.abs(value - (heard[i - 1] ?? value)));
    expect(Math.max(...steps), "in a thousandth of a second").toBeLessThan(0.02);
  });

  it("stay where they are while a sound is off", () => {
    const mixer = start();
    const listener = vi.fn();
    const leave = mixer.subscribe(listener);
    mixer.change("midi", { level: 60 });
    mixer.change("midi", { isOn: false });
    expect([gain(mixer, "midi"), mixer.volumes().midi]).toEqual([0, { level: 60, isOn: false }]);
    mixer.change("midi", { isOn: true });
    expect(gain(mixer, "midi")).toBeCloseTo(0.36);
    expect(listener).toHaveBeenCalledTimes(3);
    leave();
    mixer.change("midi", { level: 10 });
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("are still there for the next song", () => {
    const first = start();
    first.change("piano", { level: 30 });
    first.change("midi", { isOn: false });
    const next = start();
    expect(next.volumes()).toEqual(first.volumes());
    expect([gain(next, "piano"), gain(next, "midi")]).toEqual([0.09, 0]);
  });

  it("let go of the speakers a moment after the song was closed, but not if it's open again", () => {
    vi.useFakeTimers();
    const speakers = {} as AudioNode;
    const mixer = new Mixer({ currentTime: 0 } as BaseAudioContext, speakers);
    const nodes = [mixer.keys, mixer.input("midi"), mixer.input("backing")];
    const outputs = () => nodes.flatMap((node) => (node as unknown as FakeGain).outputs);
    expect(outputs()).toEqual([]);
    mixer.open();
    expect(outputs()).toEqual([speakers, speakers, speakers]);
    mixer.close();
    vi.advanceTimersByTime(500);
    expect(outputs()).toHaveLength(3);
    mixer.open();
    vi.advanceTimersByTime(5000);
    expect(outputs()).toHaveLength(3);
    mixer.close();
    vi.advanceTimersByTime(5000);
    expect(outputs()).toEqual([]);
    vi.useRealTimers();
  });

  it.each([
    "nonsense",
    "null",
    "7",
    '{"midi":{"level":400,"isOn":true}}',
    '{"midi":{"level":"loud","isOn":true},"piano":null}',
  ])("aren't confused by whatever else was remembered, such as %s", (text) => {
    saved.set("volumes", text);
    expect(start().volumes().midi).toEqual({ level: 70, isOn: true });
  });

  it("work in a browser that doesn't remember anything", () => {
    const refuse = () => {
      throw new Error("Not allowed");
    };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse });
    const mixer = start();
    mixer.change("midi", { level: 10 });
    expect(mixer.volumes().midi.level).toBe(10);
  });
});
