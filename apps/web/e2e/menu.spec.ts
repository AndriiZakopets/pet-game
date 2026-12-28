// The in-game menu in real browsers (#262, #261): Esc and the Menu button open it, focus stays
// inside, Esc or a click outside closes it and focus goes back; it lists the players with their
// seats and the game's controls; it pauses nothing (the other player moves on meanwhile); a key
// held when it opens does not stick; only the host has "Restart the level"; Leave goes back to the
// game's page; and it passes axe at WCAG 2.2 AA. Two players on the default stack's demo level.
import { AxeBuilder } from "@axe-core/playwright";
import { type Browser, type BrowserContext, type Page, expect, test } from "@playwright/test";
import uk from "../src/messages/uk.json" with { type: "json" };
import hurtomUk from "@pet-game/hurtom-manifest/messages/uk.json" with { type: "json" };

const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const players: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(players.splice(0).map((context) => context.close()));
});

async function newPlayer(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ locale: "uk-UA" });
  players.push(context);
  return context.newPage();
}

const canvas = (page: Page) => page.locator("canvas.game-canvas");
const dialog = (page: Page) => page.getByRole("dialog", { name: uk["platform.menu.title"] });
const menuButton = (page: Page) => page.getByRole("button", { name: uk["platform.menu.open"] });
const item = (page: Page, id: "resume" | "restart" | "leave") =>
  dialog(page).getByRole("button", { name: uk[`platform.menu.${id}`] });

/** Each body's seat and x in pixels, as the canvas mirrors them. */
async function bodies(page: Page): Promise<Map<number, number>> {
  const parsed: unknown = JSON.parse((await canvas(page).getAttribute("data-bodies")) ?? "[]");
  const found = new Map<number, number>();
  if (!Array.isArray(parsed)) return found;
  for (const b of parsed as unknown[])
    if (
      typeof b === "object" &&
      b !== null &&
      "seat" in b &&
      "x" in b &&
      typeof b.seat === "number" &&
      typeof b.x === "number"
    )
      found.set(b.seat, b.x);
  return found;
}

const xOf = async (page: Page, seat: number): Promise<number> => (await bodies(page)).get(seat) ?? Number.NaN;

/** Waits until `seat`'s x stops changing (two reads 300 ms apart agree), and returns it. */
async function settledX(page: Page, seat: number): Promise<number> {
  let last = Number.NaN;
  await expect
    .poll(
      async () => {
        const x = await xOf(page, seat);
        const same = x === last;
        last = x;
        return same;
      },
      { intervals: [300], timeout: 10_000 },
    )
    .toBe(true);
  return last;
}

/** Whether the page's focus is inside the open dialog. */
const focusInDialog = (page: Page) =>
  page.evaluate(() => document.querySelector("[role=dialog]")?.contains(document.activeElement) === true);

/** A host and a guest in a started Hurtom room: both playing on the demo level. */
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
    await expect(canvas(page)).toBeFocused();
  }
  return { host, guest };
}

test("Esc opens the menu with focus inside; a held key does not stick, the others play on, and Esc closes it", async ({
  browser,
  browserName,
}) => {
  const { host, guest } = await startRoom(browser);
  await expect(dialog(guest)).toHaveCount(0);

  // The guest (seat 1, with room to walk right) holds the right arrow until the host sees the move
  // (so the server took the inputs); Esc then opens the menu with the key still down. The field
  // blurs, the game lets go, and the character stops, though the key is not released until later.
  const start = await xOf(guest, 1);
  await guest.keyboard.down("ArrowRight");
  await expect.poll(() => xOf(host, 1), { timeout: 10_000 }).toBeGreaterThan(start + 40);
  await guest.keyboard.press("Escape");
  await expect(dialog(guest)).toBeVisible();
  await expect(item(guest, "resume")).toBeFocused();
  const stopped = await settledX(guest, 1);
  await guest.keyboard.up("ArrowRight");
  // The server has it there too: both screens agree on where it stopped.
  await expect.poll(() => xOf(host, 1), { timeout: 10_000 }).toBe(stopped);

  // The menu pauses nothing: the host walks on and the guest, behind the menu, sees it.
  const hostAt = await xOf(guest, 0);
  await host.keyboard.down("ArrowRight");
  await expect.poll(() => xOf(guest, 0), { timeout: 10_000 }).toBeGreaterThan(hostAt + 16);
  await host.keyboard.up("ArrowRight");
  expect(await xOf(guest, 1)).toBe(stopped);

  // Focus stays inside the dialog however far the guest tabs.
  for (let i = 0; i < 8; i++) {
    await guest.keyboard.press("Tab");
    expect(await focusInDialog(guest)).toBe(true);
  }
  await guest.keyboard.press("Shift+Tab");
  expect(await focusInDialog(guest)).toBe(true);

  // The players, with each seat's number, and the controls, in Ukrainian.
  const row = (name: string) => dialog(guest).getByRole("listitem").filter({ hasText: name });
  await expect(row("Андрій")).toContainText(uk["platform.room.you"]);
  await expect(row("Андрій")).toContainText("місце 2");
  await expect(row("Оля")).toContainText(uk["platform.room.host"]);
  await expect(row("Оля")).toContainText("місце 1");
  await expect(dialog(guest)).toContainText(hurtomUk["hurtom.controls.move"]);
  await expect(dialog(guest)).toContainText(hurtomUk["hurtom.controls.jump"]);
  await expect(dialog(guest)).toContainText(uk["platform.menu.menuKey"]);

  // The menu passes axe at WCAG 2.2 AA. Headless Firefox crashes the page in axe's target-size
  // rule (#150); Chromium (CI) and WebKit run the check.
  if (browserName !== "firefox") {
    const { violations } = await new AxeBuilder({ page: guest })
      .include("[role=dialog]")
      .withTags(WCAG_22_AA)
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);
  }

  // Esc closes it, focus goes back to the field, and the released key left nothing held.
  await guest.keyboard.press("Escape");
  await expect(dialog(guest)).toHaveCount(0);
  await expect(canvas(guest)).toBeFocused();
  await guest.waitForTimeout(600);
  expect(await xOf(guest, 1)).toBe(stopped);
});

