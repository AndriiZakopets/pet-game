#!/bin/sh
# Tests for the git hooks in .githooks/: the main guard (ADR-0008, the checks
# recorded in task-4), the author email check (#239), the gitleaks secret scan (#32),
# and the commit message, format and lint checks (#101; they need node_modules:
# pnpm run setup).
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

# A noreply address, as the pre-commit hook requires of the author (#239).
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=1+test@users.noreply.github.com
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

# The commit-msg and pre-commit hooks run oxfmt, oxlint and commitlint from node_modules.
if [ ! -x "$root/node_modules/.bin/commitlint" ]; then
  echo "FAIL: node_modules is missing; run pnpm run setup --no-browsers first"
  exit 1
fi

# Without hooks, so a test can set up history the hooks would refuse.
raw() { git -c core.hooksPath="$tmp/nohooks" "$@"; }

# --- test bed: bare origin, work clone with hooks, a hookless "github" clone ---
git init -q --bare "$tmp/origin.git"
git -C "$tmp/origin.git" symbolic-ref HEAD refs/heads/main
git init -q "$tmp/seed"
(
  cd "$tmp/seed" &&
    git symbolic-ref HEAD refs/heads/main &&
    cp "$root/.gitleaks.toml" "$root/.oxfmtrc.json" "$root/.oxlintrc.json" . &&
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

# --- commit message (commit-msg, #101) ---
(cd "$tmp/work" && git switch -q -c feat/checks && echo two >b.txt && git add b.txt)
expect "18 non-conventional message is rejected" 1 "not a Conventional Commit" git commit -q -m "add b"
expect "18 unknown type is rejected" 1 "type must be one of" git commit -q -m "feature: add b"
expect "18 the file stays staged, uncommitted" 0 "b.txt" git diff --cached --name-only
expect "19 conventional message commits" 0 "" git commit -q -m "feat: add b"
expect "19 git's own revert message commits" 0 "" git revert --no-edit HEAD

# --- format and lint of the staged files (pre-commit, #101) ---
(cd "$tmp/work" && printf 'export const  a =1\n' >bad.ts && git add bad.ts)
expect "20 unformatted staged file is blocked" 1 "staged files are not formatted" git commit -q -m "feat: bad"
expect "20 the help names pnpm format" 1 "pnpm format" git commit -q -m "feat: bad"
(cd "$tmp/work" && printf 'export const a = 1;\n' >bad.ts && git add bad.ts)
expect "21 formatted file commits" 0 "" git commit -q -m "feat: good"
(cd "$tmp/work" && printf 'debugger;\n' >lint.ts && git add lint.ts)
expect "22 lint error is blocked" 1 "oxlint found errors" git commit -q -m "feat: lint"
(cd "$tmp/work" && git rm -q --cached lint.ts && rm lint.ts && git rm -q bad.ts)
expect "23 deleting a file is not checked" 0 "" git commit -q -m "chore: drop bad.ts"
(cd "$tmp/work" && printf 'export const  c =1\n' >ignored.md && git add ignored.md)
expect "23 files oxfmt does not handle pass" 0 "" git commit -q -m "docs: notes"

# --- tools not installed (no node_modules next to the hooks) ---
mkdir "$tmp/bare" && cp -R "$here" "$tmp/bare/hooks"
(cd "$tmp/work" && echo three >c.txt && git add c.txt)
expect "24 missing oxfmt blocks the commit" 1 "oxfmt is not installed" git -c core.hooksPath="$tmp/bare/hooks" commit -q -m "feat: c"
(cd "$tmp/work" && git rm -q --cached c.txt)
expect "24 missing commitlint blocks the commit" 1 "commitlint is not installed" git -c core.hooksPath="$tmp/bare/hooks" commit -q --allow-empty -m "feat: c"
(cd "$tmp/work" && git reset -q --hard && git switch -q main)

# --- issue link trailer (commit-msg, #168) ---
msg() { git -C "$tmp/work" log -1 --format=%B; }
no_trailer() { ! git -C "$tmp/work" log -1 --format=%B | grep -q "Refs:"; }
(cd "$tmp/work" && git switch -q feat/checks)
expect "25 commit on feat/checks (no issue) commits" 0 "" git commit -q --allow-empty -m "chore: no issue"
expect "25 and gets no trailer" 0 "" no_trailer
(cd "$tmp/work" && git switch -q -c chore/42-link)
# A commit on main never reaches commit-msg: pre-commit blocks it first (case 1).
expect "26 commit on chore/42-link commits" 0 "" git commit -q --allow-empty -m "chore: link"
expect "26 and gets Refs: #42" 0 "Refs: #42" msg
expect "27 a message naming #42 commits" 0 "" git commit -q --allow-empty -m "chore: see #42"
expect "27 and gets no trailer" 0 "" no_trailer
expect "28 #420 is not #42" 0 "" git commit -q --allow-empty -m "chore: see #420"
expect "28 so the trailer is added" 0 "Refs: #42" msg
expect "29 amending keeps one trailer" 0 "" git commit -q --amend --no-edit --allow-empty
expect "29 one Refs line" 0 "1" sh -c 'git log -1 --format=%B | grep -c "Refs: #42"'
(cd "$tmp/work" && git switch -q -c try/42-x)
expect "30 commit on try/42-x commits" 0 "" git commit -q --allow-empty -m "chore: try"
expect "30 and gets no trailer" 0 "" no_trailer
(cd "$tmp/work" && git switch -q -c dependabot/npm_and_yarn/42-x)
expect "31 commit on dependabot/npm_and_yarn/42-x commits" 0 "" git commit -q --allow-empty -m "chore(deps): bump x"
expect "31 and gets no trailer" 0 "" no_trailer
(cd "$tmp/work" && git switch -q chore/42-link && printf 'see #42 here\n' >v.txt && git add v.txt)
expect "32 commit --verbose with #42 only in the diff commits" 0 "" env GIT_EDITOR=true git commit -q -v -e -m "chore: verbose"
expect "32 and still gets Refs: #42" 0 "Refs: #42" msg
(cd "$tmp/work" && git switch -q main)

# --- author email (pre-commit, #239): only a GitHub noreply address ---
(cd "$tmp/work" && git switch -q feat/checks && echo author >author.txt && git add author.txt)
expect "33 a work address is blocked" 1 "not a GitHub noreply address" env GIT_AUTHOR_EMAIL=me@work.example git commit -q -m "feat: author"
expect "33 the help names the address it saw" 1 "me@work.example" env GIT_AUTHOR_EMAIL=me@work.example git commit -q -m "feat: author"
expect "33 the help names the fix" 1 "git config user.email <id>+<login>@users.noreply.github.com" env GIT_AUTHOR_EMAIL=me@work.example git commit -q -m "feat: author"
expect "33 the file stays staged, uncommitted" 0 "author.txt" git diff --cached --name-only
expect "34 a lookalike domain is blocked" 1 "not a GitHub noreply address" env GIT_AUTHOR_EMAIL=me@users.noreply.github.com.example git commit -q -m "feat: author"
expect "34 so is the right domain in the name only" 1 "not a GitHub noreply address" env GIT_AUTHOR_NAME=a@users.noreply.github.com GIT_AUTHOR_EMAIL=me@work.example git commit -q -m "feat: author"
expect "35 the id+login noreply address commits" 0 "" env GIT_AUTHOR_EMAIL=37348551+someone@users.noreply.github.com git commit -q -m "feat: author"
(cd "$tmp/work" && echo author2 >author2.txt && git add author2.txt)
expect "35 the older login-only noreply address commits" 0 "" env GIT_AUTHOR_EMAIL=someone@users.noreply.github.com git commit -q -m "feat: author two"
(cd "$tmp/work" && echo author3 >author3.txt && git add author3.txt)
expect "35 the address from git config commits" 0 "" env -u GIT_AUTHOR_EMAIL git -c user.email=7+x@users.noreply.github.com commit -q -m "feat: author three"
(cd "$tmp/work" && git switch -q main)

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
