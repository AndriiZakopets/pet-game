#!/bin/sh
# Tests for fork-guard.sh on throwaway workflow folders.
# Run: sh scripts/checks/fork-guard.test.sh
# Exit 0 when every case gives the expected result.

here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fail=0
total=0
guard='github.event.pull_request.head.repo.full_name == github.repository'

# folder <file> <content>: a new folder holding one workflow file with that content
folder() {
  d=$(mktemp -d "$tmp/case.XXXXXX")
  printf '%s\n' "$2" > "$d/$1"
  echo "$d"
}

# expect <exit code> <dir> <expected output fragment> <case name>
expect() {
  total=$((total + 1))
  out=$(sh "$here/fork-guard.sh" "$2" 2>&1)
  code=$?
  if [ "$code" -ne "$1" ]; then echo "FAIL $4: exit $code, want $1"; echo "$out"; fail=$((fail + 1)); return; fi
  case "$out" in *"$3"*) echo "ok   $4" ;; *) echo "FAIL $4: output lacks '$3'"; echo "$out"; fail=$((fail + 1)) ;; esac
}

pr_head='on:
  pull_request:
    types: [opened]
permissions:
  contents: read
jobs:'

expect 0 "$(folder ci.yml "$pr_head
  deploy:
    if: \${{ $guard && true }}
    permissions:
      id-token: write
    steps:
      - run: echo")" "every credentialed job" "guarded id-token job"

expect 0 "$(folder ci.yml "$pr_head
  deploy:
    if: >-
      \${{ github.event_name == 'pull_request'
      && $guard }}
    env:
      X: \${{ secrets.X }}
    steps:
      - run: echo")" "every credentialed job" "guarded secrets job, folded if"

expect 0 "$(folder ci.yml "$pr_head
  checks:
    steps:
      - run: echo")" "every credentialed job" "job without credentials needs no guard"

expect 1 "$(folder ci.yml "$pr_head
  deploy:
    permissions:
      id-token: write
    steps:
      - run: echo")" "ci.yml → deploy: id-token or secrets on a pull_request workflow" "unguarded id-token job"

expect 1 "$(folder ci.yml "$pr_head
  deploy:
    if: \${{ true }}
    steps:
      - run: echo \${{ secrets.X }}
  other:
    if: \${{ $guard }}
    steps:
      - run: echo")" "ci.yml → deploy:" "guard in another job does not count"

expect 1 "$(folder ci.yml "$pr_head
  deploy:
    if: \${{ true }}
    permissions:
      id-token: write
    steps:
      - run: echo '$guard'")" "ci.yml → deploy:" "guard outside the if does not count"

expect 0 "$(folder release.yml 'on:
  push:
    branches: [main]
jobs:
  deploy:
    permissions:
      id-token: write
    steps:
      - run: echo')" "every credentialed job" "push-only workflow needs no guard"

expect 1 "$(folder bad.yml 'on:
  pull_request_target:
jobs:
  x:
    steps:
      - run: echo')" "bad.yml: pull_request_target" "pull_request_target trigger"

expect 1 "$(folder bad.yml 'on:
  workflow_run:
    workflows: [ci]
jobs:
  x:
    steps:
      - run: echo')" "bad.yml: workflow_run" "workflow_run trigger"

expect 0 "$(cd "$here/../.." && pwd)/.github/workflows" "every credentialed job" "this repository"

echo "$((total - fail))/$total passed"
[ "$fail" -eq 0 ]
