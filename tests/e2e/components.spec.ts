import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "./armonic";
import { look } from "./film";
import { standInLaptop } from "./laptop";
import { SIDEWAYS } from "./phone-page";
import { addSong, openSongs, pickFile, prelude, silence, song } from "./songs-page";
import { button, coloursAt, difference, pointIn, songPast, strip } from "./study-page";

/**
 * Everything on the page that shadcn has a component for, but that doesn't come from there. All of
 * its components name themselves in `data-slot`. The keys, the falling notes and the strip with all
 * notes belong to the piano, and shadcn has none.
 */
const foreignElements = (page: Page) =>
  page.evaluate(() => {
    const KINDS = [
      ...["aside", "audio[controls]", "button", "details", "dialog", "fieldset", "hr", "input"],
      ...[
        "kbd",
        "label",
        "meter",
        "ol",
        "progress",
        "select",
        "table",
        "textarea",
        "ul",
        "[title]",
      ],
      ...["alertdialog", "button", "checkbox", "complementary", "dialog", "group", "list"].map(
        (role) => `[role=${role}]`,
      ),
      ...["listbox", "menu", "menuitem", "progressbar", "radio", "slider", "switch", "tab"].map(
        (role) => `[role=${role}]`,
      ),
    ];
    const PIANO = "[aria-label=Piano], [data-testid=notes], [aria-label='Place in the song']";
    const isFromShadcn = (one: Element) =>
      // The handle of a slider has an input in it for screen readers.
      one.hasAttribute("data-slot") || one.parentElement?.dataset.slot === "slider-thumb";
    const found = [...document.querySelectorAll(KINDS.join())].filter(
      (one) => one.checkVisibility() && !one.closest(PIANO) && !one.closest("[aria-hidden=true]"),
    );
    // A link either looks like a button of shadcn, or it's in one of its texts.
    const links = [...document.querySelectorAll("a")].filter(
      (link) => !link.matches("[class*='group/button']") && !link.closest("[data-slot]"),
    );
    const foreign = [...found.filter((one) => !isFromShadcn(one)), ...links];
    const looked = found.length + document.links.length;
    return { looked, foreign: foreign.map((one) => one.outerHTML.slice(0, 150)) };
  });

/** If something isn't from shadcn, the test goes on, so that it finds everything at once. */
async function expectShadcn(page: Page, where: string) {
  const { looked, foreign } = await foreignElements(page);
  expect.soft(foreign, where).toEqual([]);
  expect(looked, `elements that count, ${where}`).toBeGreaterThan(0);
  await look(page);
}

test.use({ filmSize: { width: 1280, height: 720 } });

test("All UI elements except for the non-framework dependent piano engine must employ shadcn", async ({
  page,
  armonic,
}) => {
  test.setTimeout(120_000);
  const dialog = page.locator("[role=dialog], [role=alertdialog]");
  const close = async () => {
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  };

  // The list, with songs in every state
  const laptop = standInLaptop(armonic.url);
  await openSongs(page);
  await expectShadcn(page, "in an empty list");
  await addSong(page, prelude("ogg"), "A mix");
  await laptop.takeStep();
  const recording = readFileSync(prelude("flac"));
  await laptop.finishStep({ "backing.flac": recording, "piano.flac": recording });
  await laptop.takeStep();
  await laptop.finishStep({ "piano.mid": readFileSync("tests/songs/prelude.mid") });
  await addSong(page, silence("Too quiet.wav", 60), "Solo piano");
  await laptop.takeStep();
  await laptop.fail("The laptop ran out of memory");
  await addSong(page, silence("Night train.wav", 60), "A mix");
  await laptop.takeStep();
  await laptop.report(0.4, 12 * 60);
  await addSong(page, silence("Evening walk.wav", 60), "A mix");
  await expect(song(page, "Night train")).toContainText("about 12 minutes left");
  await expectShadcn(page, "in the list of songs");

  const finished = song(page, "Prelude (OGG)");
  await finished.getByRole("button", { name: "Listen" }).click();
  await finished.scrollIntoViewIfNeeded();
  await expectShadcn(page, "in the player");
  await finished.getByRole("button", { name: "Download" }).click();
  await expect(page.getByRole("menu")).toHaveCSS("opacity", "1");
  await page.keyboard.press("ArrowDown");
  await expectShadcn(page, "in the menu");
  // Whoever goes through it sees where they are.
  const [marked, other] = [page.getByRole("menuitem").nth(0), page.getByRole("menuitem").nth(1)];
  await expect(marked.or(other).and(page.locator(":focus"))).toHaveCount(1);
  const [one, another] = await coloursAt(page, [
    await pointIn(marked, 0.97, 0.5),
    await pointIn(other, 0.97, 0.5),
  ]);
  expect(difference(one, another), "the marked entry").toBeGreaterThan(8);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  for (const name of ["Rename", "Delete"]) {
    await finished.getByRole("button", { name }).click();
    await expect(dialog).toHaveCSS("opacity", "1");
    await expectShadcn(page, `in the question for "${name}"`);
    await close();
  }
  await pickFile(page, prelude("mp3"));
  await expect(dialog).toHaveCSS("opacity", "1");
  await expectShadcn(page, "in the question about a new song");
  await close();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expectShadcn(page, "in the settings");
  laptop.vanish();

  // The study view, on a laptop and on a phone
  await page.getByRole("link", { name: "Songs" }).click();
  await finished.getByRole("link", { name: "Open" }).click();
  await expect(button(page, "Play")).toBeEnabled({ timeout: 20_000 });
  await expectShadcn(page, "in the study view");
  await button(page, "Play").click();
  await songPast(page, 1, 7.4);
  await strip(page).hover();
  await button(page, "Pause").hover();
  await expect(page.locator("[data-slot=tooltip-content]")).toHaveText("PauseSpace");
  await expectShadcn(page, "in the hint for a button");
  await button(page, "Pause").click();
  await page.setViewportSize(SIDEWAYS);
  await expectShadcn(page, "in the study view on a phone");
  for (const name of ["Speed", "Volumes"]) {
    await button(page, name).click();
    await expect(dialog).toHaveCSS("opacity", "1");
    await expectShadcn(page, `in the panel "${name}"`);
    await close();
  }
});

test.describe("when something is wrong", () => {
  test.use({ expectedProblems: [/Failed to load resource|Armonic doesn't answer/] });

  test("The pages that say what's wrong employ shadcn too", async ({ page, armonic }) => {
    await openSongs(page);
    await addSong(page, silence("Night train.wav", 60));
    await expect(page.getByRole("complementary", { name: "Laptop" })).toBeVisible();
    await expectShadcn(page, "in the list while there's no laptop");
    await song(page, "Night train").getByRole("button", { name: "Listen" }).click();
    const recording = await song(page, "Night train").locator("audio").getAttribute("src");
    await page.goto(`/songs/${recording?.split("/")[3]}`);
    await expect(page.getByText("Its notes aren't written down yet")).toBeVisible();
    await expectShadcn(page, "on the page of a song without notes");

    await page.goto("/no-such-page");
    await expect(page.getByRole("heading", { name: "This page doesn't exist" })).toBeVisible();
    await expectShadcn(page, "on a page that doesn't exist");

    await openSongs(page);
    await armonic.stop();
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page.getByRole("alert")).toContainText("Armonic may be restarting");
    await expectShadcn(page, "on a page that can't be loaded");
  });
});
