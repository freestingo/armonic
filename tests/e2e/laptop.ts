import { setTimeout as sleep } from "node:timers/promises";

type Step = { song: string; stage: "separate" | "transcribe"; recording: string; seconds: number };
type Options = { protocol?: number; key?: string };

/** The key that the test's Armonic expects from its laptop. */
export const KEY = "the-key-of-the-test";

/**
 * Stands in for the laptop. It speaks the same language as the real worker, but the results
 * were prepared in advance, and the test decides how fast it is and when it fails or vanishes.
 */
export function standInLaptop(armonic: string, { protocol = 1, key = KEY }: Options = {}) {
  let step: Step | undefined;
  let asking = false;

  const send = (path: string, init: { method?: string; json?: unknown; body?: Uint8Array } = {}) =>
    fetch(`${armonic}/api/laptop${path}`, {
      method: init.method ?? "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: bodyOf(init),
    });

  const laptop = {
    /** Every step it was given so far, such as "separate". */
    given: [] as string[],
    send,

    /** Asks for work, again and again, until there is some. */
    async takeStep() {
      asking = true;
      step = undefined;
      while (asking && !step) {
        const answer = await send("/work", { json: { protocol } }).catch(() => undefined);
        step = answer?.status === 200 ? await answer.json() : undefined;
        if (!step) {
          await sleep(100);
        }
      }
      if (step) {
        laptop.given.push(step.stage);
      }
      return step;
    },

    /** Says how far it is, as the real one does every few seconds. */
    report: (share: number, secondsLeft?: number) =>
      send(`/songs/${step?.song}/progress`, { json: { share, secondsLeft } }),

    /** Hands in the prepared results of a step. */
    async finishStep(results: Record<string, Uint8Array>) {
      for (const [name, body] of Object.entries(results)) {
        await isDone(send(`/songs/${step?.song}/${name}`, { method: "PUT", body }));
      }
      await isDone(send(`/songs/${step?.song}/finish`, { json: { stage: step?.stage } }));
    },

    fail: (reason: string) => send(`/songs/${step?.song}/fail`, { json: { reason } }),

    /** Falls asleep, or loses its connection. */
    vanish() {
      asking = false;
    },
  };
  return laptop;
}

async function isDone(answer: Promise<Response>) {
  const { status, url } = await answer;
  if (status !== 204) {
    throw new Error(`Armonic answered ${status} to ${new URL(url).pathname}`);
  }
}

function bodyOf({ method, json, body }: { method?: string; json?: unknown; body?: Uint8Array }) {
  if (method === "GET") {
    return undefined;
  }
  return body ? new Uint8Array(body) : JSON.stringify(json ?? {});
}
