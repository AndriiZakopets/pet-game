// Where a room-server process reads its lineage's release manifest (ADR-0007 → Drain by pull): a
// `gs://` object in the cloud (read with the runtime service account's token), or a local file
// (the `local` and `ci` lineages, ADR-0011). A missing manifest reads as `null`: nothing to drain.
import { readFile } from "node:fs/promises";
import { type ReleaseManifest, parseManifest } from "@pet-game/release-manifest";
import { readGcsObject } from "./google.ts";

export type ManifestSource = () => Promise<ReleaseManifest | null>;

export function manifestSource(
  location: string,
  options: { readonly token?: () => Promise<string>; readonly fetch?: typeof fetch } = {},
): ManifestSource {
  if (location.startsWith("gs://")) {
    const { token } = options;
    if (token === undefined) throw new Error("a gs:// manifest needs an access token");
    return async () => {
      const text = await readGcsObject(location, token, options.fetch);
      return text === null ? null : parseManifest(text);
    };
  }
  return async () => {
    let text: string;
    try {
      text = await readFile(location, "utf8");
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
      throw error;
    }
    return parseManifest(text);
  };
}
