// Mise à jour du launcher. version.txt, à la racine du dépôt GitHub, contient le numéro de la version à utiliser :
// s'il diffère de la version installée, le launcher télécharge cette version-là, l'installe et redémarre.
const fs = require('fs');
const path = require('path');
const { app, net } = require('electron');
const { autoUpdater } = require('electron-updater');
const { selfUpdate: SRC } = require('../package.json'); // { text, files } : adresses de version.txt et des fichiers de chaque version

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

/** phase : idle | checking | downloading | ready | none | error. blocking : écran de mise à jour affiché, redémarrage automatique à la fin. */
class SelfUpdate {
  /** idle() : rien en cours (jeu, installation, partie hébergée). root : dossier des données. */
  constructor({ root, idle, onChange }) {
    Object.assign(this, { idle, onChange });
    this.file = path.join(root, 'update-try.json');
    this.s = { phase: 'idle', version: null, pct: 0, error: null, blocking: false };
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true; // « Plus tard » : installée à la fermeture
    autoUpdater.allowDowngrade = true;       // version.txt décide, même pour revenir en arrière
    autoUpdater.on('download-progress', (p) => this.set({ phase: 'downloading', pct: (p.percent || 0) / 100 }));
    autoUpdater.on('update-downloaded', () => { this.set({ phase: 'ready', pct: 1 }); if (this.s.blocking) setTimeout(() => this.auto(), 4000); });
    autoUpdater.on('error', (e) => this.fail(e));
  }
  state() { return { ...this.s, current: app.getVersion() }; }
  set(o) { Object.assign(this.s, o); this.onChange(this.state()); }
  fail(e) { this.set({ phase: 'error', error: ((e && e.message) || String(e)).split('\n')[0].slice(0, 200), blocking: false }); }

  async wanted() {
    const r = await net.fetch(`${SRC.text}?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`version.txt illisible (${r.status})`);
    const v = (await r.text()).replace(/^\uFEFF/, '').trim().replace(/^v/i, '');
    if (!VERSION.test(v)) throw new Error('version.txt ne contient pas un numéro de version');
    return v;
  }

  /** atStart : au lancement, on affiche l'écran de mise à jour et on redémarre tout seul. */
  async check(atStart = false) {
    if (!app.isPackaged) return this.set({ phase: 'none' }); // Breakout.bat : code source, rien à installer
    if (/checking|downloading|ready/.test(this.s.phase)) return;
    this.set({ phase: 'checking', error: null });
    try {
      const v = await this.wanted();
      if (v === app.getVersion()) { fs.rmSync(this.file, { force: true }); return this.set({ phase: 'none', version: null }); }
      // Déjà installée deux fois sans effet : on ne redémarre plus en boucle, le bouton reste disponible
      const stuck = this.tries(v) >= 2;
      this.set({ phase: 'downloading', version: v, pct: 0, blocking: atStart && !stuck && this.idle() });
      autoUpdater.setFeedURL({ provider: 'generic', url: `${SRC.files}/v${v}` });
      const r = await autoUpdater.checkForUpdates();
      if (!r || r.updateInfo.version !== v) throw new Error(`la version ${v} n’est pas publiée`);
    } catch (e) { this.fail(e); }
  }
  tries(v) { try { const t = JSON.parse(fs.readFileSync(this.file, 'utf8')); return t.version === v ? t.n : 0; } catch { return 0; } }
  later() { this.set({ blocking: false }); }
  auto() { if (!this.s.blocking) return; if (this.idle()) this.install(); else this.later(); }
  install() {
    if (this.s.phase !== 'ready') throw new Error('La mise à jour n’est pas encore téléchargée');
    if (!this.idle()) throw new Error('Ferme d’abord le jeu et les installations en cours');
    try { fs.writeFileSync(this.file, JSON.stringify({ version: this.s.version, n: this.tries(this.s.version) + 1 })); } catch {}
    setImmediate(() => autoUpdater.quitAndInstall(true, true)); // sans assistant, puis relance
  }
}
module.exports = { SelfUpdate };
