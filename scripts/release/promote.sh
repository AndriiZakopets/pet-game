#!/usr/bin/env bash
# release.yml's `promote` job (ADR-0003 → Flow, step 4; ADR-0007 → Build once, promote): when the
# release tag is at <tag commit> and staging passed at it or its parent, production gets every
# deployable whose build differs from staging's, by the same image digest and web archive, through
# the same stages (release-lineage.sh; smoke, no canary). Otherwise it fails and promotes nothing;
# after staging is green at the tag, a workflow_dispatch of release.yml on main retries it.
#
#   promote.sh <tag commit> <its parent>
set -euo pipefail

tag_commit=${1:?tag commit}
parent=${2:?parent commit}
here=$(dirname "$0")
deploy() { "$here/deploy.sh" "$@"; }
manifest() { node "$here/manifest.ts" "$@"; }

staging=$(mktemp)
production=$(mktemp)
[ "$(deploy manifest-get staging "$staging")" != 0 ] || { echo "staging has no release manifest" >&2; exit 1; }
[ "$(deploy manifest-get production "$production")" != 0 ] || manifest init production > "$production"

manifest promotable "$staging" "$tag_commit" "$parent"
changed=$(manifest changed "$production" "$staging")
echo "production takes from staging: ${changed:-nothing new}"

from_staging() { manifest get "$staging" "$1" "$2"; }
export STANDARD_IMAGE="" REALTIME_IMAGE="" WEB_ARCHIVE=""
for d in $changed; do
  case "$d" in
    room-server-standard)
      STANDARD_IMAGE=$(from_staging "$d" image)
      export STANDARD_BUILD; STANDARD_BUILD=$(from_staging "$d" build)
      export STANDARD_COMMIT; STANDARD_COMMIT=$(from_staging "$d" commit)
      ;;
    room-server-realtime)
      REALTIME_IMAGE=$(from_staging "$d" image)
      export REALTIME_BUILD; REALTIME_BUILD=$(from_staging "$d" build)
      export REALTIME_COMMIT; REALTIME_COMMIT=$(from_staging "$d" commit)
      # Staging read them off this same image; "" (a build from before #142) stays none.
      export REALTIME_SIM_VERSIONS; REALTIME_SIM_VERSIONS=$(from_staging "$d" simVersions)
      ;;
    web)
      WEB_ARCHIVE=$(from_staging "$d" archive)
      export WEB_BUILD; WEB_BUILD=$(from_staging "$d" build)
      export WEB_COMMIT; WEB_COMMIT=$(from_staging "$d" commit)
      ;;
  esac
done

# Production then runs what staging ran at its commit.
"$here/release-lineage.sh" production "$(manifest commit "$staging")"
