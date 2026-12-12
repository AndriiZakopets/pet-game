// The platform shell: routes, the locale layout and its pages.
// Routing (React Router in declarative mode; ADR-0024): every page lives under `/:locale/`.
// A path without a shipped locale redirects to the same path under the picked locale.
// Pages: home (`/<locale>/`), the invite link (`/<locale>/join/<code>`), the lobby (`/<locale>/rooms/<code>`).
import { useEffect } from "react";
import { I18nProvider } from "react-aria-components";
import { FormattedMessage, IntlProvider } from "react-intl";
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation, useParams } from "react-router";
import type { BuildLabel } from "./build-info.ts";
import { MESSAGES } from "./messages.ts";
import { LanguageSelect } from "./LanguageSelect.tsx";
import { DEFAULT_LOCALE, isLocale, localizedPath, pickLocale } from "./locales.ts";
import { HomePage } from "./pages/HomePage.tsx";
import { JoinPage } from "./pages/JoinPage.tsx";
import { RoomPage } from "./pages/RoomPage.tsx";
import { readStoredLocale } from "./storage.ts";
import { useTitle } from "./title.ts";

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
          <BuildStamp label={BUILD_LABEL} />
        </footer>
      </I18nProvider>
    </IntlProvider>
  );
}

/**
 * Which build runs: the release version or the commit. The value is an identifier, not prose, so
 * it is marked `translate="no"` and keeps its script in both locales (i18n.md).
 */
function BuildStamp({ label }: { readonly label: BuildLabel }) {
  return label.kind === "release" ? (
    <FormattedMessage id="platform.footer.release" values={{ version: <span translate="no">{label.version}</span> }} />
  ) : (
    <FormattedMessage id="platform.footer.build" values={{ build: <span translate="no">{label.build}</span> }} />
  );
}

/** `<html lang>` follows the active locale (i18n.md rule 6). */
function HtmlLang({ locale }: { readonly locale: string }) {
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return null;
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
          <Route path="join/:code" element={<JoinPage />} />
          <Route path="rooms/:code" element={<RoomPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        <Route path="*" element={<ToLocale />} />
      </Routes>
    </BrowserRouter>
  );
}
