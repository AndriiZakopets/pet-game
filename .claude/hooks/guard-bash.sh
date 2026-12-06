#!/bin/sh
# Claude Code PreToolUse hook for Bash and PowerShell (ADR-0010 section 4).
# Blocks, with exit code 2, git commands that bypass or defeat the git hooks:
#   - --no-verify on any git command, and `git commit -n` (its short form);
#   - setting or unsetting core.hooksPath to anything but .githooks
#     (`git -c`, `--config-env`, `git config`, GIT_CONFIG_KEY_<n> environment
#     variables; keys are case-insensitive);
#   - setting GITLEAKS_BIN or SECRET_SCAN_ALLOW_MISSING, which would skip the
#     secret scan in .githooks/ (#32); a sandbox without gitleaks sets the
#     latter in its environment settings, never on a command line;
#   - `git push` to main: a refspec naming main (quoted or not, with +, :,
#     refs/heads/), --all/--mirror/--branches, and, while the current branch
#     is main, a push without refspec or to HEAD or @ (unless an earlier part
#     of the same command creates a branch with `git switch -c` or
#     `git checkout -b`).
# Fast feedback only: .githooks/ and CI stay the enforcement (docs/standards/ai-agents.md).
#
# How: reads the hook JSON from stdin, extracts tool_input.command (no jq
# needed), splits it into simple commands at ; & | ( ) ` and newlines outside
# quotes, tokenizes each with shell quoting, and parses git's global options
# (-c, -C, --git-dir, --work-tree, ...) before the subcommand. Message values
# (-m, -F, ...) are skipped, so text that merely mentions a flag passes;
# `$(...)` inside double quotes stays part of the quoted word, so the usual
# `git commit -m "$(cat <<'EOF' ... EOF)"` form works. Read-only subcommands
# (grep, log, show, diff) are not checked for --no-verify. For the PowerShell
# tool a backslash is a literal character (Windows paths), not an escape.
#
# Known limits, all left to .githooks/ and CI:
#   - heredoc bodies are parsed as commands, so a doc that mentions a blocked
#     command is blocked; write such files with the editor tools;
#   - a git command inside a quoted "$(...)" or inside `bash -c "..."` or
#     `sh -c "..."` is not inspected;
#   - it fails open: malformed or unexpected input, a missing "command"
#     field, or a missing awk or git lets the command run (exit 0).
#
# Tests: sh .claude/hooks/guard-bash.test.sh

dir=${CLAUDE_PROJECT_DIR:-.}
branch=$(git -C "$dir" symbolic-ref --short -q HEAD 2>/dev/null)

awk -v branch="$branch" '
BEGIN { RS = "\001"; SEP = "\001SEP" }
{ json = json $0 }
END {
  cmd = extract(json, "command")
  if (cmd == "") exit 0
  ps = (extract(json, "tool_name") == "PowerShell")
  tokenize(cmd)
  envcfg()
  switched = 0
  i = 1
  while (i <= nt) {
    start = i
    while (i <= nt && tok[i] != SEP) i++
    segment(start, i - 1)
    i++
  }
  exit 0
}

function block(msg) {
  print "BLOCKED by .claude/hooks/guard-bash.sh: " msg > "/dev/stderr"
  print "Work reaches main only through a pull request; never bypass the git hooks (AGENTS.md, ADR-0008)." > "/dev/stderr"
  print "If the command only mentions this text (a search, a doc, a heredoc), use the Grep, Write or Edit tools, or put a commit message in a file and run git commit -F <file>." > "/dev/stderr"
  exit 2
}

# The value of the first string field named key in the JSON, unescaped.
function extract(s, key,   p, i, c, n, out, L) {
  p = index(s, "\"" key "\"")
  if (!p) return ""
  s = substr(s, p + length(key) + 2)
  L = length(s)
  for (i = 1; i <= L; i++) { c = substr(s, i, 1); if (c != " " && c != ":" && c != "\t" && c != "\n" && c != "\r") break }
  if (substr(s, i, 1) != "\"") return ""
  out = ""
  for (i = i + 1; i <= L; i++) {
    c = substr(s, i, 1)
    if (c == "\\") {
      i++; n = substr(s, i, 1)
      if (n == "n" || n == "r") out = out "\n"
      else if (n == "t") out = out " "
      else out = out n
      continue
    }
    if (c == "\"") break
    out = out c
  }
  return out
}

