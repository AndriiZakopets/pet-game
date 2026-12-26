/**
 * The `sync-realtime` client shell (ADR-0005 → Decision 5–6): it syncs the clock to the server's
 * tick timeline, schedules the player's inputs `D` ticks ahead, sends them on the game channel,
 * takes netcode snapshots and re-simulates the whole world to the present tick for every frame.
 * The game channel is a WebRTC DataChannel (unordered, no retransmits) when one opens, else the
 * WebSocket's binary frames. Used by the browser and by the bots (with node-datachannel's
 * polyfill), so it touches no DOM and no Node API: the caller passes the links and the clock.
 */
import {
  type Clock,
  type ClientModel,
  EMPTY_CLOCK,
  type GameSignal,
  MAX_INPUTS,
  type RealtimeConfig,
  type RealtimeGame,
  type Simulated,
  addClockSample,
  decodeGameMessage,
  emptyClient,
  encodeGameMessage,
  inputDelayTicks,
  msToTicks,
  receiveSnapshot,
  scheduleInputs,
  serverTickAt,
  simulateTo,
} from "@pet-game/sync-realtime";
import { simVersionMismatch } from "./game-client.ts";

export type { GameSignal } from "@pet-game/sync-realtime";
export type {
  GameClientStatus,
  GameClientTexts,
  RealtimeGameClient,
  RealtimeLink,
  RoundResult,
} from "./game-client.ts";
export { simVersionMismatch } from "./game-client.ts";

/** The subset of the W3C `RTCDataChannel` this shell uses. */
export interface DataChannelLike {
  binaryType: string;
  readonly readyState: string;
  send(data: Uint8Array<ArrayBuffer>): void;
  close(): void;
  /** A DOM `Event`, or a `MessageEvent` with `data` for "message". */
  addEventListener(type: "open" | "close" | "message", listener: (event: { readonly type: string }) => void): void;
}

/** The W3C `RTCSessionDescriptionInit`, as the shell passes it from `createOffer` to `setLocalDescription`. */
export interface SessionDescription {
  readonly sdp?: string;
  readonly type: "offer" | "answer" | "pranswer" | "rollback";
}

/** The subset of the W3C `RTCPeerConnection` this shell uses. */
export interface PeerConnectionLike {
  createDataChannel(label: string, options: { ordered: boolean; maxRetransmits: number }): DataChannelLike;
  createOffer(): Promise<SessionDescription>;
  setLocalDescription(description: SessionDescription): Promise<void>;
  setRemoteDescription(description: { sdp: string; type: "answer" }): Promise<void>;
  addIceCandidate(candidate: { candidate: string; sdpMid: string }): Promise<void>;
  /** An `RTCPeerConnectionIceEvent`, whose `candidate` the shell reads (typed loosely, as DOM `Event`s are). */
  addEventListener(type: "icecandidate", listener: (event: { readonly type: string }) => void): void;
  close(): void;
}

export interface RealtimeClientOptions<S> {
  readonly game: RealtimeGame<S>;
  /** The effective values the server sent (`realtime` control message). */
  readonly config: RealtimeConfig;
  /** This player's seat; `null` for a spectator, who watches and sends no inputs. */
  readonly seat: number | null;
  /** Sends a binary frame on the WebSocket (the reliable fallback channel). */
  readonly sendReliable: (bytes: Uint8Array<ArrayBuffer>) => void;
  /** Sends a WebRTC signal on the control channel. */
  readonly sendSignal: (signal: GameSignal) => void;
  /** Makes a peer connection; absent: WebSocket only (DataChannel disabled). */
  readonly createPeerConnection?: () => PeerConnectionLike;
  /** A monotonic clock in milliseconds. */
  readonly now: () => number;
  /**
   * The game channel version of this connection: the room protocol version the handshake
   * negotiated (`welcome.protocol`). 1 when absent.
   */
  readonly channelVersion?: number;
  /**
   * The room's `simVersion`, from the server's `realtime` message. When it differs from the game's,
   * the client refuses the snapshot stream and reports `outdated` (its game is the older one) or
   * `roomOutdated` (the room's is): a state, and above all a delta,
   * decoded under other rules would be wrong without an error (a game's codec may read its tuning).
   * The game's own `simVersion` when absent.
   */
  readonly simVersion?: number;
}

export type Transport = "websocket" | "webrtc";

export type ClientStatus =
  /** No clock sync or no snapshot yet. */
  | "syncing"
  | "playing"
  /** No snapshot for `freezeMs`: drawn frozen with "reconnecting" (ADR-0005 → Decision 5). */
  | "frozen"
  /** The room runs a newer `simVersion`: snapshots are refused; a reload loads the newer game. */
  | "outdated"
  /** The room runs an older `simVersion` (it finishes its game on the previous build): snapshots are refused. */
  | "roomOutdated";

export interface Frame<S> extends Simulated<S> {
  /** How far between `previous` and `current` to draw, 0–1 (ADR-0005: interpolate between ticks). */
  readonly alpha: number;
}

/** Fast pings until the clock has this many samples, then one every `pingEveryMs`. */
const WARM_UP_SAMPLES = 5;
const WARM_UP_PING_MS = 100;

