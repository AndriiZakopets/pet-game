#!/bin/sh
# Tests for links.sh in throwaway repositories. Needs lychee (see links.sh) or LYCHEE_BIN.
# Run: sh scripts/checks/links.test.sh
# Exit 0 when every case gives the expected result.

here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fail=0
total=0

# repo: a new repository with a target document, a heading to link to and a good link.
repo() {
  r=$(mktemp -d "$tmp/repo.XXXXXX")
  git init -q "$r"
  mkdir -p "$r/docs"
  printf '# Target\n\n## Spike results (task-20)\n\nText.\n' > "$r/docs/target.md"
  printf '# Readme\n\nSee [target](docs/target.md#spike-results-task-20).\n' > "$r/README.md"
  git -C "$r" add -A
  echo "$r"
}

# expect <exit code> <repo> <case name> [fixed strings the output must contain]...
expect() {
  total=$((total + 1))
  want=$1; dir=$2; name=$3; shift 3
  out=$(cd "$dir" && sh "$here/links.sh" 2>&1); code=$?
  if [ "$code" -ne "$want" ]; then
    echo "FAIL $name: want exit $want, got $code"; printf '%s\n' "$out"; fail=1; return
  fi
  for s in "$@"; do
    if ! printf '%s\n' "$out" | grep -qF -- "$s"; then
      echo "FAIL $name: output lacks: $s"; printf '%s\n' "$out"; fail=1
    fi
  done
}

r=$(repo)
expect 0 "$r" "a good relative link with an anchor passes"

r=$(repo)
printf '# Guide\n\nRead [the plan](../plan/missing.md).\n' > "$r/docs/guide.md"
git -C "$r" add -A
expect 1 "$r" "a broken relative link fails and names the file and the link" "guide.md" "plan/missing.md"

r=$(repo)
printf '# Guide\n\nRead [results](target.md#spike-results).\n' > "$r/docs/guide.md"
git -C "$r" add -A
expect 1 "$r" "a broken anchor fails and names the link" "guide.md" "target.md#spike-results" "Cannot find fragment"

r=$(repo)
printf '# Guide\n\nSee [top](#nowhere).\n' > "$r/docs/guide.md"
git -C "$r" add -A
expect 1 "$r" "a broken anchor in the same file fails" "guide.md" "#nowhere"

r=$(repo)
mkdir -p "$r/.github"
printf '# Template\n\n[Rules](../docs/rules.md)\n' > "$r/.github/template.md"
git -C "$r" add -A
expect 1 "$r" "Markdown in a hidden folder is checked" "template.md" "docs/rules.md"

r=$(repo)
printf '# Guide\n\n```md\n[example](does/not/exist.md)\n```\n\nExternal: [site](https://example.invalid/page).\n' > "$r/docs/guide.md"
git -C "$r" add -A
expect 0 "$r" "links in code blocks and external URLs are not checked"

r=$(repo)
printf '# Scratch\n\n[x](nowhere.md)\n' > "$r/scratch.md"
expect 0 "$r" "an untracked file is not checked"

r=$(repo)
total=$((total + 1))
out=$(cd "$r" && LYCHEE_BIN="$tmp/no-such-lychee" sh "$here/links.sh" 2>&1); code=$?
if [ "$code" -ne 1 ] || ! printf '%s\n' "$out" | grep -qF "winget install --id lycheeverse.lychee -e"; then
  echo "FAIL a missing lychee fails with the install command: exit $code"; printf '%s\n' "$out"; fail=1
fi

total=$((total + 1))
if ! out=$(sh "$here/links.sh" 2>&1); then
  echo "FAIL this repository's links resolve"; printf '%s\n' "$out"; fail=1
fi

[ "$fail" -eq 0 ] && echo "links: all $total cases passed"
exit "$fail"
