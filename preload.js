const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nova', {
  call: (name, ...args) => ipcRenderer.invoke(name, ...args),
  on: (ch, fn) => ipcRenderer.on(ch, (_e, p) => fn(p)),
});
