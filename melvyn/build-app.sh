#!/usr/bin/env bash
# Build Melvyn's "T3 Code.app" from an official release and this checkout's web client.
# Usage: melvyn/build-app.sh <tag, e.g. v0.1.17> <output dir>
# The official app keeps its Electron shell, server and permissions. On top of it:
#   - app.asar is unpacked so the patches below can be applied (its fuses allow a plain folder);
#   - userdata lives in ~/.t3-personal, auto-update is off, the app is named "T3 Code", without "(Beta)";
#   - the sub-chat tree IPC (relations.cjs + preload bridge) is added;
#   - the web client is replaced by apps/web/dist from this checkout (build it first);
#   - bundle id dev.melvynx.t3code, ad-hoc signature.
set -euo pipefail

tag="${1:?tag required}"
out="${2:?output dir required}"
version="${tag#v}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/.." && pwd)"
client="$repo/apps/web/dist"

[[ -f "$client/index.html" ]] || { echo "missing $client, build the web app first" >&2; exit 1; }

work="$(mktemp -d "${TMPDIR:-/tmp}/t3-build.XXXXXX")"
trap 'rm -rf "$work"' EXIT

echo "download $tag"
arch="$(uname -m)"
[[ "$arch" == arm64 ]] || arch=x64
name="T3-Code-${version}-${arch}.zip"
zip="${T3_ZIP_CACHE:-$work}/$name"
if [[ ! -f "$zip" ]]; then
  # -sS: a progress bar fills the log of an agent or of the daily update.
  curl -fsSL --retry 3 -o "$zip.part" "https://github.com/pingdotgg/t3code/releases/download/$tag/$name"
  rm -f "$(dirname "$zip")"/T3-Code-*.zip
  mv "$zip.part" "$zip"
fi
ditto -x -k "$zip" "$work/unzipped"
src="$(find "$work/unzipped" -maxdepth 1 -name '*.app' | head -1)"
[[ -n "$src" ]] || { echo "no .app in the release zip" >&2; exit 1; }

app="$work/T3 Code.app"
mv "$src" "$app"
res="$app/Contents/Resources"

echo "unpack app.asar"
npx -y --loglevel=error @electron/asar extract "$res/app.asar" "$res/app"
rm -rf "$res/app.asar" "$res/app.asar.unpacked" "$res/app-update.yml"

echo "patch desktop"
node "$here/patch-desktop.mjs" "$res/app/apps/desktop/dist-electron"

echo "replace web client"
rm -rf "$res/app/apps/server/dist/client"
cp -R "$client" "$res/app/apps/server/dist/client"

plist="$app/Contents/Info.plist"
/usr/libexec/PlistBuddy \
  -c "Set :CFBundleIdentifier dev.melvynx.t3code" \
  -c "Set :CFBundleDisplayName T3 Code" \
  "$plist"
# The menu bar shows CFBundleName ("T3 Code (Beta)" upstream). Electron looks for its helpers under that
# name, so they are renamed with it: the app does not start otherwise.
old="$(/usr/libexec/PlistBuddy -c 'Print CFBundleName' "$plist")"
if [[ "$old" != "T3 Code" ]]; then
  /usr/libexec/PlistBuddy -c "Set :CFBundleName T3 Code" "$plist"
  for helper in "$app/Contents/Frameworks/$old Helper"*.app; do
    kind="$(basename "$helper" .app)"; kind="${kind#"$old"}"
    /usr/libexec/PlistBuddy -c "Set :CFBundleExecutable T3 Code$kind" -c "Set :CFBundleDisplayName T3 Code$kind" "$helper/Contents/Info.plist"
    mv "$helper/Contents/MacOS/$old$kind" "$helper/Contents/MacOS/T3 Code$kind"
    mv "$helper" "$app/Contents/Frameworks/T3 Code$kind.app"
  done
fi
/usr/libexec/PlistBuddy -c "Delete :ElectronAsarIntegrity" "$plist" 2>/dev/null || true

echo "sign"
xattr -cr "$app"
# macOS sometimes answers "internal error in Code Signing subsystem": the second try passes.
codesign --force --deep --sign - "$app" || { sleep 5; codesign --force --deep --sign - "$app"; }

got="$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$plist")"
[[ "$got" == "$version" ]] || { echo "built version $got, expected $version" >&2; exit 1; }

mkdir -p "$out"
rm -rf "$out/T3 Code.app"
ditto "$app" "$out/T3 Code.app"
echo "built $out/T3 Code.app ($version)"
