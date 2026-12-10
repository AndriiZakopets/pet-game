#!/usr/bin/env bash
# The Google Cloud steps of release.yml (ADR-0007; stages of docs/runbooks/release-and-rollback.md),
# one subcommand per step, so staging and production run the same commands. Runs in CI only, as
# deploy-release (.github/actions/gcp-auth); agents never run it (AGENTS.md → Non-negotiables).
# Manifest edits are scripts/release/manifest.ts; this file moves them to and from the bucket.
#
#   deploy.sh manifest-get <lineage> <file>             download; prints the generation (0: none yet, file is empty)
#   deploy.sh manifest-put <lineage> <file> <generation> upload if the object is still at <generation>; prints the new one
#   deploy.sh standard <lineage> <image@digest> <build>  deploy dark as tag b-<build>; prints the tag URL
#   deploy.sh traffic <lineage> <build> [<keep build>]   all main-URL traffic to b-<build>; drop b-* tags but these two
#   deploy.sh untag <lineage> <build>                    remove the tag b-<build> (a dark build that failed its smoke)
#   deploy.sh web <lineage> <archive gs://…> <build>     deploy the archive to the `release` channel; prints its URL
#   deploy.sh web-live <lineage>                         clone the `release` channel to live
#   deploy.sh tag-url <lineage> <build>                  the URL the build's room-standard revision answers on
#   deploy.sh realtime-url <lineage> <build>             the VM path a realtime build serves at
#   deploy.sh main-url <lineage>                         room-standard's main URL
#
# Needs: gcloud (authenticated), node, and firebase-tools through npx at FIREBASE_TOOLS_VERSION.
set -euo pipefail

REGION=${REGION:-europe-central2}
FIREBASE_TOOLS_VERSION=${FIREBASE_TOOLS_VERSION:?set FIREBASE_TOOLS_VERSION}

# Per lineage: project, web domain, realtime hostname (ADR-0011 → Hostnames; infra/envs/*).
lineage_env() {
  case "$1" in
    staging)
      PROJECT=${GCP_NONPROD_PROJECT_ID:?}
      WEB_DOMAIN=staging.game.snailz3.com
      RT_HOST=rt.nonprod.game.snailz3.com
      ;;
    production)
      PROJECT=${GCP_PROD_PROJECT_ID:?}
      WEB_DOMAIN=game.snailz3.com
      RT_HOST=rt.prod.game.snailz3.com
      ;;
    *) echo "unknown lineage $1" >&2; exit 2 ;;
  esac
  MANIFEST_URL="gs://$PROJECT-releases/manifests/$1.json"
}

project_number() {
  gcloud projects describe "$PROJECT" --format='value(projectNumber)'
}

tag_url() {
  echo "https://b-$1---room-standard-$(project_number).$REGION.run.app"
}

main_url() {
  echo "https://room-standard-$(project_number).$REGION.run.app"
}

cmd=${1:?usage: see the header of scripts/release/deploy.sh}
shift
lineage_env "${1:?lineage}"

case "$cmd" in
  manifest-get)
    file=${2:?file}
    generation=$(gcloud storage objects describe "$MANIFEST_URL" --format='value(generation)' 2>/dev/null || true)
    if [ -z "$generation" ]; then
      : > "$file"
      echo 0
    else
      gcloud storage cp "$MANIFEST_URL#$generation" "$file" --quiet >&2
      echo "$generation"
    fi
    ;;

  manifest-put)
    file=${2:?file}
    generation=${3:?generation}
    # Fails when another writer moved the object since we read it (ADR-0007 → Manifest writes).
    gcloud storage cp "$file" "$MANIFEST_URL" --if-generation-match="$generation" \
      --content-type=application/json --cache-control=no-store --quiet >&2
    gcloud storage objects describe "$MANIFEST_URL" --format='value(generation)'
    ;;

  standard)
    image=${2:?image}
    build=${3:?build}
    tag_url=$(tag_url "$build")
    env_file=$(mktemp)
    # Every revision setting is explicit: OpenTofu ignores the service's template (infra/modules/standard-pool).
    # TRUST_PROXY stays off until staging shows which X-Forwarded-For entry Cloud Run appends (#141).
    cat > "$env_file" <<EOF
