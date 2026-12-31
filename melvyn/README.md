# Melvyn's T3 Code

The `melvyn` branch is upstream [pingdotgg/t3code](https://github.com/pingdotgg/t3code) at the tag in `BASE`, plus Melvyn's interface. It is public at [Melvynx/t3code-custom](https://github.com/Melvynx/t3code-custom).

## What the branch changes

- Composer: add, input and send on one row (76 px instead of 112), model and effort in the row under the card. Permissions show there only when a chat is not in full access; the model picker changes them.
- Stash: the tab above the card is a stack icon with a count and lines up with the row under it. Its menu shows the Restore and Delete keys, the full text of a cut prompt on hover, and a deleted prompt can be undone for 10 seconds.
- Row under the composer: a tray tucked under the card (`.composer-context-tray` in `apps/web/src/index.css`). The menus and banners above the card share its width, fill, radius and shadow (`ComposerBanner.tsx`), and menu text starts on the same line. The row always names the machine, except on a narrow window, so it is never empty in a folder without Git.
- Sidebar: one line per thread, one provider logo, icon-only colored status, only Archive on hover, every chat an agent launches listed as a sub-chat under the one that launched it, in a tree of any depth across projects and machines, delegated tasks included while they work (`sidebar/subchatThreads.ts`), with an arrow that hides them and leaves a count by status (`sidebar/subchatTree.ts`), empty projects hidden by default. "Group by status" in the filter menu replaces the project folders with status sections: Asking, Review (finished, not opened yet), Done, Working (`sidebar/sidebarStatusSections.ts`).
- Asking also lists a finished chat whose last reply asks you something in plain text, in French or English (`sidebar/replyAsksUser.ts`). It matches words, without any AI call, so it can miss a request or show one too many. A tree of sub-chats stays in Working while one of them works, and moves to Asking or Review when all have stopped; an approval, a question to answer in T3 or a failure brings it to Asking at once (`sidebar/sidebarStatusSections.ts`).
- Icons: Rounded Lucide icons with stronger strokes at small sizes, matching panel buttons on both sides, and the original project colors and provider logos.
- Timeline: image reads rendered inline and clickable.
- Dictation: [TinyASR](https://github.com/dkaraush/tinyasr), Telegram's open source model, as one more choice in Settings → Voice → Transcribe with (`apps/web/src/speech/tinyAsr/`). It runs in the app itself, in WebAssembly, so it also works for chats on a server, and it writes in the message field while you speak: the last words stay in gray italics until they are sure, and you can edit, move the caret or select at the same time, since dictation goes on after its own words (`speech/liveDictation.ts`). The row under the text shows your voice and a Stop button, like Claude, with every engine. French, English, German, Spanish, Italian and Portuguese; "Auto" listens for your computer's languages, English and French. The models (67 MB) are downloaded once from a fixed version, checked against their SHA-256 and kept on the device. The default engine does not change. To update it, change the WebAssembly in `vendor/`, the source URLs and the checksums in `models.ts` together.

![The sidebar grouped by status, and the option in the filter menu](images/group-by-status.png)

![Sub-chats under the chat that created them, on two levels, one tree hidden behind its count](images/sub-chats.png)

## Install

Paste this into Claude Code or Codex: `Lance le skill ai.melvynx.dev/p/t3`. The agent installs everything, turns on the updates and checks the result with you.

By hand, on a Mac with Git and 5 GB free:

```bash
git clone --depth 1 https://github.com/Melvynx/t3code-custom ~/t3code-melvyn
cd ~/t3code-melvyn && melvyn/install.sh && melvyn/auto-update.sh on
```

`install.sh` takes the interface of this commit already built by GitHub, puts it in the official app, starts the result once on empty data and installs `/Applications/T3 Code Melvyn.app` next to the official one (`~/Applications` when the first is read-only). It downloads its own Node.js. On a first install it also adds the theme, the settings in `settings/` and the `/sub-chat` skill, which an agent also picks up when you ask for a separate chat or want to follow the work yourself; internal work such as audits, tests and research goes to its own subagents. Data lives in `~/.t3-personal`. Existing settings, and a theme or skill you changed, are kept.

If you changed the code, the interface is built on your Mac instead: a few minutes, 8 GB free.

## Automatic updates

`melvyn/auto-update.sh on [HH:MM] | off | status | now`. A LaunchAgent looks for a new version every day (12:30 by default) and at login.

- Only versions whose interface was built and opened in a browser by GitHub are offered (`.github/workflows/melvyn-build.yml`).
- The new app is tested on your Mac too, then installed once T3 Code Melvyn is closed. The previous one stays in `~/Library/Caches/t3code-custom/backups`.
- Your commits are replayed on top of the new version. Uncommitted changes, or changes to the same lines, stop the update: your code and your app stay as they are, and a notification tells you.
- It means your Mac runs new code from this repo without asking you each time. Turn it off if you prefer to update by hand.

Log: `~/Library/Logs/t3code-melvyn-update.log`.

## Existing install

The branch is rebased on every T3 release, so a plain `git pull` fails. In the cloned folder:

- Nothing changed in the code: `git fetch --depth 1 origin melvyn && git reset --hard origin/melvyn`.
- You changed the code: commit everything, then replay your commits, which start after the version you cloned:

  ```bash
  old="$(git rev-parse -q --verify refs/melvyn/base || git rev-parse origin/melvyn)"
  git branch "avant-mise-a-jour-$(date +%Y%m%d-%H%M)"
  git fetch --depth 1 origin melvyn
  git rebase --onto origin/melvyn "$old"
  ```

  On a conflict, keep both the new behaviour and the change of the person, and ask them when the two cannot live together.

Then quit the app and run `melvyn/install.sh && melvyn/auto-update.sh on`.

## Uninstall

`melvyn/auto-update.sh off`, then move the app, `~/t3code-melvyn`, `~/.t3-personal` (your chats) and `~/Library/Caches/t3code-custom` to the Trash.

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

## Settings

`settings/` holds Melvyn's own T3 settings: `settings.json` for the server (theme, thread groups, favorite models) and `client-settings.json` for the app (sidebar, composer, diffs, thread details). `install.sh` copies them on a first install only, so an existing install keeps its own. Shortcuts are T3's defaults. Left out on purpose: accounts, tokens, folders, microphones, and what the app stores for each device, such as "Group by status" (filter menu) and the dictation engine (Settings → Voice).

## Daily upgrade

Melvyn's own job, not for other machines: it pushes to this repo and runs Claude without permission prompts. Everyone else uses `auto-update.sh`.

`upgrade.sh` runs every day at 16:00 Paris through `~/Library/LaunchAgents/dev.melvynx.t3code-upgrade.plist`, log in `~/Library/Logs/t3code-upgrade.log`. When a newer stable release exists it rebases this branch on it (Claude resolves conflicts), builds and tests the web client, pushes, builds the app and installs it once T3 Code is closed. The previous app is kept in `~/Library/Caches/t3code-custom/backups` (last three). T3 Code also runs `upgrade.sh --if-stale` at launch (patched `boot.cjs`), so a Mac that was off or asleep at 16:00 still gets its check, at most once per 20 h. Run `melvyn/upgrade.sh --force` to rebuild and reinstall now.
