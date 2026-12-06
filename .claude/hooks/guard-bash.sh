#!/bin/sh
# Claude Code PreToolUse hook for Bash and PowerShell (ADR-0010 section 4).
# Blocks, with exit code 2, commands that bypass or defeat the git hooks:
#   - --no-verify, and `git commit -n` (its short form);
#   - pointing core.hooksPath anywhere but .githooks;
#   - `git push` to main (named refspec, HEAD:main, or a bare push from main).
# Fast feedback only: .githooks/ and CI stay the enforcement (docs/standards/ai-agents.md).
# Reads the hook's JSON from stdin; matches on the raw text, so no jq is needed.
# Known false positive: a command whose text merely mentions a blocked flag (for
# example a heredoc writing docs about it) is blocked too; write such files with
# the editor tools instead. Tests: sh .claude/hooks/guard-bash.test.sh

input=$(cat)

block() {
  printf 'BLOCKED by .claude/hooks/guard-bash.sh: %s\n' "$1" >&2
  printf 'Work reaches main only through a pull request; never bypass the git hooks (AGENTS.md, ADR-0008).\n' >&2
  exit 2
}

case $input in
  *--no-verify*) block "--no-verify skips the git hooks." ;;
esac

if printf '%s' "$input" | grep -Eq 'git([[:space:]]+-[^[:space:]]+)*[[:space:]]+commit([[:space:]]+[^[:space:]]+)*[[:space:]]+-[A-Za-z]*n[A-Za-z]*([^A-Za-z0-9._/-]|$)'; then
  block "git commit -n is --no-verify."
fi

if printf '%s' "$input" | grep -Eq 'core\.hooksPath'; then
  if ! printf '%s' "$input" | grep -Eq 'core\.hooksPath[=[:space:]]+\.githooks([^A-Za-z0-9._/-]|$)'; then
    case $input in
      *"--get"*|*"config core.hooksPath\""*|*"config core.hooksPath\\\""*) : ;;
      *) block "core.hooksPath must stay .githooks." ;;
    esac
  fi
fi

# Only the `git push ...` segment counts, up to the next ; & | quote, backtick
# or backslash (a JSON-escaped newline), so
# `git push -u origin HEAD && gh pr create --base main` is allowed.
pushes=$(printf '%s' "$input" | grep -oE 'git([[:space:]]+-[^[:space:]]+)*[[:space:]]+push[^;&|"`\\]*')
if [ -n "$pushes" ]; then
  if printf '%s\n' "$pushes" | grep -Eq '([[:space:]:+]|refs/heads/)main([^A-Za-z0-9._/-]|$)'; then
    block "pushing to main."
  fi
  dir=${CLAUDE_PROJECT_DIR:-.}
  branch=$(git -C "$dir" symbolic-ref --short -q HEAD 2>/dev/null)
  if [ "$branch" = "main" ] && ! printf '%s\n' "$pushes" | grep -Eq 'push.*[[:space:]](origin|-u|--set-upstream)[[:space:]]+[A-Za-z0-9._/-]+'; then
    block "a bare git push while on main."
  fi
fi

exit 0
