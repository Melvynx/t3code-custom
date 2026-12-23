#!/usr/bin/env bash
# Daily upgrade of Melvyn's T3 Code (launchd: dev.melvynx.t3code-upgrade).
# 1. If a newer stable upstream release exists, replay the `melvyn` branch on it
#    (Claude resolves conflicts headlessly if any), build the web client and run its tests.
# 2. Push the rebased branch to github.com/Melvynx/t3code-custom (old one kept as a tag).
# 3. Build the app from the official release (build-app.sh) and swap it into /Applications
#    as soon as T3 Code is closed (waits up to 12 h). The previous app is kept as a backup.
# Any failure leaves the branch and the installed app untouched and sends a notification.
# Usage: melvyn/upgrade.sh [--force | --if-stale]
#   --force     rebuild and reinstall the current base
#   --if-stale  do nothing if a check already ran in the last 20 h (T3 Code calls this at launch,
#               so a Mac that was off at 16:00 still gets its daily check)
# Melvyn's own job: it rebases, pushes to his repo and lets Claude edit without asking. Use install.sh instead.
set -euo pipefail

# Run from a copy: the rebase rewrites this file while bash is still reading it.
if [[ "${T3_UPGRADE_COPY:-}" != 1 ]]; then
  copy="$(mktemp "${TMPDIR:-/tmp}/t3-upgrade.XXXXXX")"
  cp "${BASH_SOURCE[0]}" "$copy"
  T3_UPGRADE_COPY=1 T3_UPGRADE_REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)" exec bash "$copy" "$@"
fi

export PATH="$HOME/.nvm/versions/node/v22.20.0/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
repo="$T3_UPGRADE_REPO"
force="${1:-}"
app="/Applications/T3 Code.app"
cache="$HOME/Library/Caches/t3code-custom"
staged="$cache/staged"
backups="$cache/backups"
lock="$cache/lock"
mkdir -p "$cache" "$backups"

log() { echo "[$(date '+%F %T')] $*"; }
notify() {
  log "NOTIFY: $1"
  osascript -e "display notification \"$1\" with title \"T3 Code upgrade\"" >/dev/null 2>&1 || true
}
fail() { notify "Échec : $1 (log ~/Library/Logs/t3code-upgrade.log)"; exit 1; }

stamp="$cache/last-check"
if [[ "$force" == --if-stale && -f "$stamp" ]] && (( $(date +%s) - $(stat -f %m "$stamp") < 72000 )); then exit 0; fi

if ! mkdir "$lock" 2>/dev/null; then log "already running"; exit 0; fi
trap 'rmdir "$lock" 2>/dev/null || true' EXIT

cd "$repo"
[[ "$(git branch --show-current)" == melvyn ]] || fail "le checkout n'est pas sur la branche melvyn"
[[ -z "$(git status --porcelain --untracked-files=no)" ]] || fail "modifs non commitées dans $repo"

base="$(cat melvyn/BASE)"
latest="$(gh release list -R pingdotgg/t3code --exclude-pre-releases --exclude-drafts -L 20 --json tagName \
  -q '[.[].tagName | select(test("^v[0-9]+\\.[0-9]+\\.[0-9]+$"))][0]')"
[[ -n "$latest" ]] || fail "impossible de lire la dernière release"
installed="v$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$app/Contents/Info.plist" 2>/dev/null || echo 0)"
log "base $base, latest $latest, installed $installed${force:+ ($force)}"
touch "$stamp"

newest="$(printf '%s\n%s\n' "$base" "$latest" | sort -V | tail -1)"
if [[ "$newest" == "$base" && "$installed" == "$base" && "$force" != --force ]]; then
  log "up to date"; exit 0
fi

