// Locale rules of the shell (docs/standards/i18n.md), as pure functions.
// The URL carries the locale: every page lives under `/<locale>/` (GLOSSARY → home page).

/** Shipped locales; `uk` first because it is the primary locale and the fallback. */
export const LOCALES = ["uk", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "uk";

export const isLocale = (value: unknown): value is Locale => LOCALES.some((l) => l === value);

/**
 * The locale for a visit without one in the URL (i18n.md rule 5): the stored choice if it is
 * still shipped, else the first browser language we ship (matched by primary subtag, so
 * `uk-UA` → `uk`), else `uk`.
 */
export function pickLocale(stored: string | null, browserLanguages: readonly string[]): Locale {
  if (isLocale(stored)) return stored;
  for (const tag of browserLanguages) {
    const primary = tag.toLowerCase().split("-")[0];
    if (isLocale(primary)) return primary;
  }
  return DEFAULT_LOCALE;
}

/**
 * The same page in another locale: swaps the first path segment when it is a locale, or adds
 * one in front otherwise. Keeps the rest of the path; the caller keeps search and hash.
 */
export function localizedPath(pathname: string, locale: Locale): string {
  const segments = pathname.split("/");
  // segments[0] is "" for an absolute path.
  const rest = isLocale(segments[1]) ? segments.slice(2) : segments.slice(1);
  const tail = rest.join("/");
  return `/${locale}/${tail}`;
}

/** A language's name in that language ("Українська", "English"), capitalised for a menu. */
export function endonym(locale: Locale): string {
  const name = new Intl.DisplayNames([locale], { type: "language" }).of(locale) ?? locale;
  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
}
