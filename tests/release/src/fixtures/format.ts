// The golden fixtures (ADR-0011 → Protocol N-1 compatibility test, layer 1): what a released build
// put on the wire and into a room record, frozen per version so that every later build is checked
// against it (`live-compatibility.md` rules 2 and 6). Pure: the samples below and their file
// format; `write.ts` writes a new version's files once, `fixtures.test.ts` checks every version.
//
// `fixtures/protocol/v<PROTOCOL_VERSION>/`: control.json (the control channel's JSON text frames,
// client and server) and game.json (the game channel's binary messages, base64, with the decoded
// message). `fixtures/snapshot/v<SIM_VERSION>/`: record.json (a room record that a release moved
// in its game, with its room snapshot) and state.json (the probe's encoded state, its hash and
// the decoded squares). `fixtures/released.json` holds the SHA-256 of every file: a released file
// never changes.
import { createHash } from "node:crypto";
import { EMPTY, SIM_VERSION, type SquaresState, addSquare, hashSquares, step } from "@pet-game/probe-core";
import { encodeSquares } from "@pet-game/probe-definition";
import { probeEvent, probeRealtime } from "@pet-game/probe-manifest";
import {
  type ClientMessage,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  type ServerMessage,
} from "@pet-game/room-protocol";
import type { RoomRecord } from "@pet-game/room-server";
import { type GameMessage, encodeGameMessage } from "@pet-game/sync-realtime";

const PLAYER = "6a53d63b-01f6-4d32-9cdf-eadc4f48af30";
const OTHER = "8df0dc90-ba60-4673-b36a-7fb35c4acfa5";
const CODE = "HU4Q4X";

/** One example of every control message, each direction. */
export const CONTROL: { readonly client: readonly ClientMessage[]; readonly server: readonly ServerMessage[] } = {
  client: [
    { type: "hello", protocol: { min: MIN_PROTOCOL_VERSION, max: PROTOCOL_VERSION }, build: "web-1" },
    { type: "join", code: CODE, playerId: PLAYER, identityToken: "AAAAAAAAAAAAAAAAAAAAAA", nickname: "Оля" },
    { type: "leave" },
    { type: "kick", playerId: OTHER },
    { type: "transferHost", playerId: OTHER },
    { type: "start" },
    { type: "rtc", signal: { kind: "offer", sdp: "v=0\r\n" } },
    { type: "rtc", signal: { kind: "candidate", candidate: "candidate:1 1 udp 1 127.0.0.1 40000 typ host", mid: "0" } },
  ],
  server: [
    { type: "welcome", protocol: PROTOCOL_VERSION, build: "b1" },
    { type: "reject", reason: "protocol-unsupported" },
    {
      type: "room",
      seq: 3,
      you: PLAYER,
      room: {
        code: CODE,
        gameId: probeRealtime.id,
        status: "lobby",
        hostId: PLAYER,
        maxPlayers: 8,
        members: [
          { playerId: PLAYER, nickname: "Оля", seat: 0, connected: true },
          { playerId: OTHER, nickname: "bot 2", seat: null, connected: false },
        ],
      },
    },
    { type: "error", reason: "not-host" },
    { type: "removed", reason: "kicked" },
    { type: "migrate", url: "https://rt.example/ci/b/rb1" },
    // Literal values: a tuning or rules change is no protocol change (those bump `simVersion`).
    {
      type: "realtime",
      tickHz: 256,
      simVersion: 1,
      config: {
        snapshotEvery: 1,
        inputDelayCapMs: 100,
        idleAfterMs: 100,
        freezeMs: 250,
        redundantMs: 133,
        maxAheadMs: 250,
        pingEveryMs: 1_000,
      },
    },
    { type: "rtc", signal: { kind: "answer", sdp: "v=0\r\n" } },
  ],
};

/** A probe state a few ticks into a game of two: both squares moved, one jumped. */
export function sampleState(): { readonly tick: number; readonly state: SquaresState } {
  let state = addSquare(addSquare(EMPTY, 0), 1);
  for (let tick = 0; tick < 40; tick += 1) state = step(state, [2, tick < 4 ? 4 : 1]);
  return { tick: 1_280, state };
}

