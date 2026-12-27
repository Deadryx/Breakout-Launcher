const fs = require('fs');
const path = require('path');
const U = require('./util');

const MR = 'https://api.modrinth.com/v2';
const CF = 'https://api.curseforge.com/v1';
// Quilt lance les mods Fabric, et presque aucun n'est déclaré « Quilt » : on cherche donc ceux de Fabric.
const CF_LOADER = { forge: 1, fabric: 4, quilt: 4, neoforge: 6 };
/** Loaders dont les mods marchent dans l'instance. NeoForge 1.20.1 est encore compatible avec Forge. */
const loadersFor = (loader, mc) => (loader === 'quilt' ? ['quilt', 'fabric'] : loader === 'neoforge' && mc === '1.20.1' ? ['neoforge', 'forge'] : [loader]);
// Classes CurseForge (jeu 432) : 6 = mods, 12 = packs de ressources, 6552 = shaders.
const CF_CLASS = { mods: 6, rp: 12, sh: 6552 };
// Clé API CurseForge fournie avec le launcher (fallback si l'utilisateur n'en a pas mis).
// Laisser vide tant qu'aucune clé n'est fournie ; CurseForge reste alors sur la clé perso (Paramètres).
const DEFAULT_CF_KEY = '';
const cfKey = (k) => (k && k.trim()) || DEFAULT_CF_KEY;

const isLegacy = (mc) => /^1\.([0-9]|1[0-2])(\.|$)/.test(mc);
const loaderKey = ({ loader, mc }) => {
  if (loader === 'fabric' || loader === 'quilt') return 'fabric';
  if (loader === 'neoforge') return mc === '1.20.1' ? 'forge' : 'neoforge';
  return loader === 'forge' ? (isLegacy(mc) ? 'legacy' : 'forge') : null;
};

// Déduit où un mod doit être installé à partir des champs Modrinth (required/optional/unsupported).
// Renvoie : 'client' | 'server' | 'both'. Inconnu des deux côtés -> 'both' (hypothèse sûre).
function envOf(client, server) {
  const c = client && client !== 'unsupported';
  const s = server && server !== 'unsupported';
  if (c && s) return 'both';
  if (c) return 'client';
  if (s) return 'server';
  return 'both';
}

// ───────────────────────── Packs prédéfinis ─────────────────────────
// Un seul ensemble cohérent : un « vanilla+ » fluide (perf côté client + confort + HUD propre),
// dans l'esprit Lunar/Feather. Aucun mod qui change le gameplay, rien qui se chevauche ou se batte.
// Les mods d'optimisation (pack « perf ») ne sont pas comptés dans la limite des 50 mods.
const PACKS = {
  perf: {
    name: 'Optimisation', icon: '⚡', desc: 'Sodium, Lithium, FerriteCore, ModernFix, EntityCulling… un maximum de FPS, sans micro-freezes. Stack 100 % client, stable.',
    // Uniquement des optimisations client, stables entre elles. Volontairement sans C2ME (instable)
    // ni Noisium (worldgen côté serveur, inutile pour un launcher client).
    fabric: ['fabric-api', 'sodium', 'lithium', 'ferrite-core', 'modernfix', 'immediatelyfast', 'entityculling', 'moreculling', 'cloth-config', 'krypton', 'dynamic-fps', 'sodium-extra', 'reeses-sodium-options', 'scalablelux'],
    forge: ['embeddium', 'ferrite-core', 'modernfix', 'entityculling', 'immediatelyfast', 'dynamic-fps'],
    neoforge: ['sodium', 'lithium', 'ferrite-core', 'modernfix', 'entityculling', 'immediatelyfast', 'dynamic-fps'],
    legacy: ['patcher', 'foamfix'],
  },
  hud: {
    name: 'HUD', icon: '📊', desc: 'EvergreenHUD (FPS, CPS, touches, coords…), armure & durabilité (UkuLib), faim, effets, paperdoll. Un affichage propre et cohérent.',
    // Overlay d'infos « propre », sans doublon. (La musique reste dispo à la carte dans le sélecteur HUD.)
    fabric: ['evergreenhud', 'ukulib', 'ukus-armor-hud', 'appleskin', 'betterf3', 'paperdoll', 'status-effect-bars'],
    forge: ['appleskin', 'betterf3'],
    neoforge: ['appleskin', 'betterf3'],
    legacy: ['evergreenhud', 'lunar-armor-hud', 'inventoryhudplus'],
  },
  shaders: {
    name: 'Shaders', icon: '🎨', desc: 'Iris Shaders (compatible Sodium).',
    fabric: ['iris'], forge: ['oculus'], neoforge: ['iris'], legacy: [],
  },
  utils: {
    name: 'Confort', icon: '🛠️', desc: 'Mod Menu, Zoomify, FreeLook, Controlling (raccourcis), configuration.',
    fabric: ['modmenu', 'zoomify', 'freelook', 'controlling', 'yacl', 'cloth-config'], forge: ['controlling'], neoforge: ['controlling'], legacy: ['essential'],
  },
};

