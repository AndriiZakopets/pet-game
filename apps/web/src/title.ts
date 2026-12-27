import { useEffect } from "react";
import { useIntl } from "react-intl";
import type { MessageId } from "./messages.ts";

/** Sets the document title to `title`; re-runs when it changes. */
export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title;
  }, [title]);
}

/** Sets the localized document title; re-runs when the locale changes. */
export function useTitle(id: MessageId): void {
  useDocumentTitle(useIntl().formatMessage({ id }));
}
