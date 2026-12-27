// The deployed preview (playwright.preview.config.ts): the security headers arrive, the browser
// blocks nothing under the Content-Security-Policy, and two players meet in a room on the PR's
// room server. The full suite runs locally in `e2e`; this checks what only a deployment has.
import { type ConsoleMessage, expect, test } from "@playwright/test";
import uk from "../src/messages/uk.json" with { type: "json" };

function cspViolations(messages: readonly ConsoleMessage[]): string[] {
  return messages.map((m) => m.text()).filter((text) => /Content Security Policy|Refused to/i.test(text));
}

test("the preview serves its headers, breaks no CSP rule, and two players meet in a room", async ({ browser }) => {
  const host = await browser.newPage();
  const messages: ConsoleMessage[] = [];
  host.on("console", (m) => messages.push(m));

  const response = await host.goto("/uk/");
  expect(response?.headers()["content-security-policy"]).toContain("connect-src");
  expect(response?.headers()["strict-transport-security"]).toBeDefined();

  // `probe-event` is hidden from the home page; its own page makes the room.
  await host.goto("/uk/games/probe-event");
  await host.getByLabel(uk["platform.play.nickname"]).fill("Оля");
  await host.getByRole("button", { name: uk["platform.play.create"] }).click();
  await expect(host).toHaveURL(/\/uk\/rooms\/[23456789A-HJKMNP-Z]{6}$/);
  const code = new URL(host.url()).pathname.split("/").at(-1) ?? "";

  const guestContext = await browser.newContext({ locale: "uk-UA" });
  const guest = await guestContext.newPage();
  guest.on("console", (m) => messages.push(m));
  await guest.goto(`/uk/join/${code}`);
  await guest.getByLabel(uk["platform.play.nickname"]).fill("Андрій");
  await guest.getByRole("button", { name: uk["platform.join.submit"] }).click();
  await expect(guest).toHaveURL(`/uk/rooms/${code}`);
  for (const page of [host, guest]) await expect(page.locator(".member-list .nickname")).toHaveText(["Оля", "Андрій"]);

  expect(cspViolations(messages)).toEqual([]);
  await guestContext.close();
});
