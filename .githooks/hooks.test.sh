#!/bin/sh
# Tests for the git hooks in .githooks/: the main guard (ADR-0008, the checks
# recorded in task-4) and the gitleaks secret scan (#32).
# Run: sh .githooks/hooks.test.sh
# Exit 0 when every case gives the expected result. Works in throwaway repos;
# the fake secret is built at run time and never written to this repository.
# Without gitleaks on PATH the scan cases are skipped and reported as SKIP.

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fail=0
total=0
skipped=0

# A synthetic AWS access key id: matches gitleaks' aws-access-token rule, but is
# split here so this file itself never contains the pattern.
fake_key="$(printf 'AK%s' 'IA')Q7XWZ3RLP2TVKMNB"

export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
mkdir "$tmp/nohooks"

# expect <name> <expected exit> <expected text or ""> <command...>
# Runs the command in $tmp/work; checks the exit code (0 or nonzero) and that
# the output contains the text. Output must never contain the fake key.
expect() {
  name=$1 want=$2 text=$3
  shift 3
  total=$((total + 1))
  out=$(cd "$tmp/work" && "$@" 2>&1)
  got=$?
  ok=1
  if [ "$want" = 0 ] && [ "$got" -ne 0 ]; then ok=0; fi
  if [ "$want" != 0 ] && [ "$got" -eq 0 ]; then ok=0; fi
  if [ -n "$text" ]; then
    case $out in *"$text"*) ;; *) ok=0 ;; esac
  fi
  case $out in *"$fake_key"*) ok=0; echo "LEAK: output shows the fake key" ;; esac
  if [ "$ok" -ne 1 ]; then
    echo "FAIL: $name (want exit $want, got $got, want text '$text')"
    printf '%s\n' "$out" | sed 's/^/    /'
    fail=$((fail + 1))
  fi
}

skip() {
  total=$((total + 1))
  skipped=$((skipped + 1))
  echo "SKIP: $1 (gitleaks not installed)"
}

have_gitleaks() { command -v "${GITLEAKS_BIN:-gitleaks}" >/dev/null 2>&1; }

# Without hooks, so a test can set up history the hooks would refuse.
raw() { git -c core.hooksPath="$tmp/nohooks" "$@"; }

# --- test bed: bare origin, work clone with hooks, a hookless "github" clone ---
git init -q --bare "$tmp/origin.git"
git -C "$tmp/origin.git" symbolic-ref HEAD refs/heads/main
git init -q "$tmp/seed"
(
  cd "$tmp/seed" &&
    git symbolic-ref HEAD refs/heads/main &&
    cp "$root/.gitleaks.toml" . &&
    echo seed >README.md &&
    raw add -A && raw commit -q -m "chore: seed" &&
    raw push -q "$tmp/origin.git" main
) || { echo "FAIL: test bed setup"; exit 1; }
git clone -q "$tmp/origin.git" "$tmp/work"
git clone -q "$tmp/origin.git" "$tmp/github"
git -C "$tmp/work" config core.hooksPath "$here"
git -C "$tmp/github" config core.hooksPath "$tmp/nohooks"

# --- main guard (task-4 cases 1-5) ---
(cd "$tmp/work" && echo one >a.txt && git add a.txt)
expect "1 commit on main" 1 "commits on 'main' are not allowed" git commit -q -m "test: on main"
expect "2 topic branch commit" 0 "" git switch -q -c feat/demo
expect "2 topic branch commit" 0 "" git commit -q -m "feat: demo"
expect "2 topic branch push" 0 "" git push -q -u origin HEAD
expect "3 local merge into main" 0 "" git switch -q main
expect "3 local merge into main" 1 "local merges into 'main' are not allowed" git merge -q --no-ff feat/demo -m "Merge feat/demo"
(cd "$tmp/work" && git merge --abort 2>/dev/null; git reset -q --hard origin/main)
(cd "$tmp/work" && raw commit -q --allow-empty -m "chore: ahead of origin")
expect "4 push main" 1 "pushing to 'main'" git push origin main
expect "4a push by refspec" 1 "pushing to 'main'" git push origin HEAD:refs/heads/main
expect "4a push topic to main" 1 "pushing to 'main'" git push origin feat/demo:main
expect "4b push --all" 1 "pushing to 'main'" git push --all origin
expect "4c force-push main" 1 "pushing to 'main'" git push --force origin main
expect "4c push +main" 1 "pushing to 'main'" git push origin +main
expect "4d delete main" 1 "pushing to 'main'" git push origin --delete main
expect "4d delete main by refspec" 1 "pushing to 'main'" git push origin :main
(
  cd "$tmp/github" && git fetch -q origin && git merge -q --no-ff origin/feat/demo -m "Merge pull request" &&
    git push -q origin main
) || echo "FAIL: github clone could not merge"
(cd "$tmp/work" && git reset -q --hard origin/main)
expect "5 fast-forward pull on main" 0 "Fast-forward" git pull --ff-only origin main

