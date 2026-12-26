#!/usr/bin/env bash
# Build the web interface of this checkout into apps/web/dist. Needs the Node.js of package.json in PATH.
# Used by install.sh when nothing is prebuilt, and by .github/workflows/melvyn-build.yml.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# Without this, Corepack waits for a "y" that an agent never sees.
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CI=true
pnpm="$(sed -nE 's/.*"packageManager":[[:space:]]*"([^"+]+).*/\1/p' package.json)"
# Only the web interface and what it needs, not the mobile app.
npx -y "$pnpm" install --frozen-lockfile --filter . --filter "@t3tools/web..."
npx -y "$pnpm" --filter @t3tools/web build
# Debugging files, more than half of the download.
find apps/web/dist -name '*.map' -delete
