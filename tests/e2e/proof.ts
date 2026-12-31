import type { Page } from "@playwright/test";
import { chooseRecording, releaseSeconds } from "~/piano/recordings";
import { type Accuracy, PASS_MARK } from "./accuracy";
import { FILMING } from "./film";
import type { Music, Note } from "./midi";
import type { sumOf, Tracks } from "./sum";

// What the tests of the real models have measured, as pictures with sound. They are only for the
// film, and do nothing otherwise.

const STYLE = `
  body { margin: 0; padding: 28px 40px; background: white; color: #18181b; font: 18px/1.45 system-ui, sans-serif; }
  h1 { margin: 0 0 2px; font-size: 25px; }
  p { margin: 0 0 10px; }
  .row { display: grid; grid-template-columns: 215px 1fr; align-items: center; opacity: 0.35; }
  .row.heard { opacity: 1; font-weight: 600; }
  td, th { padding: 1px 28px 1px 0; text-align: left; font-size: 16px; }
  pre { margin: 14px 0; font: 17px/1.7 ui-monospace, "DejaVu Sans Mono", monospace; white-space: pre-wrap; }`;

/** Shows both parts, plays them one after the other and together, and says what's left over. */
export async function showSum(
  page: Page,
  files: Tracks<Buffer>,
  sum: Awaited<ReturnType<typeof sumOf>>,
) {
  if (!FILMING) {
    return;
  }
  const rows = ["Original", "Backing track", "Isolated piano", "Original minus both"];
  await openProof(
    page,
    `<h1>Do the two parts add up to the original?</h1>
    <p>${(sum.moments * 2).toLocaleString("en")} numbers compared. Largest difference: <b>${sum.largestDifference}</b></p>
    ${rows.map((name) => `<div class="row"><span>${name}</span><canvas width="980" height="118"></canvas></div>`).join("")}
    <p id="now">&nbsp;</p>`,
  );
  const texts = Object.values(files).map((file) => file.toString("base64"));
  await page.evaluate(async (files) => {
    const context = new AudioContext({ sampleRate: 44_100 });
    const tracks = await Promise.all(
      files.map((file) =>
        context.decodeAudioData(Uint8Array.from(atob(file), (c) => c.charCodeAt(0)).buffer),
      ),
    );
    const sides = tracks.map((track) => track.getChannelData(0));
    const [original, backing, piano] = sides;
    const rest = original?.map((value, i) => value - (backing?.[i] ?? 0) - (piano?.[i] ?? 0));
    const rows = [...document.querySelectorAll(".row")];
    [...sides, rest].forEach((sound, row) => {
      const canvas = rows[row]?.querySelector("canvas");
      const pen = canvas?.getContext("2d");
      if (!canvas || !pen || !sound) {
        return;
      }
      pen.fillStyle = ["#52525b", "#0369a1", "#c2410c", "#15803d"][row] ?? "black";
      const step = sound.length / canvas.width;
      for (let x = 0; x < canvas.width; x++) {
        const part = sound.subarray(x * step, (x + 1) * step);
        const height = Math.max(1, part.reduce((max, v) => Math.max(max, Math.abs(v)), 0) * 116);
        pen.fillRect(x, 59 - height / 2, 1, height);
      }
    });
    const now = document.getElementById("now") as HTMLElement;
    for (const [text, heard] of [
      ["Now playing: the backing track", [1]],
      ["Now playing: the isolated piano", [2]],
      ["Now playing: both together, which is the original again", [1, 2]],
    ] as const) {
      now.textContent = text;
      rows.forEach((row, i) => {
        row.classList.toggle(
          "heard",
          heard.some((h) => h === i),
        );
      });
      const start = context.currentTime + 0.05;
      for (const track of heard) {
        const source = new AudioBufferSourceNode(context, { buffer: tracks[track] ?? null });
        source.connect(context.destination);
        source.start(start, 0, 4.8);
      }
      await new Promise((over) => setTimeout(over, 5100));
    }
    now.textContent = "Nothing is left over.";
    rows.forEach((row, i) => {
      row.classList.toggle("heard", i === 3);
    });
  }, texts);
  await page.waitForTimeout(2500);
}

type Result = {
  title: string;
  recording: Buffer;
  known: Music;
  found: Music;
  accuracy: Accuracy;
};

/**
 * Shows the notes that were played and found, for one song after the other. For the first one, it
 * also plays the recording and then the MIDI file.
 */
export async function showNotes(page: Page, results: Result[]) {
  if (!FILMING) {
    return;
  }
  // All of it happens on one page, because the film only has the sound of the last one.
  await openProof(page, "");
  for (const [index, result] of results.entries()) {
    await page.evaluate((content) => {
      const proof = document.getElementById("proof") as HTMLElement;
      proof.innerHTML = content;
    }, notesOf(result));
    if (index === 0) {
      await playNotes(page, result);
    }
    await page.waitForTimeout(index === 0 ? 500 : 5000);
  }
}

