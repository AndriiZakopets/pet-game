// Writes this build's wire codec fixtures (README.md → Wire codecs) for the N-1 suite (#57):
//   node games/hurtom/core/fixtures/codec/record.ts
// into `snapshot/v<snapshot codec version>/` and `input/v<input codec version>/`, then `pnpm format`.
// Each codec has its own folders, so a bump of one never overwrites the other's files. A version's
// fixtures never change once it has shipped: snapshot version 1 shipped with the game's registration
// (#74), and `released.json` holds the SHA-256 of each shipped snapshot fixture. A new codec version
// adds its own folder (and its hashes there), and `src/codec/fixtures.test.ts` decodes every one.
import { mkdirSync, writeFileSync } from "node:fs";
import { INPUT_CODEC_VERSION, encodeInputs } from "../../src/codec/input.ts";
import { SNAPSHOT_CODEC_VERSION, encodeDelta, encodeKeyframe } from "../../src/codec/snapshot.ts";
import { levelById } from "../../src/levels/index.ts";
import { INPUT, MAX_SEATS, SIM_VERSION, hashState, initState, step } from "../../src/sim.ts";

const level = levelById("test-steps");
if (level === undefined) throw new Error("test-steps level missing");

// Each seat runs right and jumps on its own rhythm, so bodies are in the air, landing and running.
let state = initState(level, MAX_SEATS);
const states = [state];
for (let t = 0; t < 600; t++) {
  const inputs = Array.from({ length: MAX_SEATS }, (_, seat) => {
    const phase = (t + seat * 37) % 160;
    return phase < 90 ? INPUT.right | (phase < 40 ? INPUT.jump : 0) : phase < 120 ? INPUT.left : 0;
  });
  state = step(level, state, inputs);
  states.push(state);
}
const at = (tick: number) => states[tick] ?? state;
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

const write = (folder: string, name: string, data: object) => {
  const dir = new URL(`${folder}/`, import.meta.url);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL(name, dir), `${JSON.stringify(data, null, 2)}\n`);
  console.log(`${folder}/${name}`);
};
const snapshotDir = `snapshot/v${SNAPSHOT_CODEC_VERSION}`;

write(snapshotDir, "keyframe.json", {
  codecVersion: SNAPSHOT_CODEC_VERSION,
  simVersion: SIM_VERSION,
  bytes: b64(encodeKeyframe(at(600))),
  hash: hashState(at(600)),
});
write(snapshotDir, "delta.json", {
  codecVersion: SNAPSHOT_CODEC_VERSION,
  simVersion: SIM_VERSION,
  base: b64(encodeKeyframe(at(587))),
  bytes: b64(encodeDelta(at(587), at(600))),
  hash: hashState(at(600)),
});
write(`input/v${INPUT_CODEC_VERSION}`, "frame.json", {
  codecVersion: INPUT_CODEC_VERSION,
  bytes: b64(
    encodeInputs({ firstTick: 921_600, inputs: [INPUT.right, INPUT.right | INPUT.jump, INPUT.jump, 0, INPUT.left] }),
  ),
  frame: { firstTick: 921_600, inputs: [INPUT.right, INPUT.right | INPUT.jump, INPUT.jump, 0, INPUT.left] },
});
