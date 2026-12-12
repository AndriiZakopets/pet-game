#!/usr/bin/env bash
# Releases one lineage (staging or production) through the stages of
# docs/runbooks/release-and-rollback.md, for release.yml's `staging` and `promote` jobs:
#   1. deploy dark: room-standard as tag b-<build>, the realtime build's VM path, the web archive
#      on the `release` Hosting channel with the assets of the lineage's two earlier web releases
#      (live-compatibility.md rule 4); all written to the manifest as candidates;
#   2. smoke: scripts in apps/bots against the dark room-standard build, also a realtime game
#      through it, onto the VM; the web channel serves the build and its config.json;
#   3. canary (staging only): the smoke again every 20 s for CANARY_SECONDS (5 minutes, ADR-0011);
#   4. promote: the manifest's candidates become its builds (old processes drain), then
#      room-standard's main-URL traffic and the web channel go live; older tags are retired.
# A failure drops the candidates and the dark tag (rollback scenario A); nothing reached players.
# So does a TERM or INT (a cancelled run, the rollback drill's deadline). A manifest that already
# names a candidate (a release killed before its rollback) is refused before anything is deployed:
# promoting it would make that build N (runbook → Rollback drill).
#
#   release-lineage.sh <lineage> <commit the lineage then runs>
#
# What to deploy comes from the environment; an empty image or archive skips that deployable:
#   STANDARD_IMAGE, REALTIME_IMAGE, WEB_ARCHIVE    image@digest / gs:// archive
#   BUILD                                          the build id (staging: this run's)
#   STANDARD_BUILD, REALTIME_BUILD, WEB_BUILD      per deployable, default BUILD (production: staging's)
#   STANDARD_COMMIT, REALTIME_COMMIT, WEB_COMMIT   per deployable, default <commit>
#   REALTIME_SIM_VERSIONS                          the realtime build's simVersions (JSON; "" for none);
#                                                  unset: read off REALTIME_IMAGE (`deploy.sh sim-versions`)
#
# An image from before #142 part 3 does not know `--sim-versions`, so reading it fails the release.
# Re-releasing such an image (rollback scenario D) sets REALTIME_SIM_VERSIONS: to "" (it then
# receives no room in a game), or to the simVersions its old manifest entry named.
set -euo pipefail

lineage=${1:?lineage}
commit=${2:?commit}
here=$(dirname "$0")
deploy() { "${DEPLOY_SH:-$here/deploy.sh}" "$@"; } # release-lineage.test.sh puts a stub here
manifest() { node "$here/manifest.ts" "$@"; }

STANDARD_IMAGE=${STANDARD_IMAGE:-}
REALTIME_IMAGE=${REALTIME_IMAGE:-}
WEB_ARCHIVE=${WEB_ARCHIVE:-}
BUILD=${BUILD:-}
STANDARD_BUILD=${STANDARD_BUILD:-$BUILD}
REALTIME_BUILD=${REALTIME_BUILD:-$BUILD}
WEB_BUILD=${WEB_BUILD:-$BUILD}
CANARY_SECONDS=${CANARY_SECONDS:-300}

m=$(mktemp)
generation=$(deploy manifest-get "$lineage" "$m")
[ "$generation" != 0 ] || manifest init "$lineage" > "$m"
left=$(manifest candidates "$m")
if [ -n "$left" ]; then
  echo "$lineage's manifest still names candidates from an unfinished release:" >&2
  echo "$left" >&2
  echo "drop them first (docs/runbooks/release-and-rollback.md → Rollback drill → A left-over candidate)" >&2
  exit 1
fi
previous_standard=$(manifest get "$m" room-server-standard build)

pending=false
dark_tag=""
rollback() {
  status=$?
  [ "$status" -ne 0 ] || return 0
  trap '' TERM INT # a second signal must not cut the rollback short
  echo "release of $lineage failed: dropping the candidates (rollback scenario A)" >&2
  if [ "$pending" = true ]; then
    manifest drop-candidates "$m"
    deploy manifest-put "$lineage" "$m" "$generation" > /dev/null || echo "could not write the manifest back; fix it by hand (runbook)" >&2
  fi
  [ -z "$dark_tag" ] || deploy untag "$lineage" "$dark_tag" || true
  exit "$status"
}
trap rollback EXIT
trap 'exit 143' TERM # the EXIT trap then rolls back
trap 'exit 130' INT