// Modèle d'instance « Speedrun » : la version RSG canonique 1.16.1 (celle des vidéos de speedrun connues).
// Les mods disponibles sur Modrinth pour 1.16.1 : chrono à l'écran, reset instantané, lancement rapide.
// (Les forks d'optimisation Sodium/Lithium 1.16.1 sont hébergés par la communauté MCSR, pas sur Modrinth.)
const SPEEDRUN = {
  name: 'Speedrun 1.16.1', mc: '1.16.1', loader: 'fabric',
  slugs: ['fabric-api', 'speedrunigt', 'atum', 'lazydfu'],
};

const HUD_ITEMS = [
  { key: 'all', title: 'HUD complet (style Lunar)', desc: 'FPS, CPS, keystrokes, coordonnées, ping, potions, éditeur de position.', fabric: ['evergreenhud'], legacy: ['evergreenhud'] },
  { key: 'armor', title: 'Armure & durabilité', desc: "Affiche l'armure équipée et sa durabilité (UkuLib).", fabric: ['ukulib', 'ukus-armor-hud'], legacy: ['lunar-armor-hud'] },
  { key: 'music', title: 'Musique', desc: 'Affiche le morceau en cours et contrôle média.', fabric: ['simple-music-control', 'now-playing'], legacy: [] },
  { key: 'food', title: 'Faim & saturation', desc: 'AppleSkin : valeurs de nourriture et de saturation.', fabric: ['appleskin'], legacy: [] },
  { key: 'f3', title: 'F3 amélioré', desc: 'BetterF3 : écran de debug lisible et personnalisable.', fabric: ['betterf3'], legacy: [] },
  { key: 'doll', title: 'Paperdoll', desc: 'Votre personnage affiché à l’écran.', fabric: ['paperdoll'], legacy: [] },
  { key: 'effects', title: 'Barres d’effets', desc: 'Effets de potion avec barres de durée.', fabric: ['status-effect-bars'], legacy: [] },
  { key: 'inv', title: 'Inventaire HUD+', desc: 'Inventaire / hotbar étendus.', fabric: [], legacy: ['inventoryhudplus'] },
];

// ───────────────────────── Modrinth ─────────────────────────
async function mrSearch({ q, mc, loader, offset = 0, type = 'mod' }) {
  const facets = [[`project_type:${type}`]];
  if (mc) facets.push([`versions:${mc}`]);
  if (loader && loader !== 'vanilla' && type === 'mod') facets.push(loadersFor(loader, mc).map((l) => `categories:${l}`));
  const u = `${MR}/search?query=${encodeURIComponent(q || '')}&facets=${encodeURIComponent(JSON.stringify(facets))}&limit=20&offset=${offset}&index=${q ? 'relevance' : 'downloads'}`;
  const d = await U.getJSON(u);
  return { total: d.total_hits, items: d.hits.map((h) => ({
    source: 'modrinth', id: h.project_id, slug: h.slug, title: h.title, desc: h.description, icon: h.icon_url,
    downloads: h.downloads, author: h.author, categories: h.display_categories || [],
    env: envOf(h.client_side, h.server_side),
  })) };
}

/** Métadonnées de plusieurs projets Modrinth en une requête (pour retrouver l'environnement des mods déjà installés). */
async function mrProjects(ids) {
  if (!ids.length) return [];
  return U.getJSON(`${MR}/projects?ids=${encodeURIComponent(JSON.stringify(ids))}`);
}

async function mrVersion(idOrSlug, mc, loader) {
  const p = new URLSearchParams();
  p.set('game_versions', JSON.stringify([mc]));
  if (loader && loader !== 'vanilla') p.set('loaders', JSON.stringify(loadersFor(loader, mc)));
  const vs = await U.getJSON(`${MR}/project/${idOrSlug}/version?${p}`);
  if (!vs.length) return null;
  // Quilt : la version Fabric d'un mod d'abord. La version Quilt amène sa propre copie de Fabric API, en double.
  const pool = loader === 'quilt' && vs.some((v) => v.loaders.includes('fabric')) ? vs.filter((v) => v.loaders.includes('fabric')) : vs;
  return pool.find((v) => v.version_type === 'release') || pool[0];
}

