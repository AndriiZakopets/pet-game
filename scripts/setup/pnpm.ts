// Runs pnpm from a repository script with the same pnpm binary that started the script
// (`npm_execpath`), on Windows and Linux alike, without going through a shell.
import { type ExecFileSyncOptions, execFileSync } from "node:child_process";

export function runPnpm(args: readonly string[], options: ExecFileSyncOptions = {}): string {
  const execPath = process.env["npm_execpath"];
  const opts = { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options } as const;
  if (execPath === undefined) {
    // Started with plain `node`, not through `pnpm run`: the pnpm on PATH, through the shell
    // (pnpm.cmd on Windows). The arguments are fixed strings from this repository's scripts.
    return String(execFileSync(`pnpm ${args.join(" ")}`, { ...opts, shell: true }));
  }
  if (/\.[cm]?js$/.test(execPath)) return String(execFileSync(process.execPath, [execPath, ...args], opts));
  return String(execFileSync(execPath, args, opts));
}