test("the Menu button and a click outside open and close it; Resume returns to the game; a guest has no Restart", async ({
  browser,
}) => {
  const { host, guest } = await startRoom(browser);

  await menuButton(guest).click();
  await expect(dialog(guest)).toBeVisible();
  await expect(item(guest, "resume")).toBeFocused();
  await expect(item(guest, "restart")).toHaveCount(0);
  await expect(item(guest, "leave")).toBeVisible();
  await item(guest, "resume").click();
  await expect(dialog(guest)).toHaveCount(0);
  // Focus is on the game field, not the button: the arrow keys play, and Space does not reopen the menu.
  await expect(canvas(guest)).toBeFocused();
  await guest.keyboard.press("Space");
  await expect(dialog(guest)).toHaveCount(0);

  await menuButton(guest).click();
  await expect(dialog(guest)).toBeVisible();
  await guest.mouse.click(4, 4); // on the backdrop
  await expect(dialog(guest)).toHaveCount(0);
  await expect(canvas(guest)).toBeFocused();

  // A held Esc is one press: its auto-repeat neither closes the menu nor flickers it.
  await guest.keyboard.down("Escape");
  await expect(dialog(guest)).toBeVisible();
  await guest.keyboard.down("Escape"); // the key is down already: this one is the auto-repeat
  await guest.keyboard.down("Escape");
  await guest.waitForTimeout(300);
  await expect(dialog(guest)).toBeVisible();
  await guest.keyboard.up("Escape");
  await guest.keyboard.press("Escape");
  await expect(dialog(guest)).toHaveCount(0);
  await expect(canvas(guest)).toBeFocused();

  // The host's menu has Restart, in order: Resume, Restart, Leave.
  await host.keyboard.press("Escape");
  await expect(dialog(host).getByRole("button")).toHaveText([
    uk["platform.menu.resume"],
    uk["platform.menu.restart"],
    uk["platform.menu.leave"],
  ]);
});

test("the host restarts the level from the menu, and a guest leaves to the game's page", async ({ browser }) => {
  const { host, guest } = await startRoom(browser);
  // Both bodies are in play, on their spawn points, and still there a moment later.
  let spawns = new Map<number, number>();
  await expect
    .poll(
      async () => {
        const before = spawns;
        spawns = await bodies(host);
        return spawns.size === 2 && [...spawns].every(([seat, x]) => before.get(seat) === x);
      },
      { intervals: [300], timeout: 10_000 },
    )
    .toBe(true);

  // Both walk away from their spawn points; the host's Restart puts both back, for both screens.
  await Promise.all([host.keyboard.down("ArrowRight"), guest.keyboard.down("ArrowRight")]);
  await expect.poll(() => xOf(host, 0), { timeout: 10_000 }).toBeGreaterThan((spawns.get(0) ?? 0) + 16);
  await Promise.all([host.keyboard.up("ArrowRight"), guest.keyboard.up("ArrowRight")]);
  await host.keyboard.press("Escape");
  await item(host, "restart").click();
  await expect(dialog(host)).toHaveCount(0);
  await expect(canvas(host)).toBeFocused();
  for (const page of [host, guest])
    await expect.poll(async () => [...(await bodies(page))], { timeout: 10_000 }).toEqual([...spawns]);

  await guest.keyboard.press("Escape");
  await item(guest, "leave").click();
  await expect(guest).toHaveURL(/\/uk\/games\/hurtom$/);
  // The host's list no longer holds the guest.
  await host.keyboard.press("Escape");
  await expect(dialog(host).getByRole("listitem").filter({ hasText: "Андрій" })).toHaveCount(0);
});