function notesOf({ title, known, found, accuracy }: Result): string {
  const played = known.notes.length;
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  const measured = [
    [
      "Notes found",
      `${accuracy.found.length} of ${played}`,
      `at least ${percent(PASS_MARK.found)}`,
    ],
    ["Notes invented", accuracy.invented.length, `at most ${percent(PASS_MARK.invented)}`],
    ["Early or late", `${accuracy.offBy.toFixed(1)} ms`, `at most ${PASS_MARK.offBy} ms`],
    ["Length", `${accuracy.lengthOffBy.toFixed(2)} s off`, `at most ${PASS_MARK.lengthOffBy} s`],
    ["Touch agrees", accuracy.touch.toFixed(2), `at least ${PASS_MARK.touch}`],
    ["Pedal is right", percent(accuracy.pedal), `at least ${percent(PASS_MARK.pedal)}`],
  ];
  const line = (cell: number) => measured.map((row) => `<td>${row[cell]}</td>`).join("");
  return `<h1>${title}: what was played, and what's in the MIDI file</h1>
    <table>
      <tr><td></td>${measured.map(([what]) => `<th>${what}</th>`).join("")}</tr>
      <tr><td>Measured</td>${line(1)}</tr>
      <tr><td>Pass mark</td>${line(2)}</tr>
    </table>
    ${picture(known, found, accuracy)}
    <p id="now">&nbsp;</p>`;
}

async function playNotes(page: Page, { recording, found }: Result) {
  const sounds = found.notes.map(({ key, velocity, start, end }) => {
    // While the pedal is down, a note rings on after its key was released.
    const pedal = found.pedal.find((down) => down.start <= end && end < down.end);
    const fade = releaseSeconds(key) / 5;
    return { ...chooseRecording(key, velocity), start, end: pedal?.end ?? end, fade };
  });
  await page.evaluate(
    async ({ recording, sounds, left, perSecond }) => {
      const context = new AudioContext();
      const bytes = Uint8Array.from(atob(recording), (c) => c.charCodeAt(0));
      const original = await context.decodeAudioData(bytes.buffer);
      const piano = new Map<string, AudioBuffer>();
      for (const { file } of sounds) {
        if (!piano.has(file)) {
          const answer = await fetch(`/piano/v1/${file}.ogg`);
          piano.set(file, await context.decodeAudioData(await answer.arrayBuffer()));
        }
      }
      const now = document.getElementById("now") as HTMLElement;
      const cursor = document.getElementById("cursor") as unknown as SVGLineElement;
      const follow = async (text: string, start: number) => {
        now.textContent = text;
        while (context.currentTime < start + 10) {
          const x = `${left + Math.max(0, context.currentTime - start) * perSecond}`;
          cursor.setAttribute("x1", x);
          cursor.setAttribute("x2", x);
          await new Promise(requestAnimationFrame);
        }
      };
      const first = context.currentTime + 0.2;
      const source = new AudioBufferSourceNode(context, { buffer: original });
      source.connect(context.destination);
      source.start(first);
      await follow("Now playing: the recording that was uploaded", first);

      const second = context.currentTime + 0.5;
      const all = new GainNode(context, { gain: 0.45 });
      all.connect(context.destination);
      for (const { file, speed, volume, start, end, fade } of sounds) {
        const buffer = piano.get(file) ?? null;
        const note = new AudioBufferSourceNode(context, { buffer, playbackRate: speed });
        const gain = new GainNode(context, { gain: volume });
        note.connect(gain).connect(all);
        note.start(second + start);
        gain.gain.setTargetAtTime(0, second + end, fade);
        note.stop(second + end + fade * 8);
      }
      await follow("Now playing: the MIDI file, on Armonic's own piano", second);
    },
    { recording: recording.toString("base64"), sounds, left: LEFT, perSecond: PER_SECOND },
  );
}

const LEFT = 150;
const PER_SECOND = 104;
const LOWEST = 34;
const HEIGHT = 6;

