#!/usr/bin/env bash
# Open apps/web/dist in Chrome, served by the official T3 server of the tag in BASE. Linux only.
# .github/workflows/melvyn-build.yml runs it before it offers a version to the automatic updates.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$here/lib.sh"
tag="$(cat "$here/BASE")"
name="t3-${tag#v}-linux-x64"
work="$(mktemp -d "${TMPDIR:-/tmp}/t3-check.XXXXXX")"
trap 'rm -rf "$work"' EXIT
curl -fsSL --retry 3 "https://github.com/pingdotgg/t3code/releases/download/$tag/$name.tar.gz" | tar -xz -C "$work"
# The folder in the archive has a version in its name or not, depending on the release.
root="$(find "$work" -mindepth 1 -maxdepth 1 -type d | head -1)"
[[ -x "$root/t3" && -f "$root/client/index.html" ]] || die "the interface moved in the release of T3 Code $tag"
rm -rf "$root/client"
cp -R "$here/../apps/web/dist" "$root/client"
T3_BROWSER="${T3_BROWSER:-google-chrome}" smoke_test "$root/t3" || die "the interface does not open"
echo "the interface opens in Chrome"
