// Mod HUD Breakout (ingame/hud) : un seul fichier pour toutes les versions et tous les loaders, vanilla compris.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const U = require('./util');
const Names = require('./hudnames');

// Tailles en unités de HUD (l'écran fait 640 × 360 en 16:9) : elles servent à l'aperçu du launcher.
const ITEMS = [
  { key: 'fps', title: 'FPS', desc: 'Images par seconde.', x: 0.01, y: 0.01, w: 46, h: 16 },
  { key: 'cps', title: 'CPS', desc: 'Clics par seconde, gauche et droit.', x: 0.01, y: 0.07, w: 58, h: 16 },
  { key: 'ping', title: 'Ping', desc: 'Latence avec le serveur.', x: 0.01, y: 0.13, w: 40, h: 16 },
  { key: 'keys', title: 'Touches', desc: 'Déplacements, saut et clics, avec tes propres raccourcis.', x: 0.01, y: 0.86, w: 64, h: 72 },
  { key: 'coords', title: 'Coordonnées', desc: 'Position et direction regardée.', x: 0.01, y: 0.2, w: 138, h: 27 },
  { key: 'armor', title: 'Armure et durabilité', desc: 'Armure et objet en main, avec ce qu’il leur reste.', x: 0.99, y: 0.95, w: 58, h: 96 },
  { key: 'effects', title: 'Effets', desc: 'Effets de potion avec le temps restant.', x: 0.99, y: 0.25, w: 118, h: 40 },
  { key: 'food', title: 'Faim et saturation', desc: 'La saturation est normalement cachée par le jeu.', x: 0.87, y: 0.97, w: 88, h: 36 },
  { key: 'info', title: 'Infos détaillées', desc: 'L’essentiel de F3 : position, chunk, direction, FPS minimum, mémoire.', x: 0.01, y: 0.45, w: 190, h: 62 },
  { key: 'inv', title: 'Inventaire', desc: 'Le contenu de ton inventaire, sans l’ouvrir. Mode « nombre seul » dispo.', x: 0.99, y: 0.6, w: 169, h: 61 },
  { key: 'doll', title: 'Personnage', desc: 'Ton skin, qui s’accroupit et court avec toi.', x: 0.14, y: 0.97, w: 32, h: 66 },
  { key: 'music', title: 'Musique', desc: 'Le titre en cours sur le PC, avec sa pochette si dispo (Spotify…).', x: 0.99, y: 0.01, w: 150, h: 32 },
  { key: 'note', title: 'Note / image', desc: 'Du texte libre, ou une image personnalisée affichée en jeu.', x: 0.5, y: 0.4, w: 160, h: 48 },
];
const STYLES = [
  { key: 0, title: 'Classique', desc: 'Fond opaque.' },
  { key: 1, title: 'Contouré', desc: 'Bordure accent autour du fond.' },
  { key: 2, title: 'Sans fond', desc: 'Texte seul, aucun panneau.' },
  { key: 3, title: 'Arrondi', desc: 'Coins coupés pour un rendu doux.' },
];
const DEFAULTS = { text: 'FFFFFF', accent: '8B5CF6', back: 50, style: 0, rate: 30, invCount: false, note: '', noteImg: false, editKey: 0, els: {} };
const HEX = /^[0-9a-f]{6}$/i;
const num = (v, lo, hi, or) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : or);
// Codes LWJGL des touches par défaut proposées pour la bascule du mode édition (F6/F7/F8…).
const EDIT_KEYS = [
  { key: 0, label: 'Désactivée' },
  { key: 64, label: 'F6' }, // LWJGL2 KEY_F6 ; GLFW F6 = 295. L'écriture se fait côté Java (code LWJGL).
  { key: 65, label: 'F7' },
  { key: 66, label: 'F8' },
  { key: 87, label: 'F11' },
];

