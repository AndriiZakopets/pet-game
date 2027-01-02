/**
 * The WebRTC transport adapter, server side (ADR-0005 → Decision 6; ADR-0017 → Transport):
 * one unordered DataChannel with no retransmits per client, the UDP game channel, through
 * `node-datachannel`. The browser offers over the control channel; this adapter answers and both
 * sides trickle candidates. Loaded only by `apps/room-server-realtime` (engineering.md → Package
 * boundaries). Shell code: no rules live here. It implements `packages/room-server`'s
 * `DatagramTransport` port structurally, without importing it.
 */
import type { RtcSignal } from "@pet-game/room-protocol";
import { type DataChannel, PeerConnection, cleanup } from "node-datachannel";

export interface WebRtcOptions {
  /** UDP ports for ICE (ADR-0007: 40000–40099 on the VM, one range per container). */
  readonly portRangeBegin: number;
  readonly portRangeEnd: number;
  /** STUN servers, so a server behind NAT learns its public address; none locally. */
  readonly iceServers: readonly string[];
  /** The address to gather candidates on; all interfaces when absent. */
  readonly bindAddress?: string;
}

export interface DatagramHandlers {
  /** A signal for the client, to send over the control channel. */
  readonly signal: (signal: RtcSignal) => void;
  readonly message: (bytes: Uint8Array) => void;
  readonly open: () => void;
  readonly close: () => void;
}

export interface DatagramPeer {
  /** A signal from the client. Anything but an offer or a candidate is ignored. */
  signal(signal: RtcSignal): void;
  /** Sends one datagram; `false` when the channel is not open. */
  send(bytes: Uint8Array): boolean;
  isOpen(): boolean;
  close(): void;
}

export interface DatagramTransport {
  /** A peer for one client, waiting for its offer. `label` names it in native logs. */
  open(label: string, handlers: DatagramHandlers): DatagramPeer;
  /** Closes every peer and releases the native library. */
  close(): void;
}

/**
 * The largest message a client's DataChannel may carry, announced in the SDP answer (libdatachannel
 * defaults to 256 KiB). Game messages are far smaller; the kit drops anything over its own cap.
 */
export const MAX_DATAGRAM_BYTES = 1_024;

/** Copies a message out of the native buffer into a plain `Uint8Array`; `null` for text or an oversized one, uncopied. */
function toBytes(message: string | Buffer | ArrayBuffer): Uint8Array | null {
  if (typeof message === "string" || message.byteLength > MAX_DATAGRAM_BYTES) return null; // binary only
  return message instanceof ArrayBuffer ? new Uint8Array(message.slice(0)) : Uint8Array.from(message);
}

export function createWebRtcTransport(options: WebRtcOptions): DatagramTransport {
  const peers = new Set<DatagramPeer>();

  return {
    open(label, handlers) {
      let pc: PeerConnection | null = null;
      let channel: DataChannel | null = null;
      let closed = false;

      const close = () => {
        if (closed) return;
        closed = true;
        peers.delete(peer);
        channel?.close();
        pc?.close();
        handlers.close();
      };

      const start = (sdp: string) => {
        if (pc !== null || closed) return; // one offer per peer
        pc = new PeerConnection(label, {
          iceServers: [...options.iceServers],
          portRangeBegin: options.portRangeBegin,
          portRangeEnd: options.portRangeEnd,
          maxMessageSize: MAX_DATAGRAM_BYTES,
          ...(options.bindAddress === undefined ? {} : { bindAddress: options.bindAddress }),
        });
        pc.onLocalDescription((localSdp, type) => {
          if (type === "answer") handlers.signal({ kind: "answer", sdp: localSdp });
        });
        pc.onLocalCandidate((candidate, mid) => handlers.signal({ kind: "candidate", candidate, mid }));
        pc.onStateChange((state) => {
          if (state === "failed" || state === "closed") close();
        });
        pc.onDataChannel((dc) => {
          // one game channel per client
          if (channel !== null) {
            dc.close();
            return;
          }
          channel = dc;
          dc.onMessage((message) => {
            const bytes = toBytes(message);
            if (bytes !== null) handlers.message(bytes);
          });
          dc.onClosed(close);
          if (dc.isOpen()) handlers.open();
          else dc.onOpen(() => handlers.open());
        });
        pc.setRemoteDescription(sdp, "offer");
      };

      const peer: DatagramPeer = {
        signal(signal) {
          if (closed) return;
          try {
            if (signal.kind === "offer") start(signal.sdp);
            else if (signal.kind === "candidate" && pc !== null && signal.candidate !== "") {
              pc.addRemoteCandidate(signal.candidate, signal.mid);
            }
          } catch {
            // A malformed SDP or candidate from the client: the DataChannel never opens and the
            // client stays on the WebSocket game channel.
            close();
          }
        },
        send(bytes) {
          if (channel === null || !channel.isOpen()) return false;
          try {
            return channel.sendMessageBinary(bytes);
          } catch {
            return false;
          }
        },
        isOpen: () => channel?.isOpen() ?? false,
        close,
      };
      peers.add(peer);
      return peer;
    },
    close() {
      for (const peer of Array.from(peers)) peer.close(); // close() removes the peer from the set
      cleanup();
    },
  };
}
