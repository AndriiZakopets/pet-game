// The release manifest (ADR-0007 → Releases, drain and lineages): one JSON object per lineage that
// names, for each deployable, the build that serves it and optionally a `candidate` deployed dark.
// This file is the shell: parsing and validation with zod. The shape and the decisions are pure,
// in `core/manifest.ts`.
//
// Readers are loose (`live-compatibility.md` rule 6): a field a newer pipeline adds is kept, never
// a reason to refuse the manifest, or an older room server would stop learning that it must drain.
// Only the fields this build uses are checked.
import { z } from "zod";
import { BUILD_PATTERN, MANIFEST_VERSION, type ReleaseManifest } from "./core/manifest.ts";

export * from "./core/edit.ts";
export * from "./core/manifest.ts";

const commitSchema = z.string().regex(/^[0-9a-f]{7,40}$/);

const releaseSchema = z.looseObject({
  commit: commitSchema,
  build: z.string().regex(BUILD_PATTERN),
  image: z
    .string()
    .regex(/^[a-z0-9.-]+\/[a-z0-9._/-]+@sha256:[0-9a-f]{64}$/)
    .optional(),
  url: z.url({ protocol: /^https?$/ }).optional(),
  archive: z
    .string()
    .regex(/^gs:\/\/[a-z0-9._-]+\/.+$/)
    .optional(),
  carried: z.array(z.string().regex(/^gs:\/\/[a-z0-9._-]+\/.+$/)).optional(),
  simVersions: z.record(z.string(), z.number().int().nonnegative()).optional(),
});

const entrySchema = releaseSchema.extend({ candidate: releaseSchema.optional() });

const buildSchema = z.string().regex(BUILD_PATTERN);
const holdSchema = z.looseObject({ build: buildSchema, why: z.enum(["failed", "unjudged"]) });

const manifestSchema = z.looseObject({
  version: z.literal(MANIFEST_VERSION),
  lineage: z.string().regex(/^(production|staging|pr-[1-9][0-9]*|local|ci)$/),
  commit: commitSchema.optional(),
  formB: z
    .looseObject({
      commit: commitSchema,
      held: z.looseObject({
        web: holdSchema.optional(),
        "room-server-standard": holdSchema.optional(),
        "room-server-realtime": holdSchema.optional(),
      }),
    })
    .optional(),
  deployables: z.looseObject({
    web: entrySchema.optional(),
    "room-server-standard": entrySchema.optional(),
    "room-server-realtime": entrySchema.optional(),
  }),
}) satisfies z.ZodType<ReleaseManifest>;

/** Parses a manifest's JSON text; throws with the reason when it is not one. */
export function parseManifest(text: string): ReleaseManifest {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("release manifest is not JSON");
  }
  const parsed = manifestSchema.safeParse(value);
  if (!parsed.success) throw new Error(`release manifest is invalid: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}
