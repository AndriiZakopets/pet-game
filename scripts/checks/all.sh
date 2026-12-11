#!/bin/sh
# Runs the docs, file-policy and previews-switch checks and their tests, the same list CI runs
# (.github/workflows/ci.yml → checks). Every check runs even after one fails.
# Run from anywhere inside the repository: sh scripts/checks/all.sh
# Needs lychee for the link check (scripts/checks/links.sh says how to install it).
# Hook tests: CI runs .githooks/hooks.test.sh after setup (it needs node_modules, #101);
# .claude/hooks/guard-bash.test.sh joins in #100.
# The fork guard is not here either: it needs node_modules (`pnpm workflows:check`, in `pnpm verify`).
# The secret scan is not here: the git hooks run it on commit and push, CI on the pushed range.
# Exit 0 when all pass, 1 otherwise; the failing ones are listed at the end.

top=$(git rev-parse --show-toplevel) || exit 1
cd "$top" || exit 1
failed=""

run() {
  echo "== $*"
  if ! sh "$@"; then failed="$failed
  sh $*"; fi
}

run scripts/checks/links.sh
run scripts/checks/adr-index.sh
run scripts/check-file-policy.sh
run scripts/checks/previews-switch.sh
run scripts/checks/links.test.sh
run scripts/checks/adr-index.test.sh
run scripts/check-file-policy.test.sh
run scripts/checks/previews-switch.test.sh

if [ -n "$failed" ]; then
  echo "== FAILED:$failed"
  exit 1
fi
echo "== all checks passed"
