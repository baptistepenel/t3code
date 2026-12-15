#!/usr/bin/env bash
# One command to catch up with the official nightlies: replays the custom commits on the latest
# official tag, builds, signs and publishes the release the Custom app's update panel reads.
# Does nothing when the latest custom release is already at least as recent as the official one.
# The app runs it in two steps, like a regular update: `prepare` when you download (fetch and
# replay the custom commits), `build` when you install (build, sign, publish). No argument runs both.
set -euo pipefail
cd "$(dirname "$0")/.."

mode="${1:-all}"
prepared="$HOME/.t3-custom-signing/prepared-tag"
export PATH="$HOME/.t3-custom-signing/pnpm/node_modules/.bin:$PATH"

if [[ "$mode" != "build" ]]; then
  REPO="$(git remote get-url origin | sed -E 's#.*github.com[:/]##; s#\.git$##')"
  tag="$(git ls-remote --tags --refs upstream 'v*-nightly.*' | sed 's#.*refs/tags/##' | sort -V | tail -1)"
  version="${tag#v}"
  mine="$(gh release list --repo "$REPO" --limit 50 --json tagName,isDraft --jq '.[] | select(.isDraft | not) | .tagName' | sed 's/^v//' | grep -E -- '-nightly\.[0-9]{8}\.[0-9]+$' | sort -V | tail -1)"
  echo "Latest official nightly: $version"
  echo "Latest custom release:   ${mine:-none}"
  if [[ -n "$mine" && "$(printf '%s\n%s\n' "$version" "$mine" | sort -V | tail -1)" == "$mine" ]]; then
    echo "Already up to date."
    exit 0
  fi
  # A conflict stops here and leaves the repo as it was; a stuck rebase would block every later try.
  if ! scripts/custom-update.sh; then
    git rebase --abort 2>/dev/null || true
    echo "Conflict with the official version."
    exit 1
  fi
  git push --force-with-lease origin custom
  pnpm install --frozen-lockfile
  echo "$tag" > "$prepared"
  echo "Prepared $tag"
  [[ "$mode" == "prepare" ]] && exit 0
fi

tag="$(cat "$prepared")"
scripts/custom-release.sh "${tag#v}" "$tag"
rm -f "$prepared"
