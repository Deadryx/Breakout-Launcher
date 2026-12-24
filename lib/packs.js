// Modpacks : import .mrpack (Modrinth) et .brkt (Breakout), export .brkt.
//
// Un .brkt est un zip contenant :
//   brkt.json   { format: 1, name, mc, loader, loaderVersion, ram, image, mods, resourcepacks, files: [{ path, url, sha1, size }] }
//   overrides/  fichiers copiés tels quels dans l'instance (réglages, mods introuvables en ligne)
//   banner.*    bannière de l'instance (facultatif)
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const U = require('./util');

const FORMAT = 1;
const LOADERS = ['vanilla', 'fabric', 'forge'];
const HOSTS = ['cdn.modrinth.com', 'github.com', 'raw.githubusercontent.com', 'gitlab.com', 'edge.forgecdn.net', 'mediafilez.forgecdn.net'];
const EXPORT_DIRS = ['mods', 'config', 'defaultconfigs', 'resourcepacks', 'shaderpacks', 'datapacks', 'kubejs'];
const IMG = /^banner\.(png|jpe?g|gif|webp)$/i;
const MR = 'https://api.modrinth.com/v2';

/** Chemin relatif sûr : un pack ne doit jamais pouvoir écrire hors de son instance. */
function safeRel(p) {
  const rel = String(p || '').replace(/\\/g, '/');
  const parts = rel.split('/');
  if (!rel || /[:*?"<>|\x00-\x1f]/.test(rel) || parts.some((s) => !s || /^\.+$/.test(s) || /[. ]$/.test(s))) throw new Error(`Pack refusé : chemin de fichier invalide (${p})`);
  return rel;
}
function safeUrl(u) {
  let x;
  try { x = new URL(u); } catch { throw new Error('Pack refusé : adresse de téléchargement invalide'); }
  if (x.protocol !== 'https:' || !HOSTS.includes(x.hostname)) throw new Error(`Pack refusé : téléchargement depuis un site non autorisé (${x.hostname})`);
  return x.href;
}
const safeFile = (path_, url, sha1, size) => {
  if (!/^[0-9a-f]{40}$/i.test(sha1 || '')) throw new Error(`Pack refusé : empreinte manquante (${path_})`);
  return { path: safeRel(path_), url: safeUrl(url), sha1: sha1.toLowerCase(), size: +size || undefined };
};
const str = (s, n) => (typeof s === 'string' ? s.replace(/[\x00-\x1f]/g, ' ').trim().slice(0, n) : '');
const version = (v, what) => { if (!/^[\w.+-]{1,60}$/.test(v || '')) throw new Error(`Pack refusé : version de ${what} invalide`); return v; };

/** Lit un pack et le ramène à une forme commune, entièrement vérifiée avant toute installation. */
function read(file) {
  let zip;
  try { zip = new AdmZip(file); } catch { throw new Error('Ce fichier n’est pas un modpack valide (archive illisible)'); }
  const json = (n) => { try { return JSON.parse(zip.getEntry(n).getData().toString('utf8').replace(/^\ufeff/, '')); } catch { throw new Error(`Modpack illisible (${n})`); } };
  const out = { overrides: [], mods: [], resourcepacks: [], ram: null, image: null };
  let roots;

  if (zip.getEntry('brkt.json')) {
    const j = json('brkt.json');
    if (j.format !== FORMAT) throw new Error('Ce .brkt a été créé avec une version plus récente de Breakout Launcher');
    if (!LOADERS.includes(j.loader)) throw new Error(`Loader non pris en charge : ${str(j.loader, 20)}`);
    Object.assign(out, { name: str(j.name, 40), mc: version(j.mc, 'Minecraft'), loader: j.loader, loaderVersion: j.loaderVersion ? version(j.loaderVersion, 'loader') : null });
    if (Number.isInteger(j.ram) && j.ram >= 1024 && j.ram <= 32768) out.ram = j.ram;
    out.files = (j.files || []).map((f) => safeFile(f.path, f.url, f.sha1, f.size));
    if (j.image && IMG.test(j.image) && zip.getEntry(j.image)) out.image = { name: j.image.toLowerCase(), entry: zip.getEntry(j.image) };
    roots = ['overrides/'];
  } else if (zip.getEntry('modrinth.index.json')) {
    const j = json('modrinth.index.json');
    if (j.game !== 'minecraft' || j.formatVersion !== 1) throw new Error('Format .mrpack non pris en charge');
    const d = j.dependencies || {};
    for (const k of ['neoforge', 'quilt-loader']) if (d[k]) throw new Error(`Ce modpack utilise ${k === 'neoforge' ? 'NeoForge' : 'Quilt'}, que Breakout Launcher ne prend pas encore en charge`);
    const loader = d['fabric-loader'] ? 'fabric' : d.forge ? 'forge' : 'vanilla';
    const lv = d['fabric-loader'] || d.forge;
    Object.assign(out, { name: str(j.name, 40), mc: version(d.minecraft, 'Minecraft'), loader, loaderVersion: lv ? version(lv, 'loader') : null });
    out.files = (j.files || []).filter((f) => f.env?.client !== 'unsupported').map((f) => safeFile(f.path, f.downloads?.[0], f.hashes?.sha1, f.fileSize));
    roots = ['overrides/', 'client-overrides/'];
  } else throw new Error('Ce fichier n’est ni un .mrpack ni un .brkt');

  for (const r of roots) for (const e of zip.getEntries()) {
    const n = e.entryName.replace(/\\/g, '/');
    if (!e.isDirectory && n.startsWith(r) && n.length > r.length) out.overrides.push({ path: safeRel(n.slice(r.length)), entry: e });
  }
  out.name = out.name || 'Modpack importé';
  return out;
}

async function post(url, body) {
  return U.getJSON(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}
/** sha1 -> version Modrinth. Hors-ligne : aucun résultat, jamais d'erreur. */
async function lookup(hashes) {
  const out = {};
  for (let i = 0; i < hashes.length; i += 200) {
    try { Object.assign(out, await post(`${MR}/version_files`, { hashes: hashes.slice(i, i + 200), algorithm: 'sha1' })); } catch {}
  }
  return out;
}

const KINDS = { mods: /\.jar(\.disabled)?$/i, resourcepacks: /\.zip$/i, shaderpacks: /\.zip$/i };
const baseName = (f) => f.replace(/\.disabled$/i, '');
const ours = (f) => /^breakout-[\d.]+\.jar$/.test(f); // module du launcher, réinstallé à chaque lancement
const listKind = (dir, d) => { try { return fs.readdirSync(path.join(dir, d)).filter((f) => KINDS[d].test(f) && !ours(f) && fs.statSync(path.join(dir, d, f)).isFile()); } catch { return []; } };

/** Remet les listes de l'instance en accord avec le disque (fichiers ajoutés ou supprimés à la main). */
async function sync(dir, inst) {
  const missing = {};
  for (const d in KINDS) missing[d] = listKind(dir, d).filter((f) => !(inst[d] || []).some((x) => x.file === baseName(f)));
  const extra = Object.values(missing).some((l) => l.length) ? await describe(dir, missing) : null;
  let changed = false;
  for (const d in KINDS) {
    const disk = listKind(dir, d); // relu : une installation a pu se terminer entre-temps
    const cur = inst[d] || [];
    const next = cur.filter((x) => disk.some((f) => baseName(f) === x.file));
    for (const x of extra ? extra[d] : []) {
      if (next.some((y) => y.file === x.file) || !disk.some((f) => baseName(f) === x.file)) continue;
      next.push(next.some((y) => y.id === x.id) ? { ...x, source: 'local', id: x.file, slug: x.file } : x);
    }
    if (d === 'mods') for (const x of next) { const on = disk.includes(x.file); if (x.enabled !== on) { x.enabled = on; changed = true; } }
    if (next.length !== cur.length || next.some((x, i) => x !== cur[i])) { inst[d] = next; changed = true; }
  }
  return changed;
}

/** Listes de contenu de l'instance, à partir des fichiers réellement installés (tous, ou seulement ceux de « only »). */
async function describe(dir, only) {
  const files = (d) => (only ? only[d] : listKind(dir, d));
  const jars = files('mods'), rps = files('resourcepacks'), shs = files('shaderpacks');
  const sha = new Map([...jars.map((f) => ['mods', f]), ...rps.map((f) => ['resourcepacks', f]), ...shs.map((f) => ['shaderpacks', f])].map(([d, f]) => [`${d}/${f}`, U.sha1File(path.join(dir, d, f))]));
  const found = await lookup([...new Set(sha.values())]);
  const ids = [...new Set(Object.values(found).map((v) => v.project_id))];
  const proj = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    try { for (const p of await U.getJSON(`${MR}/projects?ids=${encodeURIComponent(JSON.stringify(ids.slice(i, i + 100)))}`)) proj.set(p.id, p); } catch {}
  }
  const used = new Set();
  const info = (key, file) => {
    const v = found[sha.get(key)], p = v && proj.get(v.project_id);
    if (!v || used.has(v.project_id)) return { source: 'local', id: file, slug: file, title: file.replace(/\.(jar|zip)$/i, ''), icon: null, file };
    used.add(v.project_id);
    return { source: 'modrinth', id: v.project_id, slug: p ? p.slug : v.project_id, title: p ? p.title : file, icon: p ? p.icon_url : null, file };
  };
  return {
    mods: jars.map((f) => ({ ...info(`mods/${f}`, f.replace(/\.disabled$/i, '')), enabled: !/\.disabled$/i.test(f) })),
    resourcepacks: rps.map((f) => info(`resourcepacks/${f}`, f)),
    shaderpacks: shs.map((f) => info(`shaderpacks/${f}`, f)),
  };
}

/** Télécharge et copie les fichiers d'un pack lu par read() dans le dossier d'une instance. */
async function unpack(pack, dir, P = () => {}) {
  const pr = U.makeProgress(P, 'Fichiers du modpack');
  let n = 0;
  await U.pool(pack.files, 8, async (f) => {
    await U.download(f.url, path.join(dir, f.path), { sha1: f.sha1, size: f.size });
    pr(++n, pack.files.length);
  });
  for (const o of pack.overrides) {
    const dest = path.join(dir, o.path);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, o.entry.getData());
  }
  if (pack.image) fs.writeFileSync(path.join(dir, pack.image.name), pack.image.entry.getData());
}

function walk(dir, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(dir, r)); else if (e.isFile()) out.push(r);
  }
  return out;
}

