// The adapter against a real WebRTC peer on loopback: node-datachannel plays the browser.
import type { RtcSignal } from "@pet-game/room-protocol";
import { PeerConnection } from "node-datachannel";
import { afterEach, describe, expect, it } from "vitest";
import { type DatagramPeer, MAX_DATAGRAM_BYTES, createWebRtcTransport } from "./index.ts";

const transport = createWebRtcTransport({
  portRangeBegin: 40_100,
  portRangeEnd: 40_199,
  iceServers: [],
  bindAddress: "127.0.0.1",
});
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function waitFor<T>(register: (resolve: (value: T) => void) => void, ms = 5_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out")), ms);
    register((value) => {
      clearTimeout(timer);
      resolve(value);
    });
  });
}

describe("createWebRtcTransport", () => {
  it("answers an offer, opens the DataChannel and carries datagrams both ways", async () => {
    // A holder, not a `let`: TypeScript does not see the assignment inside the callback.
    const peer: { server: DatagramPeer | null } = { server: null };
    const received: number[] = [];
    const client = new PeerConnection("client", { iceServers: [], bindAddress: "127.0.0.1" });
    cleanups.push(() => client.close());
    const toServer = (signal: RtcSignal) => peer.server?.signal(signal);
    const serverOpen = waitFor<void>((resolve) => {
      peer.server = transport.open("test", {
        signal: (signal) => {
          if (signal.kind === "answer") client.setRemoteDescription(signal.sdp, "answer");
          else if (signal.kind === "candidate") client.addRemoteCandidate(signal.candidate, signal.mid);
        },
        message: (bytes) => {
          received.push(bytes.length);
          peer.server?.send(Uint8Array.from(bytes, (b) => b * 2));
        },
        open: () => resolve(),
        close: () => {},
      });
    });
    client.onLocalDescription((sdp, type) => {
      if (type === "offer") toServer({ kind: "offer", sdp });
    });
    client.onLocalCandidate((candidate, mid) => toServer({ kind: "candidate", candidate, mid }));
    const dc = client.createDataChannel("game", { unordered: true, maxRetransmits: 0 });
    await waitFor<void>((resolve) => dc.onOpen(() => resolve()));
    await serverOpen;
    expect(peer.server).not.toBeNull();
    const reply = waitFor<Uint8Array>((resolve) =>
      dc.onMessage((m) => resolve(typeof m === "string" ? new Uint8Array() : new Uint8Array(m))),
    );
    dc.sendMessageBinary(Uint8Array.from([1, 2, 3]));
    expect([...(await reply)]).toEqual([2, 4, 6]);
    // A message over MAX_DATAGRAM_BYTES never reaches the handler (the sender may refuse it too).
    const second = waitFor<Uint8Array>((resolve) =>
      dc.onMessage((m) => resolve(typeof m === "string" ? new Uint8Array() : new Uint8Array(m))),
    );
    try {
      dc.sendMessageBinary(new Uint8Array(MAX_DATAGRAM_BYTES + 1));
    } catch {
      // libdatachannel refuses a message over the size the server announced
    }
    dc.sendMessageBinary(Uint8Array.from([9]));
    expect([...(await second)]).toEqual([18]);
    expect(received).toEqual([3, 1]);
    expect(peer.server?.isOpen()).toBe(true);
    peer.server?.close();
    expect(peer.server?.isOpen()).toBe(false);
  });

  it("closes a peer whose offer is not SDP, and ignores later signals", () => {
    let closed = 0;
    const peer = transport.open("bad", { signal: () => {}, message: () => {}, open: () => {}, close: () => closed++ });
    peer.signal({ kind: "offer", sdp: "not sdp" });
    peer.signal({ kind: "candidate", candidate: "x", mid: "0" });
    peer.close();
    expect(closed).toBe(1);
    expect(peer.send(Uint8Array.from([1]))).toBe(false);
  });
});
