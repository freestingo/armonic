import type { Page } from "@playwright/test";
import { FILMING } from "./film";
import { letTabsHide } from "./tabs";

type Options = {
  /** The switch on the side of the phone. */
  silentMode?: boolean;
  /** Whether the film says if the screen may go dark. Nobody could see it otherwise. */
  tellsAboutScreen?: boolean;
};

/**
 * Does to a page what an iPhone does. No test can call a real one or lock it, so this imitates what
 * WebKit's source says, and what the owner's iPhone has shown:
 *
 * - In silent mode, it mutes the sound that a page makes, unless the page asks for "playback".
 * - A call takes the sound away. During the call, nobody can wake it up. Afterwards, it only comes
 *   back by itself if the page hasn't put it to sleep.
 * - When someone locks the phone or opens another app, nobody sees the page any more. That also takes
 *   the sound away, but not from a page that has asked for "playback".
 * - Safari lets such a page go on for a moment. An app from the home screen stands still at once.
 * - The screen goes dark after a while, unless the page asks for the opposite.
 * - A page that nobody sees may be closed at any time, and doesn't hear about it.
 */
export async function imitateIPhone(page: Page, options: Options = {}) {
  await page.context().grantPermissions(["screen-wake-lock"]);
  const tabs = await letTabsHide(page);
  await page.addInitScript(actLikeIPhone, { ...options, isFilm: FILMING });
  /** The film shows what the phone does. Without it, nobody would know why the music stops. */
  const show = async (what?: { text: string; isDark: boolean }) => {
    if (FILMING) {
      await page.evaluate(drawPhone, what);
    }
  };
  const leave = async (text: string, hide: () => Promise<void>) => {
    await page.evaluate(() => window.iPhone.leavePage());
    await hide();
    await show({ text, isDark: true });
  };
  const comeBack = async () => {
    await show();
    await tabs.show();
  };
  return {
    /** Someone calls. The page stays visible, with the call on top of it. */
    async ring() {
      await show({ text: "Incoming call", isDark: false });
      await page.evaluate(() => window.iPhone.takeSound());
    },
    async hangUp() {
      await show();
      await page.evaluate(() => window.iPhone.giveSoundBack());
    },
    /** The page is open in Safari. */
    lock: () => leave("The phone is locked", tabs.hide),
    unlock: comeBack,
    /** Armonic was opened from the home screen. */
    openAnotherApp: () => leave("Another app", tabs.hideAndStandStill),
    comeBack,
    /** Whether the page keeps the screen from going dark. */
    keepsScreenOn: () => page.evaluate(() => window.iPhone.keepsScreenOn()),
    /**
     * While nobody looks, the phone needs its memory for something else, and closes the page. Whoever
     * comes back sees it load again.
     */
    async closeAndLoadAgain() {
      await page.evaluate(() => window.iPhone.tellNothing());
      await page.goto(page.url());
    },
  };
}

declare global {
  interface Window {
    iPhone: {
      takeSound(): Promise<void>;
      giveSoundBack(): Promise<void>;
      leavePage(): Promise<void>;
      keepsScreenOn(): boolean;
      tellNothing(): void;
    };
  }
}

