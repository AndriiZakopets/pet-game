// The platform shell in a real browser: locale routing and switching (docs/standards/i18n.md
// rules 5 and 6), keyboard-only use and axe at WCAG 2.2 AA (docs/standards/accessibility.md),
// and the third-party licenses file the build emits (ADR-0023).
import { AxeBuilder } from "@axe-core/playwright";
import { type Page, expect, test } from "@playwright/test";
import en from "../src/messages/en.json" with { type: "json" };
import uk from "../src/messages/uk.json" with { type: "json" };

const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const MESSAGES = { uk, en } as const;
const CYRILLIC = "[\\u0400-\\u04FF]";
const LATIN = "[A-Za-z]";

/**
 * Visible text that is in the wrong script for the page's locale: text nodes outside
 * `translate="no"` (language names keep their own language, i18n.md) and outside the hidden
 * native `<select>` React Aria keeps for form autofill, plus the document title.
 */
async function textInScript(page: Page, script: string): Promise<string[]> {
  return page.evaluate((source) => {
    const pattern = new RegExp(source);
    const found: string[] = [];
    if (pattern.test(document.title)) found.push(`<title>${document.title}`);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (parent === null || parent.closest('[translate="no"], [aria-hidden="true"], select, script, style')) continue;
      if (!parent.checkVisibility()) continue;
      const text = node.textContent?.trim() ?? "";
      if (text !== "" && pattern.test(text)) found.push(text);
    }
    return found;
  }, script);
}

async function expectShellIn(page: Page, locale: keyof typeof MESSAGES) {
  const messages = MESSAGES[locale];
  await expect(page).toHaveURL(`/${locale}/`);
  await expect(page.locator("html")).toHaveAttribute("lang", locale);
  await expect(page).toHaveTitle(messages["platform.home.title"]);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(messages["platform.home.title"]);
  await expect(page.getByText(messages["platform.home.intro"])).toBeVisible();
  await expect(page.getByRole("link", { name: messages["platform.footer.licenses"] })).toBeVisible();
  await expect(page.getByRole("button", { name: messages["platform.locale.label"] })).toBeVisible();
  expect(await textInScript(page, locale === "uk" ? LATIN : CYRILLIC)).toEqual([]);
}

/** Marks the page so a later check can tell that no reload happened in between. */
async function markPage(page: Page) {
  await page.evaluate(() => Object.assign(window, { noReloadMarker: true }));
}
async function expectSamePage(page: Page) {
  expect(await page.evaluate(() => "noReloadMarker" in window)).toBe(true);
}

test.describe("first visit picks the locale from the browser", () => {
  for (const [browserLocale, expected] of [
    ["uk-UA", "uk"],
    ["en-US", "en"],
    ["de-DE", "uk"],
  ] as const) {
    test.describe(browserLocale, () => {
      test.use({ locale: browserLocale });
      test(`/ opens /${expected}/`, async ({ page }) => {
        await page.goto("/");
        await expectShellIn(page, expected);
      });
    });
  }
});

test("switching locale re-renders every string and <html lang> without a reload, and is remembered", async ({
  page,
}) => {
  await page.goto("/uk/");
  await expectShellIn(page, "uk");
  await markPage(page);

  await page.getByRole("button", { name: uk["platform.locale.label"] }).click();
  await page.getByRole("option", { name: "English" }).click();
  await expectShellIn(page, "en");
  await expectSamePage(page);

  await page.getByRole("button", { name: en["platform.locale.label"] }).click();
  await page.getByRole("option", { name: "Українська" }).click();
  await expectShellIn(page, "uk");
  await expectSamePage(page);

  await page.getByRole("button", { name: uk["platform.locale.label"] }).click();
  await page.getByRole("option", { name: "English" }).click();
  await page.goto("/");
  await expectShellIn(page, "en");
});

