// Pure decisions of the room server (functional core). No I/O here; server.mjs does the I/O.
// Throwaway: part of prototypes/deploy-spike (task-20). Not product code.

/**
 * What to do with a join for a room this process does not hold, given the room record.
 * me = { build, instance }
 * Returns one of:
 *   { action: 'no-room' }                       no record, or the room is closed
 *   { action: 'claim', epoch, snapshot }        a hand-off to this build is pending: claim it
 *   { action: 'retry', holder }                 the room belongs to another live process of this build
 *   { action: 'migrate', hostUrl }              the room lives on another build: go there
 */
export function decideJoin(rec, me) {
  if (!rec || rec.state === 'closed') return { action: 'no-room' };
  if (rec.handoff && rec.handoff.toBuild === me.build) {
    return { action: 'claim', epoch: rec.handoff.epoch, snapshot: rec.handoff.snapshot };
  }
  if (rec.handoff) return { action: 'retry', holder: `handoff to ${rec.handoff.toBuild}` };
  if (rec.location.build === me.build) {
    if (rec.location.instance === me.instance) return { action: 'claim', epoch: rec.epoch + 1, snapshot: rec.snapshot };
    return { action: 'retry', holder: rec.location.instance };
  }
  return { action: 'migrate', hostUrl: rec.location.hostUrl };
}

/** The record after this process claims the room (release hand-off, or recovery of its own record). */
export function claimed(rec, claim, me) {
  return {
    ...rec,
    epoch: claim.epoch,
    location: { build: me.build, hostUrl: me.hostUrl, instance: me.instance },
    handoff: null,
    snapshot: claim.snapshot,
  };
}

/** The record a source writes at a safe point to hand the room to the target build. */
export function handingOff(rec, room, target) {
  return { ...rec, snapshot: { seq: room.seq }, handoff: { toBuild: target.build, epoch: rec.epoch + 1, snapshot: { seq: room.seq } } };
}

/** The drain target for this process from the release manifest, or null when this build is current. */
export function drainTarget(manifest, pool, build) {
  const entry = manifest?.entries?.[pool];
  if (!entry || !entry.build || entry.build === build) return null;
  return { build: entry.build, hostUrl: entry.hostUrl };
}

/** A new room record. */
export function newRecord({ code, lineage, pool, me, now }) {
  return {
    code,
    lineage,
    pool,
    state: 'open',
    epoch: 1,
    createdAt: new Date(now).toISOString(),
    location: { build: me.build, hostUrl: me.hostUrl, instance: me.instance },
    handoff: null,
    snapshot: { seq: 0 },
  };
}

/** Bot side: the seq gap between the last state seen and the first after a resume. */
export const seqGap = (lastSeq, firstSeq) => (lastSeq == null ? 0 : Math.max(0, firstSeq - lastSeq - 1));
