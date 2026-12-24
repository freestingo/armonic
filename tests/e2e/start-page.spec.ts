import { expect, test } from "./fixtures";

test("When I open Armonic, I see its name and the version that is running", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Armonic");
  await expect(page.getByRole("heading", { name: "Armonic" })).toBeVisible();

  const health = await (await request.get("/api/health")).json();
  expect(health.status).toBe("ok");
  await expect(page.getByTestId("version")).toHaveText(health.version);
  if (process.env.E2E_VERSION) {
    expect(health.version, "the version of the image under test").toBe(process.env.E2E_VERSION);
  }
});

test.describe("an address that doesn't exist", () => {
  test.use({ expectedProblems: [/status of 404/] });

  test("When I open an address that doesn't exist, I'm told so and can go to the start page", async ({
    page,
  }) => {
    const response = await page.goto("/no-such-page");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "This page doesn't exist" })).toBeVisible();

    await page.getByRole("link", { name: "Go to the start page" }).click();
    await expect(page.getByRole("heading", { name: "Armonic" })).toBeVisible();
  });
});
