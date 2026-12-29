const { ipcRenderer, contextBridge } = require("electron");

contextBridge.exposeInMainWorld("notification", {
  onShow: (callback) => {
    ipcRenderer.on("notification:show", (_, message) => {
      callback(message);
    });
  },
});
