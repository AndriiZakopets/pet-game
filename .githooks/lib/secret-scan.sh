# Secret scan shared by pre-commit and pre-push (#32). Sourced, not executed.
#
# secret_scan <context> <gitleaks args...>
#   context: "commit" or "push" (selects the help text)
#   Returns 0 when gitleaks finds nothing, 1 when it finds a secret, fails to
#   run, or is not installed.
#
# Environment:
#   GITLEAKS_BIN               scanner to run (default: gitleaks on PATH)
#   SECRET_SCAN_ALLOW_MISSING  1 = warn and continue when the scanner is not
#                              installed. Only for sandboxes that cannot
#                              install it; the CI scan (#37) is the backstop.
#                              Has no effect when the scanner is installed.
#                              Set it in the sandbox's environment settings;
#                              .claude/hooks/guard-bash.sh blocks setting either
#                              variable on a command line.

secret_scan_missing() {
  if [ "${SECRET_SCAN_ALLOW_MISSING:-}" = 1 ]; then
    echo "WARNING: gitleaks is not installed; nothing was scanned for secrets (SECRET_SCAN_ALLOW_MISSING=1). The CI scan is the backstop." >&2
    return 0
  fi
  cat >&2 <<'EOF'
BLOCKED: gitleaks is not installed, so this change cannot be scanned for secrets.
Install it once (8.19 or later, no admin rights needed), then retry:
  Windows: winget install --id Gitleaks.Gitleaks -e   (then open a new terminal)
  macOS:   brew install gitleaks
  Linux:   mkdir -p ~/.local/bin && curl -sSfL https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz | tar -xz -C ~/.local/bin gitleaks
           (compare with gitleaks_8.30.1_checksums.txt on the same release page)
Only in a sandbox that cannot install it: SECRET_SCAN_ALLOW_MISSING=1 in the sandbox's
environment settings (warns and continues; CI scans later). Never use --no-verify.
EOF
  return 1
}

secret_scan_found() {
  if [ "$1" = commit ]; then
    cat >&2 <<'EOF'
BLOCKED: gitleaks found a possible secret in the staged changes (findings above, value redacted).
Fix it, then commit again:
  1. Remove the value from the file. Real secrets live in Secret Manager or CI
     secrets; local ones in an ignored .env file (.gitignore).
  2. git add <file>                  # or unstage it: git restore --staged <file>
False positive? Put a `gitleaks:allow` comment on that line, or add the
Fingerprint to .gitleaksignore with a comment saying why. Never use --no-verify.
EOF
  else
    cat >&2 <<'EOF'
BLOCKED: gitleaks found a possible secret in the commits being pushed (findings above, value redacted).
Nothing was pushed. Remove the value from every commit that has it:
  last commit only:  edit the file, git add <file>, git commit --amend
  older commit:      edit the file, git add <file>, git commit --fixup=<commit>,
                     then GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash <commit>^
If the secret is real and has left this machine in any other way, revoke and replace it.
False positive? Add the Fingerprint to .gitleaksignore with a comment saying why.
Never use --no-verify.
EOF
  fi
}

secret_scan() {
  context=$1
  shift
  bin=${GITLEAKS_BIN:-gitleaks}
  if ! command -v "$bin" >/dev/null 2>&1; then
    secret_scan_missing
    return
  fi
  # Exit code 3 marks findings, so a crash (exit 1) is not mistaken for a leak.
  # stdin is closed: pre-push reads its ref list from stdin.
  "$bin" "$@" --redact --no-banner --verbose --log-level warn --exit-code 3 </dev/null >&2
  rc=$?
  case $rc in
    0) return 0 ;;
    3) secret_scan_found "$context" ;;
    *) echo "BLOCKED: gitleaks failed to run (exit $rc, output above). It needs version 8.19 or later: gitleaks version" >&2 ;;
  esac
  return 1
}
