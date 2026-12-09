#!/bin/sh
# Checks every OpenTofu root and module without credentials or cloud calls: format, init with no
# backend, validate, and `tofu test` (plans against mocked providers, tests/*.tftest.hcl). The same
# script runs in CI (.github/workflows/ci.yml → infra). Needs `tofu` (README.md → Setup).
# Run from anywhere inside the repository: sh infra/check.sh
# Exit 0 when all pass, 1 otherwise; the failing directories are listed at the end.

top=$(git rev-parse --show-toplevel) || exit 1
cd "$top/infra" || exit 1
command -v tofu >/dev/null 2>&1 || { echo "tofu not found: install OpenTofu (README.md → Setup)"; exit 1; }

# One provider download per machine, not per directory.
export TF_PLUGIN_CACHE_DIR="${TF_PLUGIN_CACHE_DIR:-$HOME/.cache/opentofu-plugins}"
mkdir -p "$TF_PLUGIN_CACHE_DIR"
export TF_IN_AUTOMATION=1 TF_INPUT=0
failed=""

echo "== tofu fmt -check -recursive"
tofu fmt -check -recursive -diff . || failed="$failed fmt"

for dir in bootstrap envs/nonprod envs/prod modules/*; do
  echo "== $dir"
  # Roots pin providers in a committed lock file; modules inherit their root's.
  case "$dir" in modules/*) lock="" ;; *) lock=-lockfile=readonly ;; esac
  if (cd "$dir" && tofu init -backend=false $lock >/dev/null && tofu validate -no-color && tofu test -no-color); then :; else failed="$failed $dir"; fi
done

if [ -n "$failed" ]; then
  echo "== FAILED:$failed"
  exit 1
fi
echo "== all infra checks passed"
