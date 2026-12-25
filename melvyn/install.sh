#!/usr/bin/env bash
# Build and install Melvyn's T3 Code on a Mac, next to the official app.
#   melvyn/install.sh            build, install, add the theme, the settings and the /sous-chat skill
# Update steps are in melvyn/README.md. It never touches the official T3 Code or its data (~/.t3):
#   app   /Applications/T3 Code Melvyn.app   (T3_APP_DIR to change the folder)
#   data  ~/.t3-personal                     (existing settings are kept)
#   skill ~/.claude/skills and ~/.codex/skills (an existing sous-chat skill is kept)
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/.." && pwd)"
app="${T3_APP_DIR:-/Applications}/T3 Code Melvyn.app"
data="$HOME/.t3-personal/userdata"
backups="$HOME/Library/Caches/t3code-custom/backups"
die() { echo "ERROR: $*" >&2; exit 1; }

[[ "$(uname -s)" == Darwin ]] || die "this script is macOS only. On Windows, run: node melvyn/install-windows.mjs. On Linux, install the official T3 Code and import melvyn/themes/claude-code.json."
command -v node >/dev/null || die "Node.js 22 or newer is required: https://nodejs.org"
(( $(node -p 'process.versions.node.split(".")[0]') >= 22 )) || die "Node.js 22 or newer is required, found $(node -v)"
running() { pgrep -f "$app/Contents/MacOS/" >/dev/null; }
! running || die "quit T3 Code Melvyn first, then run this again"

cd "$repo"
# Without this, Corepack waits for a "y" that an agent never sees.
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CI=true
want="$(node -p 'require("./package.json").packageManager')"
if command -v pnpm >/dev/null; then pnpm=(pnpm); else pnpm=(npx -y "$want"); fi

echo "1/4 dependencies"
# Only the web interface and what it needs, not the mobile app.
"${pnpm[@]}" install --frozen-lockfile --filter . --filter "@t3tools/web..."
echo "2/4 interface"
"${pnpm[@]}" --filter @t3tools/web build
echo "3/4 app"
staged="$(mktemp -d "${TMPDIR:-/tmp}/t3-staged.XXXXXX")"
trap 'rm -rf "$staged"' EXIT
"$here/build-app.sh" "$(cat "$here/BASE")" "$staged"
! running || die "quit T3 Code Melvyn first, then run this again"
if [[ -e "$app" ]]; then
  mkdir -p "$backups"
  mv "$app" "$backups/T3 Code Melvyn $(date +%Y%m%d-%H%M%S).app"
fi
mkdir -p "$(dirname "$app")"
ditto "$staged/T3 Code.app" "$app"

echo "4/4 theme, settings, skill"
mkdir -p "$data/themes"
# The theme hides the machine icon of local threads, so it needs this Mac's ID. T3 keeps an existing one.
[[ -s "$data/environment-id" ]] || uuidgen | tr '[:upper:]' '[:lower:]' | tr -d '\n' > "$data/environment-id"
theme="$data/themes/claude-code.json"
if [[ -f "$theme" ]]; then cp "$theme" "$theme.bak"; fi
sed "s/__LOCAL_ENVIRONMENT_ID__/$(tr -d '[:space:]' < "$data/environment-id")/" "$here/themes/claude-code.json" > "$theme"
if [[ ! -e "$data/settings.json" ]]; then
  now="$(date -u +%Y-%m-%dT%H:%M:%S.000Z)"
  sed "s/__NOW__/$now/g" "$here/settings/settings.json" > "$data/settings.json"
fi
[[ -e "$data/client-settings.json" ]] || cp "$here/settings/client-settings.json" "$data/client-settings.json"
for skills in "$HOME/.claude/skills" "$HOME/.codex/skills"; do
  [[ -d "$(dirname "$skills")" ]] || continue
  [[ -e "$skills/sous-chat" || -L "$skills/sous-chat" ]] && continue
  mkdir -p "$skills"
  cp -R "$here/skills/sous-chat" "$skills/sous-chat"
done
echo "Done: $app"
