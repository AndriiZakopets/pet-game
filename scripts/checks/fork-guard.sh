#!/bin/sh
# Checks that a pull request from a fork never reaches deploy credentials (#216; the repository is
# public, so anyone can open one):
#   1. no workflow triggers on pull_request_target or workflow_run (they run with the base
#      repository's secrets and write token while handling fork code);
#   2. in a workflow triggered by pull_request, every job that asks for `id-token: write` or reads
#      `secrets.` has `github.event.pull_request.head.repo.full_name == github.repository` in its
#      job-level `if:`.
# GitHub already gives fork PRs no OIDC token and no secrets, and the workload identity provider
# accepts only this repository's id (infra/bootstrap/wif.tf); this keeps the jobs from even trying.
# Usage: sh scripts/checks/fork-guard.sh [workflows-dir]   (default: .github/workflows here)
# Exit 0 when every such job is guarded, 1 with one line per problem otherwise.
# Tests: sh scripts/checks/fork-guard.test.sh

if [ -n "$1" ]; then
  dir=$1
else
  top=$(git rev-parse --show-toplevel) || exit 1
  dir=$top/.github/workflows
fi

fail=0
for path in "$dir"/*.yml; do
  [ -f "$path" ] || continue
  file=$(basename "$path")
  for trigger in pull_request_target workflow_run; do
    if grep -qE "^  $trigger:" "$path"; then echo "fork-guard: $file: $trigger trigger (runs fork code with this repository's credentials)"; fail=1; fi
  done
  grep -qE '^  pull_request:' "$path" || continue
  # One line per job that needs the guard and lacks it. A job starts at a two-space key under
  # `jobs:`; its `if:` is the four-space `if:` line plus any deeper lines right after it.
  missing=$(awk '
    function finish() {
      if (job != "" && credentialed && index(cond, "github.event.pull_request.head.repo.full_name == github.repository") == 0) print job
    }
    /^jobs:/ { injobs = 1; next }
    injobs && /^  [A-Za-z0-9_-]+:[ \t]*$/ { finish(); job = $1; sub(/:$/, "", job); credentialed = 0; cond = ""; inif = 0; next }
    injobs && job != "" {
      if (inif && $0 ~ /^      /) { cond = cond " " $0 }
      else { inif = 0 }
      if ($0 ~ /^    if:/) { inif = 1; cond = $0 }
      if ($0 ~ /id-token:[ \t]*write/ || $0 ~ /secrets\./) credentialed = 1
    }
    END { finish() }
  ' "$path")
  for job in $missing; do
    echo "fork-guard: $file → $job: id-token or secrets on a pull_request workflow, but its if: lacks github.event.pull_request.head.repo.full_name == github.repository"
    fail=1
  done
done

[ "$fail" -eq 0 ] && echo "fork-guard: every credentialed job of a pull_request workflow skips fork PRs"
exit "$fail"
