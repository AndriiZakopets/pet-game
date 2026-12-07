#!/bin/sh
# Checks that relative links and their anchors (#fragment) in every tracked Markdown file resolve
# (docs/standards/engineering.md → Documentation stays current, rule 7). External URLs are not
# checked (--offline): that saves CI minutes and avoids flaky failures. Code blocks are skipped.
# Needs lychee (https://github.com/lycheeverse/lychee) 0.24 or later on PATH, or LYCHEE_BIN set:
#   Windows: winget install --id lycheeverse.lychee -e   macOS: brew install lychee
# CI installs a pinned, checksum-verified binary (.github/workflows/docs.yml).
# Run from anywhere inside the repository: sh scripts/checks/links.sh
# Exit 0 when every link resolves, 1 with one line per broken link (file and link) otherwise.
# Tests: sh scripts/checks/links.test.sh

lychee=${LYCHEE_BIN:-lychee}
if ! command -v "$lychee" > /dev/null 2>&1; then
  echo "links: lychee is not installed. Install it (0.24 or later), then rerun:"
  echo "  Windows: winget install --id lycheeverse.lychee -e   macOS: brew install lychee"
  echo "  Linux:   see .github/workflows/docs.yml for the release tarball and its SHA-256"
  exit 1
fi

top=$(git rev-parse --show-toplevel) || exit 1
cd "$top" || exit 1

# Tracked Markdown only: hidden folders (.claude/, .github/) are included, untracked scratch files are not.
git -c core.quotePath=false ls-files -- '*.md' |
  "$lychee" --offline --include-fragments --no-progress --mode plain --format compact --files-from -
code=$?
[ "$code" -ne 0 ] && echo "Fix: correct the path or the #anchor (GitHub heading slug: lower case, spaces as '-', punctuation dropped)."
[ "$code" -eq 0 ] || exit 1
