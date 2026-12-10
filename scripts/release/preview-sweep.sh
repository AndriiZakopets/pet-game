#!/usr/bin/env bash
# Removes the previews of pull requests that are no longer open, for release.yml's `preview-sweep`
# job: what preview-cleanup.yml left behind when it failed or did not run (#183's manifest). A
# preview is found by its manifest `manifests/pr-<n>.json` or its room-standard tag `pr-<n>` in
# nonprod; each one whose PR was closed or merged more than SETTLE_MINUTES ago (default 15; a
# younger one may still have its own preview-cleanup.yml run going) goes through
# `deploy.sh preview-cleanup`. Hosting channels expire by themselves after 7 days.
#
#   preview-sweep.sh
#
# Needs: GCP_NONPROD_PROJECT_ID, REGION, GITHUB_REPOSITORY, GH_TOKEN (pull requests: read), and
# what deploy.sh needs. Runs in CI only, as deploy-release.
set -euo pipefail
here=$(dirname "$0")
project=${GCP_NONPROD_PROJECT_ID:?}
region=${REGION:-europe-central2}
settle=$((${SETTLE_MINUTES:-15} * 60))

# `gcloud storage ls` fails when nothing matches; any other failure (a permission) stops the sweep.
if listed=$(gcloud storage ls "gs://$project-releases/manifests/pr-*.json" 2>&1); then :
elif grep -q "matched no objects" <<< "$listed"; then listed=""
else echo "$listed" >&2; exit 1; fi
from_manifests=$(sed -n 's|^gs://.*/manifests/pr-\([1-9][0-9]*\)\.json$|\1|p' <<< "$listed")
tags=$(gcloud run services describe room-standard --project "$project" --region "$region" \
  --format='value(status.traffic[].tag)')
from_tags=$(tr ';,' '\n\n' <<< "$tags" | sed -n 's/^pr-\([1-9][0-9]*\)$/\1/p')

swept=0
for n in $(printf '%s\n%s\n' "$from_manifests" "$from_tags" | sed '/^$/d' | sort -un); do
  # Into a variable first: a failure inside `read … < <(…)` would end the sweep without a word.
  pr=$(gh pr view "$n" --repo "$GITHUB_REPOSITORY" --json state,closedAt --jq '"\(.state) \(.closedAt // "")"') ||
    { echo "could not read PR #$n" >&2; exit 1; }
  read -r state closed <<< "$pr"
  [ "$state" != OPEN ] || continue
  if [ -n "$closed" ] && [ $(($(date +%s) - $(date -d "$closed" +%s))) -lt "$settle" ]; then
    echo "PR #$n closed at $closed: left to its own cleanup run" >&2
    continue
  fi
  echo "PR #$n is $state: removing its preview" >&2
  "$here/deploy.sh" preview-cleanup "pr-$n"
  swept=$((swept + 1))
done
echo "preview sweep: $swept removed" >&2
