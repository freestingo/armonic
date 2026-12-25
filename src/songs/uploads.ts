import type { Kind } from "./song";

export type Upload = {
  id: number;
  title: string;
  /** How much has been sent, from 0 to 1. */
  share: number;
  /** Why it stopped, if it did. */
  problem?: string;
};
type Order = { file: File; title: string; kind: Kind };
type Result = { arrived: true } | { arrived: false; problem: string };

const BROKEN = "The connection broke, so the song wasn't added.";
/** A connection that stands still for this long isn't coming back. */
const PATIENCE = 60_000;

/** The songs that are on their way to Armonic. They go on while someone looks at another page. */
export class Uploads {
  #all: readonly Upload[] = [];
  #lastId = 0;
  readonly #orders = new Map<number, Order & { stop: () => void }>();
  readonly #listeners = new Set<() => void>();
  /** Updates the list of songs. Until that's done, the upload stays visible. */
  onArrival: () => Promise<void> = async () => {};

  readonly all = () => this.#all;

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  start(order: Order) {
    this.#lastId += 1;
    const id = this.#lastId;
    this.#set([...this.#all, { id, title: order.title, share: 0 }]);
    void this.#send(id, order);
  }

  tryAgain(id: number) {
    const order = this.#orders.get(id);
    if (order) {
      this.#change(id, { share: 0, problem: undefined });
      void this.#send(id, order);
    }
  }

  /** Stops an upload, or forgets one that has failed. */
  remove(id: number) {
    this.#orders.get(id)?.stop();
    this.#orders.delete(id);
    this.#set(this.#all.filter((upload) => upload.id !== id));
  }

  async #send(id: number, { file, title, kind }: Order) {
    const { result, stop } = send(file, kind, (share) => this.#change(id, { share }));
    this.#orders.set(id, { file, title, kind, stop });
    const answer = await result;
    if (!this.#orders.has(id)) {
      return; // Someone stopped it.
    }
    if (answer.arrived) {
      await this.onArrival();
      this.remove(id);
    } else {
      this.#change(id, { problem: answer.problem });
    }
  }

  #change(id: number, change: Partial<Upload>) {
    this.#set(this.#all.map((upload) => (upload.id === id ? { ...upload, ...change } : upload)));
  }

  #set(uploads: readonly Upload[]) {
    this.#all = uploads;
    for (const listener of this.#listeners) {
      listener();
    }
  }
}

/** Sends a file. This is an XMLHttpRequest because `fetch` doesn't say how much was sent. */
function send(file: File, kind: Kind, onProgress: (share: number) => void) {
  const request = new XMLHttpRequest();
  const result = new Promise<Result>((resolve) => {
    let patience: ReturnType<typeof setTimeout>;
    const stillAlive = () => {
      clearTimeout(patience);
      patience = setTimeout(() => request.abort(), PATIENCE);
    };
    const finish = (answer: Result) => {
      clearTimeout(patience);
      resolve(answer);
    };
    request.upload.addEventListener("progress", ({ loaded }) => {
      stillAlive();
      onProgress(loaded / file.size);
    });
    request.addEventListener("load", () => finish(read(request)));
    request.addEventListener("error", () => finish({ arrived: false, problem: BROKEN }));
    request.addEventListener("abort", () => finish({ arrived: false, problem: BROKEN }));
    stillAlive();
  });
  request.open("POST", `/api/songs?${new URLSearchParams({ name: file.name, kind })}`);
  request.setRequestHeader("content-type", "application/octet-stream");
  request.send(file);
  return { result, stop: () => request.abort() };
}

function read({ status, responseText }: XMLHttpRequest): Result {
  if (status === 201) {
    return { arrived: true };
  }
  try {
    return { arrived: false, problem: JSON.parse(responseText).problem ?? BROKEN };
  } catch {
    // Not from Armonic itself, for example while it's being updated.
    return { arrived: false, problem: "Armonic can't be reached, so the song wasn't added." };
  }
}

export const uploads = new Uploads();
