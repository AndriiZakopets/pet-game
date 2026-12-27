// Results and "Play again" in real browsers (#301), on the e2e stack's finish pair
// (e2e/finish-stack.ts): Hurtom rooms there play `test-room`, which two players finish by holding
// the right arrow, so the test reaches a finished game without the demo level's co-op steps (the
// core's golden replays finish those). Both players see the results and hear them announced, focus
// moves to them, the host plays again and both are back on their spawn points, playing.
import { AxeBuilder } from "@axe-core/playwright";
import { type Browser, type BrowserContext, type Page, expect, test } from "@playwright/test";
import uk from "../src/messages/uk.json" with { type: "json" };
import hurtomUk from "@pet-game/hurtom-manifest/messages/uk.json" with { type: "json" };
import { FINISH_PORT } from "./finish-stack.ts";

const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const players: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(players.splice(0).map((context) => context.close()));
});

/** A player whose shell talks to the finish pair's standard room server. */
async function newPlayer(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ locale: "uk-UA" });
  players.push(context);
  await context.route("**/config.json", (route) =>
    route.fulfill({ json: { roomServerUrl: `http://localhost:${FINISH_PORT}` } }),
  );
  return context.newPage();
}

const canvas = (page: Page) => page.locator("canvas.game-canvas");
const results = (page: Page) => page.getByTestId("results");
const announcement = (page: Page) => page.getByTestId("results-announcement");

/** Each body's seat and x in pixels, as the canvas mirrors them. */
async function bodies(page: Page): Promise<{ seat: number; x: number }[]> {
  const parsed: unknown = JSON.parse((await canvas(page).getAttribute("data-bodies")) ?? "[]");
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((b: unknown) =>
    typeof b === "object" &&
    b !== null &&
    "seat" in b &&
    "x" in b &&
    typeof b.seat === "number" &&
    typeof b.x === "number"
      ? [{ seat: b.seat, x: b.x }]
      : [],
  );
}

/** A host and a guest in a started room on the finish pair, both playing `test-room`. */
async function startRoom(browser: Browser): Promise<{ host: Page; guest: Page }> {
  const host = await newPlayer(browser);
  await host.goto("/uk/?game=hurtom");
  await host.getByLabel(uk["platform.play.nickname"]).fill("Оля");
  await host.getByRole("button", { name: uk["platform.play.create"] }).click();
  await expect(host).toHaveURL(/\/uk\/rooms\/[23456789A-HJKMNP-Z]{6}$/);
  const code = new URL(host.url()).pathname.split("/").at(-1) ?? "";
  const guest = await newPlayer(browser);
  await guest.goto(`/uk/join/${code}`);
  await guest.getByLabel(uk["platform.play.nickname"]).fill("Андрій");
  await guest.getByRole("button", { name: uk["platform.join.submit"] }).click();
  await expect(guest.getByText(uk["platform.room.waitForHost"])).toBeVisible();

  await host.getByRole("button", { name: uk["platform.room.start"] }).click();
  for (const page of [host, guest]) {
    await expect(canvas(page)).toHaveAttribute("data-status", "playing", { timeout: 15_000 });
    await expect(canvas(page)).toHaveAttribute("data-level", "test-room");
    await expect(canvas(page)).toBeFocused();
    // The live region is there, empty, before the round ends; two players are enough for the game.
    await expect(announcement(page)).toHaveText("");
    await expect(page.getByTestId("needs-players")).toHaveText("");
  }
  return { host, guest };
}

test("two players finish a level, see and hear the results, and the host plays again", async ({
  browser,
  browserName,
}) => {
  const { host, guest } = await startRoom(browser);
  const spawns = await bodies(host);
  expect(spawns.map((b) => b.seat)).toEqual([0, 1]);

  // Both walk right into the exit against the wall: the level is finished on the server.
  await Promise.all([host.keyboard.down("ArrowRight"), guest.keyboard.down("ArrowRight")]);
  for (const page of [host, guest]) await expect(results(page)).toBeVisible({ timeout: 20_000 });
  await Promise.all([host.keyboard.up("ArrowRight"), guest.keyboard.up("ArrowRight")]);

  for (const page of [host, guest]) {
    // Announced in the live region, and focus moved from the game to the results' heading.
    await expect(announcement(page)).toHaveText(/^Раунд завершено за \d+:\d\d,\d\.$/);
    await expect(page.getByRole("heading", { name: uk["platform.results.heading"] })).toBeFocused();
    await expect(results(page)).toContainText(/Час: \d+:\d\d,\d/);
    const rows = results(page).getByRole("row");
    await expect(rows).toHaveText([
      `${uk["platform.results.player"]}${hurtomUk["hurtom.results.value"]}`,
      "Оля0",
      "Андрій0",
    ]);
  }
  await expect(guest.getByText(uk["platform.results.waitForHost"])).toBeVisible();
  await expect(guest.getByRole("button", { name: uk["platform.results.playAgain"] })).toHaveCount(0);

  // The results pass axe at WCAG 2.2 AA. Headless Firefox crashes the page in axe's target-size
  // rule (#150); Chromium (CI) and WebKit run the check.
  if (browserName !== "firefox") {
    const { violations } = await new AxeBuilder({ page: host })
      .include("[data-testid=results]")
      .withTags(WCAG_22_AA)
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);
  }

  // The host plays again by keyboard: the results go away for both, everyone is back on their
  // spawn point with the same seat, and focus goes back to the game.
  await host.keyboard.press("Tab");
  await expect(host.getByRole("button", { name: uk["platform.results.playAgain"] })).toBeFocused();
  await host.keyboard.press("Enter");
  for (const page of [host, guest]) {
    await expect(results(page)).toHaveCount(0, { timeout: 10_000 });
    await expect(announcement(page)).toHaveText("");
    await expect.poll(() => bodies(page), { timeout: 10_000 }).toEqual(spawns);
    await expect(canvas(page)).toBeFocused();
    await expect(canvas(page)).toHaveAttribute("data-status", "playing");
  }

  // The new round plays: the guest walks again.
  await guest.keyboard.down("ArrowRight");
  await expect
    .poll(async () => (await bodies(host)).find((b) => b.seat === 1)?.x ?? 0)
    .toBeGreaterThan(spawns[1]?.x ?? 0);
  await guest.keyboard.up("ArrowRight");
});

test("a round that finishes closes an open menu, and focus and the announcement reach the results", async ({
  browser,
}) => {
  const { host, guest } = await startRoom(browser);

  // The guest walks into the exit alone and stops against the wall; the round is not finished yet.
  await guest.keyboard.down("ArrowRight");
  await expect
    .poll(async () => (await bodies(host)).find((b) => b.seat === 1)?.x ?? 0, { timeout: 15_000 })
    .toBeGreaterThan(400);
  await guest.keyboard.press("Escape");
  const menu = guest.getByRole("dialog", { name: uk["platform.menu.title"] });
  await expect(menu).toBeVisible();
  await guest.keyboard.up("ArrowRight");

  // The host walks in: the round finishes while the guest's menu is open.
  await host.keyboard.down("ArrowRight");
  for (const page of [host, guest]) await expect(results(page)).toBeVisible({ timeout: 20_000 });
  await host.keyboard.up("ArrowRight");

  await expect(menu).toHaveCount(0);
  await expect(guest.getByRole("heading", { name: uk["platform.results.heading"] })).toBeFocused();
  await expect(announcement(guest)).toHaveText(/^Раунд завершено за \d+:\d\d,\d\.$/);
});
