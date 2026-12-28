import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Mixer } from "~/audio/mixer";

class FakeGain {
  gain: { value: number; end: number };
  constructor(_context: unknown, { gain }: { gain: number }) {
    const self = { value: gain, end: gain };
    this.gain = Object.assign(self, {
      cancelScheduledValues: () => {},
      setValueAtTime: () => {},
      linearRampToValueAtTime: (value: number) => {
        self.end = value;
      },
    });
  }
  connect() {}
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
  (mixer.input(sound) as unknown as FakeGain).gain.end;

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
