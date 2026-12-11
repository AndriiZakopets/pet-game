// Abuse limits of the room server, in one place (research 010 → section 3 proposes them;
// security-privacy.md → Anonymous access 1–2). Per process unless the name says otherwise.
import type { Rate } from "@pet-game/room-core";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export interface Limits {
  readonly createPerIp: readonly Rate[];
  readonly joinPerIp: readonly Rate[];
  readonly lookupsPerProcess: readonly Rate[];
  readonly failedLookupsPerHour: number;
  readonly failedLookupWindowMs: number;
  readonly messagesPerConnection: readonly Rate[];
  readonly gameMessagesPerConnection: readonly Rate[];
  readonly connectionsPerIp: number;
  readonly maxFrameBytes: number;
  readonly maxRequestBytes: number;
  readonly clientErrorsPerIp: readonly Rate[];
  readonly clientErrorsPerProcess: readonly Rate[];
  readonly clientErrorSampleMs: number;
  readonly codeDrawAttempts: number;
}

export const LIMITS: Limits = {
  /** `POST /api/rooms` per IP hash: 5 a minute and 20 an hour. */
  createPerIp: [
    { capacity: 5, perMs: MINUTE },
    { capacity: 20, perMs: HOUR },
  ],
  /** Join attempts (each resolves a code) per IP hash: 10 a minute and 60 an hour. */
  joinPerIp: [
    { capacity: 10, perMs: MINUTE },
    { capacity: 60, perMs: HOUR },
  ],
  /** Code lookups by all clients of the process: 20 a second. */
  lookupsPerProcess: [{ capacity: 20, perMs: 1_000 }],
  /**
   * Failed code lookups an hour; past it every lookup is refused until the hour ends. Counted per
   * process here; the lineage-wide counter needs the shared store (Firestore, #140).
   */
  failedLookupsPerHour: 600,
  failedLookupWindowMs: HOUR,
  /** Control messages per connection: 20 a second with bursts of 40. */
  messagesPerConnection: [{ capacity: 40, perMs: 2_000 }],
  /**
   * Game messages per connection: a frame's inputs plus clock pings, about 60–150 a second;
   * 400 a second with bursts of 800 leaves room for a 240 Hz display.
   */
  gameMessagesPerConnection: [{ capacity: 800, perMs: 2_000 }],
  /** Open WebSocket connections per IP hash. */
  connectionsPerIp: 20,
  /** Frames above this close the socket; messages above `MAX_MESSAGE_BYTES` (4 KB) are only dropped. */
  maxFrameBytes: 16 * 1024,
  /** Largest accepted HTTP request body. */
  maxRequestBytes: 1024,
  /** `POST /api/client-errors` per IP hash: 10 a minute (research 010 → section 3). */
  clientErrorsPerIp: [{ capacity: 10, perMs: MINUTE }],
  /** Client errors logged by the process: 60 a minute. */
  clientErrorsPerProcess: [{ capacity: 60, perMs: MINUTE }],
  /** Repeats of one client error (same message and first frame) are logged once in this time. */
  clientErrorSampleMs: MINUTE,
  /** Tries to draw a free room code before giving up. */
  codeDrawAttempts: 10,
};
