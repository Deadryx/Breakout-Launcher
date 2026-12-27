// Réparation automatique après un plantage : plan(...) choisit quoi faire, run(...) le fait.
// Chaque action n'est tentée qu'une fois par série de plantages (inst.tried) : si elle n'a pas suffi, on passe à la suivante.
const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');
const U = require('./util');
const M = require('./mods');
const Pk = require('./packs');
const Up = require('./updates');
const B = require('./backup');

const keyOf = (s) => `${s.do}:${s.file || s.dep || s.world || s.config || s.value || ''}`;
const loaderIds = /^(fabricloader|fabric-loader|quilt_loader|forge|neoforge)$/;
const gameIds = /^(minecraft|java)$/;
// Identifiant dans le jeu -> nom sur Modrinth, quand ils diffèrent
const ALIAS = { fabric: 'fabric-api', 'cloth-config2': 'cloth-config', yet_another_config_lib_v3: 'yacl', 'yet-another-config-lib': 'yacl', architectury: 'architectury-api', quilted_fabric_api: 'qsl', geckolib3: 'geckolib', forgeconfigapiport: 'forge-config-api-port', 'cardinal-components-base': 'cardinal-components-api', terrablender: 'terrablender', kotlinforforge: 'kotlin-for-forge' };
const slim = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

