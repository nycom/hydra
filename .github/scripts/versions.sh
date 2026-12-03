#!/usr/bin/env bash
# Plugin versions in CI.
#   check <base>          a PR that changes a plugin must raise its plugin.json version
#   beta <base> <pr> <n>  tag the PR as a prerelease, changed plugins at <version>-beta.<pr>.<n>
#   release               on main: tag and release every plugin version not released yet
#   prune <pr>            drop a closed PR's beta prereleases
set -euo pipefail

# Files that never ship to users, so changing them needs no new version.
IGNORE='(^|/)(tests?|evals|docs|design|\.github)/|\.test\.[a-z]+$|(^|/)(README|CHANGELOG|AGENTS|CLAUDE)\.md$|(^|/)LICENSE$'

plugins() { git ls-files ':(glob)**/.claude-plugin/plugin.json' | sed -E 's#/?\.claude-plugin/plugin\.json$##; s#^$#.#'; }
manifest() { if [ "$1" = . ]; then echo .claude-plugin/plugin.json; else echo "$1/.claude-plugin/plugin.json"; fi; }
# A manifest missing at that ref (a new or moved plugin) reads as empty.
field() { { git show "$1:$(manifest "$2")" 2>/dev/null || echo '{}'; } | jq -r ".$3 // empty"; }
changed() { git diff --name-only "$1...HEAD" -- "$2" | grep -vE "$IGNORE" || true; }
newer() { [ "$1" != "$2" ] && [ "$(printf '%s\n' "$1" "$2" | sort -V | tail -1)" = "$2" ]; }
repo() { echo "${GITHUB_REPOSITORY:?}"; }

check() {
  local base=$1 fail=0 d old new
  for d in $(plugins); do
    [ -n "$(changed "$base" "$d")" ] || continue
    old=$(field "$base" "$d" version); new=$(field HEAD "$d" version)
    if [ -z "$new" ]; then
      echo "::error file=$(manifest "$d")::$d changed but plugin.json has no version"; fail=1
    elif [ -n "$old" ] && ! newer "$old" "$new"; then
      echo "::error file=$(manifest "$d")::$d changed but its version $new is not above $old: bump it"; fail=1
    else
      echo "$d: ${old:-none} -> $new"
    fi
  done
  return $fail
}

beta() {
  local base=$1 pr=$2 n=$3 tag="beta-pr$2-r$3" list="" d v
  for d in $(plugins); do
    [ -n "$(changed "$base" "$d")" ] || continue
    v="$(field HEAD "$d" version)-beta.$pr.$n"
    jq --arg v "$v" '.version = $v' "$(manifest "$d")" > "$RUNNER_TEMP/m.json" && mv "$RUNNER_TEMP/m.json" "$(manifest "$d")"
    list+="- $(field HEAD "$d" name) $v"$'\n'
  done
  [ -n "$list" ] || { echo "No plugin changed: no beta."; return 0; }
  git -c user.name=github-actions -c user.email=41898282+github-actions[bot]@users.noreply.github.com commit -qam "Beta $tag"
  git tag "$tag" && git push -q origin "refs/tags/$tag"
  gh release create "$tag" --prerelease --title "Beta: PR #$pr, run $n" --notes "$list
Try it: disable this plugin from any other marketplace (for example clawpit@claude-kit) and remove the main marketplace of the same name, then re-add them after:

    claude plugin marketplace add $(repo)#$tag"
}

release() {
  local d name v tag prev fail=0
  for d in $(plugins); do
    name=$(field HEAD "$d" name); v=$(field HEAD "$d" version)
    [ -n "$v" ] && [ -n "$name" ] || continue
    tag="$name-v$v"
    if git rev-parse -q --verify "refs/tags/$tag" >/dev/null; then
      # Two PRs that bump to the same number merge cleanly; the second one's code would reach nobody.
      if [ -n "$(git diff --name-only "$tag" HEAD -- "$d" | grep -vE "$IGNORE" || true)" ]; then
        echo "::error file=$(manifest "$d")::$d changed since $tag without a new version: bump it in a PR"; fail=1; continue
      fi
      gh release view "$tag" >/dev/null 2>&1 && continue
    else
      git tag "$tag" && git push -q origin "refs/tags/$tag"
    fi
    prev=$(git tag -l "$name-v*" --sort=-v:refname | grep -vxF "$tag" | head -1 || true)
    gh release create "$tag" --title "$name $v" --generate-notes ${prev:+--notes-start-tag "$prev"}
  done
  return $fail
}

prune() {
  local t
  # By tag, so a tag whose release was never made goes too.
  for t in $(git ls-remote --tags origin "refs/tags/beta-pr$1-r*" | sed 's#.*refs/tags/##' | grep -E "^beta-pr$1-r[0-9.]+$" || true); do
    gh release delete "$t" --cleanup-tag --yes 2>/dev/null || git push -q origin ":refs/tags/$t"
  done
}

"$@"