/** Réglages complets et valides, à partir de ce qui est enregistré. */
function clean(s = {}) {
  const els = {};
  for (const i of ITEMS) { const e = (s.els || {})[i.key] || {}; els[i.key] = { on: !!e.on, x: num(e.x, 0, 1, i.x), y: num(e.y, 0, 1, i.y), scale: num(e.scale, 0.5, 2.5, 1) }; }
  return {
    text: HEX.test(s.text) ? s.text : DEFAULTS.text,
    accent: HEX.test(s.accent) ? s.accent : DEFAULTS.accent,
    back: num(s.back, 0, 100, DEFAULTS.back),
    style: [0, 1, 2, 3].includes(+s.style) ? +s.style : DEFAULTS.style,
    rate: num(s.rate, 0, 120, DEFAULTS.rate),
    invCount: !!s.invCount,
    note: typeof s.note === 'string' ? s.note.slice(0, 1000) : '',
    noteImg: !!s.noteImg,
    editKey: EDIT_KEYS.some((k) => k.key === +s.editKey) ? +s.editKey : DEFAULTS.editKey,
    els,
  };
}
const anyOn = (s) => ITEMS.some((i) => s.els[i.key].on);
const dirOf = (root, inst) => path.join(root, 'cache', 'hud', 'run', inst.id);
/** 1.7.2 et plus : avant, le jeu est trop différent. */
const supported = (inst) => /^\d+\.\d+/.test(inst.mc) && Names.cmp(inst.mc, '1.7.2') >= 0;

function writeConfig(dir, s, fixed) {
  const alpha = Math.round(s.back * 2.55).toString(16).padStart(2, '0');
  const lines = [
    ...Object.entries(fixed).map(([k, v]) => `${k}=${v}`),
    `text=ff${s.text}`, `accent=ff${s.accent}`, `back=${alpha}000000`,
    `style=${s.style}`, `rate=${s.rate}`, `invCount=${s.invCount ? 1 : 0}`, `editKey=${s.editKey}`,
    ...(s.note ? [`note=${s.note.replace(/\n/g, '\\n')}`] : []),
    ...(s.noteImg ? [`noteImg=1`] : []),
    ...ITEMS.filter((i) => s.els[i.key].on).map((i) => { const e = s.els[i.key]; return `el.${i.key}=${e.x.toFixed(4)},${e.y.toFixed(4)},${e.scale}`; }),
  ];
  const f = path.join(dir, 'hud.cfg');
  fs.writeFileSync(f + '.tmp', lines.join('\n') + '\n');
  fs.renameSync(f + '.tmp', f);
}

class Hud {
  /** settings() : réglages du launcher. skin() : { url, slim }. onPositions(): rappel quand les positions changent en jeu. setSettings(partial) : met à jour les réglages. */
  constructor({ root, settings, setSettings, skin, onPositions }) { Object.assign(this, { root, settings, setSettings, skin, onPositions, live: new Map() }); }
  get() { return clean(this.settings().hud); }

