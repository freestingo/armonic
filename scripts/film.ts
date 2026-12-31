// Films the end-to-end tests that main doesn't have yet, and the tour, with sound:
//
//   pnpm film
//
// It needs ffmpeg and the image built by `pnpm image`. If there are new tests with the worker for
// the laptop, it builds that image too. The result is a web page in videos/page/, with a comment
// for the PR that links to it.
//
//   pnpm film card
//
// This only films the tests that need a real graphics card, on a laptop that has one, after
// `pnpm image`, `pnpm image:worker` and `pnpm image:nvidia`. The result is videos/page/card.mp4.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { Scene } from "../tests/e2e/film.ts";
import { commentWithLink, videoPage } from "./video-page.ts";

const TESTS = "tests/e2e";
const TOUR = "Tour of the main features";
const WITH_WORKER = ["models.spec.ts", "laptop.spec.ts", "graphics-card.spec.ts"];
const WITH_CARD = "real-card.spec.ts";
const TOUR_LIMIT = 60;
const PAGE = "videos/page";
// The recorder sees the screen a little late, so the sound has to wait for the picture.
const PICTURE_DELAY = 60;
/** How long the sound takes to disappear at the end of a scene, in seconds. */
const FADE = 0.3;

/** Fits a scene into the film. A page the size of a phone gets space on both sides. */
const FIT =
  "scale=1280:720:force_original_aspect_ratio=decrease:flags=lanczos,pad=1280:720:-1:-1:0x27272a";

const run = (
  command: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv; stdio?: "inherit" } = {},
) => execFileSync(command, args, { encoding: "utf8", maxBuffer: 1 << 28, ...options });

