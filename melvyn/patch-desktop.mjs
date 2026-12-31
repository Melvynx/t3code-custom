// Apply Melvyn's desktop patches to an unpacked official dist-electron folder.
// Every patch checks its anchor first, so an upstream change fails the build instead of shipping silently.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const dir = process.argv[2];
if (!dir) throw new Error("usage: patch-desktop.mjs <dist-electron dir>");
const here = NodePath.dirname(NodeURL.fileURLToPath(import.meta.url));

function patch(file, edit) {
  const path = NodePath.join(dir, file);
  const before = NodeFS.readFileSync(path, "utf8");
  const after = edit(before);
  if (after === before) throw new Error(`${file}: patch changed nothing`);
  NodeFS.writeFileSync(path, after);
  console.log(`patched ${file}`);
}

function replaceOnce(text, from, to, file) {
  const count = text.split(from).length - 1;
  if (count !== 1)
    throw new Error(`${file}: expected 1 match for ${JSON.stringify(from)}, found ${count}`);
  return text.replace(from, to);
}

// Daily upgrade check at launch, in case the Mac was off at the 16:00 launchd run.
// Detached so it survives the app quitting (the install waits for T3 Code to close).
// Only in the builds of upgrade.sh, never in the ones of install.sh.
const LAUNCH_CHECK =
  process.env.T3_LAUNCH_CHECK !== "1"
    ? ""
    : `try {
  const os = require('node:os'), path = require('node:path'), fs = require('node:fs');
  const script = path.join(os.homedir(), 'Developer/opensource/t3code/melvyn/upgrade.sh');
  if (fs.existsSync(script)) {
    const out = fs.openSync(path.join(os.homedir(), 'Library/Logs/t3code-upgrade.log'), 'a');
    require('node:child_process').spawn('/bin/bash', [script, '--if-stale'], { detached: true, stdio: ['ignore', out, out], env: { HOME: os.homedir(), USER: os.userInfo().username, LANG: 'en_US.UTF-8', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' } }).unref();
  }
} catch {}`;

// Own taskbar and notification identity on Windows, where the bundle ID of build-app.sh does not exist.
const WINDOWS_IDENTITY =
  // oxlint-disable-next-line t3code/no-global-process-runtime -- The app is patched on the PC it runs on.
  process.platform !== "win32"
    ? ""
    : `process.env.T3CODE_DESKTOP_APP_USER_MODEL_ID = 'dev.melvynx.t3code';
require("./windows.cjs");`;
if (WINDOWS_IDENTITY)
  NodeFS.copyFileSync(
    NodePath.join(here, "desktop/windows.cjs"),
    NodePath.join(dir, "windows.cjs"),
  );

// Own userdata folder and no auto-update, set before anything else loads.
patch("boot.cjs", (text) =>
  [
    "process.env.T3CODE_HOME = require('node:path').join(require('node:os').homedir(), '.t3-personal');",
    "process.env.T3CODE_DISABLE_AUTO_UPDATE = 'true';",
    'require("./relations.cjs");',
    WINDOWS_IDENTITY,
    LAUNCH_CHECK,
    text,
  ].join("\n"),
);

// Sub-chat tree read by the sidebar.
NodeFS.copyFileSync(
  NodePath.join(here, "desktop/relations.cjs"),
  NodePath.join(dir, "relations.cjs"),
);
patch(
  "preload.cjs",
  (text) => NodeFS.readFileSync(NodePath.join(here, "desktop/preload-subchat.cjs"), "utf8") + text,
);

patch("main.cjs", (text) => {
  let next = replaceOnce(text, 'current: "t3code-v2"', 'current: "t3code-personal"', "main.cjs");
  next = replaceOnce(
    next,
    "yield* electronApp.setName(`${environment.branding.baseName} ${environment.branding.stageLabel}`);",
    'yield* electronApp.setName("T3 Code");',
    "main.cjs",
  );
  // About panel and dialogs.
  next = replaceOnce(
    next,
    "displayName: `${APP_BASE_NAME} (${stageLabel})`",
    "displayName: APP_BASE_NAME",
    "main.cjs",
  );
  return next;
});
