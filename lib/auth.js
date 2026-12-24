const crypto = require('crypto');

// Identifiant public du launcher Minecraft (flux "desktop" sans secret).
const CLIENT_ID = '00000000402b5328';
const REDIRECT = 'https://login.live.com/oauth20_desktop.srf';
const SCOPE = 'service::user.auth.xboxlive.com::MBI_SSL';

function offlineUUID(name) {
  const h = crypto.createHash('md5').update('OfflinePlayer:' + name).digest();
  h[6] = (h[6] & 0x0f) | 0x30;
  h[8] = (h[8] & 0x3f) | 0x80;
  return h.toString('hex');
}

function offlineAccount(name) {
  return { type: 'offline', name, uuid: offlineUUID(name), token: '0' };
}

async function post(url, body, form) {
  const r = await fetch(url, {
    method: 'POST',
    headers: form
      ? { 'Content-Type': 'application/x-www-form-urlencoded' }
      : { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: form ? new URLSearchParams(body).toString() : JSON.stringify(body),
  });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = { raw: t }; }
  if (!r.ok) { const e = new Error(`HTTP ${r.status} ${url}`); e.data = j; throw e; }
  return j;
}

async function xboxChain(msAccess) {
  let xbl;
  for (const prefix of ['', 't=', 'd=']) {
    try {
      xbl = await post('https://user.auth.xboxlive.com/user/authenticate', {
        Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: prefix + msAccess },
        RelyingParty: 'http://auth.xboxlive.com', TokenType: 'JWT',
      });
      break;
    } catch (e) { if (prefix === 'd=') throw e; }
  }
  let xsts;
  try {
    xsts = await post('https://xsts.auth.xboxlive.com/xsts/authorize', {
      Properties: { SandboxId: 'RETAIL', UserTokens: [xbl.Token] },
      RelyingParty: 'rp://api.minecraftservices.com/', TokenType: 'JWT',
    });
  } catch (e) {
    const code = e.data && e.data.XErr;
    if (code === 2148916233) throw new Error("Ce compte Microsoft n'a pas de profil Xbox.");
    if (code === 2148916238) throw new Error('Compte enfant : à ajouter à une famille Microsoft.');
    throw e;
  }
  const uhs = xsts.DisplayClaims.xui[0].uhs;
  const mc = await post('https://api.minecraftservices.com/authentication/login_with_xbox', { identityToken: `XBL3.0 x=${uhs};${xsts.Token}` });
  const pr = await fetch('https://api.minecraftservices.com/minecraft/profile', { headers: { Authorization: 'Bearer ' + mc.access_token } });
  if (pr.status === 404) throw new Error("Ce compte ne possède pas Minecraft Java Edition.");
  const prof = await pr.json();
  return { type: 'microsoft', name: prof.name, uuid: prof.id, token: mc.access_token, expires: Date.now() + (mc.expires_in - 120) * 1000 };
}

/** Ouvre la fenêtre de connexion Microsoft. */
function loginMicrosoft(BrowserWindow, parent) {
  return new Promise((resolve, reject) => {
    const win = new BrowserWindow({
      width: 520, height: 680, parent, modal: true, autoHideMenuBar: true, title: 'Connexion Microsoft',
      webPreferences: { partition: 'persist:msauth', nodeIntegration: false, contextIsolation: true },
    });
    const url = `https://login.live.com/oauth20_authorize.srf?client_id=${CLIENT_ID}&response_type=code&scope=${encodeURIComponent(SCOPE)}&redirect_uri=${encodeURIComponent(REDIRECT)}&prompt=select_account`;
    let done = false;
    const check = (u) => {
      if (done || !u.startsWith(REDIRECT)) return;
      done = true;
      const q = new URL(u).searchParams;
      win.destroy();
      if (q.get('error')) return reject(new Error(q.get('error_description') || q.get('error')));
      (async () => {
        const tok = await post('https://login.live.com/oauth20_token.srf', { client_id: CLIENT_ID, code: q.get('code'), grant_type: 'authorization_code', redirect_uri: REDIRECT, scope: SCOPE }, true);
        const acc = await xboxChain(tok.access_token);
        acc.refresh = tok.refresh_token;
        resolve(acc);
      })().catch(reject);
    };
    win.webContents.on('will-redirect', (e, u) => check(u));
    win.webContents.on('did-navigate', (e, u) => check(u));
    win.on('closed', () => { if (!done) { done = true; reject(new Error('Connexion annulée')); } });
    win.loadURL(url);
  });
}

async function refresh(acc) {
  if (acc.type !== 'microsoft') return acc;
  if (acc.expires && acc.expires > Date.now()) return acc;
  const tok = await post('https://login.live.com/oauth20_token.srf', { client_id: CLIENT_ID, refresh_token: acc.refresh, grant_type: 'refresh_token', redirect_uri: REDIRECT, scope: SCOPE }, true);
  const n = await xboxChain(tok.access_token);
  n.refresh = tok.refresh_token || acc.refresh;
  return n;
}

module.exports = { offlineAccount, loginMicrosoft, refresh };
