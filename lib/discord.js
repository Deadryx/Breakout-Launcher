// Intégration Discord : connexion de compte (OAuth2 implicit, sans secret) + Rich Presence (statut en jeu).
// À configurer une fois : crée une application sur https://discord.com/developers/applications,
// copie son « Application ID » ci-dessous, et dans OAuth2 ajoute l'URL de redirection REDIRECT.
const CLIENT_ID = '1585262169002352712';
const REDIRECT = 'http://localhost:9000/discord';
const SCOPE = 'identify';

const configured = () => !!CLIENT_ID && !/CHANGE-ME/.test(CLIENT_ID);

/** Connexion Discord via la fenêtre officielle (implicit grant). Renvoie { id, username, avatar }. */
function login(BrowserWindow, parent) {
  if (!configured()) throw new Error('Discord non configuré : renseigne le Client ID dans lib/discord.js.');
  return new Promise((resolve, reject) => {
    const win = new BrowserWindow({
      width: 520, height: 720, parent, modal: true, autoHideMenuBar: true, title: 'Connexion Discord',
      webPreferences: { partition: 'persist:discordauth', nodeIntegration: false, contextIsolation: true },
    });
    const state = Math.random().toString(36).slice(2);
    const authUrl = `https://discord.com/oauth2/authorize?client_id=${CLIENT_ID}&response_type=token&redirect_uri=${encodeURIComponent(REDIRECT)}&scope=${encodeURIComponent(SCOPE)}&state=${state}&prompt=consent`;
    let done = false;
    const check = (u) => {
      if (done || !u.startsWith(REDIRECT)) return;
      done = true;
      win.destroy();
      (async () => {
        const parsed = new URL(u);
        const frag = new URLSearchParams(parsed.hash.replace(/^#/, ''));
        if (frag.get('error') || parsed.searchParams.get('error')) throw new Error(frag.get('error_description') || parsed.searchParams.get('error_description') || 'Connexion refusée');
        if (frag.get('state') !== state) throw new Error('État OAuth invalide');
        const token = frag.get('access_token');
        if (!token) throw new Error('Jeton Discord manquant');
        const r = await fetch('https://discord.com/api/users/@me', { headers: { Authorization: 'Bearer ' + token } });
        if (!r.ok) throw new Error('Discord a répondu HTTP ' + r.status);
        const d = await r.json();
        const avatar = d.avatar ? `https://cdn.discordapp.com/avatars/${d.id}/${d.avatar}.png?size=64` : null;
        resolve({ id: d.id, username: d.global_name || d.username, avatar });
      })().catch(reject);
    };
    win.webContents.on('will-redirect', (_e, u) => check(u));
    win.webContents.on('did-navigate', (_e, u) => check(u));
    win.on('closed', () => { if (!done) { done = true; reject(new Error('Connexion annulée')); } });
    win.loadURL(authUrl);
  });
}

/** Rich Presence : se connecte au client Discord local (si lancé) et pousse le statut. Silencieux sinon. */
class Presence {
  constructor() { this.client = null; this.ready = false; this.pending = null; this.connecting = false; }
  start() {
    if (!configured() || this.client || this.connecting) return;
    this.connecting = true;
    let Client;
    try { ({ Client } = require('@xhayper/discord-rpc')); } catch { this.connecting = false; return; }
    const client = new Client({ clientId: CLIENT_ID });
    client.on('ready', () => { this.ready = true; if (this.pending) this.apply(this.pending); });
    client.login()
      .then(() => { this.client = client; this.connecting = false; })
      .catch(() => { this.connecting = false; try { client.destroy(); } catch {} }); // Discord non lancé : on ignore
  }
  apply(activity) {
    try { this.client.user.setActivity({ ...activity, instance: false }); } catch {}
  }
  set(activity) {
    this.pending = activity;
    if (this.client && this.ready) this.apply(activity); else this.start();
  }
  clearIdle(idle) { this.set(idle); }
  destroy() { this.pending = null; if (this.client) { try { this.client.destroy(); } catch {} this.client = null; this.ready = false; } }
}

module.exports = { CLIENT_ID, REDIRECT, configured, login, Presence };
