/**
 * WebRTC signalling for the game channel (ADR-0017 → Transport): the client offers, the room
 * server answers, and both trickle ICE candidates. The platform relays these over the control
 * channel as `room-protocol`'s `RtcSignal`, which is this type (mutable, like the
 * protocol's Zod schema checks).
 */
export type GameSignal =
  | { kind: "offer" | "answer"; sdp: string }
  | { kind: "candidate"; candidate: string; mid: string };
