#!/usr/bin/env bash
# Removes the previews of pull requests that are no longer open, for release.yml's `preview-sweep`
# job: what preview-cleanup.yml left behind when it failed or did not run (#183's manifest). A
# preview is found by its manifest `manifests/pr-<n>.json` or its room-standard tag `pr-<n>` in
# nonprod; each one whose PR is closed or merged goes through `deploy.sh preview-cleanup`. Hosting
# channels expire by themselves after 7 days.
#
#   preview-sweep.sh
#
# Needs: GCP_NONPROD_PROJECT_ID, REGION, GITHUB_REPOSITORY, GH_TOKEN (pull requests: read), and
# what deploy.sh needs. Runs in CI only, as deploy-release.
set -euo pipefail
here=$(dirname "$0")
project=${GCP_NONPROD_PROJECT_ID:?}
region=${REGION:-europe-central2}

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
  state=$(gh pr view "$n" --repo "$GITHUB_REPOSITORY" --json state --jq .state)
  [ "$state" != OPEN ] || continue
  echo "PR #$n is $state: removing its preview" >&2
  "$here/deploy.sh" preview-cleanup "pr-$n"
  swept=$((swept + 1))
done
echo "preview sweep: $swept removed" >&2
