// Noms internes de Minecraft dont le mod HUD a besoin (joueur, armure, effets…). Ils changent à chaque version et selon le loader :
// resolve() les retrouve dans les tables officielles et les écrit dans un petit fichier lu par le mod.
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const U = require('./util');
const G = require('./game');

const MC = 'net.minecraft.client.', W = 'net.minecraft.world.', E = W + 'entity.';
// [clé, m|f, classe, noms possibles, paramètres] : noms officiels de Mojang (1.14.4 et plus)
const MODERN = [
  ['mc', 'm', MC + 'Minecraft', ['getInstance'], ''],
  ['player', 'f', MC + 'Minecraft', ['player']],
  ['options', 'f', MC + 'Minecraft', ['options']],
  ['x', 'm', E + 'Entity', ['getX'], ''], ['y', 'm', E + 'Entity', ['getY'], ''], ['z', 'm', E + 'Entity', ['getZ'], ''],
  ['x', 'f', E + 'Entity', ['x']], ['y', 'f', E + 'Entity', ['y']], ['z', 'f', E + 'Entity', ['z']],
  ['yaw', 'm', E + 'Entity', ['getYRot'], ''], ['yaw', 'f', E + 'Entity', ['yRot']],
  ['pitch', 'm', E + 'Entity', ['getXRot'], ''], ['pitch', 'f', E + 'Entity', ['xRot']],
  ['uuid', 'm', E + 'Entity', ['getUUID'], ''],
  ['sneak', 'm', E + 'Entity', ['isShiftKeyDown', 'isSneaking'], ''],
  ['sprint', 'm', E + 'Entity', ['isSprinting'], ''],
  ['inventory', 'm', E + 'player.Player', ['getInventory'], ''], ['inventory', 'f', E + 'player.Player', ['inventory']],
  ['food', 'm', E + 'player.Player', ['getFoodData'], ''],
  ['foodLevel', 'm', W + 'food.FoodData', ['getFoodLevel'], ''],
  ['saturation', 'm', W + 'food.FoodData', ['getSaturationLevel'], ''],
  ['effects', 'm', E + 'LivingEntity', ['getActiveEffects'], ''],
  ['fxTime', 'm', W + 'effect.MobEffectInstance', ['getDuration'], ''],
  ['fxLevel', 'm', W + 'effect.MobEffectInstance', ['getAmplifier'], ''],
  ['fxName', 'm', W + 'effect.MobEffectInstance', ['getDescriptionId'], ''],
  ['slot', 'm', E + 'player.Inventory', ['getItem'], 'int'],
  ['selected', 'm', E + 'player.Inventory', ['getSelectedSlot'], ''], ['selected', 'f', E + 'player.Inventory', ['selected']],
  ['item', 'm', W + 'item.ItemStack', ['getItem'], ''],
  ['count', 'm', W + 'item.ItemStack', ['getCount'], ''],
  ['damage', 'm', W + 'item.ItemStack', ['getDamageValue'], ''],
  ['maxDamage', 'm', W + 'item.ItemStack', ['getMaxDamage'], ''],
  ['empty', 'm', W + 'item.ItemStack', ['isEmpty'], ''],
  ['itemName', 'm', W + 'item.Item', ['getDescriptionId'], ''],
  ['connection', 'f', MC + 'player.LocalPlayer', ['connection']],
  ['playerInfo', 'm', MC + 'multiplayer.ClientPacketListener', ['getPlayerInfo'], 'java.util.UUID'],
  ['ping', 'm', MC + 'multiplayer.PlayerInfo', ['getLatency'], ''],
  ['hideGui', 'f', MC + 'Options', ['hideGui']], ['gui', 'f', MC + 'Minecraft', ['gui']], ['hud', 'f', MC + 'gui.Gui', ['hud']], ['hidden', 'f', MC + 'gui.Hud', ['isHidden']], // F1 : dans Hud depuis 26.2
  ['kForward', 'f', MC + 'Options', ['keyUp']], ['kLeft', 'f', MC + 'Options', ['keyLeft']], ['kBack', 'f', MC + 'Options', ['keyDown']], ['kRight', 'f', MC + 'Options', ['keyRight']],
  ['kJump', 'f', MC + 'Options', ['keyJump']], ['kAttack', 'f', MC + 'Options', ['keyAttack']], ['kUse', 'f', MC + 'Options', ['keyUse']],
  ['keyDown', 'm', MC + 'KeyMapping', ['isDown'], ''],
  ['keyLabel', 'm', MC + 'KeyMapping', ['getTranslatedKeyMessage'], ''],
];
// Avant 1.14.4 : identifiants « Searge », les mêmes d'une version à l'autre. Plusieurs lignes par clé : la première qui existe gagne.
const LEGACY = {
  mc: ['func_71410_x'], player: ['field_71439_g'], options: ['field_71474_y'],
  x: ['field_70165_t'], y: ['field_70163_u'], z: ['field_70161_v'], yaw: ['field_70177_z'], pitch: ['field_70125_A'],
  uuid: ['func_110124_au'], sneak: ['func_70093_af'], sprint: ['func_70051_ag'],
  inventory: ['field_71071_by'], food: ['func_71024_bL'], foodLevel: ['func_75116_a'], saturation: ['func_75115_e'],
  effects: ['func_70651_bq'], fxTime: ['func_76459_b'], fxLevel: ['func_76458_c'], fxName: ['func_76453_d'],
  slot: ['func_70301_a'], selected: ['field_70461_c'],
  item: ['func_77973_b'], count: ['func_190916_E', 'field_77994_a'], damage: ['func_77952_i'], maxDamage: ['func_77958_k'], empty: ['func_190926_b'], itemName: ['func_77658_a'],
  connection: ['field_71174_a'], playerInfo: ['func_175102_a'], ping: ['func_178853_c'], hideGui: ['field_74319_N'],
  kForward: ['field_74351_w'], kLeft: ['field_74370_x'], kBack: ['field_74368_y'], kRight: ['field_74366_z'], kJump: ['field_74314_A'], kAttack: ['field_74312_F'], kUse: ['field_74313_G'],
  keyDown: ['func_151470_d'], keyLabel: ['func_197978_k'], keyCode: ['func_151463_i'],
};
// Méthodes déclarées dans une interface : absentes de la ligne de leur classe dans la table de Fabric.
const INHERITED = { uuid: 'method_5667', slot: 'method_5438', itemName: 'method_7876' };
const KEYS = [...new Set(MODERN.map((x) => x[0]))];

