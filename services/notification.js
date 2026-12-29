const { BrowserWindow, screen } = require("electron");
const path = require("path");

let notificationWindow = null;
let windowPromise = null;

const queue = [];

let isShowing = false;
let hideTimer = null;

const DISPLAY_TIME = 4000;

async function createWindow() {
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;

  notificationWindow = new BrowserWindow({
    width: 360,
    height: 100,

    x: x + width - 380,
    y: y + height - 120,

    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    closable: false,

    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,

    show: false,

    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "../notification-preload.cjs"),
    },
  });

  notificationWindow.on("closed", () => {
    notificationWindow = null;
    isShowing = false;

    clearTimeout(hideTimer);
    hideTimer = null;
  });

  await notificationWindow.loadFile(path.join(__dirname, "../notification.html"));

  return notificationWindow;
}

async function getWindow() {
  if (notificationWindow && !notificationWindow.isDestroyed()) {
    return notificationWindow;
  }

  if (!windowPromise) {
    windowPromise = createWindow().finally(() => {
      windowPromise = null;
    });
  }

  return windowPromise;
}

function showNext() {
  if (isShowing) return;

  if (!notificationWindow || notificationWindow.isDestroyed()) return;

  if (!queue.length) {
    notificationWindow.hide();
    return;
  }

  isShowing = true;

  const message = queue.shift();

  notificationWindow.webContents.send("notification:show", message);

  notificationWindow.showInactive();

  hideTimer = setTimeout(() => {
    if (!notificationWindow || notificationWindow.isDestroyed()) {
      isShowing = false;
      return;
    }

    notificationWindow.hide();

    isShowing = false;
    showNext();
  }, DISPLAY_TIME);
}

module.exports.informer = async (message) => {
  queue.push(String(message));

  await getWindow();

  showNext();

  return true;
};

module.exports.destroyInformer = () => {
  clearTimeout(hideTimer);

  queue.length = 0;
  isShowing = false;

  if (notificationWindow && !notificationWindow.isDestroyed()) {
    notificationWindow.destroy();
  }

  notificationWindow = null;
};
