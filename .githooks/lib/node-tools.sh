# Finds the repository's Node tools (oxfmt, oxlint, commitlint) for the hooks (#101).
# Sourced, not executed.
#
# The tools come from node_modules next to this hooks folder (`pnpm run setup`
# installs them), not from the repository being committed to, so the hook tests'
# throwaway repositories use the same pinned versions and configs.
#
# node_tool <name>: prints the path of node_modules/.bin/<name> and returns 0,
#   or prints the help text to stderr and returns 1 when it is not installed.

hooks_root=$(cd "$(dirname "$0")/.." && pwd)

node_tool() {
  tool="$hooks_root/node_modules/.bin/$1"
  if [ -x "$tool" ]; then
    printf '%s\n' "$tool"
    return 0
  fi
  cat >&2 <<EOF
BLOCKED: $1 is not installed, so this hook cannot run.
Install the dependencies once, then retry:
  pnpm run setup --no-browsers
Never use --no-verify.
EOF
  return 1
}
