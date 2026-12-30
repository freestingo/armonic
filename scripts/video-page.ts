// The web page that shows a PR's videos, and the comment that links to it.
const SITE = "https://freestingo.github.io/armonic";
const REPO = "https://github.com/freestingo/armonic";

type Pr = { number: string; commit: string };
type About = { pr: Pr; scenes: { title: string; startsAt: number }[] };

const asText = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
// A new address for every push, so that no browser shows the videos of an earlier one.
const version = ({ commit }: Pr) => `?v=${commit.slice(0, 7)}`;

export function videoPage({ pr, scenes }: About): string {
  const video = (id: string, file: string) =>
    `<video id="${id}" controls playsinline preload="metadata" poster="poster.jpg${version(pr)}" src="${file}${version(pr)}"></video>`;
  const jumps = scenes.map(
    ({ title, startsAt }) =>
      `<li><button type="button" data-at="${startsAt}">${asText(title)}</button></li>`,
  );
  const news = [
    "<h2>What's new</h2>",
    video("new", "new-tests.mp4"),
    "<p>Tap a line to jump to it.</p>",
    `<ol>${jumps.join("\n")}</ol>`,
  ].join("\n");
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Armonic: PR ${pr.number}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0 auto; max-width: 60rem; padding: 1rem; font: 1rem/1.5 system-ui, sans-serif; }
  video { width: 100%; aspect-ratio: 16 / 9; border-radius: 0.5rem; background: #111; }
  ol { padding-left: 1.5rem; }
  li { margin: 0.75rem 0; }
  button { width: 100%; padding: 0; vertical-align: top; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  button:hover { text-decoration: underline; }
</style>
<h1><a href="${REPO}/pull/${pr.number}">Pull request ${pr.number}</a></h1>
<p>Turn the sound on.</p>
${scenes.length > 0 ? news : ""}
<h2>Tour of the main features</h2>
${video("tour", "tour.mp4")}
<p>Filmed by GitHub from the tests of commit <a href="${REPO}/commit/${pr.commit}">${pr.commit.slice(0, 7)}</a>.</p>
<script>
  for (const button of document.querySelectorAll("button")) {
    button.addEventListener("click", () => {
      const video = document.getElementById("new");
      video.currentTime = Number(button.dataset.at);
      video.scrollIntoView({ behavior: "smooth", block: "nearest" });
      video.play();
    });
  }
</script>
</html>
`;
}

export function commentWithLink({ pr, scenes }: About): string {
  const page = `${SITE}/pr-${pr.number}/${version(pr)}`;
  const news = scenes.map(({ title }, i) => `${i + 1}. ${title}`).join("\n");
  return `${[
    "<!-- videos -->",
    `## [Watch the videos of this PR](${page})`,
    `[![A moment from the tour](${SITE}/pr-${pr.number}/poster.jpg${version(pr)})](${page})`,
    news
      ? `They have sound, and show what's new:\n\n${news}`
      : "This PR adds no end-to-end tests, so there's only the tour.",
    `<sub>Filmed from the tests of commit ${pr.commit.slice(0, 7)}. Every push replaces them.</sub>`,
  ].join("\n\n")}\n`;
}
