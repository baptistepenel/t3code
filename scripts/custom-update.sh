#!/usr/bin/env bash
# Replays the custom commits on the latest official nightly, by hand.
# Use it when the "Custom release" workflow stops on a conflict.
set -euo pipefail
cd "$(dirname "$0")/.."

git fetch --quiet upstream main
git fetch --quiet upstream "+refs/tags/v*-nightly.*:refs/tags/upstream/v*-nightly.*" || true
tag="$(git tag -l 'upstream/v*-nightly.*' | sed 's#^upstream/##' | sort -V | tail -1)"
echo "Latest official nightly: $tag"
echo "Custom commits: $(git rev-list --count "upstream/$tag..custom")"

git checkout custom
if git rebase "upstream/$tag"; then
  echo "Done. Push with: git push --force-with-lease origin custom"
else
  echo "Conflict. Fix the files, then 'git add' them and 'git rebase --continue'."
  exit 1
fi
