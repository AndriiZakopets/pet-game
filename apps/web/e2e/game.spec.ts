// The squares on the realtime pool in real browsers (#139): the host starts a `probe-realtime`
// room, both players follow the hand-off to the realtime room server, and the guest jumps onto
// the host's square. Each player is a separate browser context. The canvas's `data-squares`
// mirrors the drawn state (games/probe/client).
import { AxeBuilder } from "@axe-core/playwright";
import { type Browser, type BrowserContext, type Page, expect, test } from "@playwright/test";
import uk from "../src/messages/uk.json" with { type: "json" };

const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SIZE = 40;

interface DrawnSquare {
  readonly seat: number;
  readonly x: number;
  readonly y: number;
  readonly ground: number;
}

function isSquare(value: unknown): value is DrawnSquare {
  return (
    typeof value === "object" &&
    value !== null &&
    "seat" in value &&
    typeof value.seat === "number" &&
    "x" in value &&
    typeof value.x === "number" &&
    "y" in value &&
    typeof value.y === "number" &&
    "ground" in value &&
    typeof value.ground === "number"
  );
}

const players: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(players.splice(0).map((context) => context.close()));
});

async function newPlayer(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ locale: "uk-UA" });
  players.push(context);
  return context.newPage();
}

function canvas(page: Page) {
  return page.locator("canvas.game-canvas");
}

async function squares(page: Page): Promise<DrawnSquare[]> {
  const parsed: unknown = JSON.parse((await canvas(page).getAttribute("data-squares")) ?? "[]");
  return Array.isArray(parsed) ? parsed.filter(isSquare) : [];
}

/** Seat 1 stands on seat 0: on top of it, with seat 0 as its ground. */
async function stacked(page: Page): Promise<boolean> {
  const [bottom, top] = await squares(page);
  return bottom !== undefined && top !== undefined && top.ground === bottom.seat && top.y === bottom.y - SIZE;
}

test("two players start the squares, and one jumps onto the other", async ({ browser, browserName }) => {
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
  await expect(guest.getByRole("button", { name: uk["platform.room.start"] })).toHaveCount(0);

  // Keyboard-only start (accessibility.md rule 1): Enter on the Start button, then focus is on the game.
  await host.getByRole("button", { name: uk["platform.room.start"] }).focus();
  await host.keyboard.press("Enter");
  for (const page of [host, guest]) {
    await expect(canvas(page)).toHaveAttribute("data-status", "playing", { timeout: 15_000 });
    await expect.poll(async () => (await squares(page)).map((s) => s.seat)).toEqual([0, 1]);
  }
  for (const page of [host, guest]) await expect(canvas(page)).toBeFocused();

  // The guest jumps left and lets go of the arrow once above the host's square.
  await guest.keyboard.down("ArrowUp");
  await guest.keyboard.down("ArrowLeft");
  await guest.waitForFunction(`(() => {
    const drawn = JSON.parse(document.querySelector("canvas.game-canvas")?.dataset.squares ?? "[]");
    const [bottom, top] = drawn;
    return bottom !== undefined && top !== undefined && top.x <= bottom.x + 20;
  })()`);
  await guest.keyboard.up("ArrowLeft");
  await expect.poll(() => stacked(guest), { timeout: 5_000 }).toBe(true);
  await guest.keyboard.up("ArrowUp");
  // Both players see the same world: the host sees the guest standing on its square.
  await expect.poll(() => stacked(host), { timeout: 5_000 }).toBe(true);
  // The game channel moves to the WebRTC DataChannel once it opens; the WebSocket carries it until then.
  if (browserName === "chromium") await expect(canvas(guest)).toHaveAttribute("data-transport", "webrtc");
  for (const page of [host, guest]) {
    const transport = (await canvas(page).getAttribute("data-transport")) ?? "";
    test.info().annotations.push({ type: "transport", description: transport });
  }

  // The room and game frame pass axe at WCAG 2.2 AA while the game runs. Headless Firefox crashes
  // the page in axe's target-size rule here (#150); Chromium (CI) and WebKit run the check.
  test.skip(browserName === "firefox", "#150: Firefox crashes in axe target-size on this page");
  const { violations } = await new AxeBuilder({ page: host }).withTags(WCAG_22_AA).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);
});