/** The candidate of an `icecandidate` event; `null` at the end of gathering or for anything else. */
function iceCandidateOf(event: object): { candidate: string; mid: string } | null {
  if (!("candidate" in event) || typeof event.candidate !== "object" || event.candidate === null) return null;
  const { candidate } = event;
  if (!("candidate" in candidate) || typeof candidate.candidate !== "string" || candidate.candidate === "") return null;
  const mid = "sdpMid" in candidate && typeof candidate.sdpMid === "string" ? candidate.sdpMid : "0";
  return { candidate: candidate.candidate, mid };
}

export class RealtimeClient<S> {
  private readonly options: RealtimeClientOptions<S>;
  private model: ClientModel<S> = emptyClient();
  private clock: Clock = EMPTY_CLOCK;
  private lastPingAt = Number.NEGATIVE_INFINITY;
  private lastSnapshotAt: number | null = null;
  /** The last tick this client scheduled an own input for. */
  private scheduledUpTo: number | null = null;
  /** Own scheduled inputs, kept for the redundancy window. */
  private readonly sent = new Map<number, number>();
  private presentTick = 0;
  private peer: PeerConnectionLike | null = null;
  private channel: DataChannelLike | null = null;
  private stopped = false;
  /** The latest snapshot tick sent to the server as acknowledged (game channel 2). */
  private ackedTick: number | null = null;
  /**
   * A newer delta arrived that this client cannot read (no base, or bad bytes): until a snapshot
   * applies, its messages carry no acknowledgement, which tells the server to send a keyframe.
   */
  private awaitingKeyframe = false;
  snapshotsReceived = 0;

  constructor(options: RealtimeClientOptions<S>) {
    this.options = options;
    if (options.createPeerConnection !== undefined) void this.openDataChannel(options.createPeerConnection);
  }

  get transport(): Transport {
    return this.channel?.readyState === "open" ? "webrtc" : "websocket";
  }

  /** The game channel version this client speaks. */
  get channelVersion(): number {
    return this.options.channelVersion ?? 1;
  }

  /** The latest snapshot applied: its tick and state; `null` before the first. */
  get latest(): { readonly tick: number; readonly state: S } | null {
    return this.model.base;
  }

  /** Whether the room's `simVersion` is the game's; otherwise the snapshot stream is refused. */
  get outdated(): boolean {
    return (this.options.simVersion ?? this.options.game.simVersion) !== this.options.game.simVersion;
  }

  get status(): ClientStatus {
    const mismatch = simVersionMismatch(
      this.options.game.simVersion,
      this.options.simVersion ?? this.options.game.simVersion,
    );
    if (mismatch !== null) return mismatch;
    if (this.lastSnapshotAt === null || this.clock.samples.length === 0) return "syncing";
    return this.options.now() - this.lastSnapshotAt > this.options.config.freezeMs ? "frozen" : "playing";
  }

  /** The current round trip estimate in milliseconds, or `null` before the first pong. */
  get rttMs(): number | null {
    let best: number | null = null;
    for (const s of this.clock.samples) if (best === null || s.rttMs < best) best = s.rttMs;
    return best;
  }

  /** A binary game message from the server, on either channel. */
  receive(bytes: Uint8Array): void {
    const message = decodeGameMessage(bytes, this.channelVersion);
    if (message === null) return;
    if (message.type === "pong") {
      const pong = { sentAt: message.clientTime, receivedAt: this.options.now(), serverTick: message.serverTick };
      this.clock = addClockSample(this.clock, pong, this.options.game.tickHz);
    } else if (message.type === "snapshot" && !this.outdated) {
      const before = this.model;
      this.model = receiveSnapshot(this.options.game, this.model, message);
      if (this.model !== before) {
        this.snapshotsReceived++;
        this.lastSnapshotAt = this.options.now();
        this.awaitingKeyframe = false;
      } else if (message.base !== undefined && message.tick > (before.base?.tick ?? -1)) this.awaitingKeyframe = true;
    }
  }

  /** A WebRTC signal from the server. */
  receiveSignal(signal: GameSignal): void {
    const peer = this.peer;
    if (peer === null) return;
    if (signal.kind === "answer") void peer.setRemoteDescription({ type: "answer", sdp: signal.sdp }).catch(() => {});
    else if (signal.kind === "candidate") {
      // libdatachannel writes candidates as SDP attribute lines.
      const candidate = signal.candidate.replace(/^a=/, "");
      void peer.addIceCandidate({ candidate, sdpMid: signal.mid }).catch(() => {});
    }
  }

