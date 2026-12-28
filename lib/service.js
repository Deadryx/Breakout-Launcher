// Logique métier indépendante d'Electron (testable avec node seul).
const fs = require('fs');
const path = require('path');
const U = require('./util');
const G = require('./game');
const L = require('./loaders');
const M = require('./mods');
const A = require('./auth');
const Pk = require('./packs');
const B = require('./backup');
const Up = require('./updates');
const Ram = require('./ram');
const Crash = require('./crash');
const Repair = require('./repair');
const MrApp = require('./modrinthapp');
const { getJSON } = U;
const { pathToFileURL } = require('url');

const MOJANG_JAVA = [['jre-legacy', 8], ['java-runtime-alpha', 16], ['java-runtime-beta', 17], ['java-runtime-gamma', 17], ['java-runtime-delta', 21], ['java-runtime-epsilon', 25]];
const IMG_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp'];

class Service {
  constructor(root) {
    this.root = root;
    fs.mkdirSync(root, { recursive: true });
    this.file = path.join(root, 'nova.json');
    const def = {
      ram: 4096, gcFlags: true, curseforgeKey: '', javaPath: '', jvmArgs: '', minimizeOnPlay: true, servers: ['mc.hypixel.net'],
      theme: 'amethyst', accent: '', heroImage: '', heroPlain: false,
      backup: true, backupKeep: 5, // sauvegarde des mondes avant chaque lancement
      // Valeurs appliquées automatiquement à chaque nouvelle instance (créée ou importée). 0/'' = ne rien forcer.
      instanceDefaults: { ram: 0, jvmArgs: '', fullscreen: false, java: { type: 'auto', value: '' } },
    };
    this.db = U.readJSON(this.file, { instances: [], settings: {}, account: null, selected: null });
    this.db.settings = { ...def, ...this.db.settings };
    this.db.settings.instanceDefaults = { ...def.instanceDefaults, ...(this.db.settings.instanceDefaults || {}) };
    this.running = new Map();
    this.plans = new Map(); // réparation proposée après le dernier plantage de chaque instance
    this.starting = new Set(); // lancement en préparation
    this.busy = new Set(); // fichiers de l'instance en cours de copie ou de remplacement
    this.adoptPending();
  }

  /** Ajoute les instances copiées dans le dossier pendant que le launcher tournait (description dans pending-import.json). */
  adoptPending() {
    const dir = path.join(this.root, 'instances');
    let ids = [];
    try { ids = fs.readdirSync(dir); } catch { return; }
    for (const id of ids) {
      const f = path.join(dir, id, 'pending-import.json');
      const inst = U.readJSON(f);
      if (!inst || inst.id !== id) continue;
      if (!this.db.instances.some((i) => i.id === id)) { this.db.instances.push(inst); this.db.selected = id; this.save(); }
      fs.rmSync(f, { force: true });
    }
  }

  save() { U.writeJSON(this.file, this.db); }

  state() {
    return {
      instances: this.db.instances.map((i) => ({ ...i, running: this.running.has(i.id), imageUrl: this.imageUrl(i), needJava: this.needJava(i), ramAdvice: Ram.advise(i) })),
      settings: this.db.settings,
      account: this.db.account ? { type: this.db.account.type, name: this.db.account.name, uuid: this.db.account.uuid } : null,
      selected: this.db.selected,
      packs: Object.fromEntries(Object.entries(M.PACKS).map(([k, p]) => [k, { name: p.name, icon: p.icon, desc: p.desc }])),
      oldHud: M.OLD_HUD,
      root: this.root,
      bedrock: this.db.bedrock || null,
      heroUrl: this.heroUrl(),
      discord: this.db.discord ? { id: this.db.discord.id, username: this.db.discord.username, avatar: this.db.discord.avatar } : null,
      sysRam: Math.round(require('os').totalmem() / 1048576),
      cfReady: M.cfConfigured(this.db.settings),
    };
  }