/** Identifiants fournis par un jar, y compris ses jars internes. */
function provides(buf, depth = 0) {
  const out = [];
  let zip;
  try { zip = new AdmZip(buf); } catch { return out; }
  const read = (n) => { const e = zip.getEntry(n); return e ? e.getData().toString('utf8') : ''; };
  const f = read('fabric.mod.json') || read('quilt.mod.json');
  if (f) {
    const id = /"id"\s*:\s*"([\w.-]+)"/.exec(f), pr = /"provides"\s*:\s*\[([^\]]*)\]/.exec(f);
    if (id) out.push(id[1]);
    if (pr) out.push(...[...pr[1].matchAll(/"([\w.-]+)"/g)].map((x) => x[1]));
  }
  for (const n of ['META-INF/mods.toml', 'META-INF/neoforge.mods.toml']) for (const x of read(n).split(/\[\[dependencies/)[0].matchAll(/^\s*modId\s*=\s*["']([\w.-]+)["']/gm)) out.push(x[1]);
  if (depth < 1) for (const e of zip.getEntries()) if (/^META-INF\/(jars|jarjar)\/[^/]+\.jar$/.test(e.entryName)) out.push(...provides(e.getData(), depth + 1));
  return out;
}

/** Trouve sur Modrinth le mod qui fournit cet identifiant. Le jar est ouvert pour en être sûr : un nom proche ne suffit pas. */
async function findMod(dep, inst) {
  const names = [...new Set([ALIAS[dep], dep, dep.replace(/_/g, '-')].filter(Boolean))];
  const hits = await M.mrSearch({ q: dep.replace(/[_-]/g, ' '), mc: inst.mc, loader: inst.loader }).catch(() => ({ items: [] }));
  for (const id of [...new Set([...names, ...hits.items.slice(0, 4).map((h) => h.slug)])]) {
    const v = await M.mrVersion(id, inst.mc, inst.loader).catch(() => null);
    const f = v && (v.files.find((x) => x.primary) || v.files[0]);
    if (!f || f.size > 60 * 1048576) continue;
    const tmp = path.join(os.tmpdir(), `breakout-${process.pid}-${f.hashes.sha1}.jar`);
    try {
      await U.download(f.url, tmp, { sha1: f.hashes.sha1 });
      if (provides(fs.readFileSync(tmp)).some((x) => slim(x) === slim(dep))) return v.project_id;
    } catch {} finally { fs.rmSync(tmp, { force: true }); }
  }
  return null;
}

/** Version de ce mod qui convient à l'instance, différente de celle installée. null si aucune. */
async function better(root, inst, m, same = false) {
  if (m.source !== 'modrinth') return null;
  const file = path.join(root, 'instances', inst.id, 'mods', m.file);
  const sha = fs.existsSync(file) ? U.sha1File(file) : '';
  const v = await M.mrVersion(m.id, inst.mc, inst.loader);
  if (!v) return null;
  const cur = (await Pk.lookup([sha]))[sha];
  const f = v.files.find((x) => x.primary) || v.files[0];
  if (!same && f.hashes.sha1 === sha) return null;
  // Bonne version du jeu mais plus ancienne que l'actuelle : ce serait un retour en arrière au hasard
  const fits = cur && cur.game_versions.includes(inst.mc) && cur.loaders.some((l) => M.loadersFor(inst.loader, inst.mc).includes(l));
  if (!same && fits && Date.parse(v.date_published) <= Date.parse(cur.date_published)) return null;
  return { fits, u: { file: m.file, title: m.title, from: cur ? cur.version_number : m.file, to: v.version_number, url: f.url, sha1: f.hashes.sha1, newFile: f.filename, deps: (v.dependencies || []).filter((d) => d.dependency_type === 'required' && d.project_id).map((d) => d.project_id) } };
}

/** Dépendances déclarées sur Modrinth mais absentes ou désactivées. */
async function lacking(root, inst, m) {
  const f = path.join(root, 'instances', inst.id, 'mods', m.file);
  if (m.source !== 'modrinth' || !fs.existsSync(f)) return [];
  const sha = U.sha1File(f), cur = (await Pk.lookup([sha]))[sha];
  const out = [];
  for (const d of (cur && cur.dependencies) || []) {
    if (d.dependency_type !== 'required' || !d.project_id) continue;
    const have = inst.mods.find((x) => x.id === d.project_id);
    if (have && have.enabled !== false) continue;
    if (have) { out.push({ do: 'enable', file: have.file, title: have.title }); continue; }
    const p = await M.mrProject(d.project_id).catch(() => null);
    if (p) out.push({ do: 'install', dep: d.project_id, project: d.project_id, title: p.title });
  }
  return out;
}

const TEXT = {
  ram: (s) => `Régler la mémoire de l’instance sur ${(s.value / 1024).toFixed(1).replace('.', ',')} Go`,
  java: () => 'Remettre Java sur « Automatique »',
  jvm: () => 'Effacer les arguments JVM personnalisés',
  loader: (s) => `Mettre à jour ${s.title}`,
  files: () => 'Vérifier tous les fichiers du jeu et retélécharger ceux qui sont abîmés',
  config: (s) => `Écarter le fichier config/${s.config} (gardé à côté, en « .abime »)`,
  world: (s) => `Restaurer « ${s.world} » à sa dernière sauvegarde (${new Date(+s.stamp).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })})`,
  change: (s) => `Remplacer « ${s.title} » par la version ${s.u.to}${s.wrong ? `, faite pour Minecraft ${s.mc}` : ''}`,
  install: (s) => `Installer « ${s.title} »`,
  enable: (s) => `Réactiver « ${s.title} »`,
  disable: (s) => `Désactiver « ${s.title} »${s.why ? ` (${s.why})` : ''}`,
  rollback: (s) => `Annuler la mise à jour des mods du ${new Date(s.value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`,
};

/** Actions proposées : [{ do, text, … }]. Vide si rien d'utile n'est possible. */
async function plan(root, inst, c, settings) {
  const tried = new Set(inst.tried || []), out = [];
  const add = (s) => { if (tried.has(keyOf(s)) || out.some((x) => keyOf(x) === keyOf(s))) return false; out.push({ ...s, text: TEXT[s.do](s) }); return true; };
  const mod = (file) => file && inst.mods.find((m) => m.file === file && m.enabled !== false);
  const off = (m, why) => m && add({ do: 'disable', file: m.file, title: m.title, why });
  /** Du plus doux au plus fort : autre version, ce qui lui manque, puis désactivation. */
  const heal = async (m, why) => {
    if (!m) return;
    if (!tried.has(`change:${m.file}`)) {
      const b = await better(root, inst, m).catch(() => null);
      if (b && add({ do: 'change', file: m.file, title: m.title, u: b.u, wrong: !b.fits, mc: inst.mc })) return;
    }
    let done = false;
    for (const s of await lacking(root, inst, m).catch(() => [])) done = add(s) || done;
    if (!done) off(m, why);
  };

  if (c.cause === 'ram') { if (c.ram) add({ do: 'ram', value: c.ram }); }
  else if (c.cause === 'jvm') { if (inst.jvmArgs || settings.jvmArgs) add({ do: 'jvm' }); }
  else if (c.cause === 'fichiers') add({ do: 'files' });
  else if (c.cause === 'config') add({ do: 'config', config: c.config });
  else if (c.cause === 'monde') {
    const w = c.world && B.list(root, inst.id).find((x) => x.world === c.world);
    // Ni une copie faite au moment de réparer, ni une sauvegarde elle-même abîmée, ni une déjà essayée
    const good = w && w.items.find((i) => !/^avant/.test(i.reason) && !tried.has(`stamp:${i.stamp}`) && B.healthy(root, inst.id, c.world, i.stamp));
    if (good) add({ do: 'world', world: c.world, stamp: good.stamp });
  } else if (c.cause === 'abime') {
    for (const m of c.mods) { const b = await better(root, inst, m, true).catch(() => null); if (!b || !add({ do: 'change', file: m.file, title: m.title, u: b.u })) off(m, 'fichier abîmé'); }
  } else if (c.cause === 'java') {
    if ((inst.java && inst.java.type !== 'auto') || settings.javaPath) add({ do: 'java' });
    else await heal(c.mods[0]);
  } else if (c.cause === 'conflit') {
    for (const f of c.facts) {
      const m = mod(f.file);
      if (f.kind === 'double') {
        const all = f.files.map(mod).filter(Boolean), t = (x) => { try { return fs.statSync(path.join(root, 'instances', inst.id, 'mods', x.file)).mtimeMs; } catch { return 0; } };
        const keep = all.find((x) => x.slug === 'qsl') || [...all].sort((a, b) => t(b) - t(a))[0];
        for (const x of all) if (x !== keep) off(x, 'en double');
      } else if (f.kind === 'clash') await heal(m);
      else if (gameIds.test(f.dep)) await heal(m, `pas fait pour Minecraft ${inst.mc}`);
      else if (loaderIds.test(f.dep)) { if (!add({ do: 'loader', value: inst.versionId, title: { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' }[inst.loader] })) off(m); }
      else {
        const have = inst.mods.find((x) => x.slug === f.dep || slim(x.slug) === slim(ALIAS[f.dep] || f.dep) || slim(x.title) === slim(f.dep));
        if (f.kind === 'missing' && have && have.enabled === false) { if (!add({ do: 'enable', file: have.file, title: have.title })) off(m); }
        else if (f.kind === 'missing' && !have) {
          const p = tried.has(`install:${f.dep}`) ? null : await findMod(f.dep, inst).catch(() => null);
          const name = p && await M.mrProject(p).then((x) => x.title).catch(() => f.dep);
          if (!p || !add({ do: 'install', dep: f.dep, project: p, title: name })) off(m, `« ${f.dep} » est introuvable`);
        } else {
          const b = have && !tried.has(`change:${have.file}`) && await better(root, inst, have).catch(() => null);
          if (!b || !add({ do: 'change', file: have.file, title: have.title, u: b.u })) await heal(m);
        }
      }
    }
  } else if (c.cause === 'mod') {
    // Un mod à la fois : inutile d'en retirer trois si le premier suffit.
    for (const m of c.mods) { await heal(mod(m.file)); if (out.length) break; }
  }
  // Rien de précis : ce qui a changé depuis la dernière fois où le jeu marchait
  if (!out.length && /^(mod|inconnue|natif|java)$/.test(c.cause)) {
    const rec = (inst.modUpdates || [])[0], dir = path.join(root, 'instances', inst.id, 'mods');
    if (rec && rec.t > (inst.lastOk || 0)) add({ do: 'rollback', value: rec.t });
    if (!out.length && inst.lastOk) {
      const fresh = inst.mods.filter((m) => { try { return m.enabled !== false && fs.statSync(path.join(dir, m.file)).mtimeMs > inst.lastOk; } catch { return false; } });
      if (fresh.length && fresh.length <= 8) for (const m of fresh) off(m, 'ajouté depuis la dernière partie réussie');
    }
    if (!out.length && c.phase === 'lancement') add({ do: 'files' });
  }
  return out;
}

/** Applique le plan. svc fournit ce qui touche à la version du jeu. Renvoie { done, failed }. */
async function run(svc, inst, steps, P) {
  const { root } = svc, done = [], failed = [];
  // Retirer ou changer un mod peut effacer ses blocs d'un monde : on met les mondes à l'abri d'abord.
  if (steps.some((s) => /^(disable|change|rollback|loader)$/.test(s.do))) {
    const b = await B.all(root, inst.id, svc.keep(), P, 'avant réparation');
    if (b.errors.length) throw new Error(`Réparation annulée, un monde n’a pas pu être sauvegardé : ${b.errors.join(' ; ')}`);
  }
  const changes = steps.filter((s) => s.do === 'change');
  const todo = [...steps.filter((s) => s.do !== 'change'), ...(changes.length ? [{ do: 'changes' }] : [])];
  for (const s of todo) {
    const texts = s.do === 'changes' ? changes.map((x) => x.text) : [s.text];
    const m = s.file && inst.mods.find((x) => x.file === s.file);
    try {
      P({ label: s.text || 'Remplacement des mods', pct: 0 });
      if (s.do === 'ram') inst.ram = s.value;
      else if (s.do === 'java') { inst.java = { type: 'auto', value: '' }; svc.db.settings.javaPath = ''; }
      else if (s.do === 'jvm') { if (inst.jvmArgs) inst.jvmArgs = ''; else svc.db.settings.jvmArgs = ''; }
      else if (s.do === 'files') await svc.verifyGame(inst, P);
      else if (s.do === 'loader') await svc.updateLoader(inst, P);
      else if (s.do === 'config') fs.renameSync(path.join(root, 'instances', inst.id, 'config', s.config), path.join(root, 'instances', inst.id, 'config', `${s.config}.${Date.now()}.abime`));
      else if (s.do === 'world') await B.restore(root, inst.id, s.world, s.stamp, svc.keep(), P);
      else if (s.do === 'changes') { const r = await Up.apply(root, inst, changes.map((x) => ({ ...x.u })), svc.db.settings, P); if (!r.updated) throw new Error('aucun mod remplacé'); }
      else if (s.do === 'install') await M.installMod(root, inst, { source: 'modrinth', id: s.project }, svc.db.settings);
      else if (s.do === 'enable') { if (m && !m.enabled) M.toggleMod(root, inst, m); }
      else if (s.do === 'disable') { if (m && m.enabled) M.toggleMod(root, inst, m); }
      else if (s.do === 'rollback') Up.rollback(root, inst);
      done.push(...texts);
    } catch (e) { failed.push(...texts.map((t) => `${t} : ${e.message}`)); }
  }
  // Une restauration peut être retentée avec une sauvegarde plus ancienne : on retient la date, pas le monde.
  inst.tried = [...new Set([...(inst.tried || []), ...steps.map((s) => (s.do === 'world' ? `stamp:${s.stamp}` : keyOf(s)))])];
  return { done, failed };
}
module.exports = { plan, run, provides, findMod };
