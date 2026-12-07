#!/bin/sh
# Tests for adr-index.sh on throwaway ADR folders.
# Run: sh scripts/checks/adr-index.test.sh
# Exit 0 when every case gives the expected result.

here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fail=0
total=0

# adr <dir> <file> <status line>: write an ADR file with that status line.
adr() {
  mkdir -p "$1"
  printf '# ADR\n\n- **Status:** %s\n- **Date:** 2026-12-07\n' "$3" > "$1/$2"
}

# index <dir> <row>...: write docs/adr/README.md with these table rows.
index() {
  d=$1; shift
  { printf '# ADRs\n\n| ADR | Title | Status |\n|---|---|---|\n'; printf '%s\n' "$@"; } > "$d/README.md"
}

# fixture: a new folder with four ADRs and a matching index.
fixture() {
  d=$(mktemp -d "$tmp/case.XXXXXX")
  adr "$d" 0001-first.md "Accepted"
  adr "$d" 0002-second.md "Accepted (2026-12-06). Amended by [ADR-0003](0003-third.md) (Accepted 2026-12-07): a change. Amended by ADR-0004: another."
  adr "$d" 0003-third.md "Accepted (2026-12-07)"
  adr "$d" 0004-fourth.md "Proposed"
  index "$d" \
    "| [0001](0001-first.md) | First | Accepted |" \
    "| [0002](0002-second.md) | Second | Accepted; amended by 0004, 0003 |" \
    "| [0003](0003-third.md) | Third | Accepted |" \
    "| [0004](0004-fourth.md) | Fourth | Proposed |"
  echo "$d"
}

# expect <exit code> <dir> <expected output line or ""> <case name>
expect() {
  total=$((total + 1))
  out=$(sh "$here/adr-index.sh" "$2" 2>&1); code=$?
  if [ "$code" -ne "$1" ]; then
    echo "FAIL $4: want exit $1, got $code"; printf '%s\n' "$out"; fail=1; return
  fi
  if [ -n "$3" ] && ! printf '%s\n' "$out" | grep -qxF "$3"; then
    echo "FAIL $4: output lacks: $3"; printf '%s\n' "$out"; fail=1
  fi
}

d=$(fixture)
expect 0 "$d" "" "a matching index passes (amending ADRs in any order, dates ignored)"

d=$(fixture)
adr "$d" 0004-fourth.md "Accepted (2026-12-08)"
expect 1 "$d" 'docs/adr/0004-fourth.md: status is "Accepted" but its row in docs/adr/README.md says "Proposed"' \
  "an ADR accepted but still Proposed in the index fails and names the file"

d=$(fixture)
adr "$d" 0001-first.md "Accepted (2026-12-05). Amended by ADR-0004: a change."
expect 1 "$d" 'docs/adr/0001-first.md: status is "Accepted; amended by 0004" but its row in docs/adr/README.md says "Accepted"' \
  "a new Amended by missing from the index fails"

d=$(fixture)
adr "$d" 0005-fifth.md "Proposed"
expect 1 "$d" "docs/adr/0005-fifth.md: no row in docs/adr/README.md" "an ADR without a row fails"

d=$(fixture)
rm "$d/0003-third.md"
expect 1 "$d" "docs/adr/README.md: row links to 0003-third.md, which does not exist" "a row for a missing file fails"

d=$(fixture)
printf '| [0001](0001-first.md) | First again | Accepted |\n' >> "$d/README.md"
expect 1 "$d" "docs/adr/README.md: 0001-first.md has more than one row" "a duplicate row fails"

d=$(fixture)
adr "$d" 0001-first.md "Superseded by [ADR-0004](0004-fourth.md) (2026-12-09)"
sed 's/^| \[0001\](0001-first.md) | First | Accepted |$/| [0001](0001-first.md) | First | Superseded by 0004 |/' "$d/README.md" > "$d/x" && mv "$d/x" "$d/README.md"
expect 0 "$d" "" "a superseded ADR with a matching row passes"

d=$(fixture)
adr "$d" 0001-first.md "Accepted (2026-12-05). Amended by [ADR-0003](0003-third.md) and [ADR-0004](0004-fourth.md) (Accepted 2026-12-07): two at once."
sed 's/^| \[0001\](0001-first.md) | First | Accepted |$/| [0001](0001-first.md) | First | Accepted; amended by 0003 |/' "$d/README.md" > "$d/x" && mv "$d/x" "$d/README.md"
expect 1 "$d" 'docs/adr/0001-first.md: status is "Accepted; amended by 0003,0004" but its row in docs/adr/README.md says "Accepted; amended by 0003"' \
  "two linked ADRs in one Amended by clause are both read"

d=$(fixture)
adr "$d" 0001-first.md "Accepted (2026-12-05). Amended by ADR-0004 on 2026-12-08: a dated change."
sed 's/^| \[0001\](0001-first.md) | First | Accepted |$/| [0001](0001-first.md) | First | Accepted; amended by 0004 |/' "$d/README.md" > "$d/x" && mv "$d/x" "$d/README.md"
expect 0 "$d" "" "a date after Amended by is not read as an ADR number"

d=$(fixture)
adr "$d" 0001-first.md "Accepted (2026-12-05). Amended by ADR-0003 (Accepted 2026-12-07) and ADR-0004: two, one with a date."
sed 's/^| \[0001\](0001-first.md) | First | Accepted |$/| [0001](0001-first.md) | First | Accepted; amended by 0003, 0004 |/' "$d/README.md" > "$d/x" && mv "$d/x" "$d/README.md"
expect 0 "$d" "" "an Amended by clause with a dated parenthesis reads every ADR after it"

d=$(fixture)
printf '# ADR\n\nNo status here.\n' > "$d/0001-first.md"
expect 1 "$d" 'docs/adr/0001-first.md: no "- **Status:**" line' "an ADR without a status line fails"

[ "$fail" -eq 0 ] && echo "adr-index: all $total cases passed"
exit "$fail"
