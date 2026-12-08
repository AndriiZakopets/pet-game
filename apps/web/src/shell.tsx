// The platform shell: routes, the locale layout and its pages.
// Routing (React Router in declarative mode; ADR-0006): every page lives under `/:locale/`.
// A path without a shipped locale redirects to the same path under the picked locale.
import { useEffect } from "react";
import { I18nProvider } from "react-aria-components";
import { FormattedMessage, IntlProvider, useIntl } from "react-intl";
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation, useParams } from "react-router";
import { MESSAGES, type MessageId } from "./messages.ts";
import { LanguageSelect } from "./LanguageSelect.tsx";
import { DEFAULT_LOCALE, isLocale, localizedPath, pickLocale } from "./locales.ts";
import { readStoredLocale } from "./storage.ts";

/** Sends a path without a shipped locale to the same path under the picked one. */
function ToLocale() {
  const { pathname, search, hash } = useLocation();
  const locale = pickLocale(readStoredLocale(), navigator.languages);
  return <Navigate replace to={`${localizedPath(pathname, locale)}${search}${hash}`} />;
}

function LocaleLayout() {
  const { locale } = useParams();
  if (!isLocale(locale)) return <ToLocale />;
  return (
    <IntlProvider locale={locale} defaultLocale={DEFAULT_LOCALE} messages={MESSAGES[locale]}>
      <I18nProvider locale={locale}>
        <HtmlLang locale={locale} />
        <header className="site-header">
          <LanguageSelect locale={locale} />
        </header>
        <main id="main" className="site-main">
          <Outlet />
        </main>
        <footer className="site-footer">
          <a href="/third-party-licenses.txt">
            <FormattedMessage id="platform.footer.licenses" />
          </a>
        </footer>
      </I18nProvider>
    </IntlProvider>
  );
}

/** `<html lang>` follows the active locale (i18n.md rule 6). */
function HtmlLang({ locale }: { readonly locale: string }) {
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return null;
}

/** Sets the localized document title; re-runs when the locale changes. */
function useTitle(id: MessageId) {
  const title = useIntl().formatMessage({ id });
  useEffect(() => {
    document.title = title;
  }, [title]);
}

function HomePage() {
  useTitle("platform.home.title");
  return (
    <>
      <h1>
        <FormattedMessage id="platform.home.title" />
      </h1>
      <p>
        <FormattedMessage id="platform.home.intro" />
      </p>
    </>
  );
}

function NotFoundPage() {
  useTitle("platform.notFound.title");
  const { locale } = useParams();
  return (
    <>
      <h1>
        <FormattedMessage id="platform.notFound.title" />
      </h1>
      <p>
        <Link to={`/${locale ?? DEFAULT_LOCALE}/`}>
          <FormattedMessage id="platform.notFound.home" />
        </Link>
      </p>
    </>
  );
}

export function Shell() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/:locale" element={<LocaleLayout />}>
          <Route index element={<HomePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        <Route path="*" element={<ToLocale />} />
      </Routes>
    </BrowserRouter>
  );
}