const cmp = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
const PRIM = { void: 'V', int: 'I', long: 'J', float: 'F', double: 'D', boolean: 'Z', byte: 'B', char: 'C', short: 'S' };
/** Type Java -> descripteur, en passant chaque classe par map. */
function desc(t, map) { let d = ''; while (t.endsWith('[]')) { d += '['; t = t.slice(0, -2); } return d + (PRIM[t] || `L${map(t.replace(/\./g, '/'))};`); }
const remap = (d, map) => d.replace(/L([^;]+);/g, (_, c) => `L${map(c)};`);

/** Table officielle : { classes: officiel -> obf, find(classe, nom, paramètres|null) } */
function official(text) {
  const classes = new Map(), members = new Map();
  const want = new Set(MODERN.map((x) => x[2]));
  let cur = null;
  for (const l of text.split('\n')) {
    if (l[0] === '#' || !l) continue;
    if (l[0] !== ' ') { const m = /^(\S+) -> (\S+):/.exec(l); if (m) { classes.set(m[1].replace(/\./g, '/'), m[2].replace(/\./g, '/')); cur = want.has(m[1]) ? m[1] : null; if (cur) members.set(cur, []); } continue; }
    if (!cur) continue;
    const m = /^ +(?:\d+:\d+:)?(\S+) ([^\s(]+)(?:\(([^)]*)\))?(?::\d+)* -> (\S+)/.exec(l);
    if (m) members.get(cur).push({ type: m[1], name: m[2], params: m[3], obf: m[4] });
  }
  return { classes, find: (c, n, p) => (members.get(c) || []).find((x) => x.name === n && (p == null ? x.params === undefined : x.params === p)) };
}
/** Intermediary (Fabric, Quilt). */
function tiny(text) {
  const classes = new Map(), m = new Map(), fields = new Map();
  for (const l of text.split(/\r?\n/)) {
    const p = l.split('\t');
    if (p[0] === 'FIELD') fields.set(`${p[1]} ${p[3]}`, p[4]);
    if (p[0] === 'CLASS') classes.set(p[1], p[2]);
    else if (p[0] === 'FIELD' || p[0] === 'METHOD') m.set(`${p[1]} ${p[3]} ${p[2]}`, p[4]);
  }
  return { classes, get: (c, n, d) => m.get(`${c} ${n} ${d}`), field: (c, n) => fields.get(`${c} ${n}`) };
}
/** Tables Searge de Forge : joined.srg (jusqu'à 1.12.2) ou joined.tsrg. rows : { cls, obf, desc|null, srg } en noms obf. */
function srg(text) {
  const classes = new Map(), rows = [];
  let cur = null;
  for (const l of text.split(/\r?\n/)) {
    if (/^(tsrg2|PK:|\t\t|#)/.test(l) || !l) continue;
    const p = l.trim().split(' ');
    if (l.startsWith('CL:')) classes.set(p[1], p[2]);
    else if (l.startsWith('FD:')) { const i = p[1].lastIndexOf('/'); rows.push({ cls: p[1].slice(0, i), obf: p[1].slice(i + 1), desc: null, srg: p[2].slice(p[2].lastIndexOf('/') + 1) }); }
    else if (l.startsWith('MD:')) { const i = p[1].lastIndexOf('/'); rows.push({ cls: p[1].slice(0, i), obf: p[1].slice(i + 1), desc: p[2], srg: p[3].slice(p[3].lastIndexOf('/') + 1) }); }
    else if (l[0] !== '\t') { cur = p[0]; classes.set(p[0], p[1]); }
    else if (p[1] && p[1][0] === '(') rows.push({ cls: cur, obf: p[0], desc: p[1], srg: p[2] });
    else rows.push({ cls: cur, obf: p[0], desc: null, srg: p[1] });
  }
  const by = new Map(rows.map((r) => [`${r.cls} ${r.obf} ${r.desc || ''}`, r.srg])), ids = new Map();
  for (const r of rows) if (/^(func|field)_/.test(r.srg)) { if (ids.has(r.srg)) ids.get(r.srg).push(r); else ids.set(r.srg, [r]); }
  return { classes, get: (c, n, d) => by.get(`${c} ${n} ${d || ''}`), id: (s) => ids.get(s) || [] };
}

async function fetchTo(url, dest, opt) { await U.download(url, dest, opt); return dest; }
const FORGE = 'https://maven.minecraftforge.net/de/oceanlabs/mcp';
async function srgTable(cache, mc) {
  const old = cmp(mc, '1.13') < 0;
  const url = old ? `${FORGE}/mcp/${mc}/mcp-${mc}-srg.zip` : `${FORGE}/mcp_config/${mc}/mcp_config-${mc}.zip`;
  const z = new AdmZip(await fetchTo(url, path.join(cache, `srg-${mc}.zip`)));
  return srg(z.getEntry(old ? 'joined.srg' : 'config/joined.tsrg').getData().toString('utf8'));
}
async function tinyTable(root, cache, mc) {
  const lib = path.join(root, 'libraries', 'net', 'fabricmc', 'intermediary', mc, `intermediary-${mc}.jar`);
  const f = fs.existsSync(lib) ? lib : await fetchTo(`https://maven.fabricmc.net/net/fabricmc/intermediary/${mc}/intermediary-${mc}.jar`, path.join(cache, `intermediary-${mc}.jar`));
  return tiny(new AdmZip(f).getEntry('mappings/mappings.tiny').getData().toString('utf8'));
}

/** Lignes « clé, m|f, classe, nom, descripteur » pour cette version et ce loader. */
async function table(root, mc, loader, cache = path.join(root, 'cache', 'hud', 'tables')) {
  fs.mkdirSync(cache, { recursive: true });
  const fab = loader === 'fabric' || loader === 'quilt', forge = loader === 'forge' || loader === 'neoforge';
  const same = (c) => c, out = [];
  const put = (key, kind, cls, name, d) => out.push([key, kind, cls.replace(/\//g, '.'), name, d]);
  if (cmp(mc, '26.0') >= 0) { // noms lisibles depuis la 26.1 : rien à traduire
    for (const [key, kind, cls, names, params] of MODERN) for (const n of names) put(key, kind, cls, n, kind === 'm' ? `*(${params ? params.split(',').map((p) => desc(p, (c) => c)).join('') : ''})` : '*');
    return out;
  }
  if (cmp(mc, '1.14.4') >= 0) {
    const meta = G.loadVersion(root, mc).downloads.client_mappings;
    const o = official(fs.readFileSync(await fetchTo(meta.url, path.join(cache, `client-${mc}.txt`), { sha1: meta.sha1, size: meta.size }), 'utf8'));
    const toObf = (c) => o.classes.get(c) || c;
    const t = fab ? await tinyTable(root, cache, mc) : null;
    const official2 = forge && cmp(mc, loader === 'neoforge' ? '1.20.2' : '1.20.6') >= 0; // noms officiels à l'exécution
    const s = forge && !official2 ? await srgTable(cache, mc) : null;
    const newClasses = cmp(mc, '1.17') >= 0; // Forge garde ses propres noms de classes jusqu'à la 1.16.5
    const back = s && !newClasses ? (c) => s.classes.get(toObf(c)) || c : fab ? (c) => t.classes.get(toObf(c)) || c : forge ? same : toObf;
    for (const [key, kind, cls, names, params] of MODERN) for (const n of names) {
      const e = o.find(cls, n, kind === 'm' ? params : null);
      if (!e) continue;
      const c = cls.replace(/\./g, '/');
      const sig = (map) => (kind === 'm' ? `(${e.params ? e.params.split(',').map((p) => desc(p, map)).join('') : ''})${desc(e.type, map)}` : desc(e.type, map));
      const name = fab ? t.get(toObf(c), e.obf, sig(toObf)) : s ? s.get(toObf(c), e.obf, kind === 'm' ? sig(toObf) : null) : forge ? n : e.obf;
      put(key, kind, back(c), name || (fab && INHERITED[key]) || e.obf, sig(back)); // absent de la table : le nom n'a pas été traduit
    }
    return out;
  }
  const s = await srgTable(cache, mc), t = fab ? await tinyTable(root, cache, mc) : null;
  for (const [key, ids] of Object.entries(LEGACY)) for (const id of ids) for (const r of s.id(id)) { // une même méthode existe dans plusieurs classes : le mod garde celle de l'objet lu
    const kind = r.desc ? 'm' : 'f';
    if (forge) put(key, kind, s.classes.get(r.cls) || r.cls, id, r.desc ? remap(r.desc, (c) => s.classes.get(c) || c) : '*');
    else if (!fab) put(key, kind, r.cls, r.obf, r.desc || '*');
    else {
      let name = r.desc && t.get(r.cls, r.obf, r.desc);
      if (!r.desc) name = t.field(r.cls, r.obf);
      put(key, kind, t.classes.get(r.cls) || r.cls, name || INHERITED[key] || r.obf, r.desc ? remap(r.desc, (c) => t.classes.get(c) || c) : '*');
    }
  }
  return out;
}
/** Fichier de noms prêt pour le mod, gardé en cache. */
async function resolve(root, mc, loader) {
  const f = path.join(root, 'cache', 'hud', `names4-${loader}-${mc}.txt`);
  if (fs.existsSync(f)) return f;
  const rows = await table(root, mc, loader);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f + '.tmp', rows.map((r) => r.join('\t')).join('\n') + '\n');
  fs.renameSync(f + '.tmp', f);
  for (const x of fs.readdirSync(path.join(root, 'cache', 'hud', 'tables'))) if (new RegExp(`-${mc.replace(/\./g, '\\.')}\\.\\w+$`).test(x)) fs.rmSync(path.join(root, 'cache', 'hud', 'tables', x), { force: true });
  return f;
}
module.exports = { resolve, table, KEYS, cmp };
