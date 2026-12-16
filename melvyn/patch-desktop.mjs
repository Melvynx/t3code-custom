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

// Own userdata folder and no auto-update, set before anything else loads.
patch("boot.cjs", (text) =>
  [
    "process.env.T3CODE_HOME = require('node:path').join(require('node:os').homedir(), '.t3-personal');",
    "process.env.T3CODE_DISABLE_AUTO_UPDATE = 'true';",
    'require("./relations.cjs");',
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
