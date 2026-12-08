import { useEffect } from "react";
import { useIntl } from "react-intl";
import type { MessageId } from "./messages.ts";

/** Sets the localized document title; re-runs when the locale changes. */
export function useTitle(id: MessageId): void {
  const title = useIntl().formatMessage({ id });
  useEffect(() => {
    document.title = title;
  }, [title]);
}
