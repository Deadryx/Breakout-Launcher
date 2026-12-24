// Pilote la fenêtre invisible du tunnel (créée à la demande, détruite dès qu'elle ne sert plus).
const path = require('path');
const { BrowserWindow, ipcMain } = require('electron');
const Sig = require('./signal');

class Tunnel {
  constructor(onEvent) { this.onEvent = onEvent; this.win = null; }

  run(cmd, args) {
    this.close();
    const win = (this.win = new BrowserWindow({
      show: false, skipTaskbar: true,
      // Page locale uniquement : elle a besoin des sockets TCP de Node. Jamais ralentie en arrière-plan.
      webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false },
    }));
    const wc = win.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e) => e.preventDefault());
    return new Promise((resolve, reject) => {
      const onEvent = (e, m) => { if (e.sender === wc && this.win === win) this.onEvent(m); };
      const onReply = (e, m) => { if (e.sender === wc) { if (m.ok) resolve(m.data); else reject(new Error(m.error)); } };
      ipcMain.on('net:event', onEvent);
      ipcMain.on('net:reply', onReply);
      win.on('closed', () => { ipcMain.off('net:event', onEvent); ipcMain.off('net:reply', onReply); reject(new Error('Connexion annulée')); });
      wc.on('render-process-gone', () => { reject(new Error('Le tunnel s’est arrêté')); if (this.win === win) this.onEvent({ type: 'lost' }); });
      win.loadFile(path.join(__dirname, '..', 'renderer', 'net.html'))
        .then(() => wc.send('net:cmd', { cmd, args: { url: process.env.NOVA_SIGNAL || Sig.DEFAULT_URL, ...args } }))
        .catch(reject);
    });
  }
  close() {
    const w = this.win;
    this.win = null;
    if (!w || w.isDestroyed()) return;
    w.webContents.send('net:bye'); // prévient l'autre côté tout de suite, au lieu d'attendre un délai réseau
    setTimeout(() => { if (!w.isDestroyed()) w.destroy(); }, 400);
  }
}
module.exports = { Tunnel };
