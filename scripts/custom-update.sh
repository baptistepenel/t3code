#!/usr/bin/env bash
# Replays the custom commits on the latest official nightly, by hand.
# Use it when the "Custom release" workflow stops on a conflict.
set -euo pipefail
cd "$(dirname "$0")/.."

git fetch --quiet upstream main
tag="$(git ls-remote --tags --refs upstream 'v*-nightly.*' | sed 's#.*refs/tags/##' | sort -V | tail -1)"
git fetch --quiet --no-tags upstream "refs/tags/${tag}:refs/tags/upstream/${tag}"
echo "Latest official nightly: $tag"
echo "Custom commits: $(git rev-list --count "upstream/$tag..custom")"

git checkout custom
if git rebase --autostash "upstream/$tag"; then
  echo "Done. Push with: git push --force-with-lease origin custom"
else
  echo "Conflict. Fix the files, then 'git add' them and 'git rebase --continue'."
  exit 1
fi