# --- secret scan ---
if have_gitleaks; then
  (cd "$tmp/work" && git switch -q -c feat/scan && echo "aws_key = \"$fake_key\"" >creds.txt && git add creds.txt)
  expect "6 staged fake key blocks the commit" 1 "gitleaks found a possible secret in the staged changes" git commit -q -m "feat: creds"
  expect "6 help says how to remove it" 1 "git restore --staged" git commit -q -m "feat: creds"
  expect "6 the file stays staged, uncommitted" 0 "creds.txt" git diff --cached --name-only
  (cd "$tmp/work" && git rm -q --cached creds.txt && rm creds.txt && echo "plain text" >notes.txt && git add notes.txt)
  expect "7 clean staged change commits" 0 "" git commit -q -m "docs: notes"
  (cd "$tmp/work" && echo "aws_key = \"$fake_key\" # gitleaks:allow" >allowed.txt && git add allowed.txt)
  expect "8 gitleaks:allow comment passes" 0 "" git commit -q -m "test: allowed line"
  (cd "$tmp/work" && git switch -q --detach && echo "k = \"$fake_key\"" >detached.txt && git add detached.txt)
  expect "9 detached HEAD is scanned too" 1 "gitleaks found a possible secret" git commit -q -m "feat: detached"
  (cd "$tmp/work" && git rm -q --cached detached.txt && rm detached.txt && git switch -q feat/scan)

  expect "10 clean new branch pushes" 0 "" git push -q -u origin feat/scan
  (cd "$tmp/work" && echo "k = \"$fake_key\"" >leak.txt && raw add leak.txt && raw commit -q -m "feat: leak" &&
    echo more >more.txt && raw add more.txt && raw commit -q -m "docs: more")
  expect "11 push of a commit with the key is blocked" 1 "gitleaks found a possible secret in the commits being pushed" git push origin feat/scan
  expect "11 same commits on a new branch are blocked" 1 "in the commits being pushed" git push origin HEAD:refs/heads/feat/other
  expect "11 nothing reached origin" 1 "" git -C "$tmp/origin.git" rev-parse -q --verify refs/heads/feat/other
  (cd "$tmp/work" && git reset -q --hard origin/feat/scan)
  expect "12 push of known commits under a new name" 0 "" git push -q origin HEAD:refs/heads/feat/copy
  expect "13 deleting a topic branch" 0 "" git push -q origin --delete feat/copy
  (cd "$tmp/work" && echo "k = \"$fake_key\"" >url.txt && raw add url.txt && raw commit -q -m "feat: url leak")
  expect "17 push to a path instead of a remote name is scanned" 1 "in the commits being pushed" git push "$tmp/origin.git" HEAD:refs/heads/feat/by-path
  (cd "$tmp/work" && git reset -q --hard origin/feat/scan)
  expect "17 clean push to a path passes" 0 "" git push -q "$tmp/origin.git" HEAD:refs/heads/feat/by-path
else
  for c in 6 7 8 9 10 11 12 13 17; do skip "scan case $c"; done
fi

# --- scanner not installed ---
(cd "$tmp/work" && git switch -q -c feat/missing 2>/dev/null; echo x >missing.txt && git add missing.txt)
expect "14 missing gitleaks blocks the commit" 1 "gitleaks is not installed" env GITLEAKS_BIN="$tmp/no-such-gitleaks" git commit -q -m "test: missing"
expect "14 and prints the Windows install command" 1 "winget install --id Gitleaks.Gitleaks" env GITLEAKS_BIN="$tmp/no-such-gitleaks" git commit -q -m "test: missing"
expect "15 SECRET_SCAN_ALLOW_MISSING=1 warns and commits" 0 "nothing was scanned" env GITLEAKS_BIN="$tmp/no-such-gitleaks" SECRET_SCAN_ALLOW_MISSING=1 git commit -q -m "test: missing"
expect "16 missing gitleaks blocks the push" 1 "gitleaks is not installed" env GITLEAKS_BIN="$tmp/no-such-gitleaks" git push -q origin feat/missing
expect "16 the main guard still wins" 1 "pushing to 'main'" env GITLEAKS_BIN="$tmp/no-such-gitleaks" git push origin feat/missing:main

echo "$total cases: $((total - fail - skipped)) passed, $fail failed, $skipped skipped"
[ "$fail" -eq 0 ] && echo "OK" || echo "FAILED"
[ "$fail" -eq 0 ]
