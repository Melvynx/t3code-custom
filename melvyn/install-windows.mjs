/* oxlint-disable t3code/no-global-process-runtime -- A plain Node script that installs for the PC it runs on. */
// Windows twin of install.sh + build-app.sh, details in melvyn/README.md. It never touches the official T3 Code or ~/.t3.
//   node melvyn/install-windows.mjs            build, install, add the theme, the settings and the /sous-chat skill
//   node melvyn/install-windows.mjs --stage    stop before installing, the app is left in release/windows
// Run it from a normal terminal: a shell inside a Store app (MSIX) writes to a private copy of AppData.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeStreamPromises from "node:stream/promises";
import * as NodeURL from "node:url";

const APP_NAME = "T3 Code Melvyn";
const ASAR_VERSION = "4.3.0";
const here = NodePath.dirname(NodeURL.fileURLToPath(import.meta.url));
const repo = NodePath.dirname(here);
// Not in a dot folder such as node_modules/.cache: the globs of @electron/asar skip those.
const cache = NodePath.join(repo, "release/windows");
const stageOnly = process.argv.includes("--stage");

function die(message) {
  console.error(`ERROR: ${message}`);
  process.exit(1);
}

if (process.platform !== "win32")
  die("this installer is for Windows, use melvyn/install.sh on a Mac");
if (Number(process.versions.node.split(".")[0]) < 22)
  die(`Node.js 22 or newer is required, found ${process.version}`);

const appDir = NodePath.join(process.env.LOCALAPPDATA, "Programs", APP_NAME);
const tag = NodeFS.readFileSync(NodePath.join(here, "BASE"), "utf8").trim();
const version = tag.replace(/^v/, "");

const powershell = (script, env = {}) =>
  NodeChildProcess.execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", script],
    {
      encoding: "utf8",
      env: { ...process.env, ...env },
    },
  ).trim();

function dieIfRunning() {
  const running = powershell(
    "@(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($env:T3_DIR + '\\', 'OrdinalIgnoreCase') }).Count",
    { T3_DIR: appDir },
  );
  if (running !== "0") die(`quit ${APP_NAME} first, then run this again`);
}

/** Electron-builder's installer carries the app as one 7z archive. Find it by its checksummed header. */
function extractInstaller(installer, destination) {
  const signature = Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);
  const bytes = NodeFS.readFileSync(installer);
  let best;
  for (let at = bytes.indexOf(signature); at !== -1; at = bytes.indexOf(signature, at + 1)) {
    if (at + 32 > bytes.length) break;
    const size =
      32 + Number(bytes.readBigUInt64LE(at + 12)) + Number(bytes.readBigUInt64LE(at + 20));
    if (at + size <= bytes.length && size > (best?.size ?? 0)) best = { at, size };
  }
  if (!best) die("no 7z archive found in the official installer, its format changed");
  const archive = NodePath.join(cache, "app.7z");
  NodeFS.writeFileSync(archive, bytes.subarray(best.at, best.at + best.size));
  NodeFS.mkdirSync(destination, { recursive: true });
  // Windows ships bsdtar, which reads 7z. Full path: Git's GNU tar can come first in PATH.
  const tar = NodePath.join(process.env.SystemRoot, "System32/tar.exe");
  NodeChildProcess.execFileSync(tar, ["-xf", archive, "-C", destination], { stdio: "inherit" });
  NodeFS.rmSync(archive);
}

