// Rooms on the standard pool in real browsers (#138): create a room, join it by code and by
// invite link from other browser contexts (one context per player, each with its own browser
// identity), the lobby's member list and announcements, a language switch that keeps the room,
// keyboard-only use, and axe at WCAG 2.2 AA on the new pages. Rooms are made on a game's own
// page (`/<locale>/games/<id>`, #259); `probe-event` is hidden from the home page, so these tests
// open its page directly. The catalog's way in is `catalog.spec.ts`.
import { AxeBuilder } from "@axe-core/playwright";
import { type Browser, type BrowserContext, type Locator, type Page, expect, test } from "@playwright/test";
import en from "../src/messages/en.json" with { type: "json" };
import uk from "../src/messages/uk.json" with { type: "json" };

const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const MESSAGES = { uk, en } as const;
type Locale = keyof typeof MESSAGES;

/** A message with its `{placeholders}` as a pattern that matches any value. */
function pattern(text: string): RegExp {
  const escaped = text.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped.replace(/\{[^}]+\}/g, ".+")}$`);
}

/** A new player: a fresh browser context, so a fresh browser identity. */
async function newPlayer(browser: Browser, locale = "uk-UA"): Promise<Page> {
  const context = await browser.newContext({ locale });
  players.push(context);
  return context.newPage();
}

// Contexts made with `browser.newContext()` outlive the test unless closed: their lobbies would
// keep sockets open and slow later tests down (WebKit timed out under that load).
const players: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(players.splice(0).map((context) => context.close()));
});

async function createRoom(page: Page, nickname: string, locale: Locale = "uk"): Promise<string> {
  const m = MESSAGES[locale];
  await page.goto(`/${locale}/games/probe-event`);
  await page.getByLabel(m["platform.play.nickname"]).fill(nickname);
  await page.getByRole("button", { name: m["platform.play.create"] }).click();
  await expect(page).toHaveURL(new RegExp(`/${locale}/rooms/[23456789A-HJKMNP-Z]{6}$`));
  return new URL(page.url()).pathname.split("/").at(-1) ?? "";
}

/** The nicknames in the lobby's member list, in order. */
function memberNames(page: Page) {
  return page.locator(".member-list .nickname");
}

/** The seat tag of seat `number` (1-based, as the game draws it). */
function seatTag(number: number, locale: Locale = "uk"): string {
  return MESSAGES[locale]["platform.room.seat"].replace("{number, number}", String(number));
}

function member(page: Page, nickname: string) {
  return page.locator(".member-list li").filter({ has: page.locator(".nickname", { hasText: nickname }) });
}

test("one player creates a room, others join by code and by invite link, and every lobby lists everyone", async ({
  browser,
}) => {
  const host = await newPlayer(browser);
  const code = await createRoom(host, "Оля");
  await expect(host.getByRole("heading", { level: 1 })).toHaveText(pattern(uk["platform.room.title"]));
  await expect(host.locator("h1 .room-code")).toHaveText(`${code.slice(0, 3)}-${code.slice(3)}`);
  await expect(memberNames(host)).toHaveText(["Оля"]);
  await expect(member(host, "Оля")).toContainText(uk["platform.room.host"]);
  await expect(member(host, "Оля")).toContainText(uk["platform.room.you"]);

  // Join by code, typed in lower case with a hyphen.
  const guest = await newPlayer(browser);
  await guest.goto("/uk/");
  await guest.getByLabel(uk["platform.play.code"]).fill(`${code.slice(0, 3)}-${code.slice(3)}`.toLowerCase());
  await guest.getByRole("button", { name: uk["platform.play.join"] }).click();
  // A browser with no nickname is asked for one first, then enters the room.
  await expect(guest).toHaveURL(`/uk/join/${code}`);
  await guest.getByLabel(uk["platform.play.nickname"]).fill("Андрій");
  await guest.getByRole("button", { name: uk["platform.join.submit"] }).click();
  await expect(guest).toHaveURL(`/uk/rooms/${code}`);
  await expect(memberNames(guest)).toHaveText(["Оля", "Андрій"]);
  await expect(memberNames(host)).toHaveText(["Оля", "Андрій"]);
  await expect(host.getByTestId("announcements")).toContainText("Андрій");

  // Join by the invite link the host sees: a nickname gate first, then the lobby.
  const inviteLink = await host.locator(".invite-link a").getAttribute("href");
  expect(inviteLink).toMatch(new RegExp(`/uk/join/${code}$`));
  const friend = await newPlayer(browser, "en-US");
  await friend.goto(inviteLink ?? "");
  await expect(friend.getByRole("heading", { level: 1 })).toHaveText(uk["platform.join.title"]);
  await expect(friend.locator(".room-code")).toHaveText(`${code.slice(0, 3)}-${code.slice(3)}`);
  await friend.getByLabel(uk["platform.play.nickname"]).fill("Sam");
  await friend.getByRole("button", { name: uk["platform.join.submit"] }).click();
  await expect(friend).toHaveURL(`/uk/rooms/${code}`);

  for (const page of [host, guest, friend]) await expect(memberNames(page)).toHaveText(["Оля", "Андрій", "Sam"]);
  // Each member shows their seat number, the number the game draws on their player.
  for (const [name, seat] of [
    ["Оля", 1],
    ["Андрій", 2],
    ["Sam", 3],
  ] as const)
    await expect(member(guest, name).locator(".seat")).toHaveText(seatTag(seat));
  await expect(member(friend, "Sam")).toContainText(uk["platform.room.you"]);
  await expect(member(friend, "Оля")).toContainText(uk["platform.room.host"]);

  // Leaving removes the member from everyone's list.
  await friend.getByRole("button", { name: uk["platform.room.leave"] }).click();
  await expect(friend).toHaveURL("/uk/");
  await expect(memberNames(host)).toHaveText(["Оля", "Андрій"]);
});

test("a reload rejoins as the same member, and a closed tab shows as away", async ({ browser }) => {
  const host = await newPlayer(browser);
  const code = await createRoom(host, "Оля");
  const guest = await newPlayer(browser);
  await guest.goto(`/uk/join/${code}`);
  await guest.getByLabel(uk["platform.play.nickname"]).fill("Андрій");
  await guest.getByRole("button", { name: uk["platform.join.submit"] }).click();
  await expect(memberNames(host)).toHaveText(["Оля", "Андрій"]);

  await guest.reload();
  await expect(memberNames(guest)).toHaveText(["Оля", "Андрій"]);
  await expect(member(host, "Андрій")).not.toContainText(uk["platform.room.away"]);

  await guest.close();
  await expect(member(host, "Андрій")).toContainText(uk["platform.room.away"]);
  await expect(host.getByTestId("announcements")).toContainText("Андрій");
});

test("switching language in the lobby keeps the connection, the room and the seat", async ({ browser }) => {
  const host = await newPlayer(browser);
  const code = await createRoom(host, "Оля");
  const guest = await newPlayer(browser);
  await guest.goto(`/uk/join/${code}`);
  await guest.getByLabel(uk["platform.play.nickname"]).fill("Андрій");
  await guest.getByRole("button", { name: uk["platform.join.submit"] }).click();
  await expect(memberNames(host)).toHaveText(["Оля", "Андрій"]);
  await host.evaluate(() => Object.assign(window, { noReloadMarker: true }));

  await host.getByRole("button", { name: uk["platform.locale.label"] }).click();
  await host.getByRole("option", { name: "English" }).click();
  await expect(host).toHaveURL(`/en/rooms/${code}`);
  await expect(host.locator("html")).toHaveAttribute("lang", "en");
  await expect(host.getByRole("heading", { level: 1 })).toHaveText(pattern(en["platform.room.title"]));
  await expect(member(host, "Оля")).toContainText(en["platform.room.host"]);
  await expect(memberNames(host)).toHaveText(["Оля", "Андрій"]);
  expect(await host.evaluate(() => "noReloadMarker" in window)).toBe(true);
  // The other player never saw the host go away: the socket stayed open.
  await expect(member(guest, "Оля")).not.toContainText(uk["platform.room.away"]);
  await expect(guest.getByTestId("announcements")).not.toContainText("Оля");
  await expect(host.locator(".invite-link a")).toHaveAttribute("href", new RegExp(`/en/join/${code}$`));
});

test("an unknown code says so in an alert with a way home; a malformed code is caught on the home page", async ({
  page,
}) => {
  await page.goto("/en/");
  const codeField = page.getByLabel(en["platform.play.code"]);
  await codeField.fill("abc");
  await page.getByRole("button", { name: en["platform.play.join"] }).click();
  await expect(page.getByText(en["platform.play.codeInvalid"])).toBeVisible();
  await expect(codeField).toHaveAttribute("aria-invalid", "true");
  await expect(codeField).toBeFocused();
  await expect(page).toHaveURL("/en/");

  await codeField.fill("ZZZ-ZZZ");
  await page.getByRole("button", { name: en["platform.play.join"] }).click();
  await expect(page).toHaveURL("/en/join/ZZZZZZ");
  await page.getByLabel(en["platform.play.nickname"]).fill("Sam");
  await page.getByRole("button", { name: en["platform.join.submit"] }).click();
  await expect(page).toHaveURL("/en/rooms/ZZZZZZ");
  await expect(page.getByRole("alert")).toHaveText(en["platform.room.notFound"]);
  await page.getByRole("link", { name: en["platform.notFound.home"] }).click();
  await expect(page).toHaveURL("/en/");
});

test("create needs a valid nickname", async ({ page }) => {
  await page.goto("/en/games/probe-event");
  const nickname = page.getByLabel(en["platform.play.nickname"]);
  await nickname.fill("   ");
  await page.getByRole("button", { name: en["platform.play.create"] }).click();
  await expect(nickname).toHaveAttribute("aria-invalid", "true");
  await expect(nickname).toBeFocused();
  await expect(page.getByText(pattern(en["platform.play.nicknameInvalid"]))).toBeVisible();
  await expect(page).toHaveURL("/en/games/probe-event");
});

test("a returning player can rename on the home page before joining; a new player sees only the code box", async ({
  browser,
}) => {
  const host = await newPlayer(browser);
  const code = await createRoom(host, "Оля");

  const newcomer = await newPlayer(browser);
  await newcomer.goto("/uk/");
  await expect(newcomer.getByLabel(uk["platform.play.code"])).toBeVisible();
  await expect(newcomer.getByLabel(uk["platform.play.nickname"])).toHaveCount(0);

  // This browser made a room under "Андрій" before: the home page offers that name for a change.
  const returning = await newPlayer(browser);
  await createRoom(returning, "Андрій");
  await returning.goto("/uk/");
  const nickname = returning.getByLabel(uk["platform.play.nickname"]);
  await expect(nickname).toHaveValue("Андрій");
  await nickname.fill("   ");
  await returning.getByLabel(uk["platform.play.code"]).fill(code);
  await returning.getByRole("button", { name: uk["platform.play.join"] }).click();
  await expect(nickname).toHaveAttribute("aria-invalid", "true");
  await expect(nickname).toBeFocused();
  await expect(returning).toHaveURL("/uk/");

  await nickname.fill("Андрій Новий");
  await returning.getByRole("button", { name: uk["platform.play.join"] }).click();
  await expect(returning).toHaveURL(`/uk/rooms/${code}`);
  await expect(memberNames(host)).toHaveText(["Оля", "Андрій Новий"]);
  await expect(member(returning, "Андрій Новий")).toContainText(uk["platform.room.you"]);
});

test("the nickname is kept across reloads and shows as text, markup and all", async ({ browser }) => {
  const host = await newPlayer(browser);
  const nickname = '<b>Оля</b> & "Sam"';
  await createRoom(host, nickname);
  await expect(memberNames(host)).toHaveText([nickname]);
  await expect(host.locator(".member-list b")).toHaveCount(0);

  // The browser keeps it: the game's page asks no new name, the field shows the kept one.
  await host.goto("/uk/games/probe-event");
  await host.reload();
  await expect(host.getByLabel(uk["platform.play.nickname"])).toHaveValue(nickname);
});

/** The focused element draws an outline of at least 2 CSS px (accessibility.md rule 1). */
async function expectVisibleFocus(page: Page) {
  const outline = await page.evaluate(() => {
    const el = document.activeElement;
    if (el === null) return null;
    const style = getComputedStyle(el);
    return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
  });
  expect(outline?.style).not.toBe("none");
  expect(outline?.width).toBeGreaterThanOrEqual(2);
}

/** Presses Tab until `target` has focus (at most 6 times), checking the focus indicator at each stop. */
async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    await expectVisibleFocus(page);
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  await expect(target).toBeFocused();
}

test("create and join work keyboard-only with a visible focus indicator", async ({ browser }) => {
  const host = await newPlayer(browser);
  await host.goto("/uk/games/probe-event");
  await expect(host.getByLabel(uk["platform.play.nickname"])).toBeVisible();
  await host.keyboard.press("Tab"); // the language switch
  await host.keyboard.press("Tab"); // the way back to the home page
  await host.keyboard.press("Tab");
  await expect(host.getByLabel(uk["platform.play.nickname"])).toBeFocused();
  await expectVisibleFocus(host);
  await host.keyboard.type("Оля");
  await host.keyboard.press("Tab");
  await expect(host.getByRole("button", { name: uk["platform.play.create"] })).toBeFocused();
  await expectVisibleFocus(host);
  await host.keyboard.press("Enter");
  await expect(host).toHaveURL(/\/uk\/rooms\/[A-Z0-9]{6}$/);
  const code = new URL(host.url()).pathname.split("/").at(-1) ?? "";
  await expect(memberNames(host)).toHaveText(["Оля"]);

  const guest = await newPlayer(browser);
  await guest.goto("/uk/");
  await guest.keyboard.press("Tab"); // the language switch
  await guest.keyboard.press("Tab"); // the game's link
  await guest.keyboard.press("Tab"); // the code field
  await expect(guest.getByLabel(uk["platform.play.code"])).toBeFocused();
  await expectVisibleFocus(guest);
  await guest.keyboard.type(code.toLowerCase());
  await guest.keyboard.press("Enter");
  await expect(guest).toHaveURL(`/uk/join/${code}`);
  await guest.getByLabel(uk["platform.play.nickname"]).fill("Андрій");
  await guest.keyboard.press("Enter");
  await expect(guest).toHaveURL(`/uk/rooms/${code}`);
  await expect(memberNames(guest)).toHaveText(["Оля", "Андрій"]);

  // The lobby's controls are reachable by Tab, each with a visible focus indicator.
  await tabTo(guest, guest.getByRole("button", { name: uk["platform.room.copyLink"] }));
  await tabTo(guest, guest.getByRole("button", { name: uk["platform.room.leave"] }));
  await guest.keyboard.press("Enter");
  await expect(guest).toHaveURL("/uk/");
});

test.describe("axe finds no WCAG 2.2 AA violations on the room pages", () => {
  for (const locale of ["uk", "en"] as const) {
    for (const colorScheme of ["light", "dark"] as const) {
      test(`invite page and lobby, ${locale}, ${colorScheme}`, async ({ browser }) => {
        const host = await newPlayer(browser);
        const code = await createRoom(host, "Оля", locale);
        const guest = await newPlayer(browser);
        await guest.emulateMedia({ colorScheme });
        await guest.goto(`/${locale}/join/${code}`);
        await expect(guest.locator("h1")).toHaveText(MESSAGES[locale]["platform.join.title"]);
        expect((await new AxeBuilder({ page: guest }).withTags(WCAG_22_AA).analyze()).violations).toEqual([]);

        await guest.locator("input[name=nickname]").fill("Sam");
        await guest.locator("form button[type=submit]").click();
        await expect(guest.locator(".member-list .nickname")).toHaveText(["Оля", "Sam"]);
        expect((await new AxeBuilder({ page: guest }).withTags(WCAG_22_AA).analyze()).violations).toEqual([]);
      });
    }
  }

  test("home page with a field error", async ({ page }) => {
    await page.goto("/uk/");
    await page.locator("input[name=code]").fill("abc");
    await page.locator("form.join-form button[type=submit]").click();
    await expect(page.locator("input[name=code]")).toHaveAttribute("aria-invalid", "true");
    expect((await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze()).violations).toEqual([]);
  });

  test("a game's page with a field error", async ({ page }) => {
    await page.goto("/uk/games/probe-event");
    await page.locator(".play > .actions button").click();
    await expect(page.locator("input[name=nickname]")).toHaveAttribute("aria-invalid", "true");
    expect((await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze()).violations).toEqual([]);
  });
});
