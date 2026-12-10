#!/usr/bin/env bash
# Tests for release-lineage.sh's order of steps, against a stub deploy.sh (it records every call
# and keeps the manifest "bucket" in a directory), stub pnpm and curl, and the real manifest.ts:
#   - the room-server candidates are in the bucket's manifest before `deploy standard` starts the
#     dark revision (a process that starts unnamed drains at once; #184);
#   - the web release carries the earlier release's archive and records it;
#   - staging's smoke also plays a realtime game through the dark build (#197);
#   - promote writes the manifest before traffic and web-live; a failed smoke drops the candidates
#     and untags the dark revision (rollback scenario A).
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
    n=$(($(ls "$STATE"/put-*.json 2> /dev/null | wc -l) + 1))
    cp "$3" "$STATE/put-$n.json"; cp "$3" "$STATE/bucket/$2.json"; echo $((7 + n)) ;;
  tag-url) echo "https://b-$3---room-standard.example" ;;
  realtime-url) echo "https://rt.example/$2/b/$3" ;;
  main-url) echo "https://room-standard.example" ;;
  web) echo "https://p--release.web.app" ;;
  standard | traffic | web-live | untag) ;;
  *) echo "stub deploy.sh: unknown $cmd" >&2; exit 2 ;;
esac
STUB
cat > "$tmp/bin/pnpm" <<'STUB'
#!/usr/bin/env bash
echo "smoke $*" >> "$STATE/calls"
[ "${SMOKE_FAILS:-}" != 1 ]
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

release() { # release <SMOKE_FAILS>
  rm -f "$tmp"/put-*.json "$tmp/calls"
  cp "$tmp/bucket/staging.json" "$tmp/start.json"
  STATE=$tmp SMOKE_FAILS=$1 DEPLOY_SH="$tmp/bin/deploy.sh" PATH="$tmp/bin:$PATH" \
    STANDARD_IMAGE="$IMAGE_S" REALTIME_IMAGE="$IMAGE_R" WEB_ARCHIVE=gs://p-releases/web/new.tar.gz \
    BUILD=new WEB_BUILD=new CANARY_SECONDS=0 \
    bash "$here/release-lineage.sh" staging "$(printf 'b%.0s' $(seq 40))" > "$tmp/out" 2>&1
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
check "the web release carries the earlier archive" grep -q "^web staging gs://p-releases/web/new.tar.gz new carried=$OLD_WEB\$" "$tmp/calls"
check "the web candidate records what it carried" test "$(field "$tmp/put-2.json" 'deployables.web.candidate.carried.0')" = "$OLD_WEB"
check "staging plays a realtime game through the dark build (#197)" grep -q -- '--url=https://b-new---room-standard.example --game=probe-realtime$' "$tmp/calls"
check "the realtime smoke runs before the promotion" test "$(line 'game=probe-realtime')" -lt "$(grep -n '^manifest-put' "$tmp/calls" | tail -1 | cut -d: -f1)"
check "the manifest is promoted before traffic moves" test "$(grep -n '^manifest-put' "$tmp/calls" | tail -1 | cut -d: -f1)" -lt "$(line '^traffic ')"
check "web goes live after the promotion" test "$(line '^traffic ')" -lt "$(line '^web-live')"
check "the promoted web build carries the earlier archive" test "$(field "$tmp/bucket/staging.json" 'deployables.web.carried.0')" = "$OLD_WEB"

# A release whose smoke fails: back to the start, nothing promoted.
cp "$tmp/start.json" "$tmp/bucket/staging.json"
release 1
check "a failed smoke fails the release" test "$(grep -c 'rollback scenario A' "$tmp/out")" = 1
check "a failed smoke untags the dark revision" grep -q '^untag staging new$' "$tmp/calls"
check "a failed smoke drops the candidates" test "$(field "$tmp/bucket/staging.json" 'deployables.room-server-standard.candidate')" = ""
check "a failed smoke keeps the old build" test "$(field "$tmp/bucket/staging.json" 'deployables.room-server-standard.build')" = old
check "a failed smoke never moves traffic" test "$(grep -c '^traffic ' "$tmp/calls")" = 0

if [ "$fail" -ne 0 ]; then cat "$tmp/calls" "$tmp/out"; exit 1; fi
echo "release-lineage: all cases passed"
