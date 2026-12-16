// Apply Melvyn's desktop patches to an unpacked official dist-electron folder.
// Every patch checks its anchor first, so an upstream change fails the build instead of shipping silently.
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dir = process.argv[2];
if (!dir) throw new Error("usage: patch-desktop.mjs <dist-electron dir>");
const here = dirname(fileURLToPath(import.meta.url));

function patch(file, edit) {
  const path = join(dir, file);
  const before = readFileSync(path, "utf8");
  const after = edit(before);
  if (after === before) throw new Error(`${file}: patch changed nothing`);
  writeFileSync(path, after);
  console.log(`patched ${file}`);
}

function replaceOnce(text, from, to, file) {
  const count = text.split(from).length - 1;
  if (count !== 1) throw new Error(`${file}: expected 1 match for ${JSON.stringify(from)}, found ${count}`);
  return text.replace(from, to);
}

// Daily upgrade check at launch, in case the Mac was off at the 16:00 launchd run.
// Detached so it survives the app quitting (the install waits for T3 Code to close).
const LAUNCH_CHECK = `try {
  const os = require('node:os'), path = require('node:path'), fs = require('node:fs');
  const script = path.join(os.homedir(), 'Developer/opensource/t3code/melvyn/upgrade.sh');
  if (fs.existsSync(script)) {
    const out = fs.openSync(path.join(os.homedir(), 'Library/Logs/t3code-upgrade.log'), 'a');
    require('node:child_process').spawn('/bin/bash', [script, '--if-stale'], { detached: true, stdio: ['ignore', out, out], env: { HOME: os.homedir(), USER: os.userInfo().username, LANG: 'en_US.UTF-8', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' } }).unref();
  }
} catch {}`;

// Own userdata folder and no auto-update, set before anything else loads.
patch("boot.cjs", (text) =>
  [
    "process.env.T3CODE_HOME = require('node:path').join(require('node:os').homedir(), '.t3-personal');",
    "process.env.T3CODE_DISABLE_AUTO_UPDATE = 'true';",
    'require("./relations.cjs");',
    LAUNCH_CHECK,
    text,
  ].join("\n"),
);

// Sub-chat tree read by the sidebar.
copyFileSync(join(here, "desktop/relations.cjs"), join(dir, "relations.cjs"));
patch("preload.cjs", (text) => readFileSync(join(here, "desktop/preload-subchat.cjs"), "utf8") + text);

patch("main.cjs", (text) => {
  let next = replaceOnce(text, 'current: "t3code-v2"', 'current: "t3code-personal"', "main.cjs");
  next = replaceOnce(
    next,
    "yield* electronApp.setName(`${environment.branding.baseName} ${environment.branding.stageLabel}`);",
    'yield* electronApp.setName("T3 Code");',
    "main.cjs",
  );
  return next;
});
