#!/bin/sh
# Checks the repository's file policy (README.md → Setup → Line endings and file modes)
# on the files tracked in the index of the current repository:
#   1. no text file is stored with CRLF or mixed line endings (git ls-files --eol: i/crlf, i/mixed);
#   2. every file whose content Git sees as binary is marked binary in .gitattributes,
#      so it is never converted, text-diffed or line-merged;
#   3. every *.sh and every .githooks/ file is executable (mode 100755);
#   4. the Git LFS trigger has not been reached: no binary file over 1 MiB and
#      binary files under 50 MiB in total (limits overridable for tests through
#      FILE_POLICY_MAX_BINARY_BYTES and FILE_POLICY_MAX_BINARY_TOTAL_BYTES).
# Run from anywhere inside the repository: sh scripts/check-file-policy.sh
# Exit 0 when all pass, 1 with one line per offending file otherwise.
# Tests: sh scripts/check-file-policy.test.sh

top=$(git rev-parse --show-toplevel) || exit 1
cd "$top" || exit 1
fail=0

# 1 and 2. Format: "i/<index> w/<worktree> attr/<attrs>\t<path>".
bad=$(git ls-files --eol | awk -F '\t' '
  {
    split($1, f, " ")
    idx = f[1]; attr = substr($1, index($1, "attr/"))
    sub(/ +$/, "", attr)
    if (idx == "i/crlf" || idx == "i/mixed") print "line endings (" idx "): " $2
    else if (idx == "i/-text" && attr !~ /(^attr\/| )-text( |$)/) print "binary not marked in .gitattributes: " $2
  }')
if [ -n "$bad" ]; then
  printf '%s\n' "$bad"
  fail=1
fi

# 3. Format: "<mode> <object> <stage>\t<path>".
bad=$(git ls-files -s | awk -F '\t' '
  ($2 ~ /\.sh$/ || $2 ~ /^\.githooks\//) && substr($1, 1, 6) != "100755" { print "not executable (" substr($1, 1, 6) "): " $2 }')
if [ -n "$bad" ]; then
  printf '%s\n' "$bad"
  echo "Fix: git add --chmod=+x <file>   (works on Windows, where core.fileMode is false)"
  fail=1
fi

# 4. Git LFS trigger: no binary file over 1 MiB, binaries under 50 MiB in total.
max_file=${FILE_POLICY_MAX_BINARY_BYTES:-1048576}
max_total=${FILE_POLICY_MAX_BINARY_TOTAL_BYTES:-52428800}
eol=$(mktemp) || exit 1
git ls-files --eol >"$eol"
bad=$(git ls-files -s | awk -F '\t' '{ split($1, f, " "); print f[2] " " $2 }' |
  git cat-file --batch-check='%(objectsize) %(rest)' |
  awk -v maxf="$max_file" -v maxt="$max_total" -v eolf="$eol" '
    BEGIN { while ((getline l < eolf) > 0) { split(l, p, "\t"); if (l ~ /^i\/-text/) bin[p[2]] = 1 } }
    {
      size = $1 + 0; path = substr($0, index($0, " ") + 1)
      if (!(path in bin)) next
      total += size
      if (size > maxf) print "binary over " maxf " bytes (" size "): " path
    }
    END { if (total > maxt) print "binaries total over " maxt " bytes (" total ")" }')
rm -f "$eol"
if [ -n "$bad" ]; then
  printf '%s\n' "$bad"
  echo "Git LFS trigger reached: reopen the decision in README.md → Setup → Line endings and file modes before committing."
  fail=1
fi

[ "$fail" -eq 0 ] && echo "file policy: OK"
exit "$fail"
