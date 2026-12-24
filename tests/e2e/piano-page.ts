import { expect, type Locator, type Page } from "@playwright/test";

export const key = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

export async function openPiano(page: Page) {
  await page.goto("/");
  await expect(key(page, "C4")).toBeEnabled({ timeout: 20_000 });
}

/** Presses the mouse on a key and keeps it down. `height` goes from 0 (back) to 1 (front). */
export async function pressAndHold(page: Page, target: Locator, height = 0.8) {
  const box = await target.boundingBox();
  if (!box) {
    throw new Error("The key isn't on the screen");
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * height);
  await page.mouse.down();
}
