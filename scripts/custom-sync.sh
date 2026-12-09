#!/usr/bin/env bash
# One command to catch up with the official nightlies: replays the custom commits on the latest
# official tag, builds, signs and publishes the release the Custom app's update panel reads.
# Does nothing when the latest custom release is already at least as recent as the official one.
set -euo pipefail
cd "$(dirname "$0")/.."

REPO="$(git remote get-url origin | sed -E 's#.*github.com[:/]##; s#\.git$##')"
tag="$(git ls-remote --tags --refs upstream 'v*-nightly.*' | sed 's#.*refs/tags/##' | sort -V | tail -1)"
version="${tag#v}"
mine="$(gh release list --repo "$REPO" --limit 50 --json tagName --jq '.[].tagName' | sed 's/^v//' | grep -E -- '-nightly\.[0-9]{8}\.[0-9]+$' | sort -V | tail -1)"
echo "Latest official nightly: $version"
echo "Latest custom release:   ${mine:-none}"
if [[ -n "$mine" && "$(printf '%s\n%s\n' "$version" "$mine" | sort -V | tail -1)" == "$mine" ]]; then
  echo "Already up to date."
  exit 0
fi

scripts/custom-update.sh
git push --force-with-lease origin custom
export PATH="$HOME/.t3-custom-signing/pnpm/node_modules/.bin:$PATH"
pnpm install --frozen-lockfile
scripts/custom-release.sh "$version" "$tag"
