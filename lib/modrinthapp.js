// Lecture des instances de Modrinth App (sa base n'est jamais modifiée).
const fs = require('fs');
const os = require('os');
const path = require('path');

const appDir = () => process.env.MODRINTH_APP_DIR || path.join(process.env.APPDATA || '', 'ModrinthApp');

function open(fn) {
  const file = path.join(appDir(), 'app.db');
  if (!fs.existsSync(file)) return null;
  const { DatabaseSync } = require('node:sqlite');
  const run = (f) => { const db = new DatabaseSync(f, { readOnly: true }); try { return fn(db); } finally { db.close(); } };
  try { return run(file); } catch {
    // Base verrouillée ou journal à reprendre : on lit une copie.
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'breakout-'));
    try {
      for (const x of ['app.db', 'app.db-wal']) if (fs.existsSync(path.join(appDir(), x))) fs.copyFileSync(path.join(appDir(), x), path.join(tmp, x));
      const db = new DatabaseSync(path.join(tmp, 'app.db'));
      try { return fn(db); } finally { db.close(); }
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
}

/** [{ path, name, mc, loader, loaderVersion, ram, dir }] ; null si Modrinth App n'est pas installé. */
function list() {
  return open((db) => {
    const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
    const get = (sql) => { try { return db.prepare(sql).get(); } catch { return null; } };
    const base = get('SELECT custom_dir AS d FROM settings')?.d || appDir();
    const rows = has('instances')
      ? db.prepare('SELECT i.id, i.path, i.name, c.game_version AS mc, c.loader, c.loader_version AS lv FROM instances i JOIN instance_content_sets c ON c.id = i.applied_content_set_id ORDER BY i.last_played DESC').all()
      : db.prepare('SELECT path AS id, path, name, game_version AS mc, mod_loader AS loader, mod_loader_version AS lv FROM profiles ORDER BY last_played DESC').all();
    const ram = new Map();
    try {
      const q = has('instances') ? 'SELECT instance_id AS id, json(overrides) AS o FROM instance_launch_overrides' : 'SELECT path AS id, json_object(\'memory\', override_mc_memory_max) AS o FROM profiles';
      for (const r of db.prepare(q).all()) { const o = JSON.parse(r.o || '{}'); const m = o.memory && typeof o.memory === 'object' ? o.memory.maximum : o.memory; if (Number.isInteger(m) && m >= 1024) ram.set(r.id, m); }
    } catch {}
    return rows.map((r) => ({
      path: r.path, name: r.name, mc: r.mc, loader: r.loader, ram: ram.get(r.id) || null,
      loaderVersion: /^\d[\w.+-]*$/.test(r.lv || '') ? r.lv : null, dir: path.join(base, 'profiles', r.path),
    })).filter((r) => fs.existsSync(r.dir));
  });
}
module.exports = { list };