/** What was played is an outline, and what was found fills it. */
function picture(known: Music, found: Music, { missed, invented }: Accuracy): string {
  const x = (time: number) => (LEFT + time * PER_SECOND).toFixed(1);
  const y = (key: number) => 330 - (key - LOWEST) * HEIGHT;
  const box = ({ key, start, end }: Note, style: string) =>
    `<rect x="${x(start)}" y="${y(key)}" width="${((end - start) * PER_SECOND).toFixed(1)}" height="${HEIGHT}" rx="2" ${style}/>`;
  const touch = ({ start, velocity }: Note, style: string) =>
    `<line x1="${x(start)}" x2="${x(start)}" y1="420" y2="${420 - velocity * 0.55}" ${style}/>`;
  const pedal = (music: Music, top: number, colour: string) =>
    music.pedal
      .map(
        ({ start, end }) =>
          `<rect x="${x(start)}" y="${top}" width="${((end - start) * PER_SECOND).toFixed(1)}" height="9" fill="${colour}"/>`,
      )
      .join("");
  const label = (text: string, top: number) =>
    `<text x="0" y="${top}" font-size="15">${text}</text>`;
  const [grey, orange, red] = ["#71717a", "#fb923c", "#dc2626"];
  return `<svg width="1200" height="475" viewBox="0 0 1200 475">
    ${label("Notes", 180)}${label("How hard", 405)}${label("Pedal, played", 444)}${label("Pedal, found", 460)}
    ${found.notes.map((n) => box(n, `fill="${invented.includes(n) ? red : orange}"`)).join("")}
    ${known.notes.map((n) => box(n, `fill="none" stroke="${missed.includes(n) ? red : "#27272a"}"`)).join("")}
    ${known.notes.map((n) => touch(n, `stroke="${grey}" stroke-width="5"`)).join("")}
    ${found.notes.map((n) => touch(n, `stroke="${orange}" stroke-width="2.5"`)).join("")}
    ${pedal(known, 435, grey)}${pedal(found, 451, orange)}
    <line id="cursor" x1="${LEFT}" x2="${LEFT}" y1="0" y2="465" stroke="#2563eb" stroke-width="2"/>
    <rect x="760" y="463" width="14" height="10" fill="none" stroke="#27272a"/><text x="780" y="473" font-size="14">played</text>
    <rect x="850" y="463" width="14" height="10" fill="${orange}"/><text x="870" y="473" font-size="14">found</text>
    <rect x="940" y="463" width="14" height="10" fill="${red}"/><text x="960" y="473" font-size="14">missed or invented</text>
  </svg>`;
}

/** Shows how many of four processor cores the worker has used, for every second. */
export async function showCores(page: Page, cores: { each: number[]; average: number }) {
  if (!FILMING) {
    return;
  }
  const [width, height] = [1120, 440];
  const y = (used: number) => height - (used / 4) * height;
  const step = width / cores.each.length;
  const bars = cores.each.map(
    (used, i) =>
      `<rect x="${i * step}" y="${y(used)}" width="${step - 2}" height="${height - y(used)}" fill="#c2410c"/>`,
  );
  const lines = [1, 2, 3, 4].map(
    (core) =>
      `<line x1="0" x2="${width}" y1="${y(core)}" y2="${y(core)}" stroke="#a1a1aa"/>
      <text x="${width + 12}" y="${y(core - 0.5) + 9}" font-size="25">Core ${core}</text>`,
  );
  await openProof(
    page,
    `<h1>It wanted eight cores. How many did it get?</h1>
    <p>Measured every second. On average: <b>${cores.average.toFixed(2)}</b></p>
    <svg width="100%" viewBox="0 -2 ${width + 100} ${height + 4}">
      <rect width="${width}" height="${y(3)}" fill="#dcfce7"/>
      ${bars.join("")}${lines.join("")}
      <text x="16" y="${y(3.4)}" font-size="32" fill="#15803d">Stays free for everything else</text>
    </svg>`,
  );
  await page.waitForTimeout(5000);
}

/** Shows how much space something takes up now, and how much it was before. */
export async function showSizes(page: Page, title: string, sizes: Record<string, number>) {
  if (!FILMING) {
    return;
  }
  const largest = Math.max(...Object.values(sizes));
  const rows = Object.entries(sizes).map(
    ([when, bytes]) =>
      `<div class="row heard"><span>${when}</span><svg width="100%" height="118">
        <rect y="24" width="${(bytes / largest) * 80}%" height="70" fill="#0369a1"/>
        <text x="16" y="69" font-size="28" fill="white">${(bytes / 1e6).toFixed(0)} MB</text>
      </svg></div>`,
  );
  await openProof(page, `<h1>${title}</h1>${rows.join("")}`);
  await page.waitForTimeout(5000);
}

/** Shows what the laptop wrote down during a test, with the time of every line. */
export async function showHistory(page: Page, history: string[]) {
  if (!FILMING) {
    return;
  }
  await openProof(page, "<h1>What the laptop wrote down</h1><pre></pre>");
  await page.locator("pre").evaluate((place, text) => {
    place.textContent = text;
  }, history.join("\n"));
  await page.waitForTimeout(3000 + 1000 * history.length);
}

/** An empty page of the test's Armonic, so that nothing else makes a sound. */
async function openProof(page: Page, content: string) {
  await page.goto("/api/health");
  await page.setContent(`<!doctype html><style>${STYLE}</style><div id="proof">${content}</div>`);
}
