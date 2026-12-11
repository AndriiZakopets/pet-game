// The rollback drill's fault injection (ADR-0011 → Rollback drill): a room server that answers its
// smoke at first and then fails, so a release fails in its canary and rolls back (scenario A).
// Pure; `FAULT_INJECTION=<gameId>:<rooms>` on a deployed revision (scripts/release/deploy.sh,
// staging only) becomes `RoomServerOptions.fault`.

/** Room creation for `gameId` fails once this process has created `rooms` rooms of that game. */
export interface FaultInjection {
  readonly gameId: string;
  readonly rooms: number;
}

/**
 * `FAULT_INJECTION`'s value: `null` when unset or empty. Refused on production, so a flag that
 * reached a production revision fails its start (and its release) instead of its players.
 */
export function parseFaultInjection(value: string | undefined, lineage: string): FaultInjection | null {
  if (value === undefined || value === "") return null;
  if (lineage === "production") throw new Error("FAULT_INJECTION is refused on production");
  const match = /^([a-z0-9-]+):(0|[1-9][0-9]{0,5})$/.exec(value);
  if (match?.[1] === undefined || match[2] === undefined)
    throw new Error(`invalid FAULT_INJECTION ${value}; expected <gameId>:<rooms>`);
  return { gameId: match[1], rooms: Number(match[2]) };
}

/** Whether creating one more room of `gameId`, after `created` of them, fails by injection. */
export function faultFails(fault: FaultInjection | null | undefined, gameId: string, created: number): boolean {
  return fault !== null && fault !== undefined && fault.gameId === gameId && created >= fault.rooms;
}
