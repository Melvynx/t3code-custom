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
[[ -f "$work/$name/client/index.html" ]] || die "the interface moved in the release of T3 Code $tag"
rm -rf "$work/$name/client"
cp -R "$here/../apps/web/dist" "$work/$name/client"
T3_BROWSER="${T3_BROWSER:-google-chrome}" smoke_test "$work/$name/t3" || die "the interface does not open"
echo "the interface opens in Chrome"
