#!/usr/bin/env bash
# Tests for release-lineage.sh's order of steps, against a stub deploy.sh (it records every call
# and keeps the manifest "bucket" in a directory), stub pnpm and curl, and the real manifest.ts:
#   - the room-server candidates are in the bucket's manifest before `deploy standard` starts the
#     dark revision (a process that starts unnamed drains at once; #184);
#   - the realtime candidate's simVersions come off its own image, or from REALTIME_SIM_VERSIONS
#     (a promotion), and "" names none;
#   - the web release carries the earlier release's archive and records it;
#   - the smoke also plays a realtime game through the dark build (#197), in production too (#198);
#   - form-b-rerelease.sh re-releases staging's room-server images under Form B to lift an unjudged
#     hold, and refuses a failed one;
#   - rollback-drill.sh re-releases them with the fault injected (drill.ts), and deploy.sh refuses
#     the fault outside staging;
#   - promote writes the manifest before traffic and web-live; a failed smoke, or a TERM (the
#     drill's deadline, a cancelled run), drops the candidates and untags the dark revision
#     (rollback scenario A);
#   - a manifest that still names a candidate (a release killed before its rollback) is refused.
# Run: bash scripts/release/release-lineage.test.sh (CI: ci.yml → checks, after setup).
set -u
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fail=0
check() { # check <description> <command…>
  if "${@:2}"; then :; else echo "FAIL: $1"; fail=1; fi
}

mkdir -p "$tmp/bin" "$tmp/bucket"
IMAGE_S="europe-central2-docker.pkg.dev/p/releases/room-server-standard@sha256:$(printf '1%.0s' $(seq 64))"
IMAGE_R="europe-central2-docker.pkg.dev/p/releases/room-server-realtime@sha256:$(printf '2%.0s' $(seq 64))"
OLD_WEB=gs://p-releases/web/old.tar.gz
cat > "$tmp/bucket/staging.json" <<JSON
{ "version": 1, "lineage": "staging", "commit": "$(printf 'a%.0s' $(seq 40))",
  "deployables": {
    "web": { "commit": "$(printf 'a%.0s' $(seq 40))", "build": "old", "archive": "$OLD_WEB" },
    "room-server-standard": { "commit": "$(printf 'a%.0s' $(seq 40))", "build": "old", "image": "$IMAGE_S" } } }
JSON

cat > "$tmp/bin/deploy.sh" <<'STUB'
#!/usr/bin/env bash
set -eu
cmd=$1
echo "$*${CARRIED_ARCHIVES:+ carried=$CARRIED_ARCHIVES}" >> "$STATE/calls"
case $cmd in
  manifest-get) cp "$STATE/bucket/$2.json" "$3"; echo 7 ;;
  manifest-put)
    # PUT_DIES: the first put writes, then dies before it answers (a TERM or a lost connection).
    if [ -n "${PUT_DIES:-}" ] && [ ! -e "$STATE/put-died" ]; then
      touch "$STATE/put-died"; cp "$3" "$STATE/bucket/$2.json"; exit 1
    fi
    n=$(($(ls "$STATE"/put-*.json 2> /dev/null | wc -l) + 1))
    cp "$3" "$STATE/put-$n.json"; cp "$3" "$STATE/bucket/$2.json"; echo $((7 + n)) ;;
  tag-url) echo "https://b-$3---room-standard.example" ;;
  realtime-url) echo "https://rt.example/$2/b/$3" ;;
  main-url) echo "https://room-standard.example" ;;
  sim-versions) echo '{"probe-realtime":3}' ;;
  web) echo "https://p--release.web.app" ;;
  standard | traffic | web-live | untag) ;;
  *) echo "stub deploy.sh: unknown $cmd" >&2; exit 2 ;;
esac
STUB
cat > "$tmp/bin/pnpm" <<'STUB'
#!/usr/bin/env bash
# SMOKE_FAILS: 1 fails every smoke, realtime only the realtime one, hang hangs the first.
echo "smoke $*" >> "$STATE/calls"
case ${SMOKE_FAILS:-} in
  1) exit 1 ;;
  hang) sleep 30 ;;
  realtime) case "$*" in *--game=probe-realtime*) exit 1 ;; esac ;;
