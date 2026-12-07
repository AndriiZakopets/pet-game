#!/bin/sh
# Checks that docs/adr/README.md (the ADR index) matches the ADR files (docs/standards/engineering.md →
# Documentation stays current, rule 7):
#   1. every docs/adr/NNNN-*.md has exactly one index row, and every row links to an existing file;
#   2. the row's status matches the file's "- **Status:**" line: the same base status (Accepted, Proposed,
#      Rejected, Superseded by NNNN; the text before the first "(", "." or ";") and the same set of
#      amending ADRs ("Amended by ADR-NNNN" in the file, "amended by NNNN, MMMM" in the row).
# Usage: sh scripts/checks/adr-index.sh [adr-dir]   (default: docs/adr in the current repository)
# Exit 0 when the index matches, 1 with one line per mismatch otherwise.
# Tests: sh scripts/checks/adr-index.test.sh

if [ -n "$1" ]; then
  dir=$1
else
  top=$(git rev-parse --show-toplevel) || exit 1
  dir=$top/docs/adr
fi
index=$dir/README.md
[ -f "$index" ] || { echo "adr-index: $index not found"; exit 1; }

# One "F<TAB>file<TAB>status line" record per ADR file, then the index itself.
records=$(
  for f in "$dir"/[0-9][0-9][0-9][0-9]-*.md; do
    [ -f "$f" ] || continue
    line=$(grep -m 1 '^- \*\*Status:\*\*' "$f" | sed 's/^- \*\*Status:\*\* *//')
    printf 'F\t%s\t%s\n' "${f##*/}" "$line"
  done
)

printf '%s\n' "$records" | awk -F '\t' -v index_file="$index" '
  # Markdown links reduced to their text.
  function unlink(s,   t) {
    while (match(s, /\[[^]]*\]\([^)]*\)/)) {
      t = substr(s, RSTART + 1); sub(/\].*/, "", t)
      s = substr(s, 1, RSTART - 1) t substr(s, RSTART + RLENGTH)
    }
    return s
  }
  # Base status: links reduced to their text, "ADR-" dropped, cut before "(", "." or ";".
  function base(s) {
    s = unlink(s)
    gsub(/ADR-/, "", s)
    sub(/[(.;].*/, "", s)
    gsub(/^ +| +$/, "", s)
    return s
  }
  # Sorted, comma-joined ADR numbers that follow "amended by" (any case) in s.
  function amended(s,   n, i, j, k, nums, out, rest, m, tmp, num) {
    s = tolower(unlink(s)); n = 0
    while ((i = index(s, "amended by")) > 0) {
      rest = substr(s, i + 10)
      # The list runs until the clause ends at ":" or "." (links are already reduced to text).
      m = match(rest, /[:.]/); if (m) rest = substr(rest, 1, m - 1)
      # Whole 4-digit numbers only; a year followed by - (2026-12-08) is skipped.
      while (match(rest, /[0-9]+-?/)) {
        num = substr(rest, RSTART, RLENGTH); rest = substr(rest, RSTART + RLENGTH)
        if (num ~ /^[0-9][0-9][0-9][0-9]$/) nums[++n] = num
      }
      s = substr(s, i + 10)
    }
    for (j = 2; j <= n; j++) for (k = j; k > 1 && nums[k - 1] > nums[k]; k--) { tmp = nums[k]; nums[k] = nums[k - 1]; nums[k - 1] = tmp }
    out = ""
    for (j = 1; j <= n; j++) if (j == 1 || nums[j] != nums[j - 1]) out = out (out == "" ? "" : ",") nums[j]
    return out
  }
  $1 == "F" && $2 != "" { file[$2] = $3; order[++nf] = $2; next }
  END {
    fail = 0
    while ((getline row < index_file) > 0) {
      if (row !~ /^\| *\[[0-9][0-9][0-9][0-9]\]\(/) continue
      link = row; sub(/^\| *\[[0-9]+\]\(/, "", link); sub(/\).*/, "", link)
      n = split(row, cell, "|"); status = cell[n - 1]; gsub(/^ +| +$/, "", status)
      if (link in seen) { print "docs/adr/README.md: " link " has more than one row"; fail = 1; continue }
      seen[link] = 1
      if (!(link in file)) { print "docs/adr/README.md: row links to " link ", which does not exist"; fail = 1; continue }
      fb = base(file[link]); ib = base(status); fa = amended(file[link]); ia = amended(status)
      if (fb == "") { print "docs/adr/" link ": no \"- **Status:**\" line"; fail = 1; continue }
      if (fb != ib || fa != ia) {
        print "docs/adr/" link ": status is \"" fb (fa == "" ? "" : "; amended by " fa) "\" but its row in docs/adr/README.md says \"" status "\""
        fail = 1
      }
    }
    for (j = 1; j <= nf; j++) if (!(order[j] in seen)) { print "docs/adr/" order[j] ": no row in docs/adr/README.md"; fail = 1 }
    if (fail) print "Fix: make the row in docs/adr/README.md and the ADR'"'"'s Status line agree (docs/adr/README.md explains the statuses)."
    exit fail
  }'