function flush() { if (has) { nt++; tok[nt] = cur } cur = ""; has = 0 }
function sep() { nt++; tok[nt] = SEP }

function tokenize(s,   i, c, mode, L, d) {
  nt = 0; mode = 0; cur = ""; has = 0; L = length(s)
  for (i = 1; i <= L; i++) {
    c = substr(s, i, 1)
    if (mode == 1) { if (c == "\047") mode = 0; else cur = cur c; continue }
    if (mode == 2) {
      if (c == "$" && substr(s, i + 1, 1) == "(") {
        d = 0
        for (; i <= L; i++) { c = substr(s, i, 1); cur = cur c; if (c == "(") d++; else if (c == ")" && --d == 0) break }
        continue
      }
      if (c == "\\" && i < L && !ps) { i++; cur = cur substr(s, i, 1); continue }
      if (c == "\"") mode = 0; else cur = cur c
      continue
    }
    if (c == "\047") { mode = 1; has = 1; continue }
    if (c == "\"") { mode = 2; has = 1; continue }
    if (c == "\\" && i < L && !ps) { i++; c = substr(s, i, 1); if (c != "\n") { cur = cur c; has = 1 } continue }
    if (c == " " || c == "\t" || c == "\r") { flush(); continue }
    if (c == "\n" || c == ";" || c == "&" || c == "|" || c == "(" || c == ")" || c == "`") { flush(); sep(); continue }
    cur = cur c; has = 1
  }
  flush()
}

# A redirection token such as 2>, >, <file: returns how many tokens to skip.
function redir(t) {
  if (t ~ /^[0-9]*[<>]/) return (t ~ /[<>]$/) ? 2 : 1
  return 0
}

# GIT_CONFIG_KEY_<n>=core.hooksPath anywhere in the command (POSIX
# assignments, `export`, or PowerShell `$env:GIT_CONFIG_KEY_0 = "..."`), and
# the same forms for the secret-scan variables of .githooks/lib/secret-scan.sh.
function envcfg(   k, t) {
  for (k = 1; k <= nt; k++) {
    t = tolower(tok[k])
    if (t ~ /(^|:)(gitleaks_bin|secret_scan_allow_missing)=/ || (t ~ /(^|:)(gitleaks_bin|secret_scan_allow_missing)$/ && tok[k + 1] == "=")) block("GITLEAKS_BIN and SECRET_SCAN_ALLOW_MISSING would skip the secret scan in the git hooks.")
    if (t ~ /git_config_key_[0-9]+=core\.hookspath$/) block("core.hooksPath must stay .githooks (GIT_CONFIG_KEY_<n>).")
    if (t ~ /git_config_key_[0-9]+$/ && tok[k + 1] == "=" && tolower(tok[k + 2]) == "core.hookspath") block("core.hooksPath must stay .githooks (GIT_CONFIG_KEY_<n>).")
  }
}

function hookcfg(v,   key, val, eq) {
  eq = index(v, "=")
  key = eq ? substr(v, 1, eq - 1) : v
  val = eq ? substr(v, eq + 1) : ""
  if (tolower(key) == "core.hookspath" && val != ".githooks") block("core.hooksPath must stay .githooks.")
}

