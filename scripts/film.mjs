// Films the end-to-end tests that main doesn't have yet, and the tour, with sound:
//
//   pnpm film
//
// It needs ffmpeg and the image built by `pnpm image`. The result is in videos/, with a
// comment for the PR that shows both.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const TESTS = "tests/e2e";
const TOUR = "Tour of the main features";
const TOUR_LIMIT = 60;
// GitHub's free plan takes videos of up to 10 MB.
const LARGEST_FILE = 9 * 1024 * 1024;
// The recorder sees the screen a little late, so the sound has to wait for the picture.
const PICTURE_DELAY = 60;

const run = (command, args, options = {}) =>
  execFileSync(command, args, { encoding: "utf8", maxBuffer: 1 << 28, ...options });

function titlesIn(source) {
  const calls = source.matchAll(/\btest\(\s*(["'`])((?:\\.|(?!\1)[\s\S])*?)\1/g);
  return [...calls].map((call) => call[2].replace(/\\(.)/g, "$1"));
}

function newTitles() {
  const isTest = (file) => file.endsWith(".spec.ts");
  const onMain = run("git", ["ls-tree", "-r", "--name-only", "origin/main", TESTS])
    .split("\n")
    .filter(isTest)
    .flatMap((file) => titlesIn(run("git", ["show", `origin/main:${file}`])));
  return readdirSync(TESTS)
    .filter(isTest)
    .flatMap((file) => titlesIn(readFileSync(`${TESTS}/${file}`, "utf8")))
    .filter((title) => title !== TOUR && !onMain.includes(title));
}

/** Films the tests with these titles, and merges the scenes into one video. */
function film(titles, output) {
  rmSync("videos/scenes", { recursive: true, force: true });
  const exactly = titles.map((title) => title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const args = ["node_modules/@playwright/test/cli.js", "test", "--workers=1", "--reporter=list"];
  run(process.execPath, [...args, "--grep", `(${exactly})$`], {
    env: { ...process.env, FILM: "1" },
    stdio: "inherit",
  });

  const scenes = readdirSync("videos/scenes")
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => {
      const path = `videos/scenes/${file.replace(".json", "")}`;
      const seconds = Number(
        run("ffprobe", [
          ...["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0"],
          `${path}.webm`,
        ]),
      );
      return { path, seconds, ...JSON.parse(readFileSync(`${path}.json`, "utf8")) };
    });
  if (scenes.length !== titles.length) {
    throw new Error(`Filmed ${scenes.length} of ${titles.length} tests`);
  }
  const seconds = scenes.reduce((sum, scene) => sum + scene.seconds, 0);
  const bitrate = Math.min(2_000_000, Math.floor((LARGEST_FILE * 8) / seconds) - 160_000);
  const inputs = scenes.flatMap(({ path }) => ["-i", `${path}.webm`, "-i", `${path}.wav`]);
  const parts = scenes.map((scene, i) => {
    const delay = Math.max(0, Math.round(scene.soundStartsAfter + PICTURE_DELAY));
    return (
      `[${2 * i}:v]fps=30,setsar=1,format=yuv420p[v${i}];` +
      `[${2 * i + 1}:a]adelay=${delay}:all=1,aresample=48000,apad,atrim=0:${scene.seconds}[a${i}];`
    );
  });
  const order = scenes.map((_, i) => `[v${i}][a${i}]`).join("");
  run("ffmpeg", [
    ...["-v", "error", "-y", ...inputs],
    ...["-filter_complex", `${parts.join("")}${order}concat=n=${scenes.length}:v=1:a=1[v][a]`],
    ...["-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "veryfast"],
    ...["-b:v", `${bitrate}`, "-maxrate", `${bitrate}`, "-bufsize", `${2 * bitrate}`],
    ...["-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", output],
  ]);
  console.log(`${output}: ${scenes.length} scenes, ${Math.round(seconds)} seconds`);
  return seconds;
}

mkdirSync("videos", { recursive: true });
const titles = newTitles();
const comment = ["<!-- videos -->"];
if (titles.length > 0) {
  film(titles, "videos/new-tests.mp4");
  comment.push(
    "## What's new, filmed from its tests",
    "![](videos/new-tests.mp4)",
    titles.map((title, i) => `${i + 1}. ${title}`).join("\n"),
  );
} else {
  rmSync("videos/new-tests.mp4", { force: true });
  comment.push("This PR adds no end-to-end tests, so there's only the tour.");
}
const tourSeconds = film([TOUR], "videos/tour.mp4");
if (tourSeconds > TOUR_LIMIT) {
  throw new Error(`The tour lasts ${Math.round(tourSeconds)} seconds, but may last ${TOUR_LIMIT}`);
}
comment.push("## Tour of the main features", "![](videos/tour.mp4)");
comment.push(
  `<sub>Filmed with sound from commit ${(process.env.APP_VERSION ?? "local").slice(0, 7)}.</sub>`,
);
writeFileSync("videos/comment.md", `${comment.join("\n\n")}\n`);
