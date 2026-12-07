#!/bin/sh
# Checks the repository's file policy (README.md → Setup → Line endings and file modes)
# on the files tracked in the index of the current repository:
#   1. no text file is stored with CRLF or mixed line endings (git ls-files --eol: i/crlf, i/mixed);
#   2. every file whose content Git sees as binary has the binary macro in .gitattributes
#      (-text and -diff), so it is never converted, text-diffed or line-merged;
#   3. every *.sh and every .githooks/ file is executable (mode 100755);
#   4. the Git LFS trigger has not been reached: no binary file over 5 MiB and
#      binary files in the current tree under 200 MiB in total (limits overridable
#      for tests through FILE_POLICY_MAX_BINARY_BYTES and FILE_POLICY_MAX_BINARY_TOTAL_BYTES).
# Run from anywhere inside the repository: sh scripts/check-file-policy.sh
# Exit 0 when all pass, 1 with one line per offending file otherwise.
# Tests: sh scripts/check-file-policy.test.sh

top=$(git rev-parse --show-toplevel) || exit 1
cd "$top" || exit 1
fail=0
tab=$(printf '\t')

# Paths are printed raw (no octal quoting of non-ASCII names), so suffix matches work.
lsf() { git -c core.quotePath=false ls-files "$@"; }

# report <lines> [fix hint]: print the offending lines and mark the run as failed.
report() {
  [ -n "$1" ] || return 0
  printf '%s\n' "$1"
  [ -n "$2" ] && printf '%s\n' "$2"
  fail=1
}

# ls-files --eol format: "i/<index> w/<worktree> attr/<attrs><TAB><path>".
eol_list=$(lsf --eol)

# 1. Line endings in the index.
report "$(printf '%s\n' "$eol_list" | awk -F "$tab" '
  $1 ~ /^i\/(crlf|mixed) / { split($1, f, " "); print "line endings (" f[1] "): " $2 }')"

# 2. Binary content needs text and diff unset (ls-files --eol does not show diff).
binaries=$(printf '%s\n' "$eol_list" | awk -F "$tab" '$1 ~ /^i\/-text / { print $2 }')
if [ -n "$binaries" ]; then
  report "$(printf '%s\n' "$binaries" | git -c core.quotePath=false check-attr --stdin text diff | awk '
    { v = $0; sub(/^.*: /, "", v); p = $0; sub(/: (text|diff): [^:]*$/, "", p) }
    v != "unset" && !(p in seen) { seen[p] = 1; print "binary not marked in .gitattributes: " p }')" \
    "Fix: add '*.<ext> binary' to .gitattributes"
fi

# 3. Executable scripts. ls-files -s format: "<mode> <object> <stage><TAB><path>".
stage_list=$(lsf -s)
report "$(printf '%s\n' "$stage_list" | awk -F "$tab" '
  ($2 ~ /\.sh$/ || $2 ~ /^\.githooks\//) && substr($1, 1, 6) != "100755" { print "not executable (" substr($1, 1, 6) "): " $2 }')" \
  "Fix: git add --chmod=+x <file>   (works on Windows, where core.fileMode is false)"

# 4. Git LFS trigger, on the blob sizes of binary files in the index.
if [ -n "$binaries" ]; then
  max_file=${FILE_POLICY_MAX_BINARY_BYTES:-5242880}
  max_total=${FILE_POLICY_MAX_BINARY_TOTAL_BYTES:-209715200}
  report "$( { printf '%s\n' "$binaries" | sed 's/^/B /'; printf '%s\n' "$stage_list" | awk -F "$tab" '{ split($1, f, " "); print "S " f[2] " " $2 }'; } |
    awk -v maxf="$max_file" -v maxt="$max_total" '
      $1 == "B" { bin[substr($0, 3)] = 1; next }
      { obj = $2; path = substr($0, length($1 $2) + 3); if (path in bin) print obj " " path }' |
    git cat-file --batch-check='%(objectsize) %(rest)' |
    awk -v maxf="$max_file" -v maxt="$max_total" '
      { size = $1 + 0; path = substr($0, index($0, " ") + 1); total += size
        if (size > maxf) print "binary over " maxf " bytes (" size "): " path }
      END { if (total > maxt) print "binaries total over " maxt " bytes (" total ")" }')" \
    "Git LFS trigger reached: reopen the decision in README.md → Setup → Line endings and file modes before committing."
fi

[ "$fail" -eq 0 ] && echo "file policy: OK"
exit "$fail"
