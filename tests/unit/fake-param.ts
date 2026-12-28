type Change = { at: number; value: number; kind: "jump" | "line" | "curve"; pace: number };

/** A volume in the browser. It does what was planned for it, and a test can ask what it will be. */
export class FakeParam {
  readonly value: number;
  #plan: Change[] = [];

  constructor(value: number) {
    this.value = value;
  }

  cancelScheduledValues(from: number) {
    this.#plan = this.#plan.filter(({ at }) => at < from);
  }
  setValueAtTime(value: number, at: number) {
    this.#add({ at, value, kind: "jump", pace: 0 });
  }
  linearRampToValueAtTime(value: number, at: number) {
    this.#add({ at, value, kind: "line", pace: 0 });
  }
  setTargetAtTime(value: number, at: number, pace: number) {
    this.#add({ at, value, kind: "curve", pace });
  }
  #add(change: Change) {
    this.#plan = [...this.#plan, change].sort((a, b) => a.at - b.at);
  }

  at(time: number, plan = this.#plan): number {
    const index = plan.findLastIndex(({ at }) => at <= time);
    const [last, next] = [plan[index], plan[index + 1]];
    let now = last?.value ?? this.value;
    if (last?.kind === "curve") {
      const before = this.at(last.at, plan.slice(0, index));
      now += (before - last.value) * Math.exp((last.at - time) / last.pace);
    }
    const passed =
      next?.kind === "line" ? (time - (last?.at ?? 0)) / (next.at - (last?.at ?? 0)) : 0;
    return now + ((next?.value ?? now) - now) * passed;
  }
}
