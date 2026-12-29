# Shared by install.sh and auto-update.sh. Source it, do not run it.

app_dir="${T3_APP_DIR:-}"
if [[ -z "$app_dir" ]]; then
  # A standard account cannot write in /Applications.
  if [[ -w /Applications ]]; then app_dir=/Applications; else app_dir="$HOME/Applications"; fi
fi
app="$app_dir/T3 Code Melvyn.app"
data="$HOME/.t3-personal/userdata"
state="$HOME/.t3-personal/melvyn"          # what is installed, checksums of the files we wrote
cache="$HOME/Library/Caches/t3code-custom" # Node.js, updates waiting to be installed, previous app
backups="$cache/backups"
# Interfaces built and tested by .github/workflows/melvyn-build.yml: web-<commit>.tar.gz, and a file named
# "ready" with the last good commit and its date.
prebuilt="${T3_PREBUILT_URL:-https://github.com/Melvynx/t3code-custom/releases/download/interface}"
# GitHub keeps answering an old "Not Found" for a while after a file is published: the date avoids it.
get_prebuilt_file() { curl -fsSL --retry 3 -m "$2" "$prebuilt/$1?$(date +%s)"; }

die() { echo "ERROR: $*" >&2; exit 1; }
running() { pgrep -f "$app/Contents/MacOS/" >/dev/null; }
free_gb() { df -g "$HOME" | awk 'NR==2 {print $4}'; }

# Put the exact Node.js the repo asks for first in PATH. It is downloaded from nodejs.org into our cache,
# so nothing has to be installed on the Mac and the daily update never depends on nvm, Homebrew or a shell.
use_node() {
  local repo="$1" version arch name dir tmp
  version="$(sed -nE 's/^[[:space:]]*"node":[[:space:]]*"([0-9]+\.[0-9]+\.[0-9]+)".*/\1/p' "$repo/package.json" | head -1)"
  version="${version:-26.14.0}"
  arch="$(uname -m)"; [[ "$arch" == arm64 ]] || arch=x64
  name="node-v$version-darwin-$arch"
  dir="$cache/$name"
  if [[ ! -x "$dir/bin/node" ]]; then
    mkdir -p "$cache"
    tmp="$(mktemp -d "$cache/node.XXXXXX")"
    if curl -fsSL --retry 3 -o "$tmp/$name.tar.gz" "https://nodejs.org/dist/v$version/$name.tar.gz" &&
      curl -fsSL --retry 3 -o "$tmp/sums" "https://nodejs.org/dist/v$version/SHASUMS256.txt" &&
      (cd "$tmp" && grep " $name.tar.gz\$" sums | shasum -a 256 -c - >/dev/null) &&
      tar -xzf "$tmp/$name.tar.gz" -C "$tmp"; then
      rm -rf "$dir" "$cache"/node-v*
      mv "$tmp/$name" "$dir"
    fi
    rm -rf "$tmp"
  fi
  if [[ -x "$dir/bin/node" ]]; then
    export PATH="$dir/bin:$PATH"
  else
    command -v node >/dev/null && (( $(node -v | tr -dc '0-9.' | cut -d. -f1) >= 22 )) ||
      die "could not download Node.js $version from nodejs.org, and there is no Node.js 22 or newer on this Mac"
    echo "Node.js $version could not be downloaded, using $(node -v)"
  fi
}

# Start a T3 server on empty data, without any window, and load its first page: smoke_test <command of the server>
smoke_test() {
  local tmp port pid ok=1
  tmp="$(mktemp -d "${TMPDIR:-/tmp}/t3-smoke.XXXXXX")"
  port="$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{process.stdout.write(String(s.address().port));s.close()})')"
  T3CODE_HOME="$tmp" T3CODE_TELEMETRY_ENABLED=false "$@" serve "$tmp" \
    --base-dir "$tmp" --host 127.0.0.1 --port "$port" --no-browser >"$tmp/log" 2>&1 &
  pid=$!
  for _ in $(seq 1 60); do
    if curl -fsS -m 2 "http://127.0.0.1:$port/" 2>/dev/null | grep -q 'id="root"'; then ok=0; break; fi
    kill -0 "$pid" 2>/dev/null || break
    sleep 1
  done
  # On GitHub, check-web.sh also opens the page in Chrome: a blank window must not reach anyone.
  if (( ok == 0 )) && [[ -n "${T3_BROWSER:-}" ]]; then
    "$T3_BROWSER" --headless=new --disable-gpu --user-data-dir="$tmp/chrome" --virtual-time-budget=15000 \
      --dump-dom "http://127.0.0.1:$port/" 2>/dev/null > "$tmp/page.html" || true
    grep -q 'data-slot=' "$tmp/page.html" || { ok=1; echo "the page stays blank" >&2; }
  fi
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  (( ok == 0 )) || tail -20 "$tmp/log" >&2
  rm -rf "$tmp"
  return "$ok"
}

sum_of() { shasum -a 256 "$1" | cut -d' ' -f1; }

# Copy a file we ship, unless it was changed on this Mac since we wrote it.
# $3 = replace | keep: what to do with a file from before checksums were recorded.
ship_file() {
  local src="$1" dst="$2" unknown="$3" sums="$state/files" known
  mkdir -p "$state" "$(dirname "$dst")"; touch "$sums"
  known="$(awk -F'\t' -v f="$dst" '$2 == f {print $1}' "$sums")"
  if [[ -e "$dst" ]]; then
    if [[ -n "$known" && "$(sum_of "$dst")" != "$known" ]]; then echo "kept your version of $dst"; return 0; fi
    if [[ -z "$known" && "$(sum_of "$dst")" != "$(sum_of "$src")" ]]; then
      [[ "$unknown" == replace ]] || return 0
      cp "$dst" "$dst.bak"
    fi
  fi
  cp "$src" "$dst"
  awk -F'\t' -v f="$dst" '$2 != f' "$sums" > "$sums.new"
  printf '%s\t%s\n' "$(sum_of "$dst")" "$dst" >> "$sums.new"
  mv "$sums.new" "$sums"
}

# Remove a folder we shipped under an old name. It stays, and this fails, when a file in it is not the one we wrote.
retire_dir() {
  local dir="$1" sums="$state/files" file known
  [[ ! -L "$dir" ]] || return 1
  [[ -d "$dir" ]] || return 0
  touch "$sums"
  while IFS= read -r file; do
    known="$(awk -F'\t' -v f="$file" '$2 == f {print $1}' "$sums")"
    [[ -n "$known" && "$(sum_of "$file")" == "$known" ]] || { echo "kept your version of $dir"; return 1; }
  done < <(find "$dir" ! -type d ! -name .DS_Store)
  rm -rf "$dir"
  awk -F'\t' -v d="$dir/" 'index($2, d) != 1' "$sums" > "$sums.new"
  mv "$sums.new" "$sums"
}

# Remember which commit of Melvyn's branch this checkout is based on: local commits come after it.
# auto-update.sh needs it to replay them, because the branch is rebased on every T3 release.
record_base() {
  local repo="$1" cloned=refs/remotes/origin/melvyn
  # An automatic update already recorded a newer one.
  if git -C "$repo" merge-base --is-ancestor refs/melvyn/base HEAD 2>/dev/null &&
    git -C "$repo" merge-base --is-ancestor "$cloned" refs/melvyn/base 2>/dev/null; then return 0; fi
  if git -C "$repo" merge-base --is-ancestor "$cloned" HEAD 2>/dev/null; then
    git -C "$repo" update-ref refs/melvyn/base "$cloned"
  fi
}
