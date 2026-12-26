// Hurtom on the realtime pool in real browsers (#74): the host creates a `hurtom` room (hidden in
// the catalog, reached with `?game=hurtom`), a friend joins, the host starts, both follow the
// hand-off to the realtime room server and each moves their own character. The guest's connection
// drops mid-level and comes back to the same character; then both walk into the test level's exit
// and every player sees the level finished. Each player is a separate browser context. The canvas
// mirrors what it shows (games/hurtom/client): `data-bodies`, `data-result`, `data-transport`.
import { type Browser, type BrowserContext, type Page, type WebSocketRoute, expect, test } from "@playwright/test";
import uk from "../src/messages/uk.json" with { type: "json" };

interface Body {
  readonly seat: number;
  readonly x: number;
  readonly y: number;
  readonly nickname: string | null;
}

function isBody(value: unknown): value is Body {
  return (
    typeof value === "object" &&
    value !== null &&
    "seat" in value &&
    typeof value.seat === "number" &&
    "x" in value &&
    typeof value.x === "number" &&
    "y" in value &&
    typeof value.y === "number" &&
    "nickname" in value &&
    (value.nickname === null || typeof value.nickname === "string")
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

const canvas = (page: Page) => page.locator("canvas.game-canvas");

async function bodies(page: Page): Promise<Body[]> {
  const parsed: unknown = JSON.parse((await canvas(page).getAttribute("data-bodies")) ?? "[]");
  return Array.isArray(parsed) ? parsed.filter(isBody) : [];
}

const xOf = async (page: Page, seat: number): Promise<number> =>
  (await bodies(page)).find((b) => b.seat === seat)?.x ?? Number.NaN;

/** Where both players see `seat`'s character, once they agree; `NaN` while they differ. */
async function agreedX(a: Page, b: Page, seat: number): Promise<number> {
  const [x, y] = await Promise.all([xOf(a, seat), xOf(b, seat)]);
  return x === y ? x : Number.NaN;
}

/** Holds `key` on `page` until `done` holds, at most `timeout` ms. */
async function holdUntil(page: Page, key: string, done: () => Promise<boolean>, timeout = 10_000): Promise<void> {
  await page.keyboard.down(key);
  await expect.poll(done, { timeout }).toBe(true);
  await page.keyboard.up(key);
}

test("two players start Hurtom, each moves their own character, one reconnects, both finish the level", async ({
  browser,
  browserName,
}) => {
  const host = await newPlayer(browser);
  await host.goto("/uk/?game=hurtom");
  await host.getByLabel(uk["platform.play.nickname"]).fill("Оля");
  await host.getByRole("button", { name: uk["platform.play.create"] }).click();
  await expect(host).toHaveURL(/\/uk\/rooms\/[23456789A-HJKMNP-Z]{6}$/);
  const code = new URL(host.url()).pathname.split("/").at(-1) ?? "";

  const guest = await newPlayer(browser);
  // The guest's control channel on the realtime pool goes through the test, so it can drop it.
  const passed: { page: WebSocketRoute; server: WebSocketRoute }[] = [];
  await guest.routeWebSocket(/:8788\//, (ws) => {
    passed.push({ page: ws, server: ws.connectToServer() });
  });
  await guest.goto(`/uk/join/${code}`);
  await guest.getByLabel(uk["platform.play.nickname"]).fill("Андрій");
  await guest.getByRole("button", { name: uk["platform.join.submit"] }).click();
  await expect(guest.getByText(uk["platform.room.waitForHost"])).toBeVisible();

  await host.getByRole("button", { name: uk["platform.room.start"] }).click();
  for (const page of [host, guest]) {
    await expect(canvas(page)).toHaveAttribute("data-status", "playing", { timeout: 15_000 });
    await expect(canvas(page)).toHaveAttribute("data-level", "test-room");
    await expect
      .poll(async () => (await bodies(page)).map((b) => [b.seat, b.nickname]))
      .toEqual([
        [0, "Оля"],
        [1, "Андрій"],
      ]);
    await expect(canvas(page)).toBeFocused();
    // Drawn at the game's aspect ratio (its 32 × 18 tile view), not stretched to the shell's frame.
    const ratio = await canvas(page).evaluate((c) => c.clientWidth / c.clientHeight);
    expect(ratio).toBeCloseTo(512 / 288, 1);
  }

  // Each player moves their own character. A key is held until the other player sees the move,
  // which they can only through inputs the server took and relayed. Both screens predict, so the
  // test then waits until they agree with the key up: that is where the server has the character.
  const hostAt = await xOf(host, 0);
  const guestAt = await xOf(guest, 1);
  await holdUntil(guest, "ArrowRight", async () => (await xOf(host, 1)) > guestAt + 16);
  await expect.poll(() => agreedX(host, guest, 1), { timeout: 5_000 }).toBeGreaterThan(guestAt);
  expect(await agreedX(host, guest, 0)).toBe(hostAt);
  await holdUntil(host, "ArrowLeft", async () => (await xOf(guest, 0)) < hostAt - 4);
  await expect.poll(() => agreedX(host, guest, 0), { timeout: 5_000 }).toBeLessThan(hostAt);

  // The game channel moves to the WebRTC DataChannel once it opens; the WebSocket carries it until then.
  if (browserName === "chromium") await expect(canvas(guest)).toHaveAttribute("data-transport", "webrtc");

  // The guest's connection drops mid-level and comes back: the same seat, the same character
  // where it stood, its nickname, and the level goes on.
  await expect.poll(() => agreedX(host, guest, 1), { timeout: 5_000 }).not.toBeNaN();
  const held = await agreedX(host, guest, 1);
  const live = passed.at(-1);
  if (live === undefined) throw new Error("the guest never reached the realtime pool");
  await live.server.close();
  await live.page.close();
  await expect.poll(() => passed.length, { timeout: 10_000 }).toBeGreaterThan(1);
  await expect(canvas(guest)).toHaveAttribute("data-status", "playing", { timeout: 10_000 });
  await expect
    .poll(async () => (await bodies(guest)).find((b) => b.seat === 1))
    .toMatchObject({
      seat: 1,
      x: held,
      nickname: "Андрій",
    });
  await expect(canvas(guest)).toBeFocused();

  // Both walk right into the exit: every player sees the level finished, with both in the result.
  await Promise.all([host.keyboard.down("ArrowRight"), guest.keyboard.down("ArrowRight")]);
  for (const page of [host, guest])
    await expect(canvas(page)).not.toHaveAttribute("data-result", "", { timeout: 15_000 });
  await Promise.all([host.keyboard.up("ArrowRight"), guest.keyboard.up("ArrowRight")]);
  for (const page of [host, guest]) {
    const result: unknown = JSON.parse((await canvas(page).getAttribute("data-result")) ?? "null");
    expect(result).toMatchObject({ levelId: "test-room", players: [{ seat: 0 }, { seat: 1 }] });
  }
});
