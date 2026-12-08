// Message catalogs of the platform shell (docs/standards/i18n.md): one JSON file per locale,
// IDs `platform.<area>.<name>`, `uk` is the source. Both are small, so both are bundled.
import en from "./messages/en.json" with { type: "json" };
import uk from "./messages/uk.json" with { type: "json" };
import type { Locale } from "./locales.ts";

export type MessageId = keyof typeof uk;
export type MessageCatalog = Readonly<Record<MessageId, string>>;

export const MESSAGES: Readonly<Record<Locale, MessageCatalog>> = { uk, en };

// Message IDs are checked by the compiler: `<FormattedMessage id>` and `formatMessage({ id })`
// accept only IDs that exist in the `uk` catalog (react-intl's FormatjsIntl.Message hook).
declare global {
  namespace FormatjsIntl {
    interface Message {
      ids: MessageId;
    }
  }
}
