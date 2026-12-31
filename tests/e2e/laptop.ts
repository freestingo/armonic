import { setTimeout as sleep } from "node:timers/promises";

type Step = { song: string; stage: "separate" | "transcribe"; recording: string; seconds: number };
type Options = {
  protocol?: number;
  key?: string;
  /** What its owner has called it. The first workers had no name. */
  name?: string;
  hasCard?: boolean;
};

/** The key that the test's Armonic expects from its laptop. */
export const KEY = "the-key-of-the-test";

/**
 * Stands in for the laptop. It speaks the same language as the real worker, but the results
 * were prepared in advance, and the test decides how fast it is and when it fails or vanishes.
 */
export function standInLaptop(
  armonic: string,
  { protocol = 2, key = KEY, name, hasCard = false }: Options = {},
) {
  let step: Step | undefined;
  let asking = false;
  const headers = {
    authorization: `Bearer ${key}`,
    "content-type": "application/json",
    ...(name && { "laptop-name": encodeURIComponent(name) }),
    ...(hasCard && { "laptop-card": "yes" }),
  };

  const send = (path: string, init: { method?: string; json?: unknown; body?: Uint8Array } = {}) =>
    fetch(`${armonic}/api/laptop${path}`, {
      method: init.method ?? "POST",
      headers,
      body: bodyOf(init),
    });

  const laptop = {
    /** Every step it was given so far, such as "separate". */
    given: [] as string[],
    /** How often it has asked for work, and got an answer. */
    asked: 0,
    /** Whether another program needs its graphics card. Then it goes on asking, but says so. */
    isBusy: false,
    send,

    /** Asks for work, again and again, until there is some. */
    async takeStep() {
      asking = true;
      step = undefined;
      while (asking && !step) {
        const json = { protocol, busy: laptop.isBusy };
        const answer = await send("/work", { json }).catch(() => undefined);
        laptop.asked += answer ? 1 : 0;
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

    /** Hands in some prepared results, but the step isn't over yet. */
    async handIn(results: Record<string, Uint8Array>) {
      for (const [file, body] of Object.entries(results)) {
        await isDone(send(`/songs/${step?.song}/${file}`, { method: "PUT", body }));
      }
    },

    /** Hands in the prepared results of a step, or the rest of them. */
    async finishStep(results: Record<string, Uint8Array>) {
      await laptop.handIn(results);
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
