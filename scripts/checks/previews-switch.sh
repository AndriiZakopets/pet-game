#!/bin/sh
# Checks that the per-PR previews switch (#202, ci.yml's header) is in one position everywhere:
#   1. ci.yml → preview, preview-cleanup.yml → cleanup and release.yml → preview-sweep each carry
#      exactly one `if:` that starts `${{ 'on' == 'on'` (previews on) or `${{ 'off' == 'on'` (off),
#      and all three agree;
#   2. ci.yml's pull_request types list `labeled` exactly when previews are on.
# Usage: sh scripts/checks/previews-switch.sh [workflows-dir]   (default: .github/workflows here)
# Exit 0 when they agree, 1 with one line per problem otherwise.
# Tests: sh scripts/checks/previews-switch.test.sh

if [ -n "$1" ]; then
  dir=$1
else
  top=$(git rev-parse --show-toplevel) || exit 1
  dir=$top/.github/workflows
fi
fail=0
problem() { echo "previews-switch: $*"; fail=1; }

state=""
for file in ci.yml preview-cleanup.yml release.yml; do
  path=$dir/$file
  [ -f "$path" ] || { problem "$path not found"; continue; }
  values=$(grep -oE "[{][{] '(on|off)' == 'on'" "$path" | sed "s/^[{][{] '\([a-z]*\)'.*/\1/")
  count=$(printf '%s' "$values" | grep -c .)
  if [ "$count" -ne 1 ]; then problem "$file: expected one switch ('on' == 'on' or 'off' == 'on'), found $count"; continue; fi
  if [ -z "$state" ]; then state=$values
  elif [ "$values" != "$state" ]; then problem "$file: previews $values, but ci.yml says $state"; fi
done

if [ -f "$dir/ci.yml" ] && [ -n "$state" ]; then
  types=$(sed -n '/^  pull_request:/,/^  [a-z_]*:$/p' "$dir/ci.yml" | grep -m1 'types:')
  case "$types" in *labeled*) labeled=on ;; *) labeled=off ;; esac
  if [ "$labeled" != "$state" ]; then
    if [ "$state" = on ]; then problem "ci.yml: previews on, so the pull_request types need labeled"
    else problem "ci.yml: previews off, so the pull_request types drop labeled"; fi
  fi
fi

[ "$fail" -eq 0 ] && echo "previews-switch: previews ${state:-unknown}, all three workflows agree"
exit "$fail"
