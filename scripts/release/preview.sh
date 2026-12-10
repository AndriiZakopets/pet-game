#!/usr/bin/env bash
# ci.yml's `preview` job (ADR-0007 → Per-PR previews, ADR-0011 → Previews): deploys pull request
# <n> to nonprod as the deploy-preview identity, reachable only by its own URLs:
#   - web: built from the PR into the Hosting channel `pr-<n>` (expires after 7 days), its
#     config.json naming the PR's room server;
#   - room-standard: a revision tagged `pr-<n>` (`--no-traffic`; never `update-traffic`), from the
#     PR's image when the standard pool is affected, otherwise from staging's digest, with the
#     lineage `pr-<n>` (its own room records and manifest) and the channel as an allowed origin;
#   - room-server-realtime: the PR's image in the `previews` repository and `manifests/pr-<n>.json`
#     when affected, otherwise staging's build and image; either way the nonprod VM runs it as the
#     preview's own container at /pr-<n>/b/<build> (apps/realtime-supervisor).
# Then the deploy smoke runs against the tag URL. Prints `server_url=` and `web_url=` lines (for
# $GITHUB_OUTPUT) as soon as each is known. PR close: `deploy.sh preview-cleanup pr-<n>` (preview-cleanup.yml).
#
#   preview.sh <pr number> <commit>       env: STANDARD, REALTIME = true|false (affected)
set -euo pipefail

pr=${1:?pr number}
commit=${2:?commit}
lineage="pr-$pr"
here=$(dirname "$0")
deploy() { "$here/deploy.sh" "$@"; }
manifest() { node "$here/manifest.ts" "$@"; }
REGION=${REGION:-europe-central2}
repo="$REGION-docker.pkg.dev/${GCP_NONPROD_PROJECT_ID:?}/previews"
# Unique per run, at most 40 characters (BUILD_PATTERN).
build="pr$pr-${commit::7}-r${GITHUB_RUN_NUMBER:-0}"

staging=$(mktemp)
[ "$(deploy manifest-get staging "$staging")" != 0 ] || manifest init staging > "$staging"
from_staging() { manifest get "$staging" "$1" "$2"; }

push_image() {
  local app=$1
  docker build --pull -f "apps/$app/Dockerfile" -t "$repo/$app:$commit" . >&2
  docker push "$repo/$app:$commit" >&2
  docker inspect --format='{{index .RepoDigests 0}}' "$repo/$app:$commit"
}

if [ "${STANDARD:-false}" = true ] || [ "${REALTIME:-false}" = true ]; then
  gcloud auth configure-docker "$REGION-docker.pkg.dev" --quiet >&2
fi

if [ "${STANDARD:-false}" = true ]; then
  standard_image=$(push_image room-server-standard)
  standard_build=$build
else
  standard_image=$(from_staging room-server-standard image)
  standard_build=$(from_staging room-server-standard build)
  [ -n "$standard_image" ] || { echo "staging has no room-server-standard yet; nothing to preview against" >&2; exit 1; }
fi
server_url=$(deploy tag-url "$lineage" "$standard_build")
echo "server_url=$server_url" # each URL as soon as it is known, for the PR comment of a failed run

# Web first: its channel URL is the origin the room server must allow.
pnpm --filter @pet-game/web build >&2
archive_dir=$(mktemp -d)
tar -czf "$archive_dir/web.tar.gz" -C apps/web firebase.json dist
web_url=$(ROOM_SERVER_URL="$server_url" deploy web "$lineage" "$archive_dir/web.tar.gz" "$build")
web_url=${web_url%/}
echo "web_url=$web_url"

# The manifest names this push's builds before any of them starts.
m=$(mktemp)
generation=$(deploy manifest-get "$lineage" "$m")
manifest init "$lineage" > "$m" # a preview's manifest is rewritten whole on every push
manifest candidate "$m" room-server-standard --commit="$commit" --build="$standard_build" --image="$standard_image" --url="$server_url"
manifest candidate "$m" web --commit="$commit" --build="$build" --url="$web_url"
if [ "${REALTIME:-false}" = true ]; then
  realtime_image=$(push_image room-server-realtime)
  manifest candidate "$m" room-server-realtime --commit="$commit" --build="$build" --image="$realtime_image" \
    --url="$(deploy realtime-url "$lineage" "$build")"
elif [ -n "$(from_staging room-server-realtime build)" ]; then
  # Staging's build, run as the preview's own container (its lineage's records and manifest).
  realtime_build=$(from_staging room-server-realtime build)
  manifest candidate "$m" room-server-realtime --commit="$(from_staging room-server-realtime commit)" \
    --build="$realtime_build" --image="$(from_staging room-server-realtime image)" \
    --url="$(deploy realtime-url "$lineage" "$realtime_build")"
fi
manifest promote "$m" "$commit"
deploy manifest-put "$lineage" "$m" "$generation" > /dev/null

# After the manifest: a room server reads it at start and drains when it names another build, so
# the new revision must find its own build there (the previous push's revision drains, as it should).
EXTRA_ORIGINS=$web_url deploy standard "$lineage" "$standard_image" "$standard_build" > /dev/null

pnpm --silent --filter @pet-game/bots smoke -- --url="$server_url" --build="$standard_build" >&2

