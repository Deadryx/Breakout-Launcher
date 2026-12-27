const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const UA = 'BreakoutLauncher/0.1 (open-source minecraft launcher)';

async function getJSON(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { 'User-Agent': UA, ...(opts.headers || {}) } });
  if (!r.ok) throw new Error(`HTTP ${r.status} – ${url}`);
  return r.json();
}

function sha1File(p) {
  return crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex');
}

/** Télécharge url -> dest. Saute si le fichier existe déjà (et que sha1/size correspondent). */
/** strict : compare aussi l'empreinte d'un fichier déjà présent à la bonne taille (réparation). */
async function download(url, dest, { sha1, size, retries = 3, headers, strict } = {}) {
  if (fs.existsSync(dest) && !(strict && sha1 && sha1File(dest) !== sha1)) {
    try {
      const st = fs.statSync(dest);
      if (st.size > 0 && (!size || st.size === size) && (!sha1 || size || sha1File(dest) === sha1)) return false;
      if (st.size > 0 && sha1 && size && sha1File(dest) === sha1) return false;
    } catch {}
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, ...(headers || {}) }, redirect: 'follow' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (sha1 && crypto.createHash('sha1').update(buf).digest('hex') !== sha1) throw new Error('sha1 invalide');
      const tmp = dest + '.part';
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, dest);
      return true;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`Échec du téléchargement ${url} : ${lastErr && lastErr.message}`);
}

async function pool(items, n, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
}

const readJSON = (p, def) => {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return def; }
};
const writeJSON = (p, o) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(o, null, 2));
};

function mavenPath(name) {
  const [g, a, v, c] = name.split(':');
  const ext = v && v.includes('@') ? v.split('@')[1] : 'jar';
  const ver = v.split('@')[0];
  return `${g.replace(/\./g, '/')}/${a}/${ver}/${a}-${ver}${c ? '-' + c : ''}.${ext}`;
}

/** Throttle les callbacks de progression */
function makeProgress(cb, label) {
  let last = 0;
  return (done, total, sub) => {
    const now = Date.now();
    if (done !== total && now - last < 120) return;
    last = now;
    cb && cb({ label: sub ? `${label} – ${sub}` : label, pct: total ? done / total : 0 });
  };
}

/** Fichiers d'un dossier, en chemins relatifs. Suit les liens vers des fichiers, pas ceux vers des dossiers. */
function walk(dir, skip = () => false, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (skip(r)) continue;
    let file = e.isFile();
    if (e.isSymbolicLink()) try { file = fs.statSync(path.join(dir, r)).isFile(); } catch {}
    if (e.isDirectory()) out.push(...walk(dir, skip, r)); else if (file) out.push(r);
  }
  return out;
}

/** Copie un dossier fichier par fichier, avec progression. */
async function copyTree(from, to, { skip, P, label = 'Copie des fichiers' } = {}) {
  const files = walk(from, skip), pr = makeProgress(P, label);
  let n = 0;
  fs.mkdirSync(to, { recursive: true });
  for (const d of new Set(files.map((f) => path.posix.dirname(f)))) fs.mkdirSync(path.join(to, d), { recursive: true });
  await pool(files, 8, async (f) => { await fs.promises.copyFile(path.join(from, f), path.join(to, f)); pr(++n, files.length); });
  return files.length;
}

/** Un level.dat sain est une archive gzip complète. */
function levelOk(file) {
  try { return require('zlib').gunzipSync(fs.readFileSync(file)).length > 100; } catch { return false; }
}

module.exports = { levelOk, walk, copyTree, UA, getJSON, download, pool, readJSON, writeJSON, mavenPath, makeProgress, sha1File };
