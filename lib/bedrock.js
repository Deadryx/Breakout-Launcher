// Minecraft Bedrock : jeu officiel du Microsoft Store. Le launcher le détecte et le démarre ; l'achat, la connexion Xbox et les mises à jour restent chez Microsoft.
const { execFile, spawn } = require('child_process');

const EDITIONS = [
  { key: 'release', name: 'Minecraft Bedrock', pkg: 'Microsoft.MinecraftUWP', store: '9NBLGGH2JHXJ', scheme: 'minecraft' },
  { key: 'preview', name: 'Minecraft Bedrock Preview', pkg: 'Microsoft.MinecraftWindowsBeta', store: '9P5X4QVLC2XR', scheme: 'minecraft-preview' },
];
const EXE = 'Minecraft.Windows.exe';
const run = (file, args) => new Promise((ok) => execFile(file, args, { windowsHide: true, encoding: 'utf8', timeout: 20000 }, (e, out) => ok(e ? '' : out)));

/** Version affichée en jeu : 1.26.7101.0 -> 1.26.71 (les deux derniers chiffres sont un numéro de build). */
const pretty = (v) => { const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v || ''); return m ? `${m[1]}.${m[2]}.${+m[3] >= 100 ? Math.floor(+m[3] / 100) : +m[3]}` : v; };

let cache = null;
async function status(force) {
  if (cache && !force) return cache;
  const names = EDITIONS.map((e) => `'${e.pkg}'`).join(',');
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `@(${names} | ForEach-Object { Get-AppxPackage $_ } | ForEach-Object { $_.Name + '|' + $_.Version + '|' + $_.PackageFamilyName }) -join [char]10`]);
  const rows = out.split(/\r?\n/).map((l) => l.trim().split('|')).filter((x) => x.length === 3);
  cache = EDITIONS.map((e) => { const r = rows.find((x) => x[0] === e.pkg); return { key: e.key, name: e.name, installed: !!r, version: r ? pretty(r[1]) : null, family: r ? r[2] : null }; });
  return cache;
}
const edition = (key) => { const e = EDITIONS.find((x) => x.key === key); if (!e) throw new Error('Édition inconnue'); return e; };

/** Processus du jeu en cours. */
async function pids() {
  const out = await run('tasklist.exe', ['/FI', `IMAGENAME eq ${EXE}`, '/FO', 'CSV', '/NH']);
  return [...out.matchAll(/^"Minecraft\.Windows\.exe","(\d+)"/gim)].map((m) => +m[1]);
}

/** Démarre le jeu par son identifiant Windows, comme le menu Démarrer. */
async function launch(key) {
  const e = edition(key), s = (await status(true)).find((x) => x.key === key);
  if (!s.installed) throw new Error(`${e.name} n’est pas installé`);
  spawn('explorer.exe', [`shell:AppsFolder\\${s.family}!Game`], { detached: true, stdio: 'ignore' }).unref();
}
const storeUrl = (key) => `ms-windows-store://pdp/?ProductId=${edition(key).store}`;
/** Lien qui ouvre le jeu et rejoint un serveur Bedrock. */
function joinUrl(key, addr) {
  const m = /^([a-z0-9.-]{1,200})(?::(\d{1,5}))?$/i.exec(String(addr || '').trim());
  if (!m || (m[2] && +m[2] > 65535)) throw new Error('Adresse invalide');
  return `${edition(key).scheme}://connect/?serverUrl=${encodeURIComponent(m[1])}&serverPort=${m[2] || 19132}`;
}
module.exports = { status, launch, pids, storeUrl, joinUrl };
