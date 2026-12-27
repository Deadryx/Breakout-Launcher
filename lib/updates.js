// Mise à jour des mods d'une instance, avec retour en arrière (les 3 dernières mises à jour).
const fs = require('fs');
const path = require('path');
const U = require('./util');
const M = require('./mods');

const KEEP = 3;
const RANK = { release: 0, beta: 1, alpha: 2 };
const modsDir = (root, inst) => path.join(root, 'instances', inst.id, 'mods');
const oldDir = (root, inst, t) => path.join(root, 'backups', inst.id, 'mods', String(t));
const onDisk = (dir, m) => [m.file, m.file + '.disabled'].find((f) => fs.existsSync(path.join(dir, f)));

/** Mises à jour disponibles : [{ file, title, icon, from, to, url, sha1, newFile, deps }]. */
async function check(root, inst, settings) {
  const dir = modsDir(root, inst), out = [];
  const mr = new Map();
  for (const m of inst.mods) if (m.source === 'modrinth') { const f = onDisk(dir, m); if (f) mr.set(U.sha1File(path.join(dir, f)), m); }
  const hashes = [...mr.keys()];
  if (hashes.length) {
    const post = (p, b) => U.getJSON(`${M.MR}/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ algorithm: 'sha1', hashes, ...b }) });
    const q = { loaders: M.loadersFor(inst.loader, inst.mc), game_versions: [inst.mc] };
    const latest = async (loaders) => Promise.all([post('version_files/update', { ...q, loaders }), post('version_files/update', { ...q, loaders, version_types: ['release'] })]);
    // « stable » : quelqu'un en version stable ne doit pas recevoir de bêta. Sur Quilt, un mod Fabric reste en version Fabric.
    const [cur, [any, stable], fab] = await Promise.all([post('version_files', {}), latest(q.loaders), inst.loader === 'quilt' ? latest(['fabric']) : null]);
    if (fab) for (const h of hashes) if (cur[h]?.loaders.includes('fabric')) { any[h] = fab[0][h]; stable[h] = fab[1][h]; }
    for (const [h, m] of mr) {
      const c = cur[h];
      if (!c) continue;
      const v = RANK[c.version_type] ? any[h] : stable[h];
      if (!v || v.id === c.id || v.project_id !== c.project_id || !(Date.parse(v.date_published) > Date.parse(c.date_published)) || RANK[v.version_type] > RANK[c.version_type]) continue;
      const f = v.files.find((x) => x.primary) || v.files[0];
      if (!f || f.hashes.sha1 === h) continue;
      out.push({ file: m.file, title: m.title, icon: m.icon, from: c.version_number, to: v.version_number, url: f.url, sha1: f.hashes.sha1, newFile: f.filename, deps: (v.dependencies || []).filter((d) => d.dependency_type === 'required' && d.project_id).map((d) => d.project_id) });
    }
  }
  if (M.cfConfigured(settings)) {
    await U.pool(inst.mods.filter((m) => m.source === 'curseforge'), 6, async (m) => {
      const f = await M.cfFile(m.id, inst.mc, inst.loader, settings.curseforgeKey).catch(() => null);
      if (!f || f.fileName === m.file) return;
      out.push({ file: m.file, title: m.title, icon: m.icon, from: m.file, to: f.displayName, url: f.downloadUrl, sha1: f.hashes?.find((h) => h.algo === 1)?.value, newFile: f.fileName, deps: [] });
    });
  }
  return out.sort((a, b) => a.title.localeCompare(b.title, 'fr'));
}

/** Installe les mises à jour choisies. Tout est téléchargé avant de toucher au dossier mods. */
async function apply(root, inst, updates, settings, P = () => {}) {
  const dir = modsDir(root, inst), t = Date.now(), keep = oldDir(root, inst, t), tmp = path.join(keep, 'new');
  const rec = { t, changes: [], added: [] };
  try {
    let n = 0;
    const pr = U.makeProgress(P, 'Téléchargement des mises à jour');
    await U.pool(updates, 6, async (u) => { u.name = path.basename(u.newFile); await U.download(u.url, path.join(tmp, u.name), { sha1: u.sha1 }); pr(++n, updates.length); });
    for (const u of updates) {
      const m = inst.mods.find((x) => x.file === u.file), f = m && onDisk(dir, m);
      if (!f) continue;
      const off = f.endsWith('.disabled') ? '.disabled' : '';
      fs.renameSync(path.join(dir, f), path.join(keep, f));
      const c = { oldFile: m.file, newFile: u.name, title: m.title };
      rec.changes.push(c);
      fs.renameSync(path.join(tmp, u.name), path.join(dir, u.name + off));
      m.file = u.name;
    }
  } catch (e) {
    undo(root, inst, rec);
    fs.rmSync(keep, { recursive: true, force: true });
    throw new Error(/EBUSY|EPERM|EACCES/.test(e.code || '') ? 'Un mod est utilisé par un autre programme : ferme Minecraft puis réessaie' : e.message);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  // Une nouvelle version peut demander un mod de plus
  for (const id of new Set(updates.flatMap((u) => u.deps))) {
    try { rec.added.push(...(await M.installMod(root, inst, { source: 'modrinth', id }, settings)).map((x) => x.file)); } catch {}
  }
  inst.modUpdates = [rec, ...(inst.modUpdates || [])];
  for (const r of inst.modUpdates.splice(KEEP)) fs.rmSync(oldDir(root, inst, r.t), { recursive: true, force: true });
  return { updated: rec.changes.length, added: rec.added.length };
}

function undo(root, inst, rec) {
  const dir = modsDir(root, inst), keep = oldDir(root, inst, rec.t);
  let n = 0;
  for (const c of [...rec.changes].reverse()) {
    const m = inst.mods.find((x) => x.file === c.newFile), old = onDisk(keep, { file: c.oldFile });
    if (!m || !old) continue; // retiré ou remplacé depuis : on n'y touche pas
    const cur = onDisk(dir, m), off = cur && cur.endsWith('.disabled') ? '.disabled' : '';
    if (cur) fs.rmSync(path.join(dir, cur));
    fs.renameSync(path.join(keep, old), path.join(dir, c.oldFile + (cur ? off : old.endsWith('.disabled') ? '.disabled' : '')));
    m.file = c.oldFile;
    n++;
  }
  return n;
}

/** Annule la dernière mise à jour. */
function rollback(root, inst) {
  const rec = (inst.modUpdates || [])[0];
  if (!rec) throw new Error('Aucune mise à jour à annuler');
  let n;
  try { n = undo(root, inst, rec); } catch { throw new Error('Un mod est utilisé par un autre programme : ferme Minecraft puis réessaie'); }
  for (const f of rec.added) { const m = inst.mods.find((x) => x.file === f); if (m) M.removeMod(root, inst, m); }
  inst.modUpdates.shift();
  fs.rmSync(oldDir(root, inst, rec.t), { recursive: true, force: true });
  return n;
}
module.exports = { check, apply, rollback };
