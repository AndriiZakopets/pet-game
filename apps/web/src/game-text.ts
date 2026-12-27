// A game's own strings on the platform's pages (i18n.md rule 8): the home page's card and the
// game's page read the title, the description and the how-to-play from the game's manifest
// catalogs, which are lazy per locale, so the shell fetches them only when it shows the game.
import { useEffect, useState } from "react";
import { createIntl, useIntl } from "react-intl";
import type { GameManifest } from "@pet-game/game-contract";
import { DEFAULT_LOCALE, type Locale, isLocale } from "./locales.ts";
import type { MessageCatalog as PlatformCatalog, MessageId } from "./messages.ts";

/** Formats one of the game's messages by ID, in the locale it was loaded for. */
export type GameFormat = (id: string) => string;

const loaded = new Map<string, GameFormat>();
const loading = new Map<string, Promise<GameFormat>>();

/**
 * react-intl types message IDs as the platform's (messages.ts); a game's are its own, so this
 * guard says yes to every ID: the only place that lets a game's ID through.
 */
const asMessageId = (id: string): id is MessageId => id !== "";

const keyOf = (game: GameManifest, locale: Locale): string => `${game.id}:${locale}`;

/** The game's messages in `locale`; one fetch per game and locale, then the same function. */
export function loadGameText(game: GameManifest, locale: Locale): Promise<GameFormat> {
  const key = keyOf(game, locale);
  const known = loaded.get(key);
  if (known !== undefined) return Promise.resolve(known);
  const pending =
    loading.get(key) ??
    game.i18n.catalogs[locale]().then(
      (messages) => {
        const intl = createIntl({ locale, defaultLocale: DEFAULT_LOCALE, messages: messages as PlatformCatalog });
        const format: GameFormat = (id) => (asMessageId(id) ? intl.formatMessage({ id }) : id);
        loaded.set(key, format);
        loading.delete(key);
        return format;
      },
      (error: unknown) => {
        loading.delete(key); // a later render tries again
        throw error;
      },
    );
  loading.set(key, pending);
  return pending;
}

/** What a page shows while the game's strings come: nothing yet, them, or that they did not. */
export type GameText =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  | { readonly status: "ready"; readonly format: GameFormat };

/** The game's strings in the page's locale; fetched again when the locale changes. */
export function useGameText(game: GameManifest): GameText {
  const { locale: current } = useIntl();
  const locale: Locale = isLocale(current) ? current : DEFAULT_LOCALE;
  const [, update] = useState(0);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const key = keyOf(game, locale);
  const known = loaded.get(key);
  useEffect(() => {
    let live = true;
    if (!loaded.has(key)) {
      loadGameText(game, locale).then(
        () => live && update((n) => n + 1),
        () => live && setFailedKey(key),
      );
    }
    return () => {
      live = false;
    };
  }, [game, locale, key]);
  if (known !== undefined) return { status: "ready", format: known };
  return failedKey === key ? { status: "failed" } : { status: "loading" };
}