  async versions() {
    const m = await G.manifest();
    return m.versions.filter((v) => v.type === 'release' || v.type === 'snapshot').map((v) => ({ id: v.id, type: v.type }));
  }

  imageUrl(i) {
    if (!i.image) return null;
    const f = path.join(this.root, 'instances', i.id, i.image);
    try { return pathToFileURL(f).href + '?v=' + Math.floor(fs.statSync(f).mtimeMs); } catch { return null; }
  }

  /** Image d'accueil globale (derrière le bouton Jouer) choisie par l'utilisateur. */
  heroUrl() {
    const name = this.db.settings.heroImage;
    if (!name) return null;
    const f = path.join(this.root, name);
    try { return pathToFileURL(f).href + '?v=' + Math.floor(fs.statSync(f).mtimeMs); } catch { return null; }
  }
  setHeroImage(src) {
    const ext = path.extname(src).slice(1).toLowerCase();
    if (!IMG_EXT.includes(ext)) throw new Error('Format non supporté (png, jpg, gif, webp)');
    if (fs.statSync(src).size > 40 * 1048576) throw new Error('Image trop lourde (40 Mo max)');
    this.clearHeroImage(true);
    const name = `hero.${ext}`;
    fs.copyFileSync(src, path.join(this.root, name));
    this.db.settings.heroImage = name;
    this.save();
  }
  clearHeroImage(silent) {
    if (this.db.settings.heroImage) { try { fs.unlinkSync(path.join(this.root, this.db.settings.heroImage)); } catch {} }
    this.db.settings.heroImage = '';
    if (!silent) this.save();
  }
  needJava(i) { try { return G.loadVersion(this.root, i.versionId).javaVersion?.majorVersion || null; } catch { return null; } }

  setImage(id, src) {
    const inst = this.inst(id);
    const ext = path.extname(src).slice(1).toLowerCase();
    if (!IMG_EXT.includes(ext)) throw new Error('Format non supporté (png, jpg, gif, webp)');
    if (fs.statSync(src).size > 40 * 1048576) throw new Error('Image trop lourde (40 Mo max)');
    this.clearImage(id, true);
    const name = `banner.${ext}`;
    fs.mkdirSync(path.join(this.root, 'instances', id), { recursive: true });
    fs.copyFileSync(src, path.join(this.root, 'instances', id, name));
    inst.image = name;
    this.save();
  }
  clearImage(id, silent) {
    const inst = this.inst(id);
    if (inst.image) { try { fs.unlinkSync(path.join(this.root, 'instances', id, inst.image)); } catch {} }
    inst.image = null;
    if (!silent) this.save();
  }

  /** Versions de Java disponibles : auto, runtimes Mojang, Java installés sur le PC. */
  javaList() {
    const out = [{ type: 'auto', value: '', label: 'Automatique (recommandé)', major: 0 }];
    for (const [c, major] of MOJANG_JAVA) {
      out.push({ type: 'mojang', value: c, major, label: `Java ${major} — Mojang (${c.replace('java-runtime-', '')})`, installed: fs.existsSync(path.join(this.root, 'runtime', c, '.ok')) });
    }
    const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')].filter(Boolean);
    const vendors = ['Java', 'Eclipse Adoptium', 'Microsoft', 'Zulu', 'BellSoft', 'Amazon Corretto', 'Semeru', 'Temurin'];
    const seen = new Set();
    const add = (dir, name) => {
      const exe = path.join(dir, 'bin', 'javaw.exe');
      if (seen.has(exe) || !fs.existsSync(exe)) return;
      seen.add(exe);
      const m = name.match(/(?:^|[^\d])1\.(\d+)/) || name.match(/(\d+)/);
      out.push({ type: 'path', value: exe, major: m ? +m[1] : 0, label: `${name} (installé sur le PC)` });
    };
    for (const r of roots) for (const v of vendors) {
      const d = path.join(r, v);
      try { for (const c of fs.readdirSync(d)) add(path.join(d, c), c); } catch {}
    }
    if (process.env.JAVA_HOME) add(process.env.JAVA_HOME, 'JAVA_HOME');
    return out;
  }

