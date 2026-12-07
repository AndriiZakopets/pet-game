#!/bin/sh
# Tests for check-file-policy.sh and for the rules in .gitattributes.
# Run: sh scripts/check-file-policy.test.sh
# Exit 0 when every case gives the expected result. The checker cases run in
# throwaway repositories that use this repository's .gitattributes, so the
# result does not depend on the state of the checkout running the tests.

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fail=0
total=0

# --- .gitattributes: one sample path per rule (paths need not exist) ---
# attr <path> <attribute> <expected value>
attr() {
  total=$((total + 1))
  got=$(git -C "$root" check-attr "$2" -- "$1" | sed 's/^.*: //')
  if [ "$got" != "$3" ]; then
    echo "FAIL attr $1 $2: want $3, got $got"
    fail=1
  fi
}
for ext in png jpg jpeg gif webp avif ico ttf otf woff woff2 ogg opus mp3 m4a wav flac mp4 webm glb pdf zip gz tgz; do
  attr "assets/sample.$ext" binary set
  attr "assets/sample.$ext" text unset
  attr "assets/sample.$ext" diff unset
done
attr tools/run.cmd eol crlf
attr tools/run.bat eol crlf
attr tools/run.sh eol lf
attr tools/run.sh text set
attr .githooks/pre-commit eol lf
attr .githooks/pre-commit text set
attr assets/icon.svg text set
attr assets/icon.svg eol lf
attr src/main.ts text auto
attr src/main.ts eol lf

# --- check-file-policy.sh ---
# new_repo <name>: an empty repository with this repository's .gitattributes
new_repo() {
  r="$tmp/$1"
  git init -q "$r"
  git -C "$r" config core.autocrlf false
  cp "$root/.gitattributes" "$r/.gitattributes"
  git -C "$r" add .gitattributes
  printf '%s' "$r"
}
# stage_raw <repo> <mode> <path> <printf format>: stage bytes exactly, bypassing .gitattributes
stage_raw() {
  mkdir -p "$(dirname "$1/$3")"
  printf "$4" >"$1/$3"
  sha=$(git -C "$1" hash-object -w --no-filters -- "$3")
  git -C "$1" update-index --add --cacheinfo "$2,$sha,$3"
}
# expect <exit code> <repo> <text the output must contain> <case name> [VAR=value]
expect() {
  total=$((total + 1))
  out=$(cd "$2" && env ${5:+"$5"} sh "$here/check-file-policy.sh" 2>&1)
  got=$?
  if [ "$got" -ne "$1" ]; then
    echo "FAIL $4: want exit $1, got $got"; printf '%s\n' "$out"
    fail=1
  elif ! printf '%s' "$out" | grep -qF -- "$3"; then
    echo "FAIL $4: output lacks '$3'"; printf '%s\n' "$out"
    fail=1
  fi
}

r=$(new_repo good)
stage_raw "$r" 100644 README.md 'hello\n'
stage_raw "$r" 100755 run.sh '#!/bin/sh\necho hi\n'
stage_raw "$r" 100755 .githooks/pre-commit '#!/bin/sh\nexit 0\n'
stage_raw "$r" 100644 img/a.png '\211PNG\r\n\032\n\000\000'
stage_raw "$r" 100644 win/run.cmd '@echo off\n'
expect 0 "$r" "file policy: OK" "clean repository passes"

r=$(new_repo crlf)
stage_raw "$r" 100644 notes.md 'a\r\nb\r\n'
expect 1 "$r" "line endings (i/crlf): notes.md" "CRLF text file fails"

r=$(new_repo mixed)
stage_raw "$r" 100644 notes.md 'a\r\nb\n'
expect 1 "$r" "line endings (i/mixed): notes.md" "mixed line endings fail"

r=$(new_repo nonexec-sh)
stage_raw "$r" 100644 deploy/up.sh '#!/bin/sh\n'
expect 1 "$r" "not executable (100644): deploy/up.sh" "non-executable .sh fails"

r=$(new_repo nonexec-hook)
stage_raw "$r" 100644 .githooks/pre-push '#!/bin/sh\n'
expect 1 "$r" "not executable (100644): .githooks/pre-push" "non-executable git hook fails"

r=$(new_repo unknown-binary)
stage_raw "$r" 100644 assets/level.bin '\000\001\002\003'
expect 1 "$r" "binary not marked in .gitattributes: assets/level.bin" "binary of an unlisted type fails"
printf '*.bin -text\n' >>"$r/.gitattributes"
expect 1 "$r" "binary not marked in .gitattributes: assets/level.bin" "a binary marked only -text fails (it is still text-diffed)"
printf '*.bin binary\n' >>"$r/.gitattributes"
expect 0 "$r" "file policy: OK" "the same binary passes once its type is listed"

r=$(new_repo big-binary)
stage_raw "$r" 100644 assets/big.png '\000\001\002\003\004\005\006\007\010\011'
stage_raw "$r" 100644 data/big.json '{"a": "0123456789"}\n'
expect 1 "$r" "binary over 9 bytes (10): assets/big.png" "binary over the per-file limit fails" FILE_POLICY_MAX_BINARY_BYTES=9
expect 0 "$r" "file policy: OK" "binary at the per-file limit passes; large text files are not limited" FILE_POLICY_MAX_BINARY_BYTES=10
stage_raw "$r" 100644 "assets/with space.webp" '\000\001\002\003\004\005'
expect 1 "$r" "binaries total over 15 bytes (16)" "binaries over the total limit fail" FILE_POLICY_MAX_BINARY_TOTAL_BYTES=15
expect 1 "$r" "binary over 5 bytes (6): assets/with space.webp" "paths with spaces are reported whole" FILE_POLICY_MAX_BINARY_BYTES=5

# Default limits (no override): 5 MiB per binary file.
r=$(new_repo default-limit)
head -c 5242880 /dev/zero >"$r/at-limit.bin"
head -c 5242881 /dev/zero >"$r/over-limit.bin"
printf '*.bin binary\n' >>"$r/.gitattributes"
git -C "$r" add .gitattributes at-limit.bin
expect 0 "$r" "file policy: OK" "a 5 MiB binary passes the default limit"
git -C "$r" add over-limit.bin
expect 1 "$r" "binary over 5242880 bytes (5242881): over-limit.bin" "a binary over 5 MiB fails the default limit"

r=$(new_repo subdir)
stage_raw "$r" 100644 deploy/up.sh '#!/bin/sh\n'
expect 1 "$r/deploy" "not executable (100644): deploy/up.sh" "run from a subdirectory checks the whole repository"

r=$(new_repo non-ascii)
stage_raw "$r" 100644 "deploy/розгортання.sh" '#!/bin/sh\n'
expect 1 "$r" "not executable (100644): deploy/розгортання.sh" "a non-ASCII script name is checked and reported raw"

[ "$fail" -eq 0 ] && echo "check-file-policy: all $total cases passed"
exit "$fail"
