import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { FormattedMessage, IntlProvider, useIntl } from "react-intl";
import { Application, Graphics } from "pixi.js";
import { FIXED, hashState, replay } from "@spike/sim";
import uk from "./messages/uk.json";
import en from "./messages/en.json";

const catalogs = { uk, en } as const;
type Locale = keyof typeof catalogs;
const locales = Object.keys(catalogs) as Locale[];
// Each language is named in itself ("українська", "English"), via Intl rather than hard-coded strings.
const endonym = (code: Locale): string => new Intl.DisplayNames([code], { type: "language" }).of(code) ?? code;
const PLAYERS = 8;

// The same golden vector the server prints: proves the shared core is deterministic across engines.
const finalState = replay(42, 25_600, PLAYERS);

function GameCanvas() {
  const host = useRef<HTMLDivElement>(null);
  const intl = useIntl();
  useEffect(() => {
    const app = new Application();
    let disposed = false;
    void app.init({ width: 320, height: 240, background: "#1d2330", autoStart: false }).then(() => {
      if (disposed) return app.destroy(true);
      host.current?.appendChild(app.canvas);
      for (const p of finalState.players) {
        const g = new Graphics().rect(0, 0, 24, 24).fill("#f2c14e");
        g.position.set((((p.x / FIXED) % 296) + 296) % 296, p.y / FIXED - 24);
        app.stage.addChild(g);
      }
      app.render(); // we own the loop: Pixi is only a renderer
    });
    return () => {
      disposed = true;
    };
  }, []);
  return <div ref={host} role="img" aria-label={intl.formatMessage({ id: "game.canvasLabel" }, { count: PLAYERS })} />;
}

function App() {
  const [locale, setLocale] = useState<Locale>("uk");
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return (
    <IntlProvider locale={locale} messages={catalogs[locale]} defaultLocale="uk">
      <main>
        <h1>
          <FormattedMessage id="app.title" />
        </h1>
        <label style={{ display: "flex", gap: "0.5em" }}>
          <FormattedMessage id="settings.language" />
          <select value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
            {locales.map((code) => (
              <option key={code} value={code} lang={code}>
                {endonym(code)}
              </option>
            ))}
          </select>
        </label>
        <div style={{ position: "relative", width: 320 }}>
          <GameCanvas />
          <p style={{ position: "absolute", top: 0, left: 8, color: "#fff", margin: 4 }} data-testid="hud">
            <FormattedMessage id="hud.players" values={{ count: PLAYERS }} />
          </p>
        </div>
        <p data-testid="hash">
          <FormattedMessage id="hud.hash" values={{ hash: String(hashState(finalState)) }} />
        </p>
      </main>
    </IntlProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
