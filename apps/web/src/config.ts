// Runtime configuration of the web shell: `/config.json`, written per environment by the deploy
// (ADR-0007: the bundle is identical in every environment). Locally it points at the standard
// room server of `pnpm dev`.

export interface WebConfig {
  /** Base URL of the standard pool's room server (API and control channel). */
  readonly roomServerUrl: string;
}

export const LOCAL_CONFIG: WebConfig = { roomServerUrl: "http://localhost:8787" };

/** Reads a parsed `config.json`; anything unusable falls back to the local stack. */
export function parseWebConfig(value: unknown): WebConfig {
  if (typeof value !== "object" || value === null || !("roomServerUrl" in value)) return LOCAL_CONFIG;
  const url = value.roomServerUrl;
  if (typeof url !== "string" || !/^https?:\/\//.test(url)) return LOCAL_CONFIG;
  return { roomServerUrl: url.replace(/\/+$/, "") };
}

/** The control channel's URL on a room server: `http` → `ws`, `https` → `wss`, path `/ws`. */
export function controlChannelUrl(roomServerUrl: string): string {
  return `${roomServerUrl.replace(/^http/, "ws")}/ws`;
}

let loading: Promise<WebConfig> | undefined;

/** Loads `/config.json` once per page load. */
export function loadConfig(): Promise<WebConfig> {
  loading ??= fetch("/config.json", { cache: "no-store" })
    .then(async (response) => (response.ok ? parseWebConfig(await response.json()) : LOCAL_CONFIG))
    .catch(() => LOCAL_CONFIG);
  return loading;
}