  inst(id) {
    const i = this.db.instances.find((x) => x.id === id);
    if (!i) throw new Error('Instance introuvable');
    return i;
  }

  /** Réserve l'instance pendant une opération sur ses fichiers : jeu fermé, une seule à la fois. */
  async exclusive(id, fn) {
    const inst = this.inst(id);
    if (this.running.has(id) || this.starting.has(id)) throw new Error('Ferme d’abord le jeu');
    if (this.busy.has(id)) throw new Error('Une opération est déjà en cours sur cette instance');
    this.busy.add(id);
    try { return await fn(inst); } finally { this.busy.delete(id); this.save(); }
  }

  // Sauvegardes des mondes
  keep() { return [3, 5, 10].includes(this.db.settings.backupKeep) ? this.db.settings.backupKeep : 5; }
  backups(id) { return B.list(this.root, this.inst(id).id); }
  backupNow(id, P) { return this.exclusive(id, () => B.all(this.root, id, this.keep(), P, 'manuelle')); }
  backupRestore(id, world, stamp, P) { return this.exclusive(id, () => B.restore(this.root, id, world, stamp, this.keep(), P)); }
  backupRemove(id, world, stamp) { return this.exclusive(id, () => B.remove(this.root, id, world, stamp)); }

  // Réparation
  async verifyGame(inst, P) { await G.installGame(this.root, inst.versionId, P, true); this.markReady(inst.versionId); }
  async updateLoader(inst, P) {
    const id = await L.installLoader(this.root, inst.mc, inst.loader, P);
    if (id === inst.versionId || !L.isNewer(Pk.loaderVersion({ ...inst, versionId: id }), Pk.loaderVersion(inst))) throw new Error('déjà à la version la plus récente');
    await G.installGame(this.root, id, P);
    this.markReady(id);
    inst.versionId = id;
  }
  /** Ajoute au diagnostic la réparation possible. Sans réponse d'Internet, le diagnostic est montré quand même. */
  async withPlan(inst, crash) {
    let timer;
    const late = new Promise((ok) => { timer = setTimeout(() => ok([]), 45000); });
    const steps = await Promise.race([Repair.plan(this.root, inst, crash, this.db.settings).catch(() => []), late]);
    clearTimeout(timer);
    this.plans.set(inst.id, steps);
    return { ...crash, plan: steps.map((s) => s.text) };
  }
  async repair(id, P) {
    const steps = this.plans.get(id);
    if (!steps || !steps.length) throw new Error('Aucune réparation proposée');
    if (this.running.has(id)) {
      this.stop(id);
      for (let i = 0; i < 50 && this.running.has(id); i++) await new Promise((ok) => setTimeout(ok, 200));
    }
    return this.exclusive(id, async (inst) => { const r = await Repair.run(this, inst, steps, P); this.plans.delete(id); return r; });
  }

  // Minecraft Bedrock
  bedrockTime(sec) { const b = this.db.bedrock || (this.db.bedrock = { playTime: 0, lastPlayed: 0 }); b.playTime += sec; b.lastPlayed = Date.now(); this.save(); }

  // Mises à jour des mods
  updatesCheck(id) { return Up.check(this.root, this.inst(id), this.db.settings); }
  updatesApply(id, files, P) {
    return this.exclusive(id, async (inst) => {
      P({ label: 'Recherche des mises à jour', pct: 0 });
      const list = (await Up.check(this.root, inst, this.db.settings)).filter((u) => files.includes(u.file));
      return Up.apply(this.root, inst, list, this.db.settings, P);
    });
  }
  updatesRollback(id) { return this.exclusive(id, (inst) => Up.rollback(this.root, inst)); }