test("the home page is usable keyboard-only with a visible focus indicator", async ({ page, browserName }) => {
  await page.goto("/uk/");
  await markPage(page);
  const languageButton = page.getByRole("button", { name: uk["platform.locale.label"] });
  await expect(languageButton).toBeVisible();

  await page.keyboard.press("Tab");
  await expect(languageButton).toBeFocused();
  await expectVisibleFocus(page);

  // Escape closes the list without a change.
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toBeHidden();
  await expect(languageButton).toBeFocused();
  await expect(page.locator("html")).toHaveAttribute("lang", "uk");

  // Enter opens the list, arrows move, Enter picks; focus stays on the switch.
  await page.keyboard.press("Enter");
  await expect(page.getByRole("option", { name: "Українська" })).toBeFocused();
  await expectVisibleFocus(page);
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("option", { name: "English" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expectShellIn(page, "en");
  await expectSamePage(page);
  const englishButton = page.getByRole("button", { name: en["platform.locale.label"] });
  await expect(englishButton).toBeFocused();

  // Tab moves through the room controls (#138) to the footer link, then leaves the page: no
  // keyboard trap. WebKit skips links on Tab by default (Safari's "Press Tab to highlight each
  // item" setting is off, and Playwright's WebKit on Windows has no Option+Tab), so there the last
  // stop on the page is the Join button.
  const licenses = page.getByRole("link", { name: en["platform.footer.licenses"] });
  const joinButton = page.getByRole("button", { name: en["platform.play.join"] });
  for (const control of [
    page.getByLabel(en["platform.play.nickname"]),
    page.getByRole("button", { name: en["platform.play.create"] }),
    page.getByLabel(en["platform.play.code"]),
    joinButton,
  ]) {
    await page.keyboard.press("Tab");
    await expect(control).toBeFocused();
    await expectVisibleFocus(page);
  }
  if (browserName !== "webkit") {
    await page.keyboard.press("Tab");
    await expect(licenses).toBeFocused();
    await expectVisibleFocus(page);
  }
  await page.keyboard.press("Tab");
  await expect(licenses).not.toBeFocused();
  await expect(joinButton).not.toBeFocused();
  // Shift+Tab comes back into the page. Headless Firefox resumes from the last text caret (the
  // code field) once focus has left the document, so there only "back on a page control" holds.
  if (browserName === "firefox") {
    await page.keyboard.press("Shift+Tab");
    expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
    return;
  }
  if (browserName !== "webkit") {
    await page.keyboard.press("Shift+Tab");
    await expect(licenses).toBeFocused();
  }
  await page.keyboard.press("Shift+Tab");
  await expect(joinButton).toBeFocused();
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

/**
 * Waits for the page with CSS locators only. Firefox on Windows crashes when axe and a role
 * locator by accessible name both run on this page (Playwright 1.65.2, Firefox 159; seen
 * 2026-12-08), so the axe tests use CSS locators around `analyze()`.
 */
async function expectReady(
  page: Page,
  locale: keyof typeof MESSAGES,
  heading: "platform.home.title" | "platform.notFound.title",
) {
  await expect(page.locator("html")).toHaveAttribute("lang", locale);
  await expect(page.locator("h1")).toHaveText(MESSAGES[locale][heading]);
}

test.describe("axe finds no WCAG 2.2 AA violations", () => {
  for (const locale of ["uk", "en"] as const) {
    for (const colorScheme of ["light", "dark"] as const) {
      test(`home page, ${locale}, ${colorScheme}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme });
        await page.goto(`/${locale}/`);
        await expectReady(page, locale, "platform.home.title");
        const result = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
        expect(result.violations).toEqual([]);
      });
    }
  }

  test("home page with the language list open", async ({ page }) => {
    await page.goto("/uk/");
    await page.getByRole("button", { name: uk["platform.locale.label"] }).click();
    await expect(page.getByRole("listbox")).toBeVisible();
    const result = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
    expect(result.violations).toEqual([]);
  });

  test("not-found page", async ({ page }) => {
    await page.goto("/en/no-such-page");
    await expectReady(page, "en", "platform.notFound.title");
    await expect(page).toHaveTitle(en["platform.notFound.title"]);
    const result = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
    expect(result.violations).toEqual([]);
    await page.locator("main a").click();
    await expectReady(page, "en", "platform.home.title");
    await expect(page).toHaveURL("/en/");
  });
});

test("a path without a locale keeps its rest under the picked locale", async ({ page }) => {
  await page.goto("/no-such-page?x=1");
  await expect(page).toHaveURL("/uk/no-such-page?x=1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(uk["platform.notFound.title"]);
});

test("the build ships the third-party licenses file, linked from the footer", async ({ page, request }) => {
  await page.goto("/en/");
  const link = page.getByRole("link", { name: en["platform.footer.licenses"] });
  const href = await link.getAttribute("href");
  expect(href).toBe("/third-party-licenses.txt");
  const response = await request.get(href ?? "");
  expect(response.ok()).toBe(true);
  const text = await response.text();
  for (const name of ["react", "react-dom", "react-aria-components", "react-intl", "react-router"])
    expect(text).toMatch(new RegExp(`^${name}@\\d+\\.\\d+\\.\\d+$`, "m"));
  expect(text).toContain("License: MIT");
  expect(text).toContain("Permission is hereby granted");
});