/** Version du loader, déduite de l'id installé (fabric-loader-0.20.1-1.20.1, 1.20.1-forge-47.4.0…). */
const loaderVersion = (inst) => (inst.loader === 'vanilla' ? null : inst.versionId.split('-').find((s) => /^\d+(\.\d+)+$/.test(s) && s !== inst.mc) || null);

/** Écrit l'instance dans un .brkt. Mondes, captures, journaux et comptes ne sont jamais inclus. */
async function exportBrkt(dir, inst, dest, P = () => {}) {
  P({ label: 'Analyse des fichiers', pct: 0 });
  const rels = EXPORT_DIRS.filter((d) => fs.existsSync(path.join(dir, d))).flatMap((d) => walk(dir, d))
    .filter((r) => !/^mods\/breakout-[\d.]+\.jar$/.test(r) && !/(token|account|session|credential|password|secret)/i.test(path.basename(r)));
  const big = rels.filter((r) => /^(mods|resourcepacks|shaderpacks)\/[^/]+$/.test(r));
  const sha = new Map(big.map((r) => [r, U.sha1File(path.join(dir, r))]));
  P({ label: 'Recherche des mods en ligne', pct: 0.3 });
  const found = await lookup([...new Set(sha.values())]);
  const zip = new AdmZip();
  const files = [];
  for (const r of rels) {
    const h = sha.get(r);
    const f = h && found[h]?.files.find((x) => x.hashes.sha1 === h);
    if (f) files.push({ path: r, url: f.url, sha1: h, size: f.size }); else zip.addFile(`overrides/${r}`, fs.readFileSync(path.join(dir, r)));
  }
  const opt = path.join(dir, 'options.txt');
  if (fs.existsSync(opt)) zip.addFile('overrides/options.txt', Buffer.from(fs.readFileSync(opt, 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('lastServer:')).join('\n')));
  const image = inst.image && IMG.test(inst.image) && fs.existsSync(path.join(dir, inst.image)) ? inst.image : null;
  if (image) zip.addFile(image, fs.readFileSync(path.join(dir, image)));
  zip.addFile('brkt.json', Buffer.from(JSON.stringify({ format: FORMAT, name: inst.name, mc: inst.mc, loader: inst.loader, loaderVersion: loaderVersion(inst), ram: inst.ram || null, image, files }, null, 2)));
  P({ label: 'Écriture du fichier', pct: 0.8 });
  zip.writeZip(dest);
  return { online: files.length, embedded: rels.length - files.length };
}

module.exports = { read, unpack, describe, sync, exportBrkt, safeRel, safeUrl, loaderVersion };
