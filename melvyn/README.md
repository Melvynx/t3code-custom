# Melvyn's T3 Code

The `melvyn` branch is upstream [pingdotgg/t3code](https://github.com/pingdotgg/t3code) at the tag in `BASE`, plus Melvyn's interface. It is backed up privately at [Melvynx/t3code-custom](https://github.com/Melvynx/t3code-custom).

## What the branch changes

- Composer: add, input and send on one row (76 px instead of 112), model, effort and permissions in the row under the card, permissions always visible.
- Row under the composer: a tray tucked under the card (`.composer-context-tray` in `apps/web/src/index.css`).
- Sidebar: one line per thread, provider logo, icon-only colored status, only Settle on hover, nested sub-chats (`sidebar/subchatTree.ts`), empty projects hidden by default.
- Icons: Phosphor in place of Lucide through the `t3-interface-icons` Vite alias (`src/lib/interfaceIcons.ts`).
- Timeline: image reads rendered inline and clickable.

## Desktop app

`build-app.sh <tag> <dir>` builds `T3 Code.app` from the official release zip: app.asar unpacked, `patch-desktop.mjs` applied (userdata `~/.t3-personal`, no auto-update, window name, sub-chat IPC from `desktop/`), web client replaced by `apps/web/dist`, bundle id `dev.melvynx.t3code`, ad-hoc signature.

## Theme

`themes/claude-code.json` is the Claude Code theme (dark, `#191919` canvas, `#68a9ee` accent). Import it in Settings → Appearance, or copy it to `~/.t3-personal/userdata/themes/`.

## Daily upgrade

`upgrade.sh` runs every day at 16:00 Paris through `~/Library/LaunchAgents/dev.melvynx.t3code-upgrade.plist`, log in `~/Library/Logs/t3code-upgrade.log`. When a newer stable release exists it rebases this branch on it (Claude resolves conflicts), builds and tests the web client, pushes, builds the app and installs it once T3 Code is closed. The previous app is kept in `~/Library/Caches/t3code-custom/backups` (last three). T3 Code also runs `upgrade.sh --if-stale` at launch (patched `boot.cjs`), so a Mac that was off or asleep at 16:00 still gets its check, at most once per 20 h. Run `melvyn/upgrade.sh --force` to rebuild and reinstall now.