function segment(a, b,   i, t, subc, k) {
  i = a
  while (i <= b && tok[i] ~ /^[A-Za-z_][A-Za-z0-9_]*=/) i++
  while (i <= b && (tok[i] == "sudo" || tok[i] == "env" || tok[i] == "command" || tok[i] == "exec" || tok[i] == "time" || tok[i] == "nohup")) {
    i++
    while (i <= b && tok[i] ~ /^[A-Za-z_][A-Za-z0-9_]*=/) i++
  }
  if (i > b) return
  if (tok[i] !~ /(^|[\/\\])git(\.exe)?$/) return
  i++
  while (i <= b) {
    t = tok[i]
    if (t == "-c" || t == "--config-env") { hookcfg(tok[i + 1]); i += 2; continue }
    if (t ~ /^-c./) { hookcfg(substr(t, 3)); i++; continue }
    if (t ~ /^--config-env=/) { hookcfg(substr(t, 14)); i++; continue }
    if (t == "-C" || t == "--git-dir" || t == "--work-tree" || t == "--namespace" || t == "--super-prefix") { i += 2; continue }
    if (t ~ /^-/) { i++; continue }
    break
  }
  if (i > b) return
  subc = tok[i]; i++
  if (subc == "commit") { docommit(i, b); return }
  if (subc == "push") { dopush(i, b); return }
  if (subc == "config") { doconfig(i, b); return }
  if (subc == "grep" || subc == "log" || subc == "show" || subc == "diff") return
  if (subc == "switch" || subc == "checkout") {
    for (k = i; k <= b; k++) if (tok[k] == "-c" || tok[k] == "-C" || tok[k] == "--create" || tok[k] == "--force-create" || tok[k] == "-b" || tok[k] == "-B") switched = 1
  }
  for (k = i; k <= b; k++) {
    if (tok[k] == "--") break
    if (tok[k] == "--no-verify") block("--no-verify skips the git hooks.")
  }
}

function docommit(i, b,   t, k, c, L) {
  while (i <= b) {
    t = tok[i]
    if (redir(t)) { i += redir(t); continue }
    if (t == "--no-verify") block("--no-verify skips the git hooks.")
    if (t == "--") return
    if (t ~ /^--/) {
      if (index(t, "=") == 0 && t ~ /^--(message|file|author|date|template|reuse-message|reedit-message|fixup|squash|cleanup|trailer|pathspec-from-file)$/) i++
      i++; continue
    }
    if (t ~ /^-./) {
      L = length(t)
      for (k = 2; k <= L; k++) {
        c = substr(t, k, 1)
        if (c == "n") block("git commit -n is --no-verify.")
        if (index("mFCct", c)) { if (k == L) i++; break }
        if (index("uS", c)) break
      }
      i++; continue
    }
    i++
  }
}

function dopush(i, b,   t, k, npos, r, dst) {
  npos = 0
  while (i <= b) {
    t = tok[i]
    if (redir(t)) { i += redir(t); continue }
    if (t == "--no-verify") block("--no-verify skips the git hooks.")
    if (t == "--all" || t == "--mirror" || t == "--branches") block("pushing all branches includes main.")
    if (t == "-o" || t == "--push-option" || t == "--repo" || t == "--receive-pack" || t == "--exec") { i += 2; continue }
    if (t ~ /^-/) { i++; continue }
    npos++; pos[npos] = t; i++
  }
  if (npos <= 1) { if (branch == "main" && !switched) block("a push without refspec while on main."); return }
  for (k = 2; k <= npos; k++) {
    r = pos[k]
    sub(/^\+/, "", r)
    dst = index(r, ":") ? substr(r, index(r, ":") + 1) : r
    sub(/^refs\/heads\//, "", dst)
    if (dst == "main") block("pushing to main.")
    if ((dst == "HEAD" || dst == "@") && branch == "main" && !switched) block("pushing HEAD while on main.")
  }
}

function doconfig(i, b,   t, k, npos, unset) {
  npos = 0; unset = 0
  while (i <= b) {
    t = tok[i]
    if (redir(t)) { i += redir(t); continue }
    if (t ~ /^--unset/) unset = 1
    if (t == "--file" || t == "-f" || t == "--blob" || t == "--type" || t == "--default" || t == "--comment" || t == "--value") { i += 2; continue }
    if (t ~ /^-/) { i++; continue }
    npos++; pos[npos] = t; i++
  }
  if (npos == 0) return
  k = 1
  if (pos[1] == "get" || pos[1] == "list") return
  if (pos[1] == "set" || pos[1] == "unset") { if (pos[1] == "unset") unset = 1; k = 2 }
  if (tolower(pos[k]) != "core.hookspath") return
  if (unset) block("core.hooksPath must stay .githooks.")
  if (k + 1 <= npos && pos[k + 1] != ".githooks") block("core.hooksPath must stay .githooks.")
}
'