  /** Arguments JVM pour cette instance, ou [] si le HUD n'y est pas affiché. Ne doit jamais empêcher le jeu de se lancer. */
  async prepare(inst) {
    const s = this.get();
    if (inst.hudOff || !supported(inst) || !anyOn(s)) return [];
    try {
      const dir = dirOf(this.root, inst);
      fs.mkdirSync(dir, { recursive: true });
      for (const f of ['agent.jar', 'boot.jar', 'core.jar']) {
        const data = fs.readFileSync(path.join(__dirname, '..', 'ingame', 'hud', f)), dest = path.join(dir, f);
        if (!fs.existsSync(dest) || !fs.readFileSync(dest).equals(data)) fs.writeFileSync(dest, data);
      }
      const names = await Names.resolve(this.root, inst.mc, inst.loader).catch((e) => { console.log('HUD, noms :', e.message); return ''; });
      const sk = await Promise.race([Promise.resolve(this.skin()).catch(() => null), new Promise((ok) => setTimeout(ok, 5000, null))]);
      if (sk && sk.url) fs.writeFileSync(path.join(dir, 'skin.png'), Buffer.from(sk.url.split(',')[1], 'base64'));
      fs.rmSync(path.join(dir, 'music.txt'), { force: true });
      fs.rmSync(path.join(dir, 'art.png'), { force: true });
      // Copie l'image de note si elle existe.
      this.syncNoteImage(dir);
      const fixed = { names, jar: path.join(this.root, 'versions', inst.mc, `${inst.mc}.jar`), slim: sk && sk.slim ? 1 : 0 };
      writeConfig(dir, s, fixed);
      this.watchPositions(dir, inst.id);
      this.live.set(inst.id, { dir, fixed });
      this.music();
      return [`-javaagent:${path.join(dir, 'agent.jar')}=${dir}`];
    } catch (e) { console.log('HUD ignoré :', e.message); return []; }
  }
  closed(id) {
    const r = this.live.get(id);
    if (r && r.watcher) try { r.watcher.close(); } catch {}
    this.live.delete(id);
    this.music();
  }
  /** Réglages modifiés dans le launcher : les jeux ouverts les appliquent aussitôt. */
  changed() {
    const s = this.get();
    for (const { dir, fixed } of this.live.values()) { try { writeConfig(dir, s, fixed); } catch {} this.syncNoteImage(dir); }
    this.music();
  }

  /** Image de note : stockée dans le dossier du launcher, copiée vers chaque run. */
  noteImagePath() { return path.join(this.root, 'hud-note.png'); }
  syncNoteImage(dir) {
    const src = this.noteImagePath(), dest = path.join(dir, 'note.png');
    try { if (fs.existsSync(src)) fs.copyFileSync(src, dest); else fs.rmSync(dest, { force: true }); } catch {}
  }
  setNoteImage(src) {
    if (src) {
      if (!/\.(png|jpg|jpeg|webp|gif)$/i.test(src)) throw new Error('Format non supporté (png, jpg…)');
      if (fs.statSync(src).size > 8 * 1048576) throw new Error('Image trop lourde (8 Mo max)');
      // On réécrit en PNG en passant, mais Png.java du mod lit seulement du PNG : donc on force png
      // Si l'utilisateur passe un jpg, on laisse tel quel : le mod ne lira pas. On copie l'extension originale sous .png si c'est déjà png.
      const ext = path.extname(src).toLowerCase();
      if (ext !== '.png') throw new Error('Pour l’instant, seul PNG est lu en jeu. Convertis-la avant.');
      fs.copyFileSync(src, this.noteImagePath());
    } else {
      fs.rmSync(this.noteImagePath(), { force: true });
    }
    this.changed();
  }
  hasNoteImage() { return fs.existsSync(this.noteImagePath()); }

