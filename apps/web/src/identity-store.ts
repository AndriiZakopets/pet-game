// Keeps the browser identity in `localStorage` (strictly necessary storage: no consent needed,
// security-privacy.md → Personal data 2). Storage can throw (blocked, private modes): then the
// identity lives for this page load only.
import { useSyncExternalStore } from "react";
import { type BrowserIdentity, currentIdentity, encodeToken } from "./identity.ts";

const KEY = "platform.identity";

function readStored(): unknown {
  try {
    const text = window.localStorage.getItem(KEY);
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

function write(identity: BrowserIdentity): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(identity));
  } catch {
    // This page load keeps working with the identity in memory.
  }
}

let identity: BrowserIdentity | undefined;
const listeners = new Set<() => void>();

/** The browser identity, created or refreshed on first use in this page load. */
export function getIdentity(): BrowserIdentity {
  if (identity === undefined) {
    identity = currentIdentity(readStored(), Date.now(), () => ({
      playerId: crypto.randomUUID(),
      identityToken: encodeToken(crypto.getRandomValues(new Uint8Array(16))),
    }));
    write(identity);
  }
  return identity;
}

/** Changes the nickname only; `playerId` and token stay (ADR-0017). */
export function setNickname(nickname: string): void {
  identity = { ...getIdentity(), nickname, lastUsedAt: Date.now() };
  write(identity);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useIdentity(): BrowserIdentity {
  return useSyncExternalStore(subscribe, getIdentity);
}
