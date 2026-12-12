// Starting in real browsers (#50): the room waits for a realtime pool that never answers (the
// e2e stack's no-VM standard room server, which the pages reach through a rewritten config.json).
// Every member sees the progress, the live region speaks, the host cancels by keyboard, and a
// start that runs out of time comes back to Lobby with "Try again".
import { AxeBuilder } from "@axe-core/playwright";
import { type Browser, type BrowserContext, type Page, expect, test } from "@playwright/test";
import uk from "../src/messages/uk.json" with { type: "json" };
import { NO_VM_PORT, NO_VM_START_TIMEOUT_MS } from "./no-vm.ts";

const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const players: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(players.splice(0).map((context) => context.close()));
});

/** A player whose shell talks to the no-VM room server. */
async function newPlayer(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ locale: "uk-UA" });
  players.push(context);
  await context.route("**/config.json", (route) =>
    route.fulfill({ json: { roomServerUrl: `http://localhost:${NO_VM_PORT}` } }),
  );
  return context.newPage();
}

const announcement = (page: Page) => page.getByTestId("starting-announcement");
const progress = (page: Page) => page.getByTestId("starting-progress");

test("Starting shows the progress to everyone, the host cancels it, and a timeout offers Try again", async ({
  browser,
  browserName,
}) => {
  const host = await newPlayer(browser);
  await host.goto("/uk/?game=probe-realtime");
  await host.getByLabel(uk["platform.play.nickname"]).fill("Оля");
  await host.getByRole("button", { name: uk["platform.play.create"] }).click();
  await expect(host).toHaveURL(/\/uk\/rooms\/[23456789A-HJKMNP-Z]{6}$/);
  const code = new URL(host.url()).pathname.split("/").at(-1) ?? "";
  const guest = await newPlayer(browser);
  await guest.goto(`/uk/join/${code}`);
  await guest.getByLabel(uk["platform.play.nickname"]).fill("Андрій");
  await guest.getByRole("button", { name: uk["platform.join.submit"] }).click();
  await expect(guest.getByText(uk["platform.room.waitForHost"])).toBeVisible();
  // The live region is there, empty, before it has anything to say.
  for (const page of [host, guest]) await expect(announcement(page)).toHaveText("");

  // Start by keyboard: every member sees the progress, the live region says the server is being prepared.
  await host.getByRole("button", { name: uk["platform.room.start"] }).focus();
  await host.keyboard.press("Enter");
  for (const page of [host, guest]) {
    await expect(progress(page)).toBeVisible();
    await expect(announcement(page)).toHaveText(uk["platform.room.starting"]);
  }
  await expect(progress(host)).toBeFocused();
  await expect(guest.getByRole("button", { name: uk["platform.room.cancelStart"] })).toHaveCount(0);
  // The seconds count up on screen.
  await expect(progress(host)).toContainText(/[1-9]/, { timeout: 3_000 });

  // The Starting lobby passes axe at WCAG 2.2 AA. Headless Firefox crashes the page in axe's
  // target-size rule (#150); Chromium (CI) and WebKit run the check.
  if (browserName !== "firefox") {
    const { violations } = await new AxeBuilder({ page: host }).withTags(WCAG_22_AA).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);
  }

  // Tab reaches Cancel; Enter takes the room back to Lobby with no error and focus on Start.
  await host.keyboard.press("Tab");
  await expect(host.getByRole("button", { name: uk["platform.room.cancelStart"] })).toBeFocused();
  await host.keyboard.press("Enter");
  const start = host.getByRole("button", { name: uk["platform.room.start"] });
  await expect(start).toBeFocused();
  await expect(host.getByRole("alert").filter({ hasText: uk["platform.room.startFailed"] })).toHaveCount(0);
  await expect(announcement(guest)).toHaveText(uk["platform.room.startEnded"]);
  await expect(guest.getByText(uk["platform.room.waitForHost"])).toBeVisible();

  // A start the realtime pool never answers runs out: back to Lobby, the alert, and Try again with focus.
  await start.press("Enter");
  await expect(progress(host)).toBeVisible();
  const tryAgain = host.getByRole("button", { name: uk["platform.room.tryAgain"] });
  await expect(tryAgain).toBeFocused({ timeout: NO_VM_START_TIMEOUT_MS + 5_000 });
  await expect(host.getByRole("alert").filter({ hasText: uk["platform.room.startFailed"] })).toBeVisible();
  await expect(announcement(guest)).toHaveText(uk["platform.room.startEnded"]);
  // Everyone is still in the room.
  for (const page of [host, guest]) await expect(page.locator(".member-list li")).toHaveCount(2);
});