async function download() {
  const name = `T3-Code-${version}-${process.arch}.exe`;
  const base = `https://github.com/pingdotgg/t3code/releases/download/${tag}`;
  const response = await fetch(`${base}/latest.yml`);
  if (!response.ok) die(`download of latest.yml failed: HTTP ${response.status}`);
  const wanted = (await response.text())
    .split("- url: ")
    .find((entry) => entry.startsWith(`${name}\n`));
  const sha512 = wanted?.match(/sha512: (\S+)/)?.[1];
  if (!sha512) die(`${name} is not in the release manifest`);

  const target = NodePath.join(cache, name);
  const matches = async () => {
    if (!NodeFS.existsSync(target)) return false;
    const hash = NodeCrypto.createHash("sha512");
    await NodeStreamPromises.pipeline(NodeFS.createReadStream(target), hash);
    return hash.digest("base64") === sha512;
  };
  if (await matches()) return target;
  // Windows ships curl. A download that stalls for 20 s is dropped and resumed where it stopped.
  const curl = NodePath.join(process.env.SystemRoot, "System32/curl.exe");
  const part = `${target}.part`;
  for (let attempt = 1; ; attempt++) {
    try {
      NodeChildProcess.execFileSync(
        curl,
        [
          "-fL",
          "--progress-bar",
          "-C",
          "-",
          "--speed-limit",
          "1000",
          "--speed-time",
          "20",
          "-o",
          part,
          `${base}/${name}`,
        ],
        { stdio: "inherit" },
      );
      break;
    } catch {
      if (attempt === 30) die(`download of ${name} failed, run this again to resume it`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  NodeFS.renameSync(part, target);
  if (!(await matches())) {
    NodeFS.rmSync(target);
    die(`${name} does not match the checksum of the release, run this again`);
  }
  return target;
}

async function loadAsar() {
  const dir = NodePath.join(cache, `asar-${ASAR_VERSION}`);
  const entry = NodePath.join(dir, "node_modules/@electron/asar/package.json");
  if (!NodeFS.existsSync(entry)) {
    NodeFS.mkdirSync(dir, { recursive: true });
    NodeFS.writeFileSync(NodePath.join(dir, "package.json"), '{"private":true}\n');
    NodeChildProcess.execSync(
      `npm install --no-audit --no-fund --ignore-scripts @electron/asar@${ASAR_VERSION}`,
      {
        cwd: dir,
        stdio: "inherit",
      },
    );
  }
  const { exports, main } = JSON.parse(NodeFS.readFileSync(entry, "utf8"));
  const file =
    typeof exports === "string" ? exports : (exports?.["."]?.import ?? exports?.["."] ?? main);
  return import(NodeURL.pathToFileURL(NodePath.join(NodePath.dirname(entry), file)).href);
}

/** Paths of the files an archive keeps outside itself, in <archive>.unpacked. */
function unpackedFiles(asar, archive) {
  const found = [];
  const walk = (node, prefix) => {
    for (const [name, child] of Object.entries(node.files)) {
      const path = prefix ? `${prefix}/${name}` : name;
      if (child.files) walk(child, path);
      else if (child.unpacked) found.push(path);
    }
  };
  walk(asar.getRawHeader(archive).header, "");
  return found.toSorted();
}

/** Edit an archive as a folder, then pack it again with the same files left outside. */
async function editArchive(asar, archive, edit) {
  const folder = `${archive}.edit`;
  const before = unpackedFiles(asar, archive);
  const odd = before.find((path) => /[\\*?[\]{}(),]/.test(path));
  if (odd) die(`${NodePath.basename(archive)}: cannot keep ${odd} unpacked, its name is a glob`);
  asar.extractAll(archive, folder);
  edit(folder);
  NodeFS.rmSync(archive);
  NodeFS.rmSync(`${archive}.unpacked`, { recursive: true, force: true });
  await asar.createPackageWithOptions(folder, archive, {
    dot: true,
    globOptions: { cwd: folder },
    // The trailing never-matching entry keeps the braces a list when there is one file.
    ...(before.length > 0
      ? { unpack: `{${[...before.map((path) => `**/${path}`), "**/-"].join(",")}}` }
      : {}),
  });
  const after = unpackedFiles(asar, archive);
  if (after.join("\n") !== before.join("\n"))
    die(
      `${NodePath.basename(archive)}: ${after.length} unpacked files after the edit, expected ${before.length}`,
    );
  NodeFS.rmSync(folder, { recursive: true, force: true });
}

async function stage() {
  const pnpm = (() => {
    try {
      NodeChildProcess.execSync("pnpm --version", { stdio: "ignore" });
      return "pnpm";
    } catch {
      const { packageManager } = JSON.parse(
        NodeFS.readFileSync(NodePath.join(repo, "package.json"), "utf8"),
      );
      return `npx -y ${packageManager}`;
    }
  })();
  // Without CI, pnpm can wait for an answer that an agent never sees.
  const run = (command) =>
    NodeChildProcess.execSync(command, {
      cwd: repo,
      stdio: "inherit",
      env: { ...process.env, CI: "true", COREPACK_ENABLE_DOWNLOAD_PROMPT: "0" },
    });

  console.log("1/4 dependencies");
  run(`${pnpm} install --frozen-lockfile --filter . --filter "@t3tools/web..."`);
  console.log("2/4 interface");
  run(`${pnpm} --filter @t3tools/web build`);
  const client = NodePath.join(repo, "apps/web/dist");
  if (!NodeFS.existsSync(NodePath.join(client, "index.html"))) die(`missing ${client}`);

  console.log(`3/4 app (${tag})`);
  NodeFS.mkdirSync(cache, { recursive: true });
  const installer = await download();
  const asar = await loadAsar();
  const staged = NodePath.join(cache, "app");
  NodeFS.rmSync(staged, { recursive: true, force: true });
  extractInstaller(installer, staged);

  const resources = NodePath.join(staged, "resources");
  await editArchive(asar, NodePath.join(resources, "app.asar"), (folder) => {
    NodeChildProcess.execFileSync(
      process.execPath,
      [
        NodePath.join(here, "patch-desktop.mjs"),
        NodePath.join(folder, "apps/desktop/dist-electron"),
      ],
      { stdio: "inherit" },
    );
  });
  await editArchive(asar, NodePath.join(resources, "server.asar"), (folder) => {
    const target = NodePath.join(folder, "apps/server/dist/client");
    if (!NodeFS.existsSync(NodePath.join(target, "index.html")))
      die("server.asar has no web client where it is expected");
    NodeFS.rmSync(target, { recursive: true });
    NodeFS.cpSync(client, target, { recursive: true });
  });
  NodeFS.rmSync(NodePath.join(resources, "app-update.yml"), { force: true });
  return staged;
}

function install(staged) {
  dieIfRunning();
  const previous = `${appDir}.previous`;
  NodeFS.mkdirSync(NodePath.dirname(appDir), { recursive: true });
  if (NodeFS.existsSync(appDir)) {
    NodeFS.rmSync(previous, { recursive: true, force: true });
    NodeFS.renameSync(appDir, previous);
  }
  NodeFS.cpSync(staged, appDir, { recursive: true });
  NodeFS.rmSync(staged, { recursive: true, force: true });

  const executables = NodeFS.readdirSync(appDir).filter((file) => /^T3 Code.*\.exe$/.test(file));
  if (executables.length !== 1)
    die(`expected one T3 Code .exe in ${appDir}, found ${executables.length}`);
  const executable = NodePath.join(appDir, executables[0]);
  powershell(
    "$l = (New-Object -ComObject WScript.Shell).CreateShortcut($env:T3_LINK); $l.TargetPath = $env:T3_EXE; $l.WorkingDirectory = $env:USERPROFILE; $l.IconLocation = $env:T3_EXE + ',0'; $l.Save()",
    {
      T3_LINK: NodePath.join(
        process.env.APPDATA,
        `Microsoft/Windows/Start Menu/Programs/${APP_NAME}.lnk`,
      ).replaceAll("/", "\\"),
      T3_EXE: executable,
    },
  );
  return executable;
}

function configure() {
  const home = NodeOS.homedir();
  const data = NodePath.join(home, ".t3-personal/userdata");
  const read = (path) => NodeFS.readFileSync(path, "utf8");
  NodeFS.mkdirSync(NodePath.join(data, "themes"), { recursive: true });

  // The theme hides the machine icon of local threads, so it needs this PC's ID. T3 keeps an existing one.
  const idFile = NodePath.join(data, "environment-id");
  if (!NodeFS.existsSync(idFile) || !read(idFile).trim())
    NodeFS.writeFileSync(idFile, NodeCrypto.randomUUID());
  const theme = NodePath.join(data, "themes/claude-code.json");
  if (NodeFS.existsSync(theme)) NodeFS.copyFileSync(theme, `${theme}.bak`);
  NodeFS.writeFileSync(
    theme,
    read(NodePath.join(here, "themes/claude-code.json")).replace(
      "__LOCAL_ENVIRONMENT_ID__",
      read(idFile).trim(),
    ),
  );

  const settings = NodePath.join(data, "settings.json");
  if (!NodeFS.existsSync(settings))
    NodeFS.writeFileSync(
      settings,
      read(NodePath.join(here, "settings/settings.json")).replaceAll(
        "__NOW__",
        new Date().toISOString(),
      ),
    );
  const clientSettings = NodePath.join(data, "client-settings.json");
  if (!NodeFS.existsSync(clientSettings))
    NodeFS.copyFileSync(NodePath.join(here, "settings/client-settings.json"), clientSettings);

  const addSkill = (agent) => {
    const skill = NodePath.join(home, agent, "skills/sous-chat");
    if (!NodeFS.existsSync(NodePath.join(home, agent)) || NodeFS.existsSync(skill)) return;
    NodeFS.cpSync(NodePath.join(here, "skills/sous-chat"), skill, { recursive: true });
    console.log(`skill added: ${skill}`);
  };
  addSkill(".claude");
  // Codex also reads ~/.agents/skills, which ~/.claude/skills can be a link to: do not list the skill twice.
  if (!NodeFS.existsSync(NodePath.join(home, ".agents/skills/sous-chat"))) addSkill(".codex");
}

if (!stageOnly) dieIfRunning();
const staged = await stage();
if (stageOnly) {
  console.log(`Staged: ${staged}`);
} else {
  console.log("4/4 install, theme, settings, skill");
  const executable = install(staged);
  configure();
  console.log(`Done: ${executable}`);
}