/** Runs in the page, before the app's own code, but after the recorder of the sound. */
function actLikeIPhone({ silentMode, tellsAboutScreen, isFilm }: Options & { isFilm: boolean }) {
  let kind = "auto";
  const outputs = new Map<BaseAudioContext, GainNode>();
  const flipSwitch = () => {
    for (const { gain } of outputs.values()) {
      gain.value = silentMode && kind !== "playback" ? 0 : 1;
    }
  };
  const session = {
    get type() {
      return kind;
    },
    set type(next: string) {
      kind = next;
      flipSwitch();
    },
  };
  Object.defineProperty(navigator, "audioSession", { value: session });

  // Everything that a page plays goes through the switch for the silent mode.
  const connect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => AudioNode;
  AudioNode.prototype.connect = function (this: AudioNode, ...[target, ...more]: unknown[]) {
    const { context } = this;
    if (!(context instanceof AudioContext) || target !== context.destination) {
      return connect.call(this, target, ...more);
    }
    let output = outputs.get(context);
    if (!output) {
      output = new GainNode(context);
      outputs.set(context, output);
      connect.call(output, target);
      flipSwitch();
    }
    connect.call(this, output, ...more);
    return target;
  } as typeof AudioNode.prototype.connect;

  let isInCall = false;
  const sounds: Sound[] = [];
  class Sound extends AudioContext {
    #isTaken = false;
    /** The page itself has put it to sleep. */
    #sleeps = false;
    readonly #waiting: (() => void)[] = [];

    constructor(options?: AudioContextOptions) {
      super(options);
      sounds.push(this);
    }

    override get state() {
      return this.#isTaken ? "interrupted" : super.state;
    }

    override async suspend() {
      this.#sleeps = true;
      if (!this.#isTaken) {
        await super.suspend();
      }
    }

    override async resume() {
      this.#sleeps = false;
      if (isInCall) {
        await new Promise<void>((over) => this.#waiting.push(over));
      }
      this.#isTaken = false;
      await super.resume();
    }

    async take() {
      if (super.state === "running") {
        this.#isTaken = true;
        await super.suspend();
      }
    }

    async giveBack() {
      if (this.#waiting.length > 0) {
        for (const goOn of this.#waiting.splice(0)) {
          goOn();
        }
      } else if (this.#isTaken) {
        this.#isTaken = false;
        if (this.#sleeps) {
          this.dispatchEvent(new Event("statechange"));
        } else {
          await super.resume();
        }
      }
    }
  }
  window.AudioContext = Sound;

  const locks = new Set<WakeLockSentinel>();
  /** What the phone does, in a corner of the film. */
  const tellViewer = () => {
    const screen = locks.size > 0 ? "The screen stays on" : "The screen may go dark";
    const text = silentMode ? "Silent mode is on" : tellsAboutScreen ? screen : "";
    if (!isFilm || !text || !document.body) {
      return;
    }
    const id = "state-of-the-phone";
    const sign = document.getElementById(id) ?? document.createElement("div");
    sign.id = id;
    sign.textContent = text;
    sign.style.cssText = `position: fixed; right: 12px; top: 112px; z-index: 9999; padding: 6px 14px;
      border-radius: 99px; background: #1c1c1e; color: white; font: 600 14px system-ui;
      pointer-events: none; opacity: ${silentMode || locks.size > 0 ? 1 : 0.6}`;
    document.documentElement.append(sign);
  };
  document.addEventListener("DOMContentLoaded", tellViewer);
  const request = WakeLock.prototype.request;
  WakeLock.prototype.request = async function (...kind) {
    if (document.hidden) {
      throw new DOMException("Document is hidden", "InvalidStateError");
    }
    const lock = await request.apply(this, kind);
    locks.add(lock);
    tellViewer();
    lock.addEventListener("release", () => {
      locks.delete(lock);
      tellViewer();
    });
    return lock;
  };

  let isGone = false;
  for (const event of ["pagehide", "beforeunload", "visibilitychange", "freeze"]) {
    const keepSecret = (event: Event) => isGone && event.stopImmediatePropagation();
    window.addEventListener(event, keepSecret, { capture: true });
  }

  window.iPhone = {
    async takeSound() {
      isInCall = true;
      await Promise.all(sounds.map((sound) => sound.take()));
    },
    async giveSoundBack() {
      isInCall = false;
      await Promise.all(sounds.map((sound) => sound.giveBack()));
    },
    async leavePage() {
      await Promise.all([...locks].map((lock) => lock.release()));
      if (kind !== "playback") {
        await Promise.all(sounds.map((sound) => sound.take()));
      }
    },
    keepsScreenOn: () => locks.size > 0,
    tellNothing() {
      isGone = true;
    },
  };
}

/** Runs in the page, and draws what the phone shows on top of it, or takes that away again. */
function drawPhone(what: { text: string; isDark: boolean } | undefined) {
  const id = "phone-in-the-film";
  document.getElementById(id)?.remove();
  if (!what) {
    return;
  }
  const picture = document.createElement("div");
  picture.id = id;
  picture.textContent = what.text;
  picture.style.cssText = `position: fixed; z-index: 9998; display: grid; place-items: center;
    color: white; font: 600 20px system-ui; pointer-events: none; ${
      what.isDark
        ? "inset: 0; background: black"
        : "inset: 55px 20% auto; height: 40px; border-radius: 20px; background: #1c1c1e"
    }`;
  document.documentElement.append(picture);
}
