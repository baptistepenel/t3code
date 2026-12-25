#!/usr/bin/env bash
# Builds "T3 Code (Custom)", signs it with the stable custom identity, and publishes it as a
# GitHub release that the app's update panel reads. Used by the "Custom release" workflow and
# runnable by hand: scripts/custom-release.sh 0.1.16-nightly.20261209.5967
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"

VERSION="${1:?usage: custom-release.sh <version> [official-tag]}"
TAG="${2:-v$VERSION}"
REPO="${GITHUB_REPOSITORY:-$(git remote get-url origin | sed -E 's#.*github.com[:/]##; s#\.git$##')}"
KEYS="$HOME/.t3-custom-signing"
export PATH="$HOME/.cargo/bin:/opt/homebrew/bin:$PWD/node_modules/.bin:$KEYS/pnpm/node_modules/.bin:$PATH"
# The build needs the pnpm version the repo pins; fetch it once if this machine lacks it.
if ! command -v pnpm >/dev/null 2>&1; then
  npm install --silent --prefix "$KEYS/pnpm" "pnpm@$(node -p "require('./package.json').packageManager.split('@')[1]")"
fi

# Signing identity: CI passes it as secrets, a local run reads it from ~/.t3-custom-signing.
if [[ -n "${P12_BASE64:-}" ]]; then
  p12="$RUNNER_TEMP/custom-sign.p12"
  printf '%s' "$P12_BASE64" | base64 --decode > "$p12"
  p12_password="$P12_PASSWORD"
else
  p12="$KEYS/identity.p12"
  p12_password="$(cat "$KEYS/p12-password.txt")"
fi

# SKIP_BUILD=1 reuses the build already in release/ (to retry packaging only).
if [[ -z "${SKIP_BUILD:-}" ]]; then
  T3CODE_DESKTOP_PRODUCT_NAME="T3 Code (Custom)" \
  T3CODE_DESKTOP_VERSION="$VERSION" \
  T3CODE_DESKTOP_UPDATE_REPOSITORY="$REPO" \
    vp run dist:desktop:dmg:arm64
fi

cd release
zip="T3-Code-$VERSION-arm64.zip"
work="$(mktemp -d)"
kc="$work/sign.keychain-db"
pw="$(uuidgen)"
security create-keychain -p "$pw" "$kc"
security set-keychain-settings -lut 3600 "$kc"
security unlock-keychain -p "$pw" "$kc"
security import "$p12" -k "$kc" -P "$p12_password" -T /usr/bin/codesign >/dev/null
security set-key-partition-list -S apple-tool:,apple: -s -k "$pw" "$kc" >/dev/null
hash="$(security find-identity -p codesigning "$kc" | awk '/T3 Code Custom Signing/{print $2; exit}')"

ditto -x -k "$zip" "$work/app"
app="$work/app/T3 Code (Custom).app"
plist="$app/Contents/Info.plist"
# Opt-in (CUSTOM_PROFILE=custom): keeps this app's data apart so it can run beside the official one.
if [[ -n "${CUSTOM_PROFILE:-}" ]]; then
  /usr/libexec/PlistBuddy -c "Add :LSEnvironment dict" "$plist" 2>/dev/null || true
  /usr/libexec/PlistBuddy -c "Add :LSEnvironment:T3CODE_PROFILE string $CUSTOM_PROFILE" "$plist" 2>/dev/null \
    || /usr/libexec/PlistBuddy -c "Set :LSEnvironment:T3CODE_PROFILE $CUSTOM_PROFILE" "$plist"
fi
# The official app caches its downloads in the same folder; a separate one keeps the two from picking up each other's update.
sed -i '' 's/^updaterCacheDirName:.*/updaterCacheDirName: t3code-custom-updater/' "$app/Contents/Resources/app-update.yml"
# macOS only installs an update signed like the running app; one identity gives every build the same requirement.
codesign --force --deep --sign "$hash" --keychain "$kc" "$app"
codesign --verify --deep --strict "$app"
rm -f "$zip" "$zip.blockmap" ./*.dmg ./*.dmg.blockmap
ditto -c -k --sequesterRsrc --keepParent "$app" "$zip"
sha="$(openssl dgst -sha512 -binary "$zip" | base64)"
size="$(stat -f%z "$zip")"
released="$(grep '^releaseDate' nightly-mac.yml)"
printf 'version: %s\nfiles:\n  - url: %s\n    sha512: %s\n    size: %s\npath: %s\nsha512: %s\n%s\n' \
  "$VERSION" "$zip" "$sha" "$size" "$zip" "$sha" "$released" > nightly-mac.yml
security delete-keychain "$kc" || true
rm -rf "$PWD/T3 Code (Custom).app"
cp -R "$app" "$PWD/T3 Code (Custom).app"
rm -rf "$work"

# Notes: the official ones for this version, with the custom changes on top, so the update bubble shows both.
official_version="${TAG#v}"
notes="$(gh release view "$TAG" --repo pingdotgg/t3code --json body --jq .body 2>/dev/null || true)"
# Only the custom changes no earlier fork release listed, so the box appears only when there is something new.
fresh="$(mktemp)"
shipped="$(gh api "repos/$REPO/releases?per_page=100" --jq '.[] | select(.draft | not) | .body' 2>/dev/null || true)"
while IFS= read -r line; do
  [[ "$line" =~ ^[-*]\  ]] || continue
  headline="$(printf '%s' "$line" | sed -nE 's/^[-*] \*\*([^*]+)\*\*.*/\1/p')"
  [[ -n "$headline" ]] && grep -qF "**$headline**" <<<"$shipped" && continue
  printf '%s\n' "$line"
done < "$ROOT/scripts/custom-release-notes.md" > "$fresh"
if [[ -n "$notes" && -s "$fresh" ]]; then
  # The custom changes get their own heading, which the update bubble shows in a box of their own.
  notes="$(printf '%s\n' "${notes//$official_version/$VERSION}" | awk -v addfile="$fresh" '{print} !done && $0=="" {print "### Your changes"; while ((getline line < addfile) > 0) print line; print ""; print "### Official changes"; done=1}')"
elif [[ -n "$notes" ]]; then
  notes="${notes//$official_version/$VERSION}"
else
  notes="Official $TAG with the custom changes on top."
fi
# Targets the official commit: a tag on a commit that edits workflow files needs a token scope most tokens lack.
gh release create "v$VERSION" --repo "$REPO" --prerelease --target "$(git rev-parse "upstream/${TAG}^{commit}")" \
  --title "T3 Code (Custom) $VERSION" \
  --notes "$notes" \
  "$zip" nightly-mac.yml
echo "Published v$VERSION. Signed app kept at release/T3 Code (Custom).app"
