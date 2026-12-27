// Sauvegardes des mondes : backups/<instance>/worlds/<monde>/<date>/ + <date>.json (écrit en dernier : sans lui, la sauvegarde est incomplète).
// Un fichier inchangé depuis la sauvegarde précédente est un lien physique vers celle-ci : il ne prend pas de place en plus.
const fs = require('fs');
const path = require('path');
const U = require('./util');

const MIN_FREE = 3 * 1024 ** 3;
const STAMP = /^\d{13}$/;
const savesDir = (root, id) => path.join(root, 'instances', id, 'saves');
const baseDir = (root, id) => path.join(root, 'backups', id, 'worlds');
const dirs = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch { return []; } };
const worlds = (root, id) => dirs(savesDir(root, id)).filter((w) => fs.existsSync(path.join(savesDir(root, id), w, 'level.dat')));

/** Sauvegardes complètes d'un monde, de la plus récente à la plus ancienne. */
function stamps(root, id, world) {
  const d = path.join(baseDir(root, id), world);
  return dirs(d).filter((s) => STAMP.test(s) && fs.existsSync(path.join(d, s + '.json'))).sort().reverse();
}
function check(root, id, world, stamp) {
  if (!dirs(baseDir(root, id)).includes(world) || (stamp && !stamps(root, id, world).includes(String(stamp)))) throw new Error('Sauvegarde introuvable');
}

function list(root, id) {
  const live = worlds(root, id);
  const all = [...new Set([...live, ...dirs(baseDir(root, id))])];
  return all.map((world) => ({
    world, exists: live.includes(world),
    items: stamps(root, id, world).map((s) => { const m = U.readJSON(path.join(baseDir(root, id), world, s + '.json'), {}); return { stamp: s, size: m.size || 0, reason: m.reason || 'auto' }; }),
  })).filter((w) => w.exists || w.items.length);
}

function drop(root, id, world, stamp) {
  const d = path.join(baseDir(root, id), world);
  fs.rmSync(path.join(d, stamp + '.json'), { force: true });
  fs.rmSync(path.join(d, stamp), { recursive: true, force: true });
}
function prune(root, id, world, keep) {
  const d = path.join(baseDir(root, id), world), ok = stamps(root, id, world);
  for (const s of ok.slice(keep)) drop(root, id, world, s);
  for (const s of dirs(d)) if (STAMP.test(s) && !ok.includes(s)) fs.rmSync(path.join(d, s), { recursive: true, force: true }); // copie interrompue
}

/** Sauvegarde un monde. Renvoie false s'il n'a pas changé depuis la dernière fois. */
async function one(root, id, world, reason, P) {
  const src = path.join(savesDir(root, id), world), d = path.join(baseDir(root, id), world);
  const files = U.walk(src).filter((r) => path.posix.basename(r) !== 'session.lock').map((r) => { const s = fs.statSync(path.join(src, r)); return [r, s.size, Math.floor(s.mtimeMs)]; });
  const last = stamps(root, id, world)[0];
  const prev = new Map(last ? U.readJSON(path.join(d, last + '.json'), { files: [] }).files.map((f) => [f[0], f]) : []);
  const same = (f) => { const p = prev.get(f[0]); return !!p && p[1] === f[1] && p[2] === f[2]; };
  const changed = files.filter((f) => !same(f));
  if (last && !changed.length && prev.size === files.length) return false;
  const need = changed.reduce((n, f) => n + f[1], 0);
  fs.mkdirSync(d, { recursive: true });
  const st = fs.statfsSync(d);
  if (st.bavail * st.bsize - need < MIN_FREE) throw new Error('espace disque insuffisant');
  const stamp = String(Date.now()), out = path.join(d, stamp);
  fs.mkdirSync(out);
  try {
    let n = 0;
    const pr = U.makeProgress(P, `Sauvegarde de « ${world} »`);
    for (const r of new Set(files.map((f) => path.posix.dirname(f[0])))) fs.mkdirSync(path.join(out, r), { recursive: true });
    await U.pool(files, 8, async (f) => {
      const dest = path.join(out, f[0]);
      let done = false;
      if (same(f)) try { await fs.promises.link(path.join(d, last, f[0]), dest); done = true; } catch {}
      if (!done) await fs.promises.copyFile(path.join(src, f[0]), dest);
      pr(++n, files.length);
    });
    U.writeJSON(path.join(d, stamp + '.json'), { reason, size: files.reduce((n, f) => n + f[1], 0), files });
  } catch (e) { fs.rmSync(out, { recursive: true, force: true }); throw e; }
  return true;
}

/** Sauvegarde tous les mondes d'une instance. L'échec d'un monde n'empêche pas les autres. */
async function all(root, id, keep, P = () => {}, reason = 'auto') {
  const errors = [];
  let done = 0;
  for (const w of worlds(root, id)) {
    // Monde devenu illisible : le sauvegarder finirait par effacer les bonnes sauvegardes
    if (stamps(root, id, w).length && !U.levelOk(path.join(savesDir(root, id), w, 'level.dat'))) continue;
    try { if (await one(root, id, w, reason, P)) { done++; prune(root, id, w, keep); } } catch (e) { errors.push(`${w} : ${e.message}`); }
  }
  return { done, errors };
}

/** Remet un monde dans l'état d'une sauvegarde. L'état actuel est sauvegardé d'abord. */
async function restore(root, id, world, stamp, keep, P = () => {}) {
  check(root, id, world, stamp);
  const dest = path.join(savesDir(root, id), world), d = path.join(baseDir(root, id), world);
  const exists = fs.existsSync(dest);
  if (exists) await one(root, id, world, 'avant restauration', P);
  const tmp = path.join(d, 'restore.tmp'), old = path.join(d, 'restore.old');
  for (const x of [tmp, old]) fs.rmSync(x, { recursive: true, force: true });
  await U.copyTree(path.join(d, String(stamp)), tmp, { P, label: 'Restauration du monde' }); // vraie copie : le jeu ne doit pas écrire dans la sauvegarde
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (exists) fs.renameSync(dest, old);
  try { fs.renameSync(tmp, dest); } catch (e) { if (exists) fs.renameSync(old, dest); throw e; }
  fs.rmSync(old, { recursive: true, force: true });
  prune(root, id, world, keep);
}
function remove(root, id, world, stamp) { check(root, id, world, stamp); drop(root, id, world, String(stamp)); }

/** Sauvegarde lisible : son level.dat se décompresse. */
const healthy = (root, id, world, stamp) => U.levelOk(path.join(baseDir(root, id), world, String(stamp), 'level.dat'));

module.exports = { healthy, list, all, restore, remove, worlds };
