// PvPRP (pvprp.com) : le site est affiché tel quel dans une fenêtre. Il n'offre pas d'accès aux programmes et réserve ses téléchargements
// aux visiteurs : c'est donc le joueur qui choisit et clique, et le launcher range le pack téléchargé dans l'instance.
const fs = require('fs');
const path = require('path');
const { BrowserWindow, session, shell } = require('electron');
const AdmZip = require('adm-zip');

const HOME = 'https://pvprp.com/';
const MAX = 500 * 1048576;
const web = (u) => /^https?:\/\//i.test(u);
const ours = (u) => { try { return /(^|\.)pvprp\.com$/.test(new URL(u).hostname); } catch { return false; } };
/** Nom de fichier sûr, terminé par .zip. */
const safe = (n) => (path.basename(String(n)).replace(/\.zip$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '').slice(0, 100) || 'pack') + '.zip';

let win = null, target = null;
/** opts : { inst(), dir, tmp, parent, onAdd(file, title), onState({ ... }) } */
function open(opts) {
  target = opts;
  if (win && !win.isDestroyed()) { win.show(); win.focus(); return; }
  const ses = session.fromPartition('persist:pvprp');
  ses.setPermissionRequestHandler((_, __, ok) => ok(false));
  win = new BrowserWindow({
    width: 1180, height: 800, parent: opts.parent, title: 'PvPRP', backgroundColor: '#0f141b', autoHideMenuBar: true,
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.setMenu(null);
  // Pubs et liens externes : dans le navigateur, jamais dans une fenêtre du launcher
  win.webContents.setWindowOpenHandler(({ url }) => { if (ours(url)) win.loadURL(url); else if (web(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (ours(url)) return; e.preventDefault(); if (web(url)) shell.openExternal(url); });
  if (!ses.breakout) { ses.breakout = true; ses.on('will-download', download); }
  win.on('closed', () => { win = null; });
  win.loadURL(HOME).catch(() => {});
}

function download(e, item) {
  const t = target, name = safe(item.getFilename());
  if (!t || !/\.zip$/i.test(item.getFilename()) || item.getTotalBytes() > MAX) { e.preventDefault(); if (t) t.onState({ error: 'Ce fichier n’est pas un pack de textures (.zip)' }); return; }
  fs.mkdirSync(t.tmp, { recursive: true });
  const tmp = path.join(t.tmp, `${Date.now()}.zip`);
  item.setSavePath(tmp);
  t.onState({ name, pct: 0 });
  item.on('updated', () => { if (item.getReceivedBytes() > MAX) item.cancel(); else t.onState({ name, pct: item.getTotalBytes() ? item.getReceivedBytes() / item.getTotalBytes() : 0 }); });
  item.once('done', (_, state) => {
    try {
      if (state !== 'completed') throw new Error('Téléchargement interrompu');
      t.onAdd(install(tmp, t.dir, name), name.replace(/\.zip$/, ''));
      t.onState({ name, done: true });
    } catch (err) { t.onState({ error: err.message }); } finally { fs.rmSync(tmp, { force: true }); }
  });
}

/** Vérifie que c'est un pack de textures et le range. Un pack emballé dans un sous-dossier est remis à plat. Renvoie le nom du fichier. */
function install(tmp, dir, name) {
  let zip;
  try { zip = new AdmZip(tmp); } catch { throw new Error('Le fichier téléchargé est abîmé'); }
  const metas = zip.getEntries().map((e) => e.entryName).filter((n) => /(^|\/)pack\.mcmeta$/.test(n)).sort((a, b) => a.length - b.length);
  if (!metas.length) throw new Error('Ce fichier n’est pas un pack de textures');
  const root = metas[0].slice(0, -'pack.mcmeta'.length);
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, name);
  try {
    if (!root) fs.copyFileSync(tmp, dest);
    else {
      const out = new AdmZip();
      for (const e of zip.getEntries()) if (!e.isDirectory && e.entryName.startsWith(root)) out.addFile(e.entryName.slice(root.length), e.getData());
      out.writeZip(dest);
    }
  } catch (e) { throw new Error(/EBUSY|EPERM/.test(e.code) ? 'Fichier utilisé par le jeu : ferme Minecraft puis réessaie' : e.message); }
  return name;
}
module.exports = { open, install, safe };