  /**
   * One display frame: schedules the held `buttons` for every tick that became due, sends them,
   * pings when due, and returns the world to draw (or `null` while syncing).
   */
  frame(buttons: number): Frame<S> | null {
    const { game, now: clockNow } = this.options;
    const now = clockNow();
    this.maybePing(now);
    const serverTick = serverTickAt(this.clock, now, game.tickHz);
    // A client with no snapshot yet asks for a keyframe once a delta it cannot read arrived.
    if (this.model.base === null && this.awaitingKeyframe) this.maybeAcknowledge();
    if (serverTick === null || this.model.base === null) return null;
    // The present never goes back, even when a better clock sample moves the estimate.
    this.presentTick = Math.max(this.presentTick, Math.floor(serverTick));
    if (!this.scheduleOwn(buttons)) this.maybeAcknowledge();
    const simulated = simulateTo(game, this.model, this.presentTick, msToTicks(1_000, game.tickHz));
    if (simulated === null) return null;
    const alpha = Math.min(1, Math.max(0, serverTick - this.presentTick));
    return { ...simulated, alpha: simulated.tick === this.presentTick ? alpha : 1 };
  }

  stop(): void {
    this.stopped = true;
    this.channel?.close();
    this.peer?.close();
  }

  private send(bytes: Uint8Array<ArrayBuffer>): void {
    if (this.channel?.readyState === "open") {
      try {
        this.channel.send(bytes);
        return;
      } catch {
        // fall back to the WebSocket below
      }
    }
    this.options.sendReliable(bytes);
  }

  private maybePing(now: number): void {
    const every = this.clock.samples.length < WARM_UP_SAMPLES ? WARM_UP_PING_MS : this.options.config.pingEveryMs;
    if (now - this.lastPingAt < every) return;
    this.lastPingAt = now;
    this.send(encodeGameMessage({ type: "ping", clientTime: now }, this.channelVersion));
  }

  /** The acknowledgement for the next input message (game channel 2): the latest snapshot's tick. */
  private ack(): { ack: number } | Record<string, never> {
    const tick = this.model.base?.tick;
    if (this.channelVersion < 2 || tick === undefined || this.awaitingKeyframe) return {};
    this.ackedTick = tick;
    return { ack: tick };
  }

  /** On game channel 2, acknowledges a snapshot no input message has acknowledged yet (a spectator's only message). */
  private maybeAcknowledge(): void {
    const tick = this.model.base?.tick;
    if (this.channelVersion < 2) return;
    if (this.awaitingKeyframe) {
      // Every frame until a snapshot applies: a lost datagram costs a frame, not the history's length.
      this.send(encodeGameMessage({ type: "inputs", firstTick: 0, buttons: [] }, this.channelVersion));
      return;
    }
    if (tick === undefined || tick === this.ackedTick) return;
    this.send(encodeGameMessage({ type: "inputs", firstTick: 0, buttons: [], ...this.ack() }, this.channelVersion));
  }

  /** Schedules and sends the own inputs that became due; whether an input message went out. */
  private scheduleOwn(buttons: number): boolean {
    const { seat, game, config } = this.options;
    if (seat === null) return false;
    const delay = inputDelayTicks(this.rttMs ?? 0, game.tickHz, config.inputDelayCapMs);
    const target = this.presentTick + delay;
    const from = this.scheduledUpTo === null ? target : this.scheduledUpTo + 1;
    if (from > target) return false; // the delay shrank: those ticks are already scheduled
    const bits = buttons & game.inputMask;
    const fresh: number[] = [];
    for (let tick = Math.max(from, target - MAX_INPUTS + 1); tick <= target; tick++) {
      this.sent.set(tick, bits);
      fresh.push(bits);
    }
    this.model = scheduleInputs(this.model, seat, target - fresh.length + 1, fresh);
    this.scheduledUpTo = target;
    // Every message repeats the inputs of the redundancy window, so a lost datagram costs nothing.
    const window = Math.min(MAX_INPUTS, msToTicks(config.redundantMs, game.tickHz));
    for (const tick of this.sent.keys()) if (tick <= target - window) this.sent.delete(tick);
    const first = Math.min(...this.sent.keys());
    const repeated: number[] = [];
    for (let tick = first; tick <= target; tick++) repeated.push(this.sent.get(tick) ?? bits);
    this.send(
      encodeGameMessage({ type: "inputs", firstTick: first, buttons: repeated, ...this.ack() }, this.channelVersion),
    );
    return true;
  }

  private async openDataChannel(create: () => PeerConnectionLike): Promise<void> {
    try {
      const peer = create();
      this.peer = peer;
      const channel = peer.createDataChannel("game", { ordered: false, maxRetransmits: 0 });
      channel.binaryType = "arraybuffer";
      channel.addEventListener("open", () => {
        if (this.stopped) channel.close();
        else this.channel = channel;
      });
      channel.addEventListener("close", () => {
        if (this.channel === channel) this.channel = null;
      });
      channel.addEventListener("message", (event) => {
        const data: unknown = "data" in event ? event.data : undefined;
        if (data instanceof ArrayBuffer) this.receive(new Uint8Array(data));
        else if (data instanceof Uint8Array) this.receive(data);
      });
      peer.addEventListener("icecandidate", (event) => {
        const found = iceCandidateOf(event);
        if (found !== null) this.options.sendSignal({ kind: "candidate", ...found });
      });
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      if (offer.sdp !== undefined) this.options.sendSignal({ kind: "offer", sdp: offer.sdp });
    } catch {
      // No WebRTC here: the game channel stays on the WebSocket.
      this.peer = null;
    }
  }
}
