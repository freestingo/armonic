// Makes the icons for the home screens of phones from public/icon.svg:
//
//   node scripts/make-icons.ts
//
// It uses the browser of the end-to-end tests, and only has to run again after a change to that file.
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const rounded = readFileSync("public/icon.svg", "utf8");
// Phones cut out the shape of their icons themselves, so these go all the way into the corners.
const square = rounded.replace(' rx="6"', "");
// Some of them cut out a circle. This one leaves more space around the keys for that.
const withSpace = square.replace(/(<path [^>]*>\s*)+/, (keys) => {
  return `<g transform="translate(2.4 2.4) scale(0.85)">${keys}</g>`;
});
if (new Set([rounded, square, withSpace]).size < 3) {
  throw new Error("public/icon.svg has changed, so this script has to change too");
}

const browser = await chromium.launch();
for (const [name, size, picture] of [
  ["icon-180", 180, square],
  ["icon-192", 192, rounded],
  ["icon-512", 512, rounded],
  ["icon-512-with-space", 512, withSpace],
] as const) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body { margin: 0 } svg { display: block }</style>${picture}`);
  await page.screenshot({ path: `public/${name}.png`, omitBackground: true });
  await page.close();
}
await browser.close();
