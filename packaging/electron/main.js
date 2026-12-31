// Metwally Chat — Electron wrapper.
// Opens the deployed PWA (Render URL) in a native Windows window.
// Set METWALLY_URL to override, or edit "defaultUrl" in package.json
// before building the installer with `npm run dist`.
const { app, BrowserWindow, session, shell } = require("electron");
const pkg = require("./package.json");

const APP_URL = process.env.METWALLY_URL || pkg.defaultUrl;

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 380,
    minHeight: 560,
    title: "Metwally Chat",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // External links (e.g. file downloads) open in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  win.loadURL(APP_URL);
}

app.whenReady().then(() => {
  // Allow microphone/camera for voice notes and WebRTC calls,
  // but only for our own deployed origin.
  const allowedOrigin = new URL(APP_URL).origin;
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const origin = new URL(webContents.getURL()).origin;
    const mediaPermissions = ["media", "audioCapture", "videoCapture"];
    callback(origin === allowedOrigin && mediaPermissions.includes(permission));
  });

  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
