// Lint fixture (src/purity.test.ts): implementation-approximated Math and Math.random must fail lint.
export const wave = (t: number): number => Math.sin(t) + Math.pow(t, 0.5) + Math.random();
