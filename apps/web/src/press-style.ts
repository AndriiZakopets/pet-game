/**
 * React Aria's `usePress` adds a `<style>` element with one rule for pressable elements unless an
 * element with this id exists. The CSP (`style-src 'self'`, firebase.json) blocks inline styles,
 * so `styles.css` carries that rule and this marker keeps React Aria from adding its own.
 */
export const PRESS_STYLE_ID = "react-aria-pressable-style";

/** The part of `Document` the marker needs. */
export interface MarkerDocument<E extends { id: string }> {
  getElementById(id: string): unknown;
  createElement(tag: "meta"): E;
  readonly head: { append(node: E): void };
}

/** Adds the marker once; call before the first render. */
export function markPressStyle<E extends { id: string }>(doc: MarkerDocument<E>): void {
  if (doc.getElementById(PRESS_STYLE_ID) !== null) return;
  const marker = doc.createElement("meta");
  marker.id = PRESS_STYLE_ID;
  doc.head.append(marker);
}
