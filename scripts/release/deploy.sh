#!/usr/bin/env bash
# The Google Cloud steps of release.yml (ADR-0007; stages of docs/runbooks/release-and-rollback.md),
# one subcommand per step, so staging and production run the same commands. Runs in CI only, as
# deploy-release (.github/actions/gcp-auth); agents never run it (AGENTS.md → Non-negotiables).
# Manifest edits are scripts/release/manifest.ts; this file moves them to and from the bucket.
#
# <lineage> is `staging`, `production` or a preview's `pr-<n>` (nonprod; ci.yml → preview). A
# preview's room-standard revision is tagged `pr-<n>` instead of `b-<build>`, its web goes to the
# channel `pr-<n>` instead of `release`, and it never takes traffic or goes live.
#
#   deploy.sh manifest-get <lineage> <file>             download; prints the generation (0: none yet, file is empty)
#   deploy.sh manifest-put <lineage> <file> <generation> upload if the object is still at <generation>; prints the new one
#   deploy.sh standard <lineage> <image@digest> <build>  deploy dark as tag b-<build>; prints the tag URL
#   deploy.sh traffic <lineage> <build> [<keep build>]   all main-URL traffic to b-<build>; drop b-* tags but these two
#   deploy.sh untag <lineage> <build>                    remove the tag b-<build> (a dark build that failed its smoke)
#   deploy.sh tags <lineage>                             print room-standard's traffic tags, one per line
#   deploy.sh preview-cleanup <lineage>                  a closed PR: remove its tag, channel and manifest
#   deploy.sh web <lineage> <archive gs://… or a local file> <build>     deploy the archive to the `release` channel; prints its URL
#   deploy.sh web-live <lineage>                         clone the `release` channel to live
#   deploy.sh tag-url <lineage> <build>                  the URL the build's room-standard revision answers on
#   deploy.sh realtime-url <lineage> <build>             the URL a realtime build serves at on the VM
#   deploy.sh main-url <lineage>                         room-standard's main URL
#   deploy.sh sim-versions <lineage> <image@digest>      the simVersions a realtime image's own build names (JSON)
#
# Optional environment: FAULT_INJECTION (`<gameId>:<rooms>`, staging only: the rollback drill's
# fault on the dark room-standard revision; scripts/release/rollback-drill.sh), EXTRA_ORIGINS (comma-separated, added to ALLOWED_ORIGINS: a preview's
# channel), ROOM_SERVER_URL (the web's config.json; default the main URL; a preview's tag URL),
# CARRIED_ARCHIVES (space-separated gs:// web archives whose `assets/` the web release also serves:
# the last 3 releases, live-compatibility.md rule 4; release-lineage.sh sets it, previews do not).
#
# Needs: gcloud (authenticated), node, and firebase-tools through npx at FIREBASE_TOOLS_VERSION.
set -euo pipefail

REGION=${REGION:-europe-central2}
ZONE=${ZONE:-$REGION-a} # the realtime VM's zone (infra/envs/*/variables.tf)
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
    pr-[1-9]*)
      PROJECT=${GCP_NONPROD_PROJECT_ID:?}
      WEB_DOMAIN=staging.game.snailz3.com
      RT_HOST=rt.nonprod.game.snailz3.com
      ;;
    *) echo "unknown lineage $1" >&2; exit 2 ;;
  esac
  MANIFEST_URL="gs://$PROJECT-releases/manifests/$1.json"
  case "$1" in
    pr-*) PREVIEW=true; CHANNEL=$1 ;;
    *) PREVIEW=false; CHANNEL=release ;;
  esac
}

# A realtime build's path on the VM: per lineage, since staging and a preview may run one build as
# two containers (apps/realtime-supervisor/src/core/supervisor.ts → buildPath).
realtime_path() {
  echo "/$1/b/$2"
}

# The Cloud Run tag of a build: `b-<build>` in a lineage, the PR's own `pr-<n>` for a preview.
run_tag() {
  if [ "$PREVIEW" = true ]; then echo "$LINEAGE"; else echo "b-$1"; fi
}

tag_url() {
  echo "https://$(run_tag "$1")---room-standard-$(project_number).$REGION.run.app"
}

project_number() {
  gcloud projects describe "$PROJECT" --format='value(projectNumber)'
}

main_url() {
  echo "https://room-standard-$(project_number).$REGION.run.app"
}