/**
 * One example of every game-channel message of the current protocol version; the snapshot's state
 * is opaque bytes to the channel. Version 2 adds the acknowledgement (alone, too, as a spectator
 * sends it), a held input relayed as one run, and the delta snapshot's base.
 */
export function gameMessages(): GameMessage[] {
  return [
    { type: "inputs", firstTick: 1_279, buttons: [0, 2, 6], ack: 1_276 },
    { type: "inputs", firstTick: 0, buttons: [], ack: 1_280 },
    { type: "ping", clientTime: 1234.5 },
    { type: "pong", clientTime: 1234.5, serverTick: 1281.25 },
    {
      type: "snapshot",
      tick: 1_280,
      seats: [
        { seat: 0, applied: 2, relayed: [2, null, 6] },
        { seat: 1, applied: 1, relayed: [] },
        { seat: 3, applied: 4, relayed: [4, 4, 4, 4, 4, 4, 4, 4, null, null, 1] },
      ],
      state: new Uint8Array([2, 0, 0, 1, 0, 0, 255, 128]),
    },
    { type: "snapshot", tick: 1_282, base: 1_280, seats: [], state: new Uint8Array([0, 7]) },
  ];
}

function member(playerId: string, seat: number) {
  return {
    playerId,
    nickname: `bot ${seat + 1}`,
    tokenHash: "x".repeat(43),
    seat,
    lastSeat: null,
    joinedAt: 1_796_900_000_000,
    seatedAt: 1_796_900_000_000,
  };
}

/** A probe-realtime room that a release moved at its safe point: the record with its room snapshot. */
export function sampleRecord(): RoomRecord {
  const { tick, state } = sampleState();
  return {
    code: CODE,
    gameId: probeRealtime.id,
    status: "inGame",
    limits: { maxPlayers: 8, seatHoldMs: 30_000 },
    hostId: PLAYER,
    members: [member(PLAYER, 0), member(OTHER, 1)],
    location: { pool: "realtime", hostUrl: "https://rt.example/ci/b/rb1", build: "rb1" },
    createdAt: 1_796_900_000_000,
    lastActivityAt: 1_796_900_030_000,
    closedAt: null,
    epoch: 3,
    snapshot: {
      simVersion: SIM_VERSION,
      tick,
      seats: [0, 1],
      state: Buffer.from(encodeSquares(state)).toString("base64"),
      hash: hashSquares(state),
    },
  };
}

/**
 * The lobby room of `probe-event` as every build has written it since rooms exist: no `snapshot`
 * field at all (builds before #142 never wrote one; later ones write `null`).
 */
export function sampleLobbyRecord(): RoomRecord {
  const { snapshot: _none, ...record } = sampleRecord();
  return { ...record, gameId: probeEvent.id, status: "lobby", epoch: 0, location: lobbyLocation };
}
const lobbyLocation = { pool: "standard", hostUrl: "https://room.example", build: "b1" } as const;

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** A game message as JSON: its state (a snapshot's) as base64. */
export type GameMessageJson = Omit<GameMessage, "state"> & { readonly state?: string };

/** The files of the current protocol version, by name. */
export function protocolFiles(): Record<string, string> {
  return {
    "control.json": json({
      client: CONTROL.client.map((m) => JSON.stringify(m)),
      server: CONTROL.server.map((m) => JSON.stringify(m)),
    }),
    "game.json": json(
      gameMessages().map((message) => ({
        bytes: base64(encodeGameMessage(message, PROTOCOL_VERSION)),
        message: message.type === "snapshot" ? { ...message, state: base64(message.state) } : message,
      })),
    ),
  };
}

/** The files of the current snapshot version (the probe's `simVersion`), by name. */
export function snapshotFiles(): Record<string, string> {
  const { tick, state } = sampleState();
  return {
    "record.json": json({ inGame: sampleRecord(), lobby: sampleLobbyRecord() }),
    "state.json": json({
      simVersion: SIM_VERSION,
      tick,
      bytes: base64(encodeSquares(state)),
      hash: hashSquares(state),
      state,
    }),
  };
}

export function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** The directory of each fixture kind's current version, relative to `fixtures/`. */
export const CURRENT = { protocol: `protocol/v${PROTOCOL_VERSION}`, snapshot: `snapshot/v${SIM_VERSION}` } as const;
