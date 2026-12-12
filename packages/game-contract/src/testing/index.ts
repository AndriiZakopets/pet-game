/**
 * The game conformance kit (#43): a game calls `describeGameConformance` in its own tests (Vitest),
 * once per manifest and, for a game with a definition, with the fixtures that exercise it. The
 * checks are in `./checks.ts`; a failing check names every problem it found.
 */
import { describe, expect, it } from "vitest";
import type { GameManifest } from "../index.ts";
import { type DefinitionFixtures, checkDefinition, checkManifest } from "./checks.ts";

export {
  LOCALES,
  checkCatalogs,
  checkDefinition,
  checkManifest,
  checkManifestFields,
  sameData,
  type DefinitionFixtures,
  type OlderSnapshot,
} from "./checks.ts";

export interface Conformance<S, I> {
  readonly manifest: GameManifest;
  /** Leave out for a game with no definition yet (a lobby-only game such as `probe-event`). */
  readonly definition?: DefinitionFixtures<S, I>;
}

/** Registers the conformance tests of one game. */
export function describeGameConformance<S, I>({ manifest, definition }: Conformance<S, I>): void {
  const definitionProblems = () => (definition === undefined ? [] : checkDefinition(manifest, definition));
  describe(`${manifest.id} conforms to the game contract`, () => {
    it("has a valid manifest, with every message in uk and en", async () => {
      expect(await checkManifest(manifest)).toEqual([]);
    });
    it.runIf(definition !== undefined)(
      "has a definition with a lossless snapshot, a migrate chain and pure sync functions",
      () => {
        expect(definitionProblems()).toEqual([]);
      },
    );
  });
}