HOST: "0.0.0.0"
BUILD: "$build"
LINEAGE: "$1"
PUBLIC_URL: "$tag_url"
ALLOWED_ORIGINS: "https://$WEB_DOMAIN,https://$PROJECT.web.app,https://$PROJECT.firebaseapp.com"
ROOM_STORE: "firestore"
GOOGLE_CLOUD_PROJECT: "$PROJECT"
MANIFEST_URL: "$MANIFEST_URL"
REALTIME_URL: "https://$RT_HOST"
EOF
    gcloud run deploy room-standard --project "$PROJECT" --region "$REGION" --image "$image" \
      --no-traffic --tag "b-$build" \
      --cpu 1 --memory 512Mi --concurrency 1000 --timeout 3600 \
      --min-instances 0 --max-instances 1 --cpu-throttling --session-affinity \
      --service-account "room-standard@$PROJECT.iam.gserviceaccount.com" \
      --env-vars-file "$env_file" --quiet >&2
    rm -f "$env_file"
    echo "$tag_url"
    ;;

  traffic)
    build=${2:?build}
    keep=${3:-}
    gcloud run services update-traffic room-standard --project "$PROJECT" --region "$REGION" \
      --to-tags "b-$build=100" --quiet >&2
    # Retire (stage 6): a build two releases old has had a whole release to drain; its revision
    # stays for rollback, only the tag goes.
    tags=$(gcloud run services describe room-standard --project "$PROJECT" --region "$REGION" \
      --format='value(status.traffic[].tag)' | tr ';,' '  ')
    # shellcheck disable=SC2086 # one argument per tag
    stale=$(node "$(dirname "$0")/manifest.ts" retired-tags "$build,$keep" $tags)
    if [ -n "$stale" ]; then
      gcloud run services update-traffic room-standard --project "$PROJECT" --region "$REGION" \
        --remove-tags "$stale" --quiet >&2
    fi
    ;;

  untag)
    gcloud run services update-traffic room-standard --project "$PROJECT" --region "$REGION" \
      --remove-tags "b-${2:?build}" --quiet >&2
    ;;

  web)
    archive=${2:?archive}
    build=${3:?build}
    dir=$(mktemp -d)
    gcloud storage cp "$archive" "$dir/web.tar.gz" --quiet >&2
    tar -xzf "$dir/web.tar.gz" -C "$dir"
    # The bundle is the same everywhere; only config.json differs per environment (ADR-0007).
    printf '{"roomServerUrl":"%s"}\n' "$(main_url)" > "$dir/dist/config.json"
    echo "$build" > "$dir/dist/build.txt"
    (cd "$dir" && npx --yes "firebase-tools@$FIREBASE_TOOLS_VERSION" hosting:channel:deploy release \
      --project "$PROJECT" --expires 7d --json > channel.json)
    node -e '
      const out = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      if (out.status !== "success") throw new Error(JSON.stringify(out));
      const site = Object.values(out.result)[0];
      console.log(site.url);
    ' "$dir/channel.json"
    rm -rf "$dir"
    ;;

  web-live)
    npx --yes "firebase-tools@$FIREBASE_TOOLS_VERSION" hosting:clone "$PROJECT:release" "$PROJECT:live" \
      --project "$PROJECT" >&2
    ;;

  realtime-url)
    echo "https://$RT_HOST/b/${2:?build}"
    ;;

  tag-url)
    tag_url "${2:?build}"
    ;;

  main-url)
    main_url
    ;;

  *)
    echo "unknown command $cmd" >&2
    exit 2
    ;;
esac
