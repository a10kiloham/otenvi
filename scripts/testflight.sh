#!/usr/bin/env bash
# Build the iOS app on EAS (only when needed) and upload it to TestFlight.
#
#   scripts/testflight.sh                build if the app changed since the last build, then upload
#   scripts/testflight.sh --push-only    upload the latest finished build, never build
#   scripts/testflight.sh --build-only   build (if needed) and stop
#   scripts/testflight.sh --force-build  always build a new one first
#   scripts/testflight.sh --dry-run      say what would happen and exit
#
# "Needed" means: no finished production build exists, or files under apps/mobile, packages/shared or
# the lockfile differ between that build's commit and HEAD (uncommitted changes there count too).
# Server and web changes never need a new app build.
set -euo pipefail

MODE=all; FORCE=0; DRY=0
for a in "$@"; do
  case "$a" in
    --push-only) MODE=push ;;
    --build-only) MODE=build ;;
    --force-build) FORCE=1 ;;
    --dry-run) DRY=1 ;;
    -h|--help) sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $a (try --help)" >&2; exit 2 ;;
  esac
done

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/apps/mobile"
command -v eas >/dev/null || { echo "eas CLI not found: npm install -g eas-cli" >&2; exit 1; }
WATCH=(apps/mobile packages/shared pnpm-lock.yaml)

# latest finished production build: "<id> <buildNumber> <commit>"
latest() {
  eas build:list --platform ios --status finished --build-profile production --limit 1 --non-interactive --json 2>/dev/null |
    python3 -c 'import json,sys
b=json.load(sys.stdin)
if b: print(b[0]["id"], b[0].get("appBuildVersion","?"), b[0].get("gitCommitHash",""))'
}

read -r BUILD_ID BUILD_NO BUILD_COMMIT <<<"$(latest || true)"
NEED=0; WHY=""
if [ "$FORCE" = 1 ]; then NEED=1; WHY="--force-build"
elif [ -z "${BUILD_ID:-}" ]; then NEED=1; WHY="no finished production build exists"
elif ! git -C "$ROOT" cat-file -e "${BUILD_COMMIT}^{commit}" 2>/dev/null; then NEED=1; WHY="build $BUILD_NO was made from a commit this checkout does not have"
elif ! git -C "$ROOT" diff --quiet "$BUILD_COMMIT" -- "${WATCH[@]}"; then NEED=1; WHY="app files changed since build $BUILD_NO (${BUILD_COMMIT:0:7})"
fi

if [ "$MODE" = push ]; then
  [ -n "${BUILD_ID:-}" ] || { echo "No finished production build to upload. Run without --push-only." >&2; exit 1; }
  [ "$NEED" = 1 ] && echo "Note: $WHY. Uploading build $BUILD_NO anyway because of --push-only."
  NEED=0
fi

if [ "$NEED" = 1 ]; then
  echo "Building: $WHY."
  [ "$DRY" = 1 ] && { echo "(dry run) would build, then $([ "$MODE" = build ] && echo stop || echo upload)."; exit 0; }
  if ! git -C "$ROOT" diff --quiet HEAD -- "${WATCH[@]}"; then echo "Warning: uncommitted app changes are included in this build."; fi
  node scripts/eas.cjs build --platform ios --profile production --non-interactive --wait
  read -r BUILD_ID BUILD_NO BUILD_COMMIT <<<"$(latest)"
  echo "Built build $BUILD_NO ($BUILD_ID)."
else
  echo "No build needed: build $BUILD_NO (${BUILD_COMMIT:0:7}) already matches the app code."
fi

[ "$MODE" = build ] && exit 0
[ "$DRY" = 1 ] && { echo "(dry run) would upload build $BUILD_NO ($BUILD_ID) to TestFlight."; exit 0; }

echo "Uploading build $BUILD_NO to TestFlight…"
if node scripts/eas.cjs submit --platform ios --profile production --id "$BUILD_ID" --non-interactive --wait; then
  echo "Done. Build $BUILD_NO appears in App Store Connect → TestFlight after Apple finishes processing (5 to 15 minutes)."
else
  cat >&2 <<MSG

Upload failed. If the message mentions a missing or expired agreement, the Account Holder must accept it at
  https://appstoreconnect.apple.com/business   and   https://developer.apple.com/account
then run:  scripts/testflight.sh --push-only
MSG
  exit 1
fi