  /** Surveille hud.pos écrit par le jeu en mode édition : rapatrie les positions dans les réglages. */
  watchPositions(dir, id) {
    const file = path.join(dir, 'hud.pos');
    const apply = () => {
      let txt; try { txt = fs.readFileSync(file, 'utf8'); } catch { return; }
      const cur = (this.settings().hud || {}).els || {};
      const els = { ...cur };
      let changed = false;
      for (const line of txt.split(/\r?\n/)) {
        const i = line.indexOf('=');
        if (i < 0) continue;
        const k = line.slice(0, i), parts = line.slice(i + 1).split(',');
        if (parts.length < 3) continue;
        const nx = +parts[0], ny = +parts[1], ns = +parts[2];
        if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(ns)) continue;
        const e = els[k] || (els[k] = {});
        if (e.x !== nx || e.y !== ny || e.scale !== ns) { e.x = nx; e.y = ny; e.scale = ns; changed = true; }
      }
      if (changed && this.setSettings) {
        this.setSettings({ hud: clean({ ...this.settings().hud, els }) });
        // Propage aux autres jeux ouverts + prévient le renderer.
        this.changed();
        if (this.onPositions) try { this.onPositions(); } catch {}
      }
    };
    let timer = null;
    try {
      const watcher = fs.watch(dir, { persistent: false }, (_, name) => {
        if (name !== 'hud.pos') return;
        clearTimeout(timer); timer = setTimeout(apply, 120);
      });
      this.live.set(id, { ...(this.live.get(id) || {}), watcher });
    } catch { /* fs.watch peut échouer sur certains systèmes */ }
  }

  /** Titre + pochette en cours, lus dans Windows quand un jeu HUD est ouvert. */
  music() {
    const s = this.get();
    const want = process.platform === 'win32' && this.live.size > 0 && s.els.music.on;
    if (!want) { if (this.ps) { this.ps.kill(); this.ps = null; } return; }
    if (this.ps) return;
    const p = this.ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', MUSIC], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let rest = '';
    p.stdout.setEncoding('utf8').on('data', (d) => {
      const l = (rest + d).split(/\r?\n/);
      rest = l.pop();
      for (const line of l) {
        if (!line) continue;
        const sep = line.indexOf('|');
        const txtB64 = sep < 0 ? line : line.slice(0, sep);
        const artB64 = sep < 0 ? '' : line.slice(sep + 1);
        const txt = Buffer.from(txtB64, 'base64').toString('utf8');
        for (const { dir } of this.live.values()) {
          try { fs.writeFileSync(path.join(dir, 'music.txt'), txt); } catch {}
          try {
            const f = path.join(dir, 'art.png');
            if (artB64) fs.writeFileSync(f, Buffer.from(artB64, 'base64'));
            else fs.rmSync(f, { force: true });
          } catch {}
        }
      }
    });
    p.on('error', () => {}).on('exit', () => { if (this.ps === p) this.ps = null; });
  }
  stop() {
    for (const r of this.live.values()) if (r.watcher) try { r.watcher.close(); } catch {}
    this.live.clear();
    this.music();
  }
}

// PowerShell : transport des titres + pochette (base64 PNG) via stdout, une ligne « titre_b64|art_b64 » quand ça change.
const MUSIC = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$as = ([System.WindowsRuntimeSystemExtensions].GetMethods() | ? { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*1' })[0]
function Wait-Op($op, $t) { $k = $as.MakeGenericMethod($t).Invoke($null, @($op)); $null = $k.Wait(3000); $k.Result }
$M = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$P = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$S = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$m = Wait-Op ($M::RequestAsync()) $M
$old = ''
$oldArt = ''
while ($true) {
  $s = ''
  $art = ''
  try {
    $c = $m.GetCurrentSession()
    if ($c -and [int]$c.GetPlaybackInfo().PlaybackStatus -eq 4) {
      $i = Wait-Op ($c.TryGetMediaPropertiesAsync()) $P
      $s = $i.Title + [char]10 + $i.Artist
      if ($i.Thumbnail -and $old -ne ($i.Title + [char]10 + $i.Artist)) {
        try {
          $stream = Wait-Op ($i.Thumbnail.OpenReadAsync()) $S
          if ($stream -and $stream.Size -gt 0 -and $stream.Size -lt 2097152) {
            $size = [int]$stream.Size
            $buf = New-Object 'Windows.Storage.Streams.Buffer' $size
            $buf = Wait-Op ($stream.ReadAsync($buf, $size, [Windows.Storage.Streams.InputStreamOptions]::None)) ([Windows.Storage.Streams.IBuffer])
            $reader = [Windows.Storage.Streams.DataReader]::FromBuffer($buf)
            $bytes = New-Object byte[] $size
            $reader.ReadBytes($bytes)
            $art = [Convert]::ToBase64String($bytes)
          }
        } catch {}
      } else { $art = $oldArt }
    }
  } catch {}
  if ($s -ne $old -or $art -ne $oldArt) {
    $old = $s; $oldArt = $art
    [Console]::Out.WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($s)) + '|' + $art)
    [Console]::Out.Flush()
  }
  if (-not (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue)) { exit }
  Start-Sleep -Milliseconds 1500
}`;
module.exports = { Hud, ITEMS, STYLES, EDIT_KEYS, clean, supported };