async function mrProject(idOrSlug) {
  return U.getJSON(`${MR}/project/${idOrSlug}`);
}

// ───────────────────────── CurseForge ─────────────────────────
const cfHeaders = (key) => ({ 'x-api-key': key, Accept: 'application/json' });

async function cfSearch({ q, mc, loader, offset = 0, key, classId = 6 }) {
  key = cfKey(key);
  if (!key) throw new Error('Clé API CurseForge manquante (Paramètres)');
  const p = new URLSearchParams({ gameId: 432, classId, searchFilter: q || '', sortField: q ? 2 : 6, sortOrder: 'desc', pageSize: 20, index: offset });
  if (mc) p.set('gameVersion', mc);
  if (CF_LOADER[loader]) p.set('modLoaderType', CF_LOADER[loader]);
  const d = await U.getJSON(`${CF}/mods/search?${p}`, { headers: cfHeaders(key) });
  // CurseForge refuse d'aller au-delà de 10 000 résultats
  return { total: Math.min(d.pagination?.totalCount || 0, 10000), items: d.data.map((m) => ({
    source: 'curseforge', id: String(m.id), slug: m.slug, title: m.name, desc: m.summary, icon: m.logo?.thumbnailUrl,
    downloads: m.downloadCount, author: m.authors?.[0]?.name, categories: (m.categories || []).map((c) => c.name).slice(0, 3),
  })) };
}

async function cfFile(modId, mc, loader, key) {
  const p = new URLSearchParams({ gameVersion: mc, pageSize: 10 });
  if (CF_LOADER[loader]) p.set('modLoaderType', CF_LOADER[loader]);
  const d = await U.getJSON(`${CF}/mods/${modId}/files?${p}`, { headers: cfHeaders(cfKey(key)) });
  const f = d.data.find((x) => x.releaseType === 1) || d.data[0];
  if (!f) return null;
  if (!f.downloadUrl) f.downloadUrl = `https://edge.forgecdn.net/files/${Math.floor(f.id / 1000)}/${f.id % 1000}/${encodeURIComponent(f.fileName)}`;
  return f;
}

