#!/usr/bin/env bash
# release.yml → rollback-drill (weekly, or a dispatch with `rollback_drill`; ADR-0011 → Rollback
# drill): staging's current room-server images go out again as new builds with the fault injected
# into the dark room-standard revision, so the release fails in its canary and drops its
# candidates (rollback scenario A), while bots play on staging's N. tests/release/src/drill.ts
# runs the bots and the release, and passes only when the canary failed on the fault, staging's
# manifest is back to N, and the bots on N kept ADR-0011's assertions 1–3. Nothing is promoted
# and no Form B hold changes.
#
#   rollback-drill.sh
#
# The release runs under a 15-minute deadline (RELEASE_DEADLINE), inside the job's 32 (setup and
# the bots' start take up to about 12 before it, `-k 60` one more after it): a
# release that hangs gets TERM and rolls back through release-lineage.sh's trap, before the job's
# timeout could kill it with its candidates still in the manifest. drill.ts passes on a cancelled
# run's INT or TERM the same way.
#
# Environment: GITHUB_SHA and GITHUB_RUN_NUMBER (the build id `<sha7>-d<run>`), or BUILD. DRILL
# and DEPLOY_SH replace drill.ts and deploy.sh in release-lineage.test.sh.
set -euo pipefail
here=$(dirname "$0")
deploy() { "${DEPLOY_SH:-$here/deploy.sh}" "$@"; }
manifest() { node "$here/manifest.ts" "$@"; }

m=$(mktemp)
[ "$(deploy manifest-get staging "$m")" != 0 ] || { echo "staging has no release manifest" >&2; exit 1; }
commit=$(manifest commit "$m")
[ -n "$commit" ] || { echo "staging has not released a commit yet" >&2; exit 1; }
STANDARD_IMAGE=$(manifest get "$m" room-server-standard image)
[ -n "$STANDARD_IMAGE" ] || { echo "staging runs no room-standard image: nothing to inject the fault into" >&2; exit 1; }

BUILD=${BUILD:-${GITHUB_SHA::7}-d${GITHUB_RUN_NUMBER:?}}
STANDARD_COMMIT=$(manifest get "$m" room-server-standard commit)
REALTIME_IMAGE=$(manifest get "$m" room-server-realtime image)
REALTIME_COMMIT=$(manifest get "$m" room-server-realtime commit)
# The entry's own simVersions (or none): an image from before #142 part 3 cannot print them.
REALTIME_SIM_VERSIONS=$(manifest get "$m" room-server-realtime simVersions)
# The first probe-event room (the smoke) is created; every later one (the canary's) fails.
FAULT_INJECTION=probe-event:1
export BUILD STANDARD_IMAGE STANDARD_COMMIT REALTIME_IMAGE REALTIME_COMMIT REALTIME_SIM_VERSIONS WEB_ARCHIVE="" FAULT_INJECTION
echo "rollback drill: staging's room servers at $commit again as build $BUILD, with FAULT_INJECTION=$FAULT_INJECTION" >&2

# shellcheck disable=SC2086 # DRILL may be a command with arguments (tests)
exec ${DRILL:-node $here/../../tests/release/src/drill.ts} --commit="$commit" -- \
  timeout -s TERM -k 60 "${RELEASE_DEADLINE:-15m}" "$here/release-lineage.sh" staging "$commit"
