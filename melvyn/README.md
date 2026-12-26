# Melvyn's T3 Code

The `melvyn` branch is upstream [pingdotgg/t3code](https://github.com/pingdotgg/t3code) at the tag in `BASE`, plus Melvyn's interface. It is public at [Melvynx/t3code-custom](https://github.com/Melvynx/t3code-custom).

## What the branch changes

- Composer: add, input and send on one row (76 px instead of 112), model, effort and permissions in the row under the card, permissions always visible.
- Row under the composer: a tray tucked under the card (`.composer-context-tray` in `apps/web/src/index.css`).
- Sidebar: one line per thread, provider logo, icon-only colored status, only Archive on hover, nested sub-chats (`sidebar/subchatTree.ts`), empty projects hidden by default. "Group by status" in the filter menu replaces the project folders with status sections: Asking, Review (finished, not opened yet), Done, Working (`sidebar/sidebarStatusSections.ts`).
- Asking also lists a finished chat whose last reply asks you something in plain text, in French or English (`sidebar/replyAsksUser.ts`). It matches words, without any AI call, so it can miss a request or show one too many.
- Icons: Phosphor in place of Lucide through the `t3-interface-icons` Vite alias (`src/lib/interfaceIcons.ts`).
- Timeline: image reads rendered inline and clickable.

![The sidebar grouped by status, and the option in the filter menu](images/group-by-status.png)

## Install

`melvyn/install.sh` (macOS, Node.js 22+) builds the interface, puts it in the official app and installs `/Applications/T3 Code Melvyn.app` next to the official one. On a first install it also adds the theme, the settings in `settings/` and the `/sous-chat` skill. Data lives in `~/.t3-personal`. Existing settings and skills are kept.

Update: quit the app, then `git fetch --depth 1 origin melvyn && git reset --hard origin/melvyn && melvyn/install.sh`. The branch is rebased on every T3 release, so a plain `git pull` fails, and `reset --hard` drops local changes: commit yours on another branch first.

Uninstall: trash the app and `~/.t3-personal`.

## Install on Windows

`node melvyn/install-windows.mjs` (Windows 10/11, Node.js 22+, Git) does the same on Windows: `%LOCALAPPDATA%\Programs\T3 Code Melvyn`, a Start menu shortcut, and the same theme, settings, skill and `~/.t3-personal` data. Run it from a normal terminal, not from a shell inside a Store app: those write to a private copy of `AppData`.

- Clone in a short folder such as `C:\dev` and without the vendored `.repos`, whose paths are too long for Windows (commands in `.github/README.md`).
- The app comes from the official installer (checksum verified, stalled downloads resume). The web client is in `resources/server.asar` there, not in `app.asar` as on a Mac. Both archives are edited and packed again, the signed `.exe` and `.dll` files stay untouched.
- `desktop/windows.cjs` puts the app ID `dev.melvynx.t3code` on the shortcut at first launch, which Windows needs for notifications.
- Update: quit the app, then `git fetch --depth 1 origin melvyn`, `git reset --hard origin/melvyn` and `node melvyn/install-windows.mjs`. The same warning as on a Mac applies to local changes. The previous app is kept in `T3 Code Melvyn.previous`. `upgrade.sh` does not run on Windows.
- At first launch T3 Code itself adds the `t3` command: `~/.t3-personal/bin` in the user `PATH`.
- Uninstall: delete both folders, the shortcut, `~/.t3-personal` and its `PATH` entry.

## Desktop app

`build-app.sh <tag> <dir>` builds `T3 Code.app` from the official release zip: app.asar unpacked, `patch-desktop.mjs` applied (userdata `~/.t3-personal`, no auto-update, window name, sub-chat IPC from `desktop/`), web client replaced by `apps/web/dist`, bundle id `dev.melvynx.t3code`, ad-hoc signature.

## Theme

`themes/claude-code.json` is the Claude Code theme (dark, `#191919` canvas, `#68a9ee` accent). `install.sh` copies it to `~/.t3-personal/userdata/themes/` and fills in the machine ID. It can also be imported in Settings → Appearance.

## Daily upgrade

Melvyn's own job, not for other machines: it pushes to this repo and runs Claude without permission prompts.

`upgrade.sh` runs every day at 16:00 Paris through `~/Library/LaunchAgents/dev.melvynx.t3code-upgrade.plist`, log in `~/Library/Logs/t3code-upgrade.log`. When a newer stable release exists it rebases this branch on it (Claude resolves conflicts), builds and tests the web client, pushes, builds the app and installs it once T3 Code is closed. The previous app is kept in `~/Library/Caches/t3code-custom/backups` (last three). T3 Code also runs `upgrade.sh --if-stale` at launch (patched `boot.cjs`), so a Mac that was off or asleep at 16:00 still gets its check, at most once per 20 h. Run `melvyn/upgrade.sh --force` to rebuild and reinstall now.