function titlesIn(source: string) {
  const calls = source.matchAll(/\btest\(\s*(["'`])((?:\\.|(?!\1)[\s\S])*?)\1/g);
  return [...calls].map(([, , title = ""]) => title.replace(/\\(.)/g, "$1"));
}

const titlesOf = (file: string) => titlesIn(readFileSync(`${TESTS}/${file}`, "utf8"));

function newTests() {
  const isTest = (file: string) => file.endsWith(".spec.ts") && !file.endsWith(WITH_CARD);
  const onMain = run("git", ["ls-tree", "-r", "--name-only", "origin/main", TESTS])
    .split("\n")
    .filter(isTest)
    .flatMap((file) => titlesIn(run("git", ["show", `origin/main:${file}`])));
  return readdirSync(TESTS)
    .filter(isTest)
    .flatMap((file) => titlesOf(file).map((title) => ({ title, file })))
    .filter(({ title }) => title !== TOUR && !onMain.includes(title));
}

/** Films the tests with these titles, and merges the scenes into one video. */
function film(titles: string[], output: string) {
  rmSync("videos/scenes", { recursive: true, force: true });
  const exactly = titles.map((title) => title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const args = ["test", "--no-deps", "--workers=1", "--reporter=list", "--grep", `(${exactly})$`];
  run(process.execPath, ["node_modules/@playwright/test/cli.js", ...args], {
    env: { ...process.env, FILM: "1" },
    stdio: "inherit",
  });

  const scenes = readdirSync("videos/scenes")
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => {
      const path = `videos/scenes/${file.replace(".json", "")}`;
      const about: Scene = JSON.parse(readFileSync(`${path}.json`, "utf8"));
      const recorded = about.endsAfter / 1000;
      return { path, recorded, ...about, ...fastForward(recorded, about.faster) };
    });
  if (scenes.length !== titles.length) {
    throw new Error(`Filmed ${scenes.length} of ${titles.length} tests`);
  }
  const seconds = scenes.reduce((sum, scene) => sum + scene.seconds, 0);
  const inputs = scenes.flatMap(({ path }) => ["-i", `${path}.webm`, "-i", `${path}.wav`]);
  const parts = scenes.map((scene, i) => {
    const delay = Math.max(0, Math.round(scene.soundStartsAfter + PICTURE_DELAY));
    return (
      `[${2 * i}:v]trim=0:${scene.recorded},${scene.video}fps=30,${FIT},setsar=1,format=yuv420p[v${i}];` +
      `[${2 * i + 1}:a]adelay=${delay}:all=1,aresample=48000,apad,atrim=0:${scene.recorded},` +
      `afade=out:st=${scene.recorded - FADE}:d=${FADE}${scene.sound}[a${i}];`
    );
  });
  const order = scenes.map((_, i) => `[v${i}][a${i}]`).join("");
  run("ffmpeg", [
    ...["-v", "error", "-y", ...inputs],
    ...["-filter_complex", `${parts.join("")}${order}concat=n=${scenes.length}:v=1:a=1[v][a]`],
    ...["-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "veryfast"],
    ...["-crf", "25", "-maxrate", "2M", "-bufsize", "4M"],
    // Without the last option, the encoder replaces some short, high sounds by noise. That can be
    // a loud crack, which nobody has heard in the app.
    ...["-c:a", "aac", "-b:a", "192k", "-aac_pns", "0", "-movflags", "+faststart", output],
  ]);
  console.log(`${output}: ${scenes.length} scenes, ${Math.round(seconds)} seconds`);
  let startsAt = 0;
  return scenes.map(({ title, seconds: length }) => {
    startsAt += length;
    return { title, startsAt: Number((startsAt - length).toFixed(2)), seconds: length };
  });
}

/**
 * How to show the waits of a scene faster: the filters for its picture and its sound, and how many
 * seconds remain. There's nothing to hear during a wait, so the sound simply loses that time.
 */
function fastForward(recorded: number, { speed, waits }: Scene["faster"]) {
  const at = (milliseconds: number) => (milliseconds / 1000).toFixed(3);
  let [video, sound, seconds] = ["", "", recorded];
  // From the last to the first, so that the others stay where they are.
  for (const wait of waits.toReversed()) {
    const [from, to] = [at(wait.from), at(wait.to)];
    const lost = at((wait.to - wait.from) * (1 - 1 / speed));
    const during = `(${from}+(T-${from})/${speed})/TB`;
    video += `setpts='if(lt(T,${from}),PTS,if(lt(T,${to}),${during},PTS-${lost}/TB))',`;
    sound += `,aselect='not(between(t,${from},${from}+${lost}))',asetpts=N/SR/TB`;
    seconds -= Number(lost);
  }
  return { video, sound, seconds };
}

rmSync("videos", { recursive: true, force: true });
mkdirSync(PAGE, { recursive: true });
if (process.argv[2] === "card") {
  film(titlesOf(WITH_CARD), `${PAGE}/card.mp4`);
  process.exit();
}
const news = newTests();
if (news.some(({ file }) => WITH_WORKER.includes(file))) {
  run(process.execPath, ["scripts/build-image.ts", "worker"], { stdio: "inherit" });
}
const titles = news.map(({ title }) => title);
const scenes = titles.length > 0 ? film(titles, `${PAGE}/new-tests.mp4`) : [];
const [{ seconds: length } = { seconds: 0 }] = film([TOUR], `${PAGE}/tour.mp4`);
if (length > TOUR_LIMIT) {
  throw new Error(`The tour lasts ${Math.round(length)} seconds, but may last ${TOUR_LIMIT}`);
}
const moment = `${length * 0.7}`;
run("ffmpeg", [
  ...["-v", "error", "-y", "-ss", moment, "-i", `${PAGE}/tour.mp4`, "-frames:v", "1"],
  `${PAGE}/poster.jpg`,
]);

// GitHub Pages allows 1 GB, and the site keeps the videos of 30 PRs.
const megabytes =
  readdirSync(PAGE).reduce((sum, file) => sum + statSync(`${PAGE}/${file}`).size, 0) / 1e6;
if (megabytes > 30) {
  throw new Error(`The page has ${Math.round(megabytes)} MB, but may have 30`);
}

const pr = {
  number: process.env.PR ?? "0",
  commit: process.env.APP_VERSION ?? run("git", ["rev-parse", "HEAD"]).trim(),
};
writeFileSync(`${PAGE}/index.html`, videoPage({ pr, scenes }));
writeFileSync(`${PAGE}/commit.txt`, pr.commit);
writeFileSync("videos/comment.md", commentWithLink({ pr, scenes }));
