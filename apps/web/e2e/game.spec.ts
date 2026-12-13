// The squares on the realtime pool in real browsers (#139): the host starts a `probe-realtime`
// room, both players follow the hand-off to the realtime room server, and the guest jumps onto
// the host's square. Each player is a separate browser context. The canvas's `data-squares`
// mirrors the drawn state (games/probe/client). The guest's sockets to the realtime room server
// go through Playwright, so the test can drop the guest's connection in the middle of the game.
import { AxeBuilder } from "@axe-core/playwright";
import { type Browser, type BrowserContext, type Page, type WebSocketRoute, expect, test } from "@playwright/test";
import uk from "../src/messages/uk.json" with { type: "json" };

const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SIZE = 40;

interface DrawnSquare {
  readonly seat: number;
  readonly x: number;
  readonly y: number;
  readonly ground: number;
  readonly nickname: string | null;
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
    typeof value.ground === "number" &&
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
  // The guest's control channel on the realtime pool: passed through to the server, except while
  // `stalling`, when one attempt connects to nothing, so the guest stays reconnecting.
  const passed: { page: WebSocketRoute; server: WebSocketRoute }[] = [];
  let stalling = false;
  const stalled = Promise.withResolvers<WebSocketRoute>();
  await guest.routeWebSocket(/:8788\//, (ws) => {
    if (stalling) {
      stalling = false;
      stalled.resolve(ws);
      return;
    }
    passed.push({ page: ws, server: ws.connectToServer() });
  });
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
    // Every player sees each square's nickname above it, from the room's member list.
    await expect.poll(async () => (await squares(page)).map((s) => s.nickname)).toEqual(["Оля", "Андрій"]);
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

  // A drop of the guest's control channel: the game stays on screen, frozen, and keeps focus.
  const live = passed.at(-1);
  if (live === undefined) throw new Error("the guest never reached the realtime pool");
  stalling = true;
  await live.server.close();
  await live.page.close();
  const attempt = await stalled.promise;
  await expect(canvas(guest)).toHaveAttribute("data-status", "frozen");
  await expect(canvas(guest)).toBeFocused();
  // The next attempt gets through: the pool's welcome starts the game client again (a fresh
  // model and a new WebRTC offer, since the server closed the old DataChannel), focus stays.
  await attempt.close();
  await expect(canvas(guest)).toHaveAttribute("data-status", "playing", { timeout: 10_000 });
  await expect(canvas(guest)).toBeFocused();
  await expect.poll(() => stacked(guest), { timeout: 5_000 }).toBe(true);
  // The guest still plays: it walks right, off the host's square.
  const before = (await squares(guest))[1]?.x ?? 0;
  await guest.keyboard.down("ArrowRight");
  await expect.poll(async () => (await squares(guest))[1]?.x ?? 0, { timeout: 5_000 }).toBeGreaterThan(before + 20);
  await guest.keyboard.up("ArrowRight");
  if (browserName === "chromium")
    await expect(canvas(guest)).toHaveAttribute("data-transport", "webrtc", { timeout: 10_000 });

  // The room and game frame pass axe at WCAG 2.2 AA while the game runs. Headless Firefox crashes
  // the page in axe's target-size rule here (#150); Chromium (CI) and WebKit run the check.
  test.skip(browserName === "firefox", "#150: Firefox crashes in axe target-size on this page");
  const { violations } = await new AxeBuilder({ page: host }).withTags(WCAG_22_AA).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);
});

// #50: a guest who misses the `migrate` (a slow network, a closed tab) still reaches the game: its
// control channel to the standard pool drops right where the `migrate` would arrive, the client
// reconnects there, and the room record sends it on to the realtime pool.
test("a guest who misses the migrate follows the room record to the game", async ({ browser }) => {
  const host = await newPlayer(browser);
  await host.goto("/uk/?game=probe-realtime");
  await host.getByLabel(uk["platform.play.nickname"]).fill("Оля");
  await host.getByRole("button", { name: uk["platform.play.create"] }).click();
  await expect(host).toHaveURL(/\/uk\/rooms\/[23456789A-HJKMNP-Z]{6}$/);
  const code = new URL(host.url()).pathname.split("/").at(-1) ?? "";

  const guest = await newPlayer(browser);
  let dropped = 0;
  await guest.routeWebSocket(/:8787\//, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((message) => {
      if (dropped === 0 && typeof message === "string" && message.includes('"type":"migrate"')) {
        dropped += 1;
        void ws.close();
        void server.close();
        return;
      }
      ws.send(message);
    });
  });
  await guest.goto(`/uk/join/${code}`);
  await guest.getByLabel(uk["platform.play.nickname"]).fill("Андрій");
  await guest.getByRole("button", { name: uk["platform.join.submit"] }).click();
  await expect(guest.getByText(uk["platform.room.waitForHost"])).toBeVisible();

  await host.getByRole("button", { name: uk["platform.room.start"] }).click();
  for (const page of [host, guest]) {
    await expect(canvas(page)).toHaveAttribute("data-status", "playing", { timeout: 15_000 });
    await expect.poll(async () => (await squares(page)).map((s) => s.seat)).toEqual([0, 1]);
  }
  expect(dropped).toBe(1);
});