// ───────────────────────── Installation dans une instance ─────────────────────────
function modsDir(root, inst) {
  const d = path.join(root, 'instances', inst.id, 'mods');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

// Quilted Fabric API contient déjà Fabric API : jamais les deux.
const FABRIC_API = 'P7dR8mSH', QSL = 'qvIfYCYJ';

/** Installe un mod (et ses dépendances requises). Retourne les entrées ajoutées. */
async function installMod(root, inst, ref, settings, added = [], seen = new Set()) {
  const key = `${ref.source}:${ref.id}`;
  if (seen.has(key)) return added;
  seen.add(key);
  if (inst.mods.some((m) => m.source === ref.source && (m.id === ref.id || m.slug === ref.id))) return added;
  const dir = modsDir(root, inst);

  if (ref.source === 'curseforge') {
    const f = await cfFile(ref.id, inst.mc, inst.loader, settings.curseforgeKey);
    if (!f) throw new Error(`Aucune version compatible ${inst.mc}/${inst.loader}`);
    await U.download(f.downloadUrl, path.join(dir, f.fileName), { sha1: f.hashes?.find((h) => h.algo === 1)?.value });
    const entry = { source: 'curseforge', id: ref.id, slug: ref.slug, title: ref.title || f.displayName, icon: ref.icon, file: f.fileName, enabled: true };
    inst.mods.push(entry); added.push(entry);
    for (const dep of f.dependencies || []) if (dep.relationType === 3) {
      try { await installMod(root, inst, { source: 'curseforge', id: String(dep.modId) }, settings, added, seen); } catch {}
    }
    return added;
  }

  // Modrinth
  const v = await mrVersion(ref.id, inst.mc, inst.loader);
  if (!v) throw new Error(`« ${ref.slug || ref.id} » : aucune version compatible ${inst.mc}/${inst.loader}`);
  if (v.project_id === FABRIC_API && inst.mods.some((m) => m.id === QSL)) return added;
  const file = v.files.find((f) => f.primary) || v.files[0];
  await U.download(file.url, path.join(dir, file.filename), { sha1: file.hashes?.sha1 });
  if (v.project_id === QSL) for (const m of inst.mods.filter((x) => x.id === FABRIC_API)) removeMod(root, inst, m);
  let title = ref.title, icon = ref.icon, slug = ref.slug, env = ref.env;
  if (!title || !env) {
    try { const p = await mrProject(v.project_id); title = title || p.title; icon = icon || p.icon_url; slug = slug || p.slug; env = env || envOf(p.client_side, p.server_side); } catch { title = title || file.filename; }
  }
  const entry = { source: 'modrinth', id: v.project_id, slug: slug || ref.id, title, icon, file: file.filename, enabled: true, env: env || 'both' };
  inst.mods.push(entry); added.push(entry);
  for (const dep of v.dependencies || []) if (dep.dependency_type === 'required' && dep.project_id) {
    try { await installMod(root, inst, { source: 'modrinth', id: dep.project_id }, settings, added, seen); } catch {}
  }
  return added;
}

/** Pack Modrinth ou CurseForge -> instances/<id>/<type>. type : « resourcepacks » ou « shaderpacks ». */
async function installPack(root, inst, ref, type = 'resourcepacks', settings = {}) {
  inst[type] = inst[type] || [];
  if (inst[type].some((x) => (ref.source ? x.source === ref.source : true) && x.id === ref.id)) return;
  const dir = path.join(root, 'instances', inst.id, type);

  if (ref.source === 'curseforge') {
    const f = await cfFile(ref.id, inst.mc, null, settings.curseforgeKey);
    if (!f) throw new Error(`Aucune version compatible ${inst.mc}`);
    await U.download(f.downloadUrl, path.join(dir, f.fileName), { sha1: f.hashes?.find((h) => h.algo === 1)?.value });
    inst[type].push({ source: 'curseforge', id: ref.id, slug: ref.slug, title: ref.title || f.displayName, icon: ref.icon, file: f.fileName });
    return;
  }

  let v = await mrVersion(ref.id, inst.mc, null);
  if (!v) { const all = await U.getJSON(`${MR}/project/${ref.id}/version`); v = all[0]; }
  if (!v) throw new Error('Aucune version disponible');
  const file = v.files.find((f) => f.primary) || v.files[0];
  await U.download(file.url, path.join(dir, file.filename), { sha1: file.hashes?.sha1 });
  inst[type].push({ source: 'modrinth', id: ref.id, slug: ref.slug, title: ref.title, icon: ref.icon, file: file.filename });
}
function removePack(root, inst, file, type = 'resourcepacks') {
  try { fs.unlinkSync(path.join(root, 'instances', inst.id, type, file)); } catch (e) { if (e.code !== 'ENOENT') throw new Error('Fichier utilisé par le jeu : ferme Minecraft puis réessaie'); }
  inst[type] = (inst[type] || []).filter((x) => x.file !== file);
}

function removeMod(root, inst, entry) {
  const d = modsDir(root, inst);
  for (const f of [entry.file, entry.file + '.disabled']) {
    try { fs.unlinkSync(path.join(d, f)); } catch {}
  }
  inst.mods = inst.mods.filter((m) => m !== entry && !(m.source === entry.source && m.id === entry.id));
}

function toggleMod(root, inst, entry) {
  const d = modsDir(root, inst);
  const on = path.join(d, entry.file), off = on + '.disabled';
  if (entry.enabled) { if (fs.existsSync(on)) fs.renameSync(on, off); } else if (fs.existsSync(off)) fs.renameSync(off, on);
  entry.enabled = !entry.enabled;
}

/** Applique une liste de slugs Modrinth ; renvoie les slugs ignorés. */
async function installSlugs(root, inst, slugs, settings, P = () => {}) {
  const skipped = [];
  let i = 0;
  for (const s of slugs) {
    P({ label: `Mod : ${s}`, pct: i++ / slugs.length });
    try { await installMod(root, inst, { source: 'modrinth', id: s, slug: s }, settings); } catch { skipped.push(s); }
  }
  return skipped;
}

function packSlugs(packKeys, inst) {
  const k = loaderKey(inst);
  if (!k) return [];
  const slugs = [...new Set(packKeys.flatMap((p) => PACKS[p]?.[k] || []))];
  // En 1.16.1, BetterF3 exige un Mod Menu plus récent que le seul disponible : le jeu plante au démarrage.
  return inst.loader === 'fabric' && inst.mc === '1.16.1' ? slugs.filter((s) => s !== 'betterf3') : slugs;
}

const cfConfigured = (settings = {}) => !!cfKey(settings.curseforgeKey);
module.exports = { mrVersion, mrProject, MR, loadersFor, cfFile, PACKS, HUD_ITEMS, SPEEDRUN, loaderKey, isLegacy, envOf, mrSearch, mrProjects, cfSearch, installMod, installPack, removePack, removeMod, toggleMod, installSlugs, packSlugs, cfConfigured };
