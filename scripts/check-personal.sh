#!/usr/bin/env bash
# Refuses personal details in the repository: somebody's domain, addresses, host names, account or
# project ids, e-mail addresses, home paths. Run by the git hooks in .githooks (enable them once with
# `git config core.hooksPath .githooks`) and by CI.
#
#   scripts/check-personal.sh --staged          what is about to be committed (pre-commit)
#   scripts/check-personal.sh --message <file>  a commit message (commit-msg)
#   scripts/check-personal.sh --range <a>..<b>  every commit in a range: contents and messages (pre-push)
#   scripts/check-personal.sh --all             every tracked file (CI; also a good check before publishing)
#   scripts/check-personal.sh --history         every version of every file and every message ever committed
#
# Two lists are used. The patterns below are general and tracked. The second list is local and never
# tracked: private/personal-patterns.txt, one extended regular expression per line (# for comments),
# naming the things that are personal to whoever works in this checkout.
set -u
cd "$(git rev-parse --show-toplevel)"

GENERAL=(
  # a home directory other than the placeholder
  '/(home|Users)/(?!user\b|node\b|you\b|<)[A-Za-z][A-Za-z0-9._-]*'
  # a tailnet name other than the examples
  '\b(?!host\.example-tailnet\.|box\.tail\.)[a-z0-9-]+\.[a-z0-9-]+\.ts\.net\b'
  # an address in Tailscale's range other than the example block 100.64.0.x
  '\b100\.(?!64\.0\.)(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.[0-9]{1,3}\.[0-9]{1,3}\b'
  # an e-mail address outside the reserved example domains
  '\b[A-Za-z0-9._%+-]+@(?![0-9]+x\.)(?!example\.(com|org|net)\b)(?!users\.noreply\.github\.com\b)(?!anthropic\.com\b)(?!otenvi\.invalid\b)[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.(com|net|org|io|dev|uk|de|fr|nl|eu|me|co|us|ca|au|app|email|invalid)\b'
  # an Expo update URL or EAS project id written out
  'u\.expo\.dev/(?!0{8}-)[0-9a-f]{8}-[0-9a-f]{4}-'
)
# files that must never be committed at all
FORBIDDEN_PATHS='(^|/)(identity\.env|\.env|\.secret|\.dev-secret)$|^private/|^data/(?!\.gitkeep$)'

LOCAL=private/personal-patterns.txt
PATTERNS=("${GENERAL[@]}")
if [ -f "$LOCAL" ]; then
  while IFS= read -r line; do
    case "$line" in ''|'#'*) ;; *) PATTERNS+=("$line") ;; esac
  done < "$LOCAL"
fi
JOINED=$(printf '%s\n' "${PATTERNS[@]}" | paste -sd'|')
# this file and the workflow that runs it describe the patterns, so they are not scanned
SKIP=':!scripts/check-personal.sh :!pnpm-lock.yaml'

fail=0
say() { echo "personal-details check: $1" >&2; }

scan_text() { # stdin: text; $1: label. Fails when something matches.
  local hits
  hits=$(grep -nP -- "$JOINED" | head -20)
  [ -z "$hits" ] && return 0
  say "$1"; echo "$hits" | cut -c1-240 | sed 's/^/    /' >&2; return 1
}

scan_paths() { # stdin: path list; $1: label
  local bad
  bad=$(grep -P -- "$FORBIDDEN_PATHS" | head -10)
  [ -z "$bad" ] && return 0
  say "$1: these files must not be committed"; echo "$bad" | sed 's/^/    /' >&2; return 1
}

case "${1:-}" in
  --staged)
    git diff --cached --name-only --diff-filter=ACMR | scan_paths "staged files" || fail=1
    # shellcheck disable=SC2086
    git diff --cached -U0 --no-color --diff-filter=ACMR -- . $SKIP | grep -P '^\+(?!\+\+ )' | scan_text "staged changes" || fail=1
    ;;
  --message)
    grep -v '^#' "$2" | scan_text "commit message" || fail=1
    ;;
  --range)
    git log --name-only --format= --diff-filter=ACMR "$2" | sort -u | scan_paths "commits in $2" || fail=1
    git log --format='%an <%ae> / %cn <%ce>%n%s%n%b' "$2" | scan_text "authors and messages in $2" || fail=1
    # shellcheck disable=SC2086
    git log -p -U0 --no-color --format= "$2" -- . $SKIP | grep -P '^\+(?!\+\+ )' | scan_text "changes in $2" || fail=1
    ;;
  --all)
    git ls-files | scan_paths "tracked files" || fail=1
    # shellcheck disable=SC2086
    git grep -nIP -- "$JOINED" -- . $SKIP | cut -c1-240 | head -40 | { ! grep . >&2; } || { say "tracked files (above)"; fail=1; }
    ;;
  --history)
    git log --all --format='%an <%ae> / %cn <%ce>%n%s%n%b' | scan_text "authors and messages in history" || fail=1
    git log --all --name-only --format= --diff-filter=A | sort -u | scan_paths "paths in history" || fail=1
    # shellcheck disable=SC2086,SC2046
    git grep -nIP -- "$JOINED" $(git rev-list --all) -- . $SKIP | cut -d: -f2- | sort -u | cut -c1-240 | head -40 | { ! grep . >&2; } || { say "file contents in history (above; each line once, without its commit)"; fail=1; }
    ;;
  *)
    sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac

if [ "$fail" = 1 ]; then
  echo "Replace these with example values (see docs/AGENT-CONVENTIONS.md), or fix the pattern if it is a false alarm." >&2
  exit 1
fi