  newId(name) { return (name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'instance') + '-' + Date.now().toString(36); }

  duplicate(id, { name, saves }, P) {
    return this.exclusive(id, async (inst) => {
      const nid = this.newId(name || inst.name), dir = path.join(this.root, 'instances', nid);
      const skip = (r) => /^(logs|crash-reports|screenshots)$/.test(r) || (!saves && r === 'saves') || /(^|\/)session\.lock$/.test(r) || /^hs_err_pid/.test(r);
      try { await U.copyTree(path.join(this.root, 'instances', id), dir, { skip, P, label: 'Copie de l’instance' }); } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
      const { modUpdates, ...rest } = structuredClone(inst);
      this.db.instances.push({ ...rest, id: nid, name: String(name || `${inst.name} (copie)`).slice(0, 40), created: Date.now(), lastPlayed: 0, playTime: 0 });
      this.db.selected = nid;
      return { id: nid };
    });
  }

  // Import depuis Modrinth App
  modrinthList() {
    const l = MrApp.list();
    return l && l.map(({ dir, ...x }) => ({ ...x, done: this.db.instances.some((i) => i.from === `modrinth:${x.path}`) }));
  }
  async modrinthImport(key, P = () => {}) {
    const src = (MrApp.list() || []).find((x) => x.path === key);
    if (!src) throw new Error('Instance Modrinth introuvable');
    if (!['vanilla', 'fabric', 'quilt', 'forge', 'neoforge'].includes(src.loader)) throw new Error(`Loader non pris en charge : ${src.loader}`);
    const id = this.newId(src.name), dir = path.join(this.root, 'instances', id);
    try {
      P({ label: 'Version Minecraft', pct: 0 });
      await G.installVanilla(this.root, src.mc);
      const versionId = await L.installLoader(this.root, src.mc, src.loader, P, src.loaderVersion);
      await G.installGame(this.root, versionId, P);
      this.markReady(versionId);
      const skip = (r) => /^(logs|crash-reports|\.fabric|\.quilt|\.mixin\.out)$/.test(r) || /(^|\/)session\.lock$/.test(r) || /^hs_err_pid/.test(r);
      await U.copyTree(src.dir, dir, { skip, P, label: 'Copie des fichiers' });
      fs.mkdirSync(path.join(dir, 'mods'), { recursive: true });
      P({ label: 'Identification des mods', pct: 1 });
      const lists = await Pk.describe(dir);
      const inst = { id, name: src.name.slice(0, 40), mc: src.mc, loader: src.loader, versionId, ram: src.ram, ...lists, packs: [], from: `modrinth:${src.path}`, created: Date.now(), lastPlayed: 0 };
      this.applyInstanceDefaults(inst);
      this.db.instances.push(inst);
      this.db.selected = id;
      this.save();
      return { id, name: inst.name, mods: lists.mods.length };
    } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
  }

  // Captures d'écran
  shots() {
    const out = [];
    for (const i of this.db.instances) {
      const d = path.join(this.root, 'instances', i.id, 'screenshots');
      let files = [];
      try { files = fs.readdirSync(d); } catch { continue; }
      for (const f of files) {
        if (!/\.(png|jpe?g)$/i.test(f)) continue;
        try { const p = path.join(d, f), t = Math.floor(fs.statSync(p).mtimeMs); out.push({ id: i.id, inst: i.name, file: f, t, url: `${pathToFileURL(p).href}?v=${t}` }); } catch {}
      }
    }
    return out.sort((a, b) => b.t - a.t);
  }
  /** Chemin d'une capture, seulement si elle existe vraiment dans l'instance. */
  shotPath(id, file) {
    const d = path.join(this.root, 'instances', this.inst(id).id, 'screenshots');
    if (!/\.(png|jpe?g)$/i.test(file) || !fs.existsSync(d) || !fs.readdirSync(d).includes(file)) throw new Error('Capture introuvable');
    return path.join(d, file);
  }

