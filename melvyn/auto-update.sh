#!/usr/bin/env bash
# Keep Melvyn's T3 Code up to date, once a day and at login.
#   melvyn/auto-update.sh on [HH:MM]   turn it on (12:30 by default)
#   melvyn/auto-update.sh off          turn it off
#   melvyn/auto-update.sh status       on or off, installed version, last result
#   melvyn/auto-update.sh now          check now, in the background
#
# A check asks GitHub for the last version that was built and tested there. When it is new:
#   1. your own commits are replayed on top of it, in a separate copy of the code;
#   2. the app is put together there (its interface is downloaded, or built if you changed the code),
#      started once on empty data, and dropped if it does not work;
#   3. it is installed once T3 Code Melvyn is closed, so a running chat is never cut.
# Changes you did not commit, or that touch the same lines as the new version, stop the update:
# nothing is lost, a notification tells you to ask your agent. No AI runs here.
# Log: ~/Library/Logs/t3code-melvyn-update.log
set -euo pipefail

# Run a check from a copy: the update replaces this file while bash is still reading it.
if [[ "${1:-}" == run && "${T3_UPDATE_COPY:-}" != 1 ]]; then
  copy="$(mktemp "${TMPDIR:-/tmp}/t3-update.XXXXXX")"
  cp "${BASH_SOURCE[0]}" "$copy"
  T3_UPDATE_COPY=1 T3_UPDATE_REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)" exec /bin/bash "$copy" run
fi

repo="${T3_UPDATE_REPO:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
source "$repo/melvyn/lib.sh"
url="${T3_UPDATE_URL:-https://github.com/Melvynx/t3code-custom.git}"
label="${T3_UPDATE_LABEL:-dev.melvynx.t3code-melvyn-update}"
plist="$HOME/Library/LaunchAgents/$label.plist"
logfile="$HOME/Library/Logs/t3code-melvyn-update.log"
domain="gui/$(id -u)"
staged="$cache/update"
work="$cache/update-code"
export GIT_TERMINAL_PROMPT=0

loaded() { launchctl print "$domain/$label" >/dev/null 2>&1; }
short() { printf '%.10s' "${1:-?}"; }

xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }

turn_off() {
  launchctl bootout "$domain/$label" 2>/dev/null || true
  for _ in $(seq 1 20); do loaded || break; sleep 0.5; done
  rm -f "$plist"
}

