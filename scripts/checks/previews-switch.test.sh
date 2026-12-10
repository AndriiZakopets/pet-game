#!/bin/sh
# Tests for previews-switch.sh on throwaway workflow folders.
# Run: sh scripts/checks/previews-switch.test.sh
# Exit 0 when every case gives the expected result.

here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fail=0
total=0

# fixture <ci> <cleanup> <sweep> <types>: a folder whose three workflows carry those switch values
# ("on", "off" or "none") and whose ci.yml lists those pull_request types.
fixture() {
  d=$(mktemp -d "$tmp/case.XXXXXX")
  sw() { [ "$1" = none ] && echo "true" || echo "'$1' == 'on'"; }
  printf 'on:\n  pull_request:\n    types: [%s]\n  push:\n    branches: [main]\njobs:\n  preview:\n    if: ${{ %s && true }}\n' "$4" "$(sw "$1")" > "$d/ci.yml"
  printf 'jobs:\n  cleanup:\n    if: ${{ %s && true }}\n' "$(sw "$2")" > "$d/preview-cleanup.yml"
  printf 'jobs:\n  preview-sweep:\n    if: ${{ %s && true }}\n' "$(sw "$3")" > "$d/release.yml"
  echo "$d"
}

# expect <exit code> <dir> <expected output fragment> <case name>
expect() {
  total=$((total + 1))
  out=$(sh "$here/previews-switch.sh" "$2" 2>&1)
  code=$?
  if [ "$code" -ne "$1" ]; then echo "FAIL $4: exit $code, want $1"; echo "$out"; fail=$((fail + 1)); return; fi
  case "$out" in *"$3"*) echo "ok   $4" ;; *) echo "FAIL $4: output lacks '$3'"; echo "$out"; fail=$((fail + 1)) ;; esac
}

expect 0 "$(fixture off off off "opened, synchronize")" "previews off, all three" "all off, no labeled"
expect 0 "$(fixture on on on "opened, labeled")" "previews on, all three" "all on, with labeled"
expect 1 "$(fixture off on off "opened")" "preview-cleanup.yml: previews on, but ci.yml says off" "cleanup disagrees"
expect 1 "$(fixture on on off "opened, labeled")" "release.yml: previews off, but ci.yml says on" "sweep disagrees"
expect 1 "$(fixture off off none "opened")" "release.yml: expected one switch" "switch missing"
expect 1 "$(fixture off off off "opened, labeled")" "previews off, so the pull_request types drop labeled" "labeled while off"
expect 1 "$(fixture on on on "opened")" "previews on, so the pull_request types need labeled" "no labeled while on"
d=$(fixture off off off "opened")
printf "    if: \${{ 'off' == 'on' }}\n" >> "$d/release.yml"
expect 1 "$d" "release.yml: expected one switch ('on' == 'on' or 'off' == 'on'), found 2" "two switches in one file"
expect 0 "$(cd "$here/../.." && pwd)/.github/workflows" "all three workflows agree" "this repository"

echo "$((total - fail))/$total passed"
[ "$fail" -eq 0 ]
