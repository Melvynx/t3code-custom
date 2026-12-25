// Windows shows notifications and groups taskbar windows only for a Start menu shortcut that carries
// the app's ID. install-windows.mjs creates the shortcut; only Electron can write the ID on it.
const { app, shell } = require("electron");
const path = require("node:path");

app.whenReady().then(() => {
  try {
    const shortcut = path.join(
      process.env.APPDATA,
      "Microsoft/Windows/Start Menu/Programs/T3 Code Melvyn.lnk",
    );
    const appUserModelId = process.env.T3CODE_DESKTOP_APP_USER_MODEL_ID;
    const link = shell.readShortcutLink(shortcut);
    if (link.appUserModelId === appUserModelId) return;
    if (path.resolve(link.target).toLowerCase() !== process.execPath.toLowerCase()) return;
    shell.writeShortcutLink(shortcut, "update", { ...link, appUserModelId });
  } catch {
    // No shortcut: the app works, only its notifications are missing.
  }
});