target="$base"
if [[ "$newest" != "$base" ]]; then
  target="$latest"
  log "rebase melvyn from $base onto $target"
  git fetch -q origin main
  git fetch -q origin "refs/tags/$target:refs/tags/$target"
  before="$(git rev-parse HEAD)"
  if ! git rebase -q --onto "$target" "$base" melvyn; then
    log "conflicts, asking Claude"
    claude -p --dangerously-skip-permissions --model claude-opus-5-5 "You are in $repo, in the middle of \`git rebase --onto $target $base melvyn\`. \
The melvyn branch carries Melvyn's custom T3 Code interface on top of upstream. Resolve every conflict so both upstream's new behaviour and Melvyn's customisations are kept \
(read melvyn/README.md). For pnpm-lock.yaml take upstream's version and run \`pnpm install\` to regenerate it. Stage the files and run \`GIT_EDITOR=true git rebase --continue\` until the rebase finishes. \
Never abort the rebase, never push, never touch /Applications. Reply with one line per conflict you resolved." || true
    if [[ -d .git/rebase-merge || -d .git/rebase-apply ]]; then
      git rebase --abort || true
      git reset -q --hard "$before"
      fail "conflits non résolus en passant à $target"
    fi
  fi
  echo "$target" > melvyn/BASE
  git add melvyn/BASE
  git commit -qm "Base on $target"
fi

restore() { git reset -q --hard "$before"; pnpm install >/dev/null 2>&1 || true; }

log "install and build"
if ! pnpm install >/dev/null 2>&1; then [[ "$target" != "$base" ]] && restore; fail "pnpm install"; fi
if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then git commit -qam "Refresh lockfile for $target"; fi
check() {
  pnpm --filter @t3tools/web build >"$cache/build.log" 2>&1 &&
    (cd apps/web && pnpm exec vp test run --project unit src/components/chat/MessagesTimeline.logic.test.ts) >"$cache/test.log" 2>&1
}
if ! check; then
  if [[ "$target" == "$base" ]]; then fail "build ou tests ($cache/build.log, $cache/test.log)"; fi
  log "build or tests failed after the rebase, asking Claude to fix"
  claude -p --dangerously-skip-permissions --model claude-opus-5-5 "You are in $repo on branch melvyn, just rebased from $base onto upstream $target. \
The web build or its tests now fail: build log $cache/build.log, test log $cache/test.log. Fix the cause with the smallest change that keeps both upstream's new code \
and Melvyn's customisations (read melvyn/README.md), check with \`pnpm --filter @t3tools/web build\`, then commit with message 'Fix build on $target'. \
Never push, never touch /Applications, never edit files under melvyn/." || true
  [[ -z "$(git status --porcelain --untracked-files=no)" ]] || git reset -q --hard HEAD
  if ! check; then restore; fail "build ou tests après passage à $target ($cache/build.log)"; fi
fi

if [[ "$target" != "$base" ]]; then
  git tag -f "melvyn-on-$base" "$before"
  git push -q --force-with-lease melvyn melvyn && git push -q -f melvyn "melvyn-on-$base" || notify "push GitHub raté, la mise à jour continue"
fi

log "build app $target"
T3_LAUNCH_CHECK=1 "$repo/melvyn/build-app.sh" "$target" "$staged" || fail "build de l'app $target"

waited=0
while pgrep -f "$app/Contents/MacOS/" >/dev/null; do
  if (( waited == 0 )); then notify "T3 Code $target est prêt : quitte l'app pour l'installer"; fi
  if (( waited >= 43200 )); then fail "T3 Code est resté ouvert 12 h, relance plus tard"; fi
  sleep 300; waited=$((waited + 300))
done

backup="$backups/T3 Code ${installed} $(date +%Y%m%d-%H%M).app"
mv "$app" "$backup"
if ! ditto "$staged/T3 Code.app" "$app"; then
  rm -rf "$app"; mv "$backup" "$app"; fail "copie dans /Applications"
fi
ls -dt "$backups"/*.app 2>/dev/null | tail -n +4 | while read -r old; do trash "$old"; done
notify "T3 Code $target installé avec tes modifs"
