// Logique métier indépendante d'Electron (testable avec node seul).
const fs = require('fs');
const path = require('path');
const U = require('./util');
const G = require('./game');
const L = require('./loaders');
const M = require('./mods');
const A = require('./auth');
const Pk = require('./packs');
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
      // Valeurs appliquées automatiquement à chaque nouvelle instance (créée ou importée). 0/'' = ne rien forcer.
      instanceDefaults: { ram: 0, jvmArgs: '', fullscreen: false, java: { type: 'auto', value: '' } },
    };
    this.db = U.readJSON(this.file, { instances: [], settings: {}, account: null, selected: null });
    this.db.settings = { ...def, ...this.db.settings };
    this.db.settings.instanceDefaults = { ...def.instanceDefaults, ...(this.db.settings.instanceDefaults || {}) };
    this.running = new Map();
  }
  save() { U.writeJSON(this.file, this.db); }

  state() {
    return {
      instances: this.db.instances.map((i) => ({ ...i, running: this.running.has(i.id), imageUrl: this.imageUrl(i), needJava: this.needJava(i) })),
      settings: this.db.settings,
      account: this.db.account ? { type: this.db.account.type, name: this.db.account.name, uuid: this.db.account.uuid } : null,
      selected: this.db.selected,
      packs: Object.fromEntries(Object.entries(M.PACKS).map(([k, p]) => [k, { name: p.name, icon: p.icon, desc: p.desc }])),
      hud: M.HUD_ITEMS,
      root: this.root,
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
  async syncContent(id) { const inst = this.inst(id); const c = await Pk.sync(path.join(this.root, 'instances', inst.id), inst); if (c) this.save(); return c; }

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

  readyFile(v) { return path.join(this.root, 'versions', v, '.ready'); }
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

  async play(id, P, onLog, onExit, server, jvm) {
    const inst = this.inst(id);
    if (this.running.has(id)) throw new Error('Déjà lancé');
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
    P({ label: 'Lancement…', pct: 1 });
    const t0 = Date.now();
    const child = G.launch(this.root, inst, acc, this.db.settings, onLog, (c) => {
      this.running.delete(id);
      if (c && Date.now() - t0 < 60000) { try { fs.unlinkSync(this.readyFile(inst.versionId)); } catch {} } // plantage rapide : revérifier la prochaine fois
      onExit(c);
    }, { server, java: javaOverride, jvm });
    this.running.set(id, child);
    inst.lastPlayed = Date.now();
    this.save();
  }
  stop(id) { const c = this.running.get(id); if (c) c.kill(); }
}

module.exports = { Service };
