#!/usr/bin/env bash
# Build and install Melvyn's T3 Code on a Mac, next to the official app.
#   melvyn/install.sh                 build, test, install, add the theme, the settings and the /sous-chat skill
#   melvyn/install.sh --build <dir>   build and test into <dir>, install nothing (T3 Code can stay open)
#   melvyn/install.sh --swap <dir>    install what --build left in <dir>
# auto-update.sh calls --build and --swap of the NEW version: keep both working.
# It needs macOS and Git only, and never touches the official T3 Code or its data (~/.t3):
#   app   /Applications/T3 Code Melvyn.app   (~/Applications if it is read-only; T3_APP_DIR to choose)
#   data  ~/.t3-personal                     (existing settings are kept)
#   skill ~/.claude/skills and ~/.codex/skills (a sous-chat skill you changed is kept)
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/.." && pwd)"
source "$here/lib.sh"

[[ "$(uname -s)" == Darwin ]] || die "the app build is macOS only. Elsewhere, install the official T3 Code and import melvyn/themes/claude-code.json."

need_gb() { (( $(free_gb) >= $1 )) || die "$1 GB of free disk space are needed, this Mac has $(free_gb) GB"; }

# The interface of this exact commit, when nothing was changed here (T3_FROM_SOURCE=1 to always build it).
get_prebuilt() {
  local got
  [[ -z "${T3_FROM_SOURCE:-}" && -z "$(git status --porcelain --untracked-files=no)" ]] || return 1
  got="$(mktemp -d "${TMPDIR:-/tmp}/t3-web.XXXXXX")"
  if curl -fsL --retry 3 -o "$got/web.tar.gz" "$prebuilt/web-$(git rev-parse HEAD).tar.gz" &&
    tar -xzf "$got/web.tar.gz" -C "$got" && [[ -f "$got/dist/index.html" ]]; then
    rm -rf apps/web/dist
    mkdir -p apps/web
    mv "$got/dist" apps/web/dist
    rm -rf "$got"
    return 0
  fi
  rm -rf "$got"
  return 1
}

build() {
  local out="$1" want
  need_gb 3
  cd "$repo"
  echo "1/4 tools"
  use_node "$repo"
  export npm_config_cache="$cache/npm" T3_ZIP_CACHE="$cache"
  echo "2/4 interface"
  if get_prebuilt; then
    echo "downloaded, already built and tested"
  else
    echo "building it here, this takes a few minutes"
    need_gb 8
    [[ "$(git config --bool core.sparseCheckout || true)" != true ]] || git sparse-checkout disable
    # Without this, Corepack waits for a "y" that an agent never sees.
    export COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CI=true
    want="$(sed -nE 's/.*"packageManager":[[:space:]]*"([^"+]+).*/\1/p' package.json)"
    # Only the web interface and what it needs, not the mobile app.
    npx -y "$want" install --frozen-lockfile --filter . --filter "@t3tools/web..."
    npx -y "$want" --filter @t3tools/web build
  fi
  echo "3/4 app"
  mkdir -p "$out"
  rm -f "$out/commit"
  "$here/build-app.sh" "$(cat "$here/BASE")" "$out"
  smoke_test "$out/T3 Code.app" || die "the new app does not start, nothing was installed"
  rm -rf "$out/melvyn"
  cp -R "$here" "$out/melvyn"
  git rev-parse HEAD > "$out/commit"
  echo "app built and tested"
}

swap() {
  local from="$1" new="$app_dir/.T3 Code Melvyn.new.app" theme skills
  [[ -f "$from/commit" ]] || die "nothing built in $from"
  ! running || die "quit T3 Code Melvyn first, then run this again"
  echo "4/4 install"
  mkdir -p "$app_dir" "$backups" "$state"
  rm -rf "$new"
  ditto "$from/T3 Code.app" "$new"
  if [[ -e "$app" ]]; then
    # Keep the previous app only.
    rm -rf "$backups/T3 Code Melvyn"*.app
    mv "$app" "$backups/T3 Code Melvyn $(date +%Y%m%d-%H%M%S).app"
  fi
  mv "$new" "$app"
  cp "$from/commit" "$state/installed"

  mkdir -p "$data/themes"
  # The theme hides the machine icon of local threads, so it needs this Mac's ID. T3 keeps an existing one.
  [[ -s "$data/environment-id" ]] || uuidgen | tr '[:upper:]' '[:lower:]' | tr -d '\n' > "$data/environment-id"
  theme="$(mktemp "${TMPDIR:-/tmp}/t3-theme.XXXXXX")"
  sed "s/__LOCAL_ENVIRONMENT_ID__/$(tr -d '[:space:]' < "$data/environment-id")/" "$here/themes/claude-code.json" > "$theme"
  ship_file "$theme" "$data/themes/claude-code.json" replace
  rm -f "$theme"
  if [[ ! -e "$data/settings.json" ]]; then
    sed "s/__NOW__/$(date -u +%Y-%m-%dT%H:%M:%S.000Z)/g" "$here/settings/settings.json" > "$data/settings.json"
  fi
  [[ -e "$data/client-settings.json" ]] || cp "$here/settings/client-settings.json" "$data/client-settings.json"
  for skills in "$HOME/.claude/skills" "$HOME/.codex/skills"; do
    [[ -d "$(dirname "$skills")" && ! -L "$skills/sous-chat" ]] || continue
    (cd "$here/skills/sous-chat" && find . -type f) | while read -r file; do
      ship_file "$here/skills/sous-chat/$file" "$skills/sous-chat/${file#./}" keep
    done
  done
  echo "Done: $app"
}

case "${1:-}" in
  --build) build "${2:?folder required}" ;;
  --swap) swap "${2:?folder required}" ;;
  "")
    ! running || die "quit T3 Code Melvyn first, then run this again"
    staged="$(mktemp -d "${TMPDIR:-/tmp}/t3-staged.XXXXXX")"
    trap 'rm -rf "$staged"' EXIT
    build "$staged"
    swap "$staged"
    record_base "$repo"
    ;;
  *) die "unknown option $1" ;;
esac
