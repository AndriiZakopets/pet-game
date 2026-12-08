// The player's locale choice, kept per browser (i18n.md rule 5). `localStorage` can throw
// (blocked storage, private modes), so a failure means "no stored choice".
const KEY = "platform.locale";

export function readStoredLocale(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function storeLocale(locale: string): void {
  try {
    window.localStorage.setItem(KEY, locale);
  } catch {
    // The choice still applies to this visit through the URL.
  }
}
