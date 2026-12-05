import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { hashState, replay } from "@spike/sim";

const golden = String(hashState(replay(42, 25_600, 8)));

test("browser computes the same simulation hash as Node", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("hash")).toContainText(golden);
});

test("locale switches at runtime with ICU plurals and html lang", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("hud")).toHaveText("8 гравців у кімнаті");
  await expect(page.locator("html")).toHaveAttribute("lang", "uk");
  await page.getByLabel("Мова").selectOption("en");
  await expect(page.getByTestId("hud")).toHaveText("8 players in the room");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("canvas")).toBeVisible();
});

test("no axe violations at WCAG 2.2 AA", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("canvas")).toBeVisible();
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations).toEqual([]);
});
