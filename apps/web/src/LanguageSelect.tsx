// The language switch (i18n.md rule 5): available on every page, switches without a reload by
// moving to the same page under the other locale, and remembers the choice in this browser.
import { Button, Label, ListBox, ListBoxItem, Popover, Select, SelectValue } from "react-aria-components";
import { FormattedMessage } from "react-intl";
import { useLocation, useNavigate } from "react-router";
import { LOCALES, type Locale, endonym, isLocale, localizedPath } from "./locales.ts";
import { storeLocale } from "./storage.ts";

export function LanguageSelect({ locale }: { readonly locale: Locale }) {
  const navigate = useNavigate();
  const { pathname, search, hash } = useLocation();

  const change = (next: unknown) => {
    if (!isLocale(next) || next === locale) return;
    storeLocale(next);
    void navigate(`${localizedPath(pathname, next)}${search}${hash}`);
  };

  return (
    <Select className="language-select" value={locale} onChange={change}>
      <Label>
        <FormattedMessage id="platform.locale.label" />
      </Label>
      <Button>
        <SelectValue />
        <span aria-hidden="true" className="chevron">
          ▾
        </span>
      </Button>
      <Popover>
        <ListBox>
          {LOCALES.map((code) => (
            // Language names stay in their own language: not a message (i18n.md → translate="no").
            <ListBoxItem key={code} id={code} textValue={endonym(code)}>
              <span lang={code} translate="no">
                {endonym(code)}
              </span>
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </Select>
  );
}