turn_on() {
  local at="$1"
  [[ "$at" =~ ^([01]?[0-9]|2[0-3]):[0-5][0-9]$ ]] || die "time must look like 12:30"
  [[ -d "$app" ]] || die "install the app first: melvyn/install.sh"
  record_base "$repo"
  git -C "$repo" rev-parse -q --verify refs/melvyn/base >/dev/null ||
    die "this folder is not based on Melvyn's branch any more, see « Existing install » in melvyn/README.md"
  turn_off
  mkdir -p "$(dirname "$plist")" "$(dirname "$logfile")"
  cat > "$plist" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>$(xml "$repo/melvyn/auto-update.sh")</string><string>run</string></array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOME</key><string>$(xml "$HOME")</string>
    <key>T3_APP_DIR</key><string>$(xml "$app_dir")</string>
    <key>T3_UPDATE_URL</key><string>$(xml "$url")</string>
    <key>T3_UPDATE_LABEL</key><string>$label</string>
    <key>T3_PREBUILT_URL</key><string>$(xml "$prebuilt")</string>
  </dict>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>$((10#${at%%:*}))</integer><key>Minute</key><integer>$((10#${at##*:}))</integer></dict>
  <key>RunAtLoad</key><true/>
  <key>Nice</key><integer>5</integer>
  <key>StandardOutPath</key><string>$(xml "$logfile")</string>
  <key>StandardErrorPath</key><string>$(xml "$logfile")</string>
</dict>
</plist>
XML
  plutil -lint -s "$plist" || die "could not write $plist"
  launchctl bootstrap "$domain" "$plist"
  loaded || die "macOS did not start the daily check"
  echo "Automatic updates are on, every day at $at and at login."
}

show_status() {
  local set=/usr/libexec/PlistBuddy
  if loaded; then
    printf 'Automatic updates: on, every day at %02d:%02d and at login\n' \
      "$($set -c 'Print :StartCalendarInterval:Hour' "$plist")" "$($set -c 'Print :StartCalendarInterval:Minute' "$plist")"
  else
    echo "Automatic updates: off"
  fi
  if [[ -d "$app" ]]; then
    echo "Installed: T3 Code $($set -c 'Print CFBundleShortVersionString' "$app/Contents/Info.plist"), commit $(short "$(cat "$state/installed" 2>/dev/null)")"
  else
    echo "Installed: nothing yet"
  fi
  ! kill -0 "$(cat "$cache/update.lock/pid" 2>/dev/null || echo 999999)" 2>/dev/null || echo "A check is running now."
  echo "Last result: $(cat "$state/last-result" 2>/dev/null || echo 'no check yet')"
}

log() { echo "[$(date '+%F %T')] $*"; }
result() { mkdir -p "$state"; log "$1"; echo "$(date '+%F %T') $1" > "$state/last-result"; }
notify() { osascript -e 'on run argv' -e 'display notification (item 1 of argv) with title "T3 Code Melvyn"' -e 'end run' "$1" >/dev/null 2>&1 || true; }
# Same problem with the same version: say it once, not every day.
notify_once() {
  [[ "$(cat "$state/notified" 2>/dev/null)" != "$1" ]] || return 0
  mkdir -p "$state"; echo "$1" > "$state/notified"; notify "$2"
}
clean_work() {
  git -C "$repo" worktree remove --force "$work" 2>/dev/null || rm -rf "$work"
  git -C "$repo" worktree prune
}

check() {
  local target="" date="" base head next tries depth=()
  export PATH="/usr/bin:/bin:/usr/sbin:/sbin"
  mkdir -p "$cache" "$state"
  # One check at a time. A lock left by a Mac that was turned off has no live process behind it.
  if ! mkdir "$cache/update.lock" 2>/dev/null; then
    if kill -0 "$(cat "$cache/update.lock/pid" 2>/dev/null || echo 999999)" 2>/dev/null; then log "already running"; return 0; fi
  fi
  echo $$ > "$cache/update.lock/pid"
  trap 'rm -rf "$cache/update.lock" "${BASH_SOURCE[0]}"' EXIT
  cd "$repo"

  # The network is often not back yet when the Mac wakes up.
  for _ in 1 2 3 4 5 6; do
    read -r target date < <(get_prebuilt_file ready 30 2>/dev/null) || true
    [[ -z "$target" ]] || break
    sleep 20
  done
  [[ "$target" =~ ^[0-9a-f]{40}$ && "$date" =~ ^[0-9]+$ ]] || { result "no network, next try at the next check"; return 0; }
  base="$(git rev-parse -q --verify refs/melvyn/base || true)"
  head="$(git rev-parse HEAD)"

  # Also true for a clone made while GitHub was still building a newer version.
  if [[ "$target" == "$base" ]] || (( date <= $(git log -1 --format=%ct "${base:-HEAD}") )); then
    if [[ "$(cat "$staged/commit" 2>/dev/null)" != "$head" || "$(cat "$state/installed" 2>/dev/null)" == "$head" ]]; then
      result "up to date"; return 0
    fi
    next="$head" # built by an earlier check, T3 Code was never closed since
  else
    log "new version $(short "$target")"
    if [[ -z "$base" ]] || ! git merge-base --is-ancestor "$base" "$head"; then
      result "new version not installed: this folder is not based on Melvyn's branch any more"
      notify_once "$target" "Une nouvelle version est sortie, mais ton dossier a changé de base. Demande à ton agent : « Mets à jour mon T3 Code Melvyn »."
      return 0
    fi
    if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
      result "new version not installed: changes that are not committed in $repo"
      notify_once "$target" "Une nouvelle version est sortie, mais tu as des modifications non enregistrées. Demande à ton agent d'en faire un commit."
      return 0
    fi
    # Three failed builds of the same version: wait for the next one.
    tries="$(grep -c "$target" "$state/failed" 2>/dev/null || true)"
    if (( ${tries:-0} >= 3 )); then
      result "new version $(short "$target") skipped, its build failed 3 times"; return 0
    fi
    [[ "$(git rev-parse --is-shallow-repository)" != true ]] || depth=(--depth 1)
    git fetch -q ${depth[@]+"${depth[@]}"} "$url" "$target"
    clean_work
    if [[ "$head" == "$base" ]]; then
      # Nothing to build here, so skip the 40,000 other files. install.sh takes them if it needs them.
      git worktree add -q --detach --no-checkout "$work" "$target"
      git -C "$work" sparse-checkout set --no-cone /package.json /melvyn/
      git -C "$work" reset -q --hard
    elif ! git worktree add -q --detach "$work" "$head" || ! GIT_COMMITTER_NAME="T3 Code Melvyn" GIT_COMMITTER_EMAIL="auto-update@localhost" \
      git -C "$work" -c core.hooksPath=/dev/null -c commit.gpgsign=false rebase -q --onto "$target" "$base"; then
      git -C "$work" rebase --abort 2>/dev/null || true
      clean_work
      result "new version not installed: your changes and the new version touch the same lines"
      notify_once "$target" "Une nouvelle version est sortie, mais elle touche aux mêmes endroits que tes modifications. Demande à ton agent : « Mets à jour mon T3 Code Melvyn »."
      return 0
    fi
    next="$(git -C "$work" rev-parse HEAD)"
    rm -rf "$staged"
    if ! "$work/melvyn/install.sh" --build "$staged"; then
      rm -rf "$staged"; clean_work
      echo "$target" >> "$state/failed"
      result "new version not installed: the build failed, your app did not change (see $logfile)"
      return 0
    fi
    clean_work
    # Your code moves to the new version now. --keep refuses to overwrite a file you are editing.
    if [[ "$(git rev-parse HEAD)" != "$head" ]] || ! git reset -q --keep "$next"; then
      rm -rf "$staged"
      result "new version not installed: the code changed during the build, next try at the next check"
      return 0
    fi
    git update-ref refs/melvyn/previous "$head"
    git update-ref refs/melvyn/base "$target"
  fi

  if running; then
    result "new version ready, waiting for T3 Code Melvyn to close"
    notify "Une mise à jour est prête. Quitte l'app avec ⌘Q quand tu veux, elle s'installe en quelques secondes."
  fi
  for _ in $(seq 1 4320); do
    # You installed something else in the meantime: yours wins.
    if [[ "$(git rev-parse HEAD)" != "$next" ]]; then rm -rf "$staged"; result "update dropped, the code changed since"; return 0; fi
    if ! running && "$staged/melvyn/install.sh" --swap "$staged"; then
      rm -rf "$staged"
      result "installed $(short "$next")"
      notify "Mise à jour installée. Tu peux rouvrir l'app."
      return 0
    fi
    sleep 10
  done
  result "new version ready, T3 Code Melvyn stayed open for 12 h"
}

case "${1:-status}" in
  on) turn_on "${2:-12:30}" ;;
  off) turn_off; echo "Automatic updates are off." ;;
  status) show_status ;;
  now) loaded || die "turn automatic updates on first: melvyn/auto-update.sh on"; launchctl kickstart "$domain/$label"; echo "Checking in the background, see melvyn/auto-update.sh status" ;;
  run) check ;;
  *) die "usage: melvyn/auto-update.sh on [HH:MM] | off | status | now" ;;
esac