  async createInstance({ name, mc, loader, packs = [], ram }, P = () => {}) {
    const id = (name || mc).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Date.now().toString(36);
    const inst = { id, name: name || `Minecraft ${mc}`, mc, loader, versionId: mc, ram: ram || null, mods: [], packs: [], created: Date.now(), lastPlayed: 0 };
    this.applyInstanceDefaults(inst);
    P({ label: 'Version Minecraft', pct: 0 });
    await G.installVanilla(this.root, mc);
    inst.versionId = await L.installLoader(this.root, mc, loader, P);
    await G.installGame(this.root, inst.versionId, P);
    this.markReady(inst.versionId);
    fs.mkdirSync(path.join(this.root, 'instances', id, 'mods'), { recursive: true });
    this.db.instances.push(inst);
    if (!this.db.selected) this.db.selected = id;
    this.save();
    let skipped = [];
    if (packs.length) skipped = await this.applyPacks(id, packs, P);
    return { id, skipped };
  }

  /** Crée une instance à partir d'un .mrpack ou d'un .brkt. En cas d'échec, rien ne reste sur le disque. */
  async importPack(file, P = () => {}) {
    P({ label: 'Lecture du modpack', pct: 0 });
    const pack = Pk.read(file);
    const slug = pack.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pack';
    const id = slug + '-' + Date.now().toString(36);
    const dir = path.join(this.root, 'instances', id);
    try {
      fs.mkdirSync(path.join(dir, 'mods'), { recursive: true });
      await Pk.unpack(pack, dir, P);
      P({ label: 'Version Minecraft', pct: 0 });
      await G.installVanilla(this.root, pack.mc);
      const versionId = await L.installLoader(this.root, pack.mc, pack.loader, P, pack.loaderVersion);
      await G.installGame(this.root, versionId, P);
      this.markReady(versionId);
      P({ label: 'Identification des mods', pct: 1 });
      const { mods, resourcepacks, shaderpacks } = await Pk.describe(dir);
      const ram = pack.ram && Math.min(pack.ram, Math.max(2048, Math.floor(require('os').totalmem() / 1048576 / 2)));
      const inst = { id, name: pack.name, mc: pack.mc, loader: pack.loader, versionId, ram: ram || null, mods, packs: [], resourcepacks, shaderpacks, image: pack.image ? pack.image.name : null, created: Date.now(), lastPlayed: 0 };
      this.applyInstanceDefaults(inst);
      this.db.instances.push(inst);
      this.db.selected = id;
      this.save();
      return { id, name: pack.name, mods: mods.length };
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true });
      throw e;
    }
  }
  exportPack(id, dest, P) { const inst = this.inst(id); return Pk.exportBrkt(path.join(this.root, 'instances', inst.id), inst, dest, P); }

  /** Crée l'instance Speedrun 1.16.1 prête à l'emploi (SpeedRunIGT, Atum, LazyDFU). */
  async createSpeedrun(P = () => {}) {
    const T = M.SPEEDRUN;
    const { id } = await this.createInstance({ name: T.name, mc: T.mc, loader: T.loader, packs: [] }, P);
    const inst = this.inst(id);
    inst.hudOff = true; // affichages interdits en speedrun officiel
    P({ label: 'Mods de speedrun', pct: 0 });
    const skipped = await M.installSlugs(this.root, inst, T.slugs, this.db.settings, P);
    this.save();
    return { id, skipped };
  }

  async applyPacks(id, packs, P = () => {}) {
    const inst = this.inst(id);
    const slugs = M.packSlugs(packs, inst);
    const skipped = await M.installSlugs(this.root, inst, slugs, this.db.settings, P);
    inst.packs = [...new Set([...(inst.packs || []), ...packs])];
    this.save();
    return skipped;
  }

  async installMods(id, slugs, P) {
    const inst = this.inst(id);
    const skipped = await M.installSlugs(this.root, inst, slugs, this.db.settings, P);
    this.save();
    return skipped;
  }

  async installMod(id, ref) {
    const inst = this.inst(id);
    const added = await M.installMod(this.root, inst, ref, this.db.settings);
    this.save();
    return added.length;
  }

  /** Retrouve l'environnement (client/serveur) des mods Modrinth déjà installés qui ne l'ont pas encore. Renvoie true si quelque chose a changé. */
  async ensureModEnv(id) {
    const inst = this.inst(id);
    const need = (inst.mods || []).filter((m) => !m.env && m.source === 'modrinth' && (m.id || m.slug));
    if (!need.length) return false;
    const ids = [...new Set(need.map((m) => m.id || m.slug))];
    let projs = [];
    try { projs = await M.mrProjects(ids); } catch { return false; }
    const by = new Map();
    for (const p of projs) { if (p.id) by.set(p.id, p); if (p.slug) by.set(p.slug, p); }
    let changed = false;
    for (const m of need) {
      const p = by.get(m.id) || by.get(m.slug);
      if (p) { m.env = M.envOf(p.client_side, p.server_side); changed = true; }
    }
    if (changed) this.save();
    return changed;
  }

  async installPack(id, ref, type) { const inst = this.inst(id); await M.installPack(this.root, inst, ref, type, this.db.settings); this.save(); }
  removePack(id, file, type) { const inst = this.inst(id); M.removePack(this.root, inst, file, type); this.save(); }
  /** Renvoie true si les listes ont changé. */
  async syncContent(id) { const inst = this.inst(id); if (this.busy.has(id)) return false; const c = await Pk.sync(path.join(this.root, 'instances', inst.id), inst); if (c) this.save(); return c; }

  removeMod(id, file) {
    const inst = this.inst(id);
    const e = inst.mods.find((m) => m.file === file);
    if (e) M.removeMod(this.root, inst, e);
    this.save();
  }
  toggleMod(id, file) {
    const inst = this.inst(id);
    const e = inst.mods.find((m) => m.file === file);
    if (e) M.toggleMod(this.root, inst, e);
    this.save();
  }

  deleteInstance(id) {
    if (this.running.has(id) || this.starting.has(id)) throw new Error('Ferme d’abord le jeu');
    if (this.busy.has(id)) throw new Error('Une opération est en cours sur cette instance');
    fs.rmSync(path.join(this.root, 'backups', this.inst(id).id), { recursive: true, force: true });
    this.db.instances = this.db.instances.filter((i) => i.id !== id);
    if (this.db.selected === id) this.db.selected = this.db.instances[0]?.id || null;
    fs.rmSync(path.join(this.root, 'instances', id), { recursive: true, force: true });
    this.save();
  }

  updateInstance(id, patch) {
    const inst = this.inst(id);
    for (const k of ['name', 'ram', 'jvmArgs', 'fullscreen', 'java']) if (k in patch) inst[k] = patch[k];
    this.save();
  }

  /** Applique les valeurs par défaut des instances (RAM, JVM, plein écran, Java) à une instance neuve. */
  applyInstanceDefaults(inst) {
    const d = this.db.settings.instanceDefaults || {};
    if ((inst.ram == null || inst.ram === 0) && d.ram) inst.ram = d.ram;
    if (!inst.jvmArgs && d.jvmArgs) inst.jvmArgs = d.jvmArgs;
    if (inst.fullscreen == null && d.fullscreen) inst.fullscreen = true;
    if (!inst.java && d.java && d.java.type && d.java.type !== 'auto') inst.java = { type: d.java.type, value: d.java.value };
    return inst;
  }

  setSettings(p) { Object.assign(this.db.settings, p); this.save(); }
  select(id) { this.db.selected = id; this.save(); }

  setAccount(a) { this.db.account = a; this.save(); }
  setDiscord(d) { this.db.discord = d; this.save(); }

  readyFile(v) { return path.join(this.root, 'versions', v, '.ready2'); } // 2 : bibliothèques manquantes de 1.12 à 1.18.2 à retélécharger
  markReady(v) { try { fs.writeFileSync(this.readyFile(v), '1'); } catch {} }

  /** Skin du compte (data URL), mis en cache sur disque. */
  async skin() {
    const a = this.db.account;
    if (!a) return null;
    const cache = path.join(this.root, 'cache', 'skins');
    const key = path.join(cache, (a.uuid || a.name) + '.json');
    const hit = U.readJSON(key);
    if (hit && Date.now() - hit.t < 6 * 3600e3) return hit.v;
    const toData = async (url) => 'data:image/png;base64,' + Buffer.from(await (await fetch(url)).arrayBuffer()).toString('base64');
    let v = null;
    try {
      let uuid = a.type === 'microsoft' ? a.uuid : null;
      if (!uuid) { const r = await getJSON(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(a.name)}`); uuid = r.id; }
      const prof = await getJSON(`https://sessionserver.mojang.com/session/minecraft/profile/${uuid}`);
      const tex = JSON.parse(Buffer.from(prof.properties.find((p) => p.name === 'textures').value, 'base64').toString()).textures.SKIN;
      v = { url: await toData(tex.url.replace('http://', 'https://')), slim: tex.metadata?.model === 'slim' };
    } catch {
      v = { url: await toData('https://textures.minecraft.net/texture/31f477eb1a7beee631c2ca64d06f8f68fa93a3386d04452ab27f43acdf1b60cb').catch(() => null), slim: false };
    }
    if (v && v.url) U.writeJSON(key, { t: Date.now(), v });
    return v;
  }

  addServer(h) { const s = this.db.settings.servers || (this.db.settings.servers = []); if (h && !s.includes(h)) s.push(h); this.save(); }
  removeServer(h) { this.db.settings.servers = (this.db.settings.servers || []).filter((x) => x !== h); this.save(); }

  /** Compte avec un jeton valide (renouvelé si besoin, une seule fois à la fois). */
  async freshAccount() {
    const acc = this.db.account;
    if (!acc || acc.type !== 'microsoft') return acc;
    this.refreshing = this.refreshing || A.refresh(acc).finally(() => { this.refreshing = null; });
    const n = await this.refreshing;
    if (this.db.account === acc && n !== acc) { this.db.account = n; this.save(); }
    return n;
  }

  /** onCrash(diagnostic) : après un plantage, ou quand le jeu tourne encore mais vient d'échouer. */
  async play(id, P, onLog, onExit, onCrash, server, jvm) {
    const inst = this.inst(id);
    if (this.running.has(id) || this.starting.has(id)) throw new Error('Déjà lancé');
    if (this.busy.has(id)) throw new Error('Une opération est en cours sur cette instance : attends qu’elle se termine');
    this.starting.add(id);
    try { return await this.prepareAndLaunch(inst, P, onLog, onExit, onCrash, server, jvm); } finally { this.starting.delete(id); }
  }
  /** Renvoie les avertissements à montrer (le jeu est lancé quand même). */
  async prepareAndLaunch(inst, P, onLog, onExit, onCrash, server, jvm) {
    const id = inst.id, warnings = [];
    if (!this.db.account) throw new Error('Choisissez un compte dans les paramètres');
    let acc = this.db.account;
    if (acc.type === 'microsoft') {
      P({ label: 'Connexion Microsoft', pct: 0 });
      acc = await this.freshAccount();
    }
    // Java choisi pour l'instance
    let javaOverride = null;
    const jv = inst.java;
    if (jv && jv.type === 'mojang') {
      await G.ensureJava(this.root, jv.value, U.makeProgress(P, 'Java'));
      javaOverride = G.javaExe(this.root, jv.value, false);
    } else if (jv && jv.type === 'path' && fs.existsSync(jv.value)) {
      javaOverride = jv.value.replace(/java\.exe$/i, (m) => (fs.existsSync(jv.value.replace(/java\.exe$/i, 'javaw.exe')) ? 'javaw.exe' : m));
    }
    // Démarrage rapide : si la version a déjà été vérifiée, on saute la vérification des fichiers
    if (!fs.existsSync(this.readyFile(inst.versionId))) { await G.installGame(this.root, inst.versionId, P); this.markReady(inst.versionId); }
    if (this.db.settings.backup !== false) {
      const b = await B.all(this.root, id, this.keep(), P).catch((e) => ({ errors: [e.message] }));
      if (b.errors.length) warnings.push(`Monde non sauvegardé — ${b.errors.join(' ; ')}`);
    }
    const ram = inst.ram || this.db.settings.ram || 4096;
    if (Ram.free() < ram * 0.6) warnings.push(`Il reste ${(Ram.free() / 1024).toFixed(1)} Go de mémoire libre pour un jeu qui peut en utiliser ${(ram / 1024).toFixed(1)} : ferme des programmes si ça rame ou plante.`);
    P({ label: 'Lancement…', pct: 1 });
    const t0 = Date.now(), tail = [];
    let counted = t0;
    const count = () => { const n = Date.now(); inst.playTime = (inst.playTime || 0) + Math.round((n - counted) / 1000); counted = n; this.save(); };
    const clock = setInterval(count, 60000); // enregistré au fur et à mesure : le launcher peut être fermé avant le jeu
    const dir = path.join(this.root, 'instances', id);
    let phase = 'lancement', inGame = 0, watch = null, shown = null; // shown : échec déjà expliqué pendant que le jeu tournait
    const explain = (c) => Crash.explain({ lines: tail, dir, since: t0, code: c, inst, ram, advised: Ram.advise(inst), phase, seen: shown && shown.report }).catch(() => null);
    const alive = async () => {
      if (!this.running.has(id) || child.stopped) return;
      const c = await explain(0);
      if (!c) return;
      shown = { report: c.report, phase };
      const full = await this.withPlan(inst, c);
      if (this.running.has(id) && !child.stopped) onCrash({ ...full, running: true }); else if (!child.stopped) onCrash(full);
    };
    const log = (l) => {
      tail.push(l); if (tail.length > 1500) tail.shift();
      phase = Crash.nextPhase(phase, l);
      if (phase === 'jeu' && !inGame) inGame = Date.now();
      if (!watch && Crash.TROUBLE.test(l)) watch = setTimeout(alive, 5000); // souvent le jeu se ferme juste après
      onLog(l);
    };
    const child = G.launch(this.root, inst, acc, this.db.settings, log, async (c) => {
      clearInterval(clock); count();
      if (watch && !shown) clearTimeout(watch);
      if ((c === 0 && phase !== 'lancement') || (inGame && Date.now() - inGame > 300000)) { inst.lastOk = Date.now(); inst.tried = []; this.save(); }
      this.running.delete(id);
      if (c && Date.now() - t0 < 60000) { try { fs.unlinkSync(this.readyFile(inst.versionId)); } catch {} } // plantage rapide : revérifier la prochaine fois
      const failed = c && !child.stopped && (!shown || shown.phase !== phase); // autre plantage que celui déjà expliqué
      onExit(c, !!failed);
      if (!failed) return;
      await new Promise((ok) => setTimeout(ok, 400)); // dernières lignes de la console
      const crash = await explain(c);
      if (crash) onCrash(await this.withPlan(inst, crash));
    }, { server, java: javaOverride, jvm });
    this.running.set(id, child);
    inst.lastPlayed = Date.now();
    this.save();
    return warnings;
  }
  stop(id) { const c = this.running.get(id); if (c) { c.stopped = true; c.kill(); } }
}

module.exports = { Service };