esac
exit 0
STUB
cat > "$tmp/bin/curl" <<'STUB'
#!/usr/bin/env bash
for url; do :; done
case $url in
  */build.txt) echo "$WEB_BUILD" ;;
  */config.json) echo '{"roomServerUrl":"https://room-standard.example"}' ;;
  *) echo '<div id="root"></div>' ;;
esac
STUB
chmod +x "$tmp/bin/deploy.sh" "$tmp/bin/pnpm" "$tmp/bin/curl"

release() { # release <SMOKE_FAILS> [<lineage>]; STANDARD / REALTIME / WEB override the images
  # (REALTIME_SIM_VERSIONS before the call reaches release-lineage.sh as it is: unset, empty or JSON)
  lineage=${2:-staging}
  rm -f "$tmp"/put-*.json "$tmp/calls"
  cp "$tmp/bucket/$lineage.json" "$tmp/start.json"
  STATE=$tmp SMOKE_FAILS=$1 DEPLOY_SH="$tmp/bin/deploy.sh" PATH="$tmp/bin:$PATH" \
    STANDARD_IMAGE="${STANDARD-$IMAGE_S}" REALTIME_IMAGE="${REALTIME-$IMAGE_R}" \
    WEB_ARCHIVE="${WEB-gs://p-releases/web/new.tar.gz}" \
    BUILD=new WEB_BUILD=new CANARY_SECONDS=0 \
    ${WRAP:-} bash "$here/release-lineage.sh" "$lineage" "$(printf 'b%.0s' $(seq 40))" > "$tmp/out" 2>&1
}
line() { grep -n -m1 "$1" "$tmp/calls" | cut -d: -f1; } # first call matching, as a line number
field() { node -e 'const m=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));
  console.log(process.argv[2].split(".").reduce((v,k)=>v?.[k],m) ?? "")' "$1" "$2"; }

# A release that passes.
release 0
check "the release succeeds" grep -q '^staging now runs' "$tmp/out"
check "candidates are written before the dark revision starts" test "$(line '^manifest-put')" -lt "$(line '^standard ')"
check "the first put names the standard candidate" test "$(field "$tmp/put-1.json" 'deployables.room-server-standard.candidate.build')" = new
check "the first put names the realtime candidate" test "$(field "$tmp/put-1.json" 'deployables.room-server-realtime.candidate.build')" = new
check "the realtime candidate's simVersions come off its image" grep -q "^sim-versions staging $IMAGE_R\$" "$tmp/calls"
check "the realtime candidate names them" test "$(field "$tmp/put-1.json" 'deployables.room-server-realtime.candidate.simVersions.probe-realtime')" = 3
check "the promoted realtime build names them" test "$(field "$tmp/bucket/staging.json" 'deployables.room-server-realtime.simVersions.probe-realtime')" = 3
check "the web release carries the earlier archive" grep -q "^web staging gs://p-releases/web/new.tar.gz new carried=$OLD_WEB\$" "$tmp/calls"
check "the web candidate records what it carried" test "$(field "$tmp/put-2.json" 'deployables.web.candidate.carried.0')" = "$OLD_WEB"
check "staging plays a realtime game through the dark build (#197)" grep -q -- '--url=https://b-new---room-standard.example --game=probe-realtime$' "$tmp/calls"
check "staging marks its canary for the rollback drill" grep -q '^release-lineage: canary for ' "$tmp/out"
check "the realtime smoke runs before the promotion" test "$(line 'game=probe-realtime')" -lt "$(grep -n '^manifest-put' "$tmp/calls" | tail -1 | cut -d: -f1)"
check "the manifest is promoted before traffic moves" test "$(grep -n '^manifest-put' "$tmp/calls" | tail -1 | cut -d: -f1)" -lt "$(line '^traffic ')"
check "web goes live after the promotion" test "$(line '^traffic ')" -lt "$(line '^web-live')"
check "the promoted web build carries the earlier archive" test "$(field "$tmp/bucket/staging.json" 'deployables.web.carried.0')" = "$OLD_WEB"

# A promotion passes staging's simVersions; "" (a build from before #142) names none, and the image is not run.
cp "$tmp/start.json" "$tmp/bucket/staging.json"
REALTIME_SIM_VERSIONS='{"probe-realtime":2}' release 0
check "given simVersions are not read off the image" test "$(grep -c '^sim-versions' "$tmp/calls")" = 0
check "given simVersions are recorded" test "$(field "$tmp/bucket/staging.json" 'deployables.room-server-realtime.simVersions.probe-realtime')" = 2
cp "$tmp/start.json" "$tmp/bucket/staging.json"
REALTIME_SIM_VERSIONS= release 0
check "empty simVersions name none" test "$(field "$tmp/bucket/staging.json" 'deployables.room-server-realtime.simVersions')" = ""
check "empty simVersions are not read off the image" test "$(grep -c '^sim-versions' "$tmp/calls")" = 0

# A release whose smoke fails: back to the start, nothing promoted.
cp "$tmp/start.json" "$tmp/bucket/staging.json"
release 1
check "a failed smoke fails the release" test "$(grep -c 'rollback scenario A' "$tmp/out")" = 1
check "a failed smoke untags the dark revision" grep -q '^untag staging new$' "$tmp/calls"
check "a failed smoke drops the candidates" test "$(field "$tmp/bucket/staging.json" 'deployables.room-server-standard.candidate')" = ""
check "a failed smoke keeps the old build" test "$(field "$tmp/bucket/staging.json" 'deployables.room-server-standard.build')" = old
check "a failed smoke never moves traffic" test "$(grep -c '^traffic ' "$tmp/calls")" = 0

# A release whose realtime smoke alone fails: scenario A as well.
cp "$tmp/start.json" "$tmp/bucket/staging.json"
release realtime
check "a failed realtime smoke fails the release" test "$(grep -c 'rollback scenario A' "$tmp/out")" = 1
check "a failed realtime smoke untags the dark revision" grep -q '^untag staging new$' "$tmp/calls"
check "a failed realtime smoke drops the candidates" test "$(field "$tmp/bucket/staging.json" 'deployables.room-server-realtime.candidate')" = ""
check "a failed realtime smoke never moves traffic" test "$(grep -c '^traffic ' "$tmp/calls")" = 0

# A TERM in the middle of the smoke (rollback-drill.sh's deadline, through `timeout`) rolls back.
WRAP="timeout -s TERM 3" release hang
check "a TERM fails the release" test "$(grep -c 'rollback scenario A' "$tmp/out")" = 1
check "a TERM untags the dark revision" grep -q '^untag staging new$' "$tmp/calls"
check "a TERM drops the candidates" test "$(field "$tmp/bucket/staging.json" 'deployables.room-server-standard.candidate')" = ""
check "a TERM keeps the old build" test "$(field "$tmp/bucket/staging.json" 'deployables.room-server-standard.build')" = old

# A put that wrote the candidates but died before it answered still rolls back: the flag is set
# before the put, so the trap drops what may have been written.
rm -f "$tmp/put-died"
PUT_DIES=1 release 0
check "a put that dies fails the release" test "$(grep -c 'rollback scenario A' "$tmp/out")" = 1
check "a put that dies is followed by the rollback's put" test "$(grep -c '^manifest-put ' "$tmp/calls")" = 2
check "a put that dies leaves no candidate" test "$(field "$tmp/bucket/staging.json" 'deployables.room-server-standard.candidate')" = ""
check "a put that dies deploys nothing" test "$(grep -c '^standard ' "$tmp/calls")" = 0
cp "$tmp/start.json" "$tmp/bucket/staging.json"

# A candidate left in the manifest (a release killed before its rollback) is refused.
cp "$tmp/bucket/staging.json" "$tmp/kept.json"
node -e 'const f=process.argv[1],m=JSON.parse(require("fs").readFileSync(f,"utf8"));
  m.deployables["room-server-standard"].candidate={...m.deployables["room-server-standard"],build:"left"};
  require("fs").writeFileSync(f,JSON.stringify(m))' "$tmp/bucket/staging.json"
release 0
check "a left-over candidate fails the release" grep -q 'still names candidates' "$tmp/out"
check "a left-over candidate is named" grep -qx 'room-server-standard left' "$tmp/out"
check "a release refused for a left-over candidate deploys nothing" test "$(grep -c -E '^(manifest-put|standard|untag) ' "$tmp/calls")" = 0
check "a release refused for a left-over candidate leaves it for a person" test "$(field "$tmp/bucket/staging.json" 'deployables.room-server-standard.candidate.build')" = left
cp "$tmp/kept.json" "$tmp/bucket/staging.json"; cp "$tmp/kept.json" "$tmp/start.json" # `release` copied the bucket there

# A staging release of the realtime server alone: no dark standard build to hand off to its
# candidate, so no realtime smoke (it would test the current build; #200).
cp "$tmp/start.json" "$tmp/bucket/staging.json"
STANDARD="" WEB="" release 0
check "a realtime-only release succeeds" grep -q '^staging now runs' "$tmp/out"
check "a realtime-only release skips the realtime smoke" test "$(grep -c 'game=probe-realtime' "$tmp/calls")" = 0

# A production release also plays a realtime game through the dark build, with no canary (#198),
# and takes staging's simVersions as promote.sh passes them, without running the image.
sed 's/"lineage": "staging"/"lineage": "production"/' "$tmp/start.json" > "$tmp/bucket/production.json"
REALTIME_SIM_VERSIONS='{"probe-realtime":3}' release 0 production
check "a production release succeeds" grep -q '^production now runs' "$tmp/out"
check "a production release plays a realtime game through the dark build (#198)" grep -q -- '--game=probe-realtime$' "$tmp/calls"
check "a production release runs no canary" test "$(grep -c -- '--repeat-for=' "$tmp/calls")" = 0
check "a production release does not read simVersions off the image" test "$(grep -c '^sim-versions' "$tmp/calls")" = 0
check "a production release records staging's simVersions" test "$(field "$tmp/bucket/production.json" 'deployables.room-server-realtime.simVersions.probe-realtime')" = 3

# form-b-rerelease.sh: staging's current room-server images go out again as this run's build,
# with their own commits and simVersions, under Form B, at staging's commit.
cat > "$tmp/bin/form-b" <<'STUB'
#!/usr/bin/env bash
{ echo "form-b $*"; env | grep -E '^(BUILD|STANDARD_IMAGE|STANDARD_COMMIT|REALTIME_IMAGE|REALTIME_COMMIT|REALTIME_SIM_VERSIONS|WEB_ARCHIVE)=' | sort; } > "$STATE/rerelease"
STUB
chmod +x "$tmp/bin/form-b"
rerelease() { # rerelease [VAR=value…]
  env STATE=$tmp DEPLOY_SH="$tmp/bin/deploy.sh" FORM_B="$tmp/bin/form-b" GITHUB_SHA=1234567890abcdef GITHUB_RUN_NUMBER=42 \
    STANDARD_IMAGE= REALTIME_IMAGE= WEB_ARCHIVE= "$@" bash "$here/form-b-rerelease.sh" > "$tmp/out" 2>&1
}
S=$(printf 'c%.0s' $(seq 40)); R=$(printf 'd%.0s' $(seq 40))
held_staging() { # held_staging <held JSON>: staging runs s1 and r1, with these Form B holds
  cat > "$tmp/bucket/staging.json" <<JSON
{ "version": 1, "lineage": "staging", "commit": "$(printf 'b%.0s' $(seq 40))",
  "deployables": {
    "room-server-standard": { "commit": "$S", "build": "s1", "image": "$IMAGE_S" },
    "room-server-realtime": { "commit": "$R", "build": "r1", "image": "$IMAGE_R", "simVersions": { "probe-realtime": 4 } } },
  "formB": { "commit": "$R", "held": $1 } }
JSON
}
# An unjudged hold (bots that could not start on N) is what the re-release lifts.
held_staging '{ "room-server-realtime": { "build": "r1", "why": "unjudged" } }'
rerelease
check "a re-release runs Form B around release-lineage.sh at staging's commit" \
  grep -q "^form-b --commit=$(printf 'b%.0s' $(seq 40)) -- .*release-lineage.sh staging $(printf 'b%.0s' $(seq 40))\$" "$tmp/rerelease"
check "a re-release builds as this run" grep -qx 'BUILD=1234567-r42' "$tmp/rerelease"
check "a re-release takes the standard image and commit" grep -qx "STANDARD_COMMIT=$S" "$tmp/rerelease"
check "a re-release takes the realtime image" grep -qx "REALTIME_IMAGE=$IMAGE_R" "$tmp/rerelease"
check "a re-release takes the realtime entry's simVersions" grep -qx 'REALTIME_SIM_VERSIONS={"probe-realtime":4}' "$tmp/rerelease"
check "a re-release carries no web release" grep -qx 'WEB_ARCHIVE=' "$tmp/rerelease"
rm -f "$tmp/rerelease"
rerelease STANDARD_IMAGE="$IMAGE_S"
check "a re-release refuses a run that built something" grep -q 'built new deployables' "$tmp/out"
check "a refused re-release runs no Form B" test ! -e "$tmp/rerelease"
# A failed hold on a build staging runs is lifted only by a fix forward or rolling staging back:
# re-releasing the same image would test only a move from it to itself.
held_staging '{ "room-server-standard": { "build": "s1", "why": "unjudged" }, "room-server-realtime": { "build": "r1", "why": "failed" } }'
rerelease
check "a re-release refuses while staging runs a build Form B failed" grep -q 'staging runs a build Form B failed' "$tmp/out"
check "a re-release refused for a failed hold runs no Form B" test ! -e "$tmp/rerelease"
# A failed hold on a build staging replaced is inert, and nothing else held: nothing to lift.
held_staging '{ "room-server-realtime": { "build": "r0", "why": "failed" } }'
rerelease
check "a re-release refuses when staging runs no held build" grep -q 'nothing to lift' "$tmp/out"
check "a re-release with nothing to lift runs no Form B" test ! -e "$tmp/rerelease"

# rollback-drill.sh: staging's current room-server images go out again with the fault on, under
# drill.ts, at staging's commit; Form B holds do not matter to it.
cat > "$tmp/bin/drill" <<'STUB'
#!/usr/bin/env bash
{ echo "drill $*"; env | grep -E '^(BUILD|STANDARD_IMAGE|STANDARD_COMMIT|REALTIME_IMAGE|REALTIME_SIM_VERSIONS|WEB_ARCHIVE|FAULT_INJECTION)=' | sort; } > "$STATE/drill"
STUB
chmod +x "$tmp/bin/drill"
drill() {
  env STATE=$tmp DEPLOY_SH="$tmp/bin/deploy.sh" DRILL="$tmp/bin/drill" GITHUB_SHA=1234567890abcdef GITHUB_RUN_NUMBER=43 \
    bash "$here/rollback-drill.sh" > "$tmp/out" 2>&1
}
held_staging '{ "room-server-realtime": { "build": "r1", "why": "failed" } }'
drill
check "a drill runs drill.ts around release-lineage.sh at staging's commit" \
  grep -q "^drill --commit=$(printf 'b%.0s' $(seq 40)) -- .*release-lineage.sh staging $(printf 'b%.0s' $(seq 40))\$" "$tmp/drill"
check "a drill builds as this run, marked d" grep -qx 'BUILD=1234567-d43' "$tmp/drill"
check "a drill injects the fault after the smoke's room" grep -qx 'FAULT_INJECTION=probe-event:1' "$tmp/drill"
check "a drill takes both room-server images" grep -qx "STANDARD_IMAGE=$IMAGE_S" "$tmp/drill"
check "a drill takes the realtime image" grep -qx "REALTIME_IMAGE=$IMAGE_R" "$tmp/drill"
check "a drill takes the realtime entry's simVersions" grep -qx 'REALTIME_SIM_VERSIONS={"probe-realtime":4}' "$tmp/drill"
check "a drill carries no web release" grep -qx 'WEB_ARCHIVE=' "$tmp/drill"
check "a drill's release has a deadline that rolls it back" grep -q -- ' -- timeout -s TERM -k 60 15m .*release-lineage.sh ' "$tmp/drill"
rm -f "$tmp/drill"
cat > "$tmp/bucket/staging.json" <<JSON
{ "version": 1, "lineage": "staging", "commit": "$(printf 'b%.0s' $(seq 40))",
  "deployables": { "room-server-realtime": { "commit": "$R", "build": "r1", "image": "$IMAGE_R" } } }
JSON
drill
check "a drill refuses a staging without a room-standard image" grep -q 'nothing to inject the fault into' "$tmp/out"
check "a refused drill runs nothing" test ! -e "$tmp/drill"

# deploy.sh refuses the fault outside staging, before it deploys anything.
fault_out=$(FAULT_INJECTION=probe-event:1 FIREBASE_TOOLS_VERSION=0 GCP_PROD_PROJECT_ID=p GCP_NONPROD_PROJECT_ID=n \
  bash "$here/deploy.sh" standard production "$IMAGE_S" b1 2>&1)
check "deploy.sh refuses FAULT_INJECTION on production" grep -q 'rollback drill only' <<< "$fault_out"

if [ "$fail" -ne 0 ]; then cat "$tmp/calls" "$tmp/out"; exit 1; fi
echo "release-lineage: all cases passed"
