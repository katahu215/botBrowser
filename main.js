const { app, BrowserWindow, Menu, ipcMain, powerSaveBlocker, session } = require("electron");
const path = require("path");
const fs = require("fs");
const { initUpdater } = require("./services/updater.cjs");
const { hotkey } = require("./services/hotkey.cjs");
const { clicker } = require("./services/clicker.cjs");
const { informer, destroyInformer } = require("./services/notification.cjs");

const User_ClearAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36";
app.userAgentFallback = User_ClearAgent;

let powerBlockerId = null;

app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

ipcMain.handle("app:ui-action", (e, selector, index) => clicker(e, selector, index));
ipcMain.handle("app:hot-action", (e, key) => hotkey(e, key));
ipcMain.handle("app:info-action", (_e, data) => informer(data));

async function getBundleSource() {
  if (!app.isPackaged) {
    const bundlePath = path.join(__dirname, "bundle.js");
    return await fs.promises.readFile(bundlePath, "utf-8");
  }

  const url = "https://raw.githubusercontent.com/katahu215/botDev/refs/heads/main/dist/bundle.js";
  const response = await fetch(url, {
    cache: "no-store",
    headers: {
      "Cache-Control": "no-cache",
    },
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const code = await response.text();
  if (!code.trim()) {
    throw new Error("Empty bundle.js");
  }

  return code;
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  powerBlockerId = powerSaveBlocker.start("prevent-app-suspension");

  let bundleCode = null;
  try {
    bundleCode = await getBundleSource();
    console.log(`bundle.js успешно загружен (${app.isPackaged ? "remote" : "local"})`);
  } catch (err) {
    return console.error("Ошибка при загрузке bundle.js:", err);
  }

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    minimizable: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      preload: path.join(__dirname, "preload.js"),
      backgroundThrottling: false,
    },
  });

  win.on("closed", () => {
    destroyInformer();

    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  initUpdater();

  session.defaultSession.setUserAgent(User_ClearAgent);
  session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
    details.requestHeaders["User-Agent"] = User_ClearAgent;
    details.requestHeaders["sec-ch-ua"] = '"Chromium";v="155", "Google Chrome";v="155", "Not;A=Brand";v="99"';
    details.requestHeaders["sec-ch-ua-mobile"] = "?0";
    details.requestHeaders["sec-ch-ua-platform"] = '"Windows"';
    callback({ cancel: false, requestHeaders: details.requestHeaders });
  });

  if (!app.isPackaged) win.webContents.openDevTools();

  win.webContents.on("before-input-event", (event, input) => {
    if (input.type === "keyDown" && input.key === "F5") {
      win.webContents.reload();
      event.preventDefault();
    }
  });

  win.webContents.on("did-finish-load", async () => {
    try {
      await win.webContents.executeJavaScript(bundleCode);
      console.log("bundle.js внедрён");
    } catch (err) {
      console.error("Ошибка при инъекции скриптов:", err);
    }
  });

  win.once("ready-to-show", () => win.show());

  win.loadURL("https://league17.ru/game/");
});

app.on("before-quit", () => {
  destroyInformer();

  if (powerBlockerId) {
    powerSaveBlocker.stop(powerBlockerId);
    powerBlockerId = null;
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
