// The catalog and a game's own page (#259), in a real browser: the home page lists the first game
// (Гуртом / Hurtom) and none of the hidden probe games; its page tells how to play and the controls;
// "Create room" there opens the lobby. The old links keep working: `?game=<id>`, which opens that
// game's page hidden games included, `/join/<code>` and `/rooms/<code>`. axe at WCAG 2.2 AA on both pages.
import { AxeBuilder } from "@axe-core/playwright";
import { type Page, expect, test } from "@playwright/test";
import en from "../src/messages/en.json" with { type: "json" };
import uk from "../src/messages/uk.json" with { type: "json" };
import hurtomEn from "../../../games/hurtom/manifest/src/messages/en.json" with { type: "json" };
import hurtomUk from "../../../games/hurtom/manifest/src/messages/uk.json" with { type: "json" };

const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const MESSAGES = {
  uk: { platform: uk, hurtom: hurtomUk, players: "Гравців: 2–8" },
  en: { platform: en, hurtom: hurtomEn, players: "Players: 2–8" },
} as const;

/** axe through CSS locators only (see `shell.spec.ts`: Firefox on Windows crashes with role locators). */
async function expectNoViolations(page: Page) {
  expect((await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze()).violations).toEqual([]);
}

test("the home page lists the first game, with its description and player count, and no probe game", async ({
  page,
}) => {
  await page.goto("/uk/");
  const cards = page.locator(".game-card");
  await expect(cards).toHaveCount(1);
  await expect(cards.locator("h3 a")).toHaveText(hurtomUk["hurtom.catalog.title"]);
  await expect(cards).toContainText(hurtomUk["hurtom.catalog.description"]);
  await expect(cards).toContainText(MESSAGES.uk.players);
  await expect(cards.locator("h3 a")).toHaveAttribute("href", "/uk/games/hurtom");
  // Joining by code stays on the home page, next to the catalog.
  await expect(page.locator("input[name=code]")).toBeVisible();
  await expect(page.getByText(/probe|Проба/i)).toHaveCount(0);
});

test("from the home page to the lobby: open the game, read how to play, create a room", async ({ page }) => {
  await page.goto("/uk/");
  await page.locator(".game-card h3 a").click();
  await expect(page).toHaveURL("/uk/games/hurtom");
  await expect(page.locator("h1")).toHaveText(hurtomUk["hurtom.catalog.title"]);
  await expect(page).toHaveTitle(hurtomUk["hurtom.catalog.title"]);
  await expect(page.getByText(MESSAGES.uk.players)).toBeVisible();
  for (const key of [
    "hurtom.howTo.goal",
    "hurtom.howTo.stack",
    "hurtom.howTo.buttons",
    "hurtom.howTo.fall",
    "hurtom.controls.move",
    "hurtom.controls.jump",
  ] as const)
    await expect(page.locator("main li", { hasText: hurtomUk[key] })).toBeVisible();

  await page.locator("input[name=nickname]").fill("Оля");
  await page.locator(".play > .actions button").click();
  await expect(page).toHaveURL(/\/uk\/rooms\/[23456789A-HJKMNP-Z]{6}$/);
  await expect(page.locator(".member-list .nickname")).toHaveText(["Оля"]);
  await expect(page.locator(".member-list li")).toContainText(uk["platform.room.host"]);
});

test.describe("axe finds no WCAG 2.2 AA violations on the home page and the game's page", () => {
  for (const locale of ["uk", "en"] as const) {
    for (const colorScheme of ["light", "dark"] as const) {
      test(`${locale}, ${colorScheme}`, async ({ page }) => {
        const m = MESSAGES[locale];
        await page.emulateMedia({ colorScheme });
        await page.goto(`/${locale}/`);
        await expect(page.locator(".game-card h3 a")).toHaveText(m.hurtom["hurtom.catalog.title"]);
        await expectNoViolations(page);

        await page.locator(".game-card h3 a").click();
        await expect(page.locator("h1")).toHaveText(m.hurtom["hurtom.catalog.title"]);
        await expect(page.locator("main li").first()).toBeVisible();
        await expect(page).toHaveTitle(m.hurtom["hurtom.catalog.title"]);
        await expectNoViolations(page);
      });
    }
  }
});

test("the game's page switches language without a reload and keeps the page", async ({ page }) => {
  await page.goto("/uk/games/hurtom");
  await expect(page.locator("h1")).toHaveText(hurtomUk["hurtom.catalog.title"]);
  await page.getByRole("button", { name: uk["platform.locale.label"] }).click();
  await page.getByRole("option", { name: "English" }).click();
  await expect(page).toHaveURL("/en/games/hurtom");
  await expect(page.locator("h1")).toHaveText(hurtomEn["hurtom.catalog.title"]);
  await expect(page.locator("main li", { hasText: hurtomEn["hurtom.howTo.goal"] })).toBeVisible();
  await expect(page.getByText(en["platform.gamePage.howTo"], { exact: true })).toBeVisible();
});

test("a hidden game keeps its page and its ?game= link, and an unknown one is not found", async ({ page }) => {
  await page.goto("/uk/?game=probe-realtime");
  await expect(page).toHaveURL("/uk/games/probe-realtime");
  await expect(page.locator("h1")).toHaveText("Проба: квадрати");
  await expect(page.locator(".play > .actions button")).toBeVisible();

  await page.goto("/uk/?game=no-such-game");
  await expect(page).toHaveURL("/uk/?game=no-such-game");
  await expect(page.locator("h1")).toHaveText(uk["platform.home.title"]);
  await expect(page.locator(".game-card")).toHaveCount(1);

  await page.goto("/en/games/no-such-game");
  await expect(page.locator("h1")).toHaveText(en["platform.notFound.title"]);
});

test("the invite link and the room link of an earlier release still open", async ({ page }) => {
  await page.goto("/uk/join/K7MQ4X");
  await expect(page.locator("h1")).toHaveText(uk["platform.join.title"]);
  await page.goto("/uk/rooms/K7MQ4X");
  await expect(page).toHaveURL("/uk/join/K7MQ4X"); // no nickname yet: the gate first
});
