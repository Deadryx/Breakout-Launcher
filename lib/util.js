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
async function download(url, dest, { sha1, size, retries = 3, headers } = {}) {
  if (fs.existsSync(dest)) {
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

module.exports = { UA, getJSON, download, pool, readJSON, writeJSON, mavenPath, makeProgress, sha1File };
