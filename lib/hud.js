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
  { key: 'inv', title: 'Inventaire', desc: 'Le contenu de ton inventaire, sans l’ouvrir.', x: 0.99, y: 0.6, w: 169, h: 61 },
  { key: 'doll', title: 'Personnage', desc: 'Ton skin, qui s’accroupit et court avec toi.', x: 0.14, y: 0.97, w: 32, h: 66 },
  { key: 'music', title: 'Musique', desc: 'Le titre en cours sur le PC (Spotify, navigateur…).', x: 0.99, y: 0.01, w: 138, h: 27 },
];
const DEFAULTS = { text: 'FFFFFF', accent: '8B5CF6', back: 50, els: {} };
const HEX = /^[0-9a-f]{6}$/i;
const num = (v, lo, hi, or) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : or);

/** Réglages complets et valides, à partir de ce qui est enregistré. */
function clean(s = {}) {
  const els = {};
  for (const i of ITEMS) { const e = (s.els || {})[i.key] || {}; els[i.key] = { on: !!e.on, x: num(e.x, 0, 1, i.x), y: num(e.y, 0, 1, i.y), scale: num(e.scale, 0.5, 2.5, 1) }; }
  return { text: HEX.test(s.text) ? s.text : DEFAULTS.text, accent: HEX.test(s.accent) ? s.accent : DEFAULTS.accent, back: num(s.back, 0, 100, DEFAULTS.back), els };
}
const anyOn = (s) => ITEMS.some((i) => s.els[i.key].on);
const dirOf = (root, inst) => path.join(root, 'cache', 'hud', 'run', inst.id);
/** 1.7.2 et plus : avant, le jeu est trop différent. */
const supported = (inst) => /^\d+\.\d+/.test(inst.mc) && Names.cmp(inst.mc, '1.7.2') >= 0;

function writeConfig(dir, s, fixed) {
  const alpha = Math.round(s.back * 2.55).toString(16).padStart(2, '0');
  const lines = [...Object.entries(fixed).map(([k, v]) => `${k}=${v}`), `text=ff${s.text}`, `accent=ff${s.accent}`, `back=${alpha}000000`,
    ...ITEMS.filter((i) => s.els[i.key].on).map((i) => { const e = s.els[i.key]; return `el.${i.key}=${e.x.toFixed(4)},${e.y.toFixed(4)},${e.scale}`; })];
  const f = path.join(dir, 'hud.cfg');
  fs.writeFileSync(f + '.tmp', lines.join('\n') + '\n');
  fs.renameSync(f + '.tmp', f);
}

class Hud {
  /** settings() : réglages du launcher. skin() : { url, slim }. */
  constructor({ root, settings, skin }) { Object.assign(this, { root, settings, skin, live: new Map() }); }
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
      const fixed = { names, jar: path.join(this.root, 'versions', inst.mc, `${inst.mc}.jar`), slim: sk && sk.slim ? 1 : 0 };
      writeConfig(dir, s, fixed);
      this.live.set(inst.id, { dir, fixed });
      this.music();
      return [`-javaagent:${path.join(dir, 'agent.jar')}=${dir}`];
    } catch (e) { console.log('HUD ignoré :', e.message); return []; }
  }
  closed(id) { this.live.delete(id); this.music(); }
  /** Réglages modifiés dans le launcher : les jeux ouverts les appliquent aussitôt. */
  changed() {
    const s = this.get();
    for (const { dir, fixed } of this.live.values()) try { writeConfig(dir, s, fixed); } catch {}
    this.music();
  }

  /** Titre en cours, lu dans Windows seulement quand un jeu est ouvert avec l'élément « Musique ». */
  music() {
    const want = process.platform === 'win32' && this.live.size > 0 && this.get().els.music.on;
    if (!want) { if (this.ps) { this.ps.kill(); this.ps = null; } return; }
    if (this.ps) return;
    const p = this.ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', MUSIC], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let rest = '';
    p.stdout.setEncoding('utf8').on('data', (d) => {
      const l = (rest + d).split(/\r?\n/);
      rest = l.pop();
      const last = l[l.length - 1];
      if (last === undefined) return;
      const txt = Buffer.from(last, 'base64').toString('utf8');
      for (const { dir } of this.live.values()) try { fs.writeFileSync(path.join(dir, 'music.txt'), txt); } catch {}
    });
    p.on('error', () => {}).on('exit', () => { if (this.ps === p) this.ps = null; });
  }
  stop() { this.live.clear(); this.music(); }
}
const MUSIC = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$as = ([System.WindowsRuntimeSystemExtensions].GetMethods() | ? { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*1' })[0]
function Wait-Op($op, $t) { $k = $as.MakeGenericMethod($t).Invoke($null, @($op)); $null = $k.Wait(3000); $k.Result }
$M = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$P = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$m = Wait-Op ($M::RequestAsync()) $M
$old = $null
while ($true) {
  $s = ''
  try { $c = $m.GetCurrentSession(); if ($c -and [int]$c.GetPlaybackInfo().PlaybackStatus -eq 4) { $i = Wait-Op ($c.TryGetMediaPropertiesAsync()) $P; $s = $i.Title + [char]10 + $i.Artist } } catch {}
  if ($s -ne $old) { $old = $s; [Console]::Out.WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($s))); [Console]::Out.Flush() }
  if (-not (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue)) { exit }
  Start-Sleep -Milliseconds 1500
}`;
module.exports = { Hud, ITEMS, clean, supported };