cmd=${1:?usage: see the header of scripts/release/deploy.sh}
shift
LINEAGE=${1:?lineage}
lineage_env "$LINEAGE"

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
    if [ -n "${FAULT_INJECTION:-}" ] && [ "$1" != staging ]; then
      echo "FAULT_INJECTION is for staging's rollback drill only, not $1" >&2
      exit 1
    fi
    tag=$(run_tag "$build")
    tag_url=$(tag_url "$build")
    env_file=$(mktemp)
    # Every revision setting is explicit: OpenTofu ignores the service's template (infra/modules/standard-pool).
    # TRUST_PROXY stays off until staging shows which X-Forwarded-For entry Cloud Run appends (#141).
    cat > "$env_file" <<EOF
HOST: "0.0.0.0"
BUILD: "$build"
LINEAGE: "$1"
PUBLIC_URL: "$tag_url"
ALLOWED_ORIGINS: "https://$WEB_DOMAIN,https://$PROJECT.web.app,https://$PROJECT.firebaseapp.com${EXTRA_ORIGINS:+,$EXTRA_ORIGINS}"
ROOM_STORE: "firestore"
GOOGLE_CLOUD_PROJECT: "$PROJECT"
MANIFEST_URL: "$MANIFEST_URL"
REALTIME_URL: "https://$RT_HOST"
REALTIME_VM: "projects/$PROJECT/zones/$ZONE/instances/room-realtime"
EOF
    [ -z "${FAULT_INJECTION:-}" ] || echo "FAULT_INJECTION: \"$FAULT_INJECTION\"" >> "$env_file"
    gcloud run deploy room-standard --project "$PROJECT" --region "$REGION" --image "$image" \
      --no-traffic --tag "$tag" \
      --cpu 1 --memory 512Mi --concurrency 1000 --timeout 3600 \
      --min-instances 0 --max-instances 1 --cpu-throttling --session-affinity \
      --service-account "room-standard@$PROJECT.iam.gserviceaccount.com" \
      --env-vars-file "$env_file" --quiet >&2
    rm -f "$env_file"
    echo "$tag_url"
    ;;

  traffic)
    # A preview never moves traffic (ADR-0007 → Per-PR previews): it is reached by its tag only.
    [ "$PREVIEW" = false ] || { echo "a preview never moves traffic" >&2; exit 2; }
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
      --remove-tags "$(run_tag "${2:?build}")" --quiet >&2
    ;;

  tags)
    # A failed describe fails the command (the drill must not read "no tags" from it).
    tags=$(gcloud run services describe room-standard --project "$PROJECT" --region "$REGION" \
      --format='value(status.traffic[].tag)')
    tr ';,' '\n\n' <<< "$tags" | grep -v '^$' || true
    ;;

  web)
    archive=${2:?archive}
    build=${3:?build}
    dir=$(mktemp -d)
    case $archive in
      gs://*) gcloud storage cp "$archive" "$dir/web.tar.gz" --quiet >&2 ;;
      *) cp "$archive" "$dir/web.tar.gz" ;; # a preview's local build
    esac
    tar -xzf "$dir/web.tar.gz" -C "$dir"
    # Earlier releases' hashed assets, so an open tab still loads its lazy chunks. Vite names them
    # by content hash, so one name always holds the same bytes and copying over is harmless. A
    # missing archive is reported and skipped: only tabs that old would miss their chunks.
    samples=""
    for carried in ${CARRIED_ARCHIVES:-}; do
      old=$(mktemp -d)
      if gcloud storage cp "$carried" "$old/web.tar.gz" --quiet >&2 && tar -xzf "$old/web.tar.gz" -C "$old" &&
        [ -d "$old/dist/assets" ]; then
        sample=$(cd "$old/dist/assets" && for f in *; do
          [ -e "$f" ] || continue # an empty folder leaves the literal `*`
          [ -e "$dir/dist/assets/$f" ] || { echo "$f"; break; }
        done)
        mkdir -p "$dir/dist/assets"
        cp -R "$old/dist/assets/." "$dir/dist/assets/"
        [ -z "$sample" ] || samples="$samples $sample"
        echo "carried the assets of $carried" >&2
      else
        echo "could not carry the assets of $carried; skipped" >&2
      fi
      rm -rf "$old"
    done
    # The bundle is the same everywhere; only config.json differs per environment (ADR-0007).
    printf '{"roomServerUrl":"%s"}\n' "${ROOM_SERVER_URL:-$(main_url)}" > "$dir/dist/config.json"
    echo "$build" > "$dir/dist/build.txt"
    (cd "$dir" && npx --yes "firebase-tools@$FIREBASE_TOOLS_VERSION" hosting:channel:deploy "$CHANNEL" \
      --project "$PROJECT" --expires 7d --json > channel.json)
    node -e '
      const out = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      if (out.status !== "success") throw new Error(JSON.stringify(out));
      const site = Object.values(out.result)[0];
      console.log(site.url);
    ' "$dir/channel.json" > "$dir/url"
    url=$(cat "$dir/url")
    # One carried asset per earlier release must come back as that file, not the app shell that
    # the `**` rewrite answers for a missing path (live-compatibility.md rule 4).
    for sample in $samples; do
      type=$(curl -sS -o /dev/null -w '%{http_code} %{content_type}' "${url%/}/assets/$sample")
      case $type in
        "200 text/html"*| [!2]*) echo "the channel does not serve the carried asset $sample ($type)" >&2; exit 1 ;;
      esac
    done
    echo "$url"
    rm -rf "$dir"
    ;;

  web-live)
    [ "$PREVIEW" = false ] || { echo "a preview never goes live" >&2; exit 2; }
    npx --yes "firebase-tools@$FIREBASE_TOOLS_VERSION" hosting:clone "$PROJECT:release" "$PROJECT:live" \
      --project "$PROJECT" >&2
    ;;

  realtime-url)
    echo "https://$RT_HOST$(realtime_path "$1" "${2:?build}")"
    ;;

  tag-url)
    tag_url "${2:?build}"
    ;;

  main-url)
    main_url
    ;;

  sim-versions)
    # Read off the image itself (`main.js --sim-versions`, apps/room-server-realtime), never from
    # the source tree, so a manifest entry names only what its own build runs (ADR-0007 note, #142).
    image=${2:?image}
    gcloud auth configure-docker "${image%%/*}" --quiet >&2
    timeout 300 docker run --rm "$image" node main.js --sim-versions
    ;;

  preview-cleanup)
    [ "$PREVIEW" = true ] || { echo "preview-cleanup is for pr-<n> lineages only" >&2; exit 2; }
    # Each step looks first and skips only what is already gone, so a re-run or a PR that never had
    # a preview passes; any other error (a missing permission) fails the cleanup.
    tags=$(gcloud run services describe room-standard --project "$PROJECT" --region "$REGION" \
      --format='value(status.traffic[].tag)')
    if tr ';,' '\n\n' <<< "$tags" | grep -qx "$LINEAGE"; then
      gcloud run services update-traffic room-standard --project "$PROJECT" --region "$REGION" \
        --remove-tags "$LINEAGE" --quiet >&2
    else echo "no tag $LINEAGE" >&2; fi
    # firebase-tools' Hosting commands need a firebase.json (apps/web's) and print errors into --json.
    # `--site "$PROJECT"`: the site id is the project id (infra/modules/web-hosting → site_id).
    web_dir="$(dirname "$0")/../../apps/web"
    channels=$(mktemp)
    (cd "$web_dir" && npx --yes "firebase-tools@$FIREBASE_TOOLS_VERSION" hosting:channel:list --site "$PROJECT" \
      --project "$PROJECT" --json > "$channels") || { cat "$channels" >&2; exit 1; }
    if node -e '
      const out = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      if (out.status !== "success") throw new Error(JSON.stringify(out));
      process.exit(out.result.channels.some((c) => c.name.endsWith("/channels/" + process.argv[2])) ? 0 : 1);
    ' "$channels" "$CHANNEL"; then
      (cd "$web_dir" && npx --yes "firebase-tools@$FIREBASE_TOOLS_VERSION" hosting:channel:delete "$CHANNEL" \
        --site "$PROJECT" --project "$PROJECT" --force >&2)
    else echo "no channel $CHANNEL" >&2; fi
    rm -f "$channels"
    if listed=$(gcloud storage ls "$MANIFEST_URL" 2>&1); then
      gcloud storage rm "$MANIFEST_URL" --quiet >&2
    elif grep -q "matched no objects" <<< "$listed"; then echo "no manifest $MANIFEST_URL" >&2
    else echo "$listed" >&2; exit 1; fi
    ;;

  *)
    echo "unknown command $cmd" >&2
    exit 2
    ;;
esac