# 1. Deploy dark. The manifest names the room-server candidates before their processes start: a
# process reads it at start and drains when the pool's entry names neither its build nor its
# candidate (`drainDecision`), so a candidate missing from the manifest would drain at once.
standard_url=""
if [ -n "$STANDARD_IMAGE" ]; then
  standard_url=$(deploy tag-url "$lineage" "$STANDARD_BUILD")
  manifest candidate "$m" room-server-standard --commit="${STANDARD_COMMIT:-$commit}" --build="$STANDARD_BUILD" \
    --image="$STANDARD_IMAGE" --url="$standard_url"
fi
if [ -n "$REALTIME_IMAGE" ]; then
  # The VM's supervisor starts the candidate next to the current build (apps/realtime-supervisor).
  # Its simVersions come only from its own image (production: staging's entry for the same build),
  # so a draining build moves a room in a game only to a build that can read its snapshot.
  [ -n "${REALTIME_SIM_VERSIONS+set}" ] || REALTIME_SIM_VERSIONS=$(deploy sim-versions "$lineage" "$REALTIME_IMAGE")
  manifest candidate "$m" room-server-realtime --commit="${REALTIME_COMMIT:-$commit}" --build="$REALTIME_BUILD" \
    --image="$REALTIME_IMAGE" --url="$(deploy realtime-url "$lineage" "$REALTIME_BUILD")" \
    ${REALTIME_SIM_VERSIONS:+--sim-versions="$REALTIME_SIM_VERSIONS"}
fi
if [ -n "$STANDARD_IMAGE$REALTIME_IMAGE" ]; then
  # Before the put: a TERM between a written put and this flag must still roll back. A put that
  # was refused, or a generation this run never learned, makes the rollback's put refused too,
  # which changes nothing; a candidate left that way stops the next release (above).
  pending=true
  generation=$(deploy manifest-put "$lineage" "$m" "$generation")
fi
if [ -n "$STANDARD_IMAGE" ]; then
  dark_tag=$STANDARD_BUILD
  deploy standard "$lineage" "$STANDARD_IMAGE" "$STANDARD_BUILD" > /dev/null
fi
web_url=""
if [ -n "$WEB_ARCHIVE" ]; then
  carried=$(manifest carried "$m" "$WEB_ARCHIVE")
  web_url=$(CARRIED_ARCHIVES="$carried" deploy web "$lineage" "$WEB_ARCHIVE" "$WEB_BUILD")
  manifest candidate "$m" web --commit="${WEB_COMMIT:-$commit}" --build="$WEB_BUILD" --archive="$WEB_ARCHIVE" --url="$web_url" \
    ${carried:+--carried="${carried// /,}"}
  pending=true # before the put, as above
  generation=$(deploy manifest-put "$lineage" "$m" "$generation")
fi

# 2. Smoke, 3. canary.
smoke() { pnpm --silent --filter @pet-game/bots smoke -- "$@"; }
# Both lineages also play a realtime game through the dark standard build, which hands off to the
# realtime candidate when the release has one, so a realtime pool that never answers fails the
# release (#197; production #198, where it also wakes the VM before players arrive). It can take
# minutes on a cold VM (apps/bots/src/smoke.ts). A release without a standard build skips it: the
# live build would hand off to the current realtime build, not the candidate (#200).
if [ -n "$standard_url" ]; then
  smoke --url="$standard_url" --build="$STANDARD_BUILD"
  smoke --url="$standard_url" --game=probe-realtime
fi
if [ "$lineage" = staging ] && [ -n "$standard_url" ]; then
  # The rollback drill (tests/release/src/drill.ts) passes only on a fault after this line.
  echo "release-lineage: canary for $CANARY_SECONDS s" >&2
  smoke --url="$standard_url" --build="$STANDARD_BUILD" --repeat-for="$CANARY_SECONDS" # 3. canary
fi
if [ -n "$web_url" ]; then
  served=$(curl -sSf "${web_url%/}/build.txt")
  [ "$served" = "$WEB_BUILD" ] || { echo "web channel serves build $served, not $WEB_BUILD" >&2; exit 1; }
  curl -sSf "${web_url%/}/config.json" | grep -qF "$(deploy main-url "$lineage")" ||
    { echo "web channel's config.json does not name this lineage's room server" >&2; exit 1; }
  curl -sSf "${web_url%/}/" | grep -q '<div id="root"' || { echo "web channel serves no app shell" >&2; exit 1; }
fi

# 4. Promote: the manifest first (old processes see it and drain), then traffic and the web.
manifest promote "$m" "$commit"
generation=$(deploy manifest-put "$lineage" "$m" "$generation")
pending=false
dark_tag=""
[ -z "$standard_url" ] || deploy traffic "$lineage" "$STANDARD_BUILD" "$previous_standard"
[ -z "$web_url" ] || deploy web-live "$lineage"
echo "$lineage now runs $commit: $(tr -d '\n ' < "$m")"
