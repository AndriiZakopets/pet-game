#!/usr/bin/env bash
# release.yml → staging, on a dispatch with `form_b_rerelease`: lifts a Form B hold that no code
# change should be needed for, such as bots that could not start on staging's N (an infrastructure
# failure). Staging's current room-server images are released again as new builds of this run,
# rollback scenario D's re-release, with Form B judging the move from the current builds to them.
# The new builds pass or fail on their own; the held builds no longer run, so their hold is inert.
# Nothing is rebuilt: a run that built new deployables releases them normally first.
#
#   form-b-rerelease.sh
#
# Environment: GITHUB_SHA and GITHUB_RUN_NUMBER (the new build id, as the build job makes it), or
# BUILD; STANDARD_IMAGE, REALTIME_IMAGE and WEB_ARCHIVE must be empty (this run built nothing).
# FORM_B and DEPLOY_SH replace Form B and deploy.sh in release-lineage.test.sh.
set -euo pipefail
here=$(dirname "$0")
deploy() { "${DEPLOY_SH:-$here/deploy.sh}" "$@"; }
manifest() { node "$here/manifest.ts" "$@"; }

if [ -n "${STANDARD_IMAGE:-}${REALTIME_IMAGE:-}${WEB_ARCHIVE:-}" ]; then
  echo "this run built new deployables: release them with a normal run first, then re-release" >&2
  exit 1
fi
m=$(mktemp)
[ "$(deploy manifest-get staging "$m")" != 0 ] || { echo "staging has no release manifest" >&2; exit 1; }
commit=$(manifest commit "$m")
[ -n "$commit" ] || { echo "staging has not released a commit yet" >&2; exit 1; }

BUILD=${BUILD:-${GITHUB_SHA::7}-r${GITHUB_RUN_NUMBER:?}}
STANDARD_IMAGE=$(manifest get "$m" room-server-standard image)
STANDARD_COMMIT=$(manifest get "$m" room-server-standard commit)
REALTIME_IMAGE=$(manifest get "$m" room-server-realtime image)
REALTIME_COMMIT=$(manifest get "$m" room-server-realtime commit)
# The entry's own simVersions (or none): an image from before #142 part 3 cannot print them.
REALTIME_SIM_VERSIONS=$(manifest get "$m" room-server-realtime simVersions)
[ -n "$STANDARD_IMAGE$REALTIME_IMAGE" ] || { echo "staging runs no room-server image" >&2; exit 1; }
export BUILD STANDARD_IMAGE STANDARD_COMMIT REALTIME_IMAGE REALTIME_COMMIT REALTIME_SIM_VERSIONS WEB_ARCHIVE=""
echo "re-releasing staging's room servers at $commit as build $BUILD: ${STANDARD_IMAGE:+standard }${REALTIME_IMAGE:+realtime}" >&2

# shellcheck disable=SC2086 # FORM_B may be a command with arguments (tests)
exec ${FORM_B:-node $here/../../tests/release/src/form-b.ts} --commit="$commit" -- "$here/release-lineage.sh" staging "$commit"
