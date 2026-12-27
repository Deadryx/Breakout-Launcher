const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');
const { spawn } = require('child_process');
const U = require('./util');
const Log4j = require('./log4j');

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const JRE_ALL = 'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';
const LAUNCHER_VERSION = '0.1.0';

let manifestCache = null;
async function manifest() {
  if (!manifestCache) manifestCache = await U.getJSON(MANIFEST);
  return manifestCache;
}

// ───────────────────────── Règles (os / features) ─────────────────────────
function ruleMatches(rule, features = {}) {
  if (rule.os) {
    if (rule.os.name && rule.os.name !== 'windows') return false;
    if (rule.os.arch) {
      const a = process.arch === 'ia32' ? 'x86' : process.arch;
      if (rule.os.arch !== a) return false;
    }
    if (rule.os.version && !new RegExp(rule.os.version).test(os.release())) return false;
  }
  if (rule.features) {
    for (const [k, v] of Object.entries(rule.features)) if (!!features[k] !== v) return false;
  }
  return true;
}
function allowed(rules, features) {
  if (!rules || !rules.length) return true;
  let ok = false;
  for (const r of rules) if (ruleMatches(r, features)) ok = r.action === 'allow';
  return ok;
}

// ───────────────────────── Version JSON ─────────────────────────
function loadVersion(root, id) {
  const j = U.readJSON(path.join(root, 'versions', id, id + '.json'));
  if (!j) throw new Error(`Version introuvable : ${id}`);
  if (!j.inheritsFrom) return j;
  const p = loadVersion(root, j.inheritsFrom);
  // Le loader remplace les bibliothèques du jeu qu'il redéfinit. Ne pas dédoublonner à l'intérieur d'un même
  // fichier : de 1.12 à 1.18.2, Mojang y liste LWJGL plusieurs fois (macOS / autres systèmes, jar / natives).
  const key = (l) => { const [g, a, , c] = l.name.split(':'); return `${g}:${a}:${c || ''}`; };
  const own = new Set((j.libraries || []).map(key));
  const libs = [...(j.libraries || []), ...(p.libraries || []).filter((l) => !own.has(key(l)))];
  const m = { ...p, ...j, libraries: libs };
  if (p.arguments || j.arguments) {
    m.arguments = {
      game: [...(p.arguments?.game || []), ...(j.arguments?.game || [])],
      jvm: [...(p.arguments?.jvm || []), ...(j.arguments?.jvm || [])],
    };
  }
  m.assetIndex = j.assetIndex || p.assetIndex;
  m.assets = j.assets || p.assets;
  m.downloads = j.downloads || p.downloads;
  m.javaVersion = j.javaVersion || p.javaVersion;
  return m;
}
function baseId(root, id) {
  const j = U.readJSON(path.join(root, 'versions', id, id + '.json'));
  return j && j.inheritsFrom ? baseId(root, j.inheritsFrom) : id;
}

async function installVanilla(root, id) {
  const man = await manifest();
  const e = man.versions.find((v) => v.id === id);
  if (!e) throw new Error(`Version Minecraft inconnue : ${id}`);
  await U.download(e.url, path.join(root, 'versions', id, id + '.json'), { sha1: e.sha1 });
}

// ───────────────────────── Java (runtime Mojang) ─────────────────────────
function javaExe(root, component, console_ = false) {
  return path.join(root, 'runtime', component, 'bin', console_ ? 'java.exe' : 'javaw.exe');
}
async function ensureJava(root, component, P, strict = false) {
  const exe = javaExe(root, component, true);
  const marker = path.join(root, 'runtime', component, '.ok');
  if (!strict && fs.existsSync(exe) && fs.existsSync(marker)) return exe;
  const all = await U.getJSON(JRE_ALL);
  const plat = { x64: 'windows-x64', arm64: 'windows-arm64', ia32: 'windows-x86' }[process.arch] || 'windows-x64';
  const list = all[plat]?.[component];
  if (!list || !list.length) throw new Error(`Runtime Java « ${component} » indisponible pour ${plat}`);
  const man = await U.getJSON(list[0].manifest.url);
  const dir = path.join(root, 'runtime', component);
  const files = Object.entries(man.files).filter(([, f]) => f.type === 'file');
  let n = 0;
  await U.pool(files, 16, async ([rel, f]) => {
    await U.download(f.downloads.raw.url, path.join(dir, rel), { sha1: f.downloads.raw.sha1, size: f.downloads.raw.size, strict });
    P && P(++n, files.length, 'Java');
  });
  fs.writeFileSync(marker, 'ok');
  return exe;
}

// ───────────────────────── Installation du jeu ─────────────────────────
function libTargets(lib, features) {
  if (!allowed(lib.rules, features)) return null;
  const d = lib.downloads;
  let art = null;
  let nat = null;
  if (d) {
    if (d.artifact) art = { ...d.artifact };
  } else {
    art = { path: U.mavenPath(lib.name), url: null };
  }
  if (lib.natives && lib.natives.windows) {
    const key = lib.natives.windows.replace('${arch}', process.arch === 'ia32' ? '32' : '64');
    if (d?.classifiers?.[key]) nat = { ...d.classifiers[key], exclude: lib.extract?.exclude || ['META-INF/'] };
  }
  return { art, nat, lib };
}

const FALLBACK_BASES = [
  'https://libraries.minecraft.net/',
  'https://maven.minecraftforge.net/',
  'https://repo1.maven.org/maven2/',
  'https://maven.fabricmc.net/',
];

/** strict : réparation. Chaque fichier est relu et comparé à son empreinte officielle. */
async function installGame(root, versionId, P = () => {}, strict = false) {
  const v = loadVersion(root, versionId);
  const base = baseId(root, versionId);
  const bv = loadVersion(root, base);

  // client jar
  const jar = path.join(root, 'versions', base, base + '.jar');
  P({ label: 'Client Minecraft', pct: 0 });
  await U.download(bv.downloads.client.url, jar, { sha1: bv.downloads.client.sha1, size: bv.downloads.client.size, strict });

  // bibliothèques
  const targets = v.libraries.map((l) => libTargets(l)).filter(Boolean);
  const jobs = [];
  for (const t of targets) {
    if (t.art) jobs.push(t);
    if (t.nat) jobs.push({ art: t.nat, lib: t.lib, isNative: true });
  }
  let n = 0;
  const pr = U.makeProgress(P, 'Bibliothèques');
  await U.pool(jobs, 12, async (j) => {
    const dest = path.join(root, 'libraries', j.art.path);
    if (strict && !j.art.url && fs.existsSync(dest)) try { new AdmZip(dest).getEntries(); } catch { fs.rmSync(dest); }
    if (j.art.url) {
      await U.download(j.art.url, dest, { sha1: j.art.sha1, size: j.art.size, strict });
    } else if (!fs.existsSync(dest)) {
      const bases = [j.lib.url, ...FALLBACK_BASES].filter(Boolean).map((b) => (b.endsWith('/') ? b : b + '/'));
      let ok = false;
      for (const b of bases) {
        try {
          await U.download(b.replace('http://', 'https://') + j.art.path, dest, { retries: 1 });
          ok = true;
          break;
        } catch {}
      }
      if (!ok) console.warn('[lib] introuvable :', j.lib.name);
    }
    pr(++n, jobs.length);
  });

  // natives (anciennes versions)
  const nativesDir = path.join(root, 'versions', versionId, 'natives');
  fs.mkdirSync(nativesDir, { recursive: true });
  for (const t of targets) {
    if (!t.nat) continue;
    const z = path.join(root, 'libraries', t.nat.path);
    try {
      const zip = new AdmZip(z);
      for (const e of zip.getEntries()) {
        if (e.isDirectory || t.nat.exclude.some((x) => e.entryName.startsWith(x))) continue;
        const out = path.join(nativesDir, path.basename(e.entryName));
        if (strict || !fs.existsSync(out)) fs.writeFileSync(out, e.getData());
      }
    } catch (e) {
      console.warn('[natives]', e.message);
    }
  }

  // assets
  const ai = v.assetIndex;
  const idxPath = path.join(root, 'assets', 'indexes', ai.id + '.json');
  await U.download(ai.url, idxPath, { sha1: ai.sha1, strict });
  const idx = U.readJSON(idxPath);
  const objs = Object.values(idx.objects);
  const uniq = [...new Map(objs.map((o) => [o.hash, o])).values()];
  let m = 0;
  const pa = U.makeProgress(P, 'Ressources');
  await U.pool(uniq, 24, async (o) => {
    const sub = o.hash.slice(0, 2);
    await U.download(`https://resources.download.minecraft.net/${sub}/${o.hash}`, path.join(root, 'assets', 'objects', sub, o.hash), { size: o.size, sha1: o.hash, strict });
    pa(++m, uniq.length);
  });

  // java
  const component = v.javaVersion?.component || 'jre-legacy';
  const pj = U.makeProgress(P, 'Java');
  const java = await ensureJava(root, component, pj, strict);
  return { java, component };
}

// ───────────────────────── Lancement ─────────────────────────
function subst(s, vars) {
  return s.replace(/\$\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}
function flattenArgs(list, vars, features) {
  const out = [];
  for (const a of list || []) {
    if (typeof a === 'string') out.push(subst(a, vars));
    else if (allowed(a.rules, features)) {
      for (const x of [].concat(a.value)) out.push(subst(x, vars));
    }
  }
  return out;
}

const GC_FLAGS = [
  '-XX:+UseG1GC', '-XX:+ParallelRefProcEnabled', '-XX:MaxGCPauseMillis=50',
  '-XX:+UnlockExperimentalVMOptions', '-XX:+DisableExplicitGC', '-XX:G1NewSizePercent=25',
  '-XX:G1ReservePercent=20', '-XX:G1HeapRegionSize=16M',
];

function buildLaunch(root, inst, account, settings, opts = {}) {
  const v = loadVersion(root, inst.versionId);
  const base = baseId(root, inst.versionId);
  const features = opts.server ? { has_quick_plays_support: true, is_quick_play_multiplayer: true } : {};
  const gameDir = path.join(root, 'instances', inst.id);
  fs.mkdirSync(gameDir, { recursive: true });

  const cp = [];
  const seen = new Set();
  for (const l of v.libraries) {
    const t = libTargets(l, features);
    if (!t || !t.art) continue;
    const p = path.join(root, 'libraries', t.art.path);
    if (seen.has(p) || !fs.existsSync(p)) continue;
    seen.add(p);
    cp.push(p);
  }
  cp.push(path.join(root, 'versions', base, base + '.jar'));

  const nativesDir = path.join(root, 'versions', inst.versionId, 'natives');
  const vars = {
    auth_player_name: account.name,
    version_name: inst.versionId,
    game_directory: gameDir,
    assets_root: path.join(root, 'assets'),
    assets_index_name: v.assetIndex.id,
    auth_uuid: account.uuid,
    auth_access_token: account.token || '0',
    auth_xuid: '0',
    clientid: '0',
    user_type: account.type === 'microsoft' ? 'msa' : 'legacy',
    version_type: 'Breakout',
    user_properties: '{}',
    natives_directory: nativesDir,
    launcher_name: 'BreakoutLauncher',
    launcher_version: LAUNCHER_VERSION,
    classpath: cp.join(';'),
    classpath_separator: ';',
    library_directory: path.join(root, 'libraries'),
    game_assets: path.join(root, 'assets', 'virtual', 'legacy'),
    resolution_width: '854',
    resolution_height: '480',
    quickPlayMultiplayer: opts.server || '',
    quickPlayPath: 'quickplay.json', quickPlaySingleplayer: '', quickPlayRealms: '',
  };

  const ram = inst.ram || settings.ram || 4096;
  const jvm = [`-Xmx${ram}M`, `-Xms${Math.min(1024, ram)}M`];
  if (settings.gcFlags !== false) jvm.push(...GC_FLAGS);
  if (settings.jvmArgs) jvm.push(...settings.jvmArgs.split(/\s+/).filter(Boolean));
  if (inst.jvmArgs) jvm.push(...inst.jvmArgs.split(/\s+/).filter(Boolean));

  jvm.push(...Log4j.args(root, v));
  if (opts.jvm) jvm.push(...opts.jvm);

  let gameArgs;
  if (v.arguments) {
    // Forge 1.17+ : le jar du jeu porte ici le nom de la version vanilla, il faut l'exclure lui aussi des modules Java.
    jvm.push(...flattenArgs(v.arguments.jvm, vars, features).map((x) => (x.startsWith('-DignoreList=') ? `${x},${base}.jar` : x)));
    gameArgs = flattenArgs(v.arguments.game, vars, features);
  } else {
    jvm.push(`-Djava.library.path=${nativesDir}`, '-cp', cp.join(';'));
    gameArgs = subst(v.minecraftArguments, vars).split(' ');
  }
  if (opts.server && !JSON.stringify(v.arguments || {}).includes('quickPlayMultiplayer')) {
    const [h, p] = opts.server.split(':');
    gameArgs.push('--server', h, '--port', p || '25565');
  }
  if (inst.fullscreen) gameArgs.push('--fullscreen');
  const component = v.javaVersion?.component || 'jre-legacy';
  return { java: javaExe(root, component, false), args: [...jvm, v.mainClass, ...gameArgs], cwd: gameDir };
}

function launch(root, inst, account, settings, onLog, onExit, opts) {
  const b = buildLaunch(root, inst, account, settings, opts);
  const exe = (opts && opts.java) || (settings.javaPath && fs.existsSync(settings.javaPath) ? settings.javaPath : b.java);
  // javaw + fenêtre visible : le jeu apparaît dans la barre des tâches
  const child = spawn(exe, b.args, { cwd: b.cwd, windowsHide: false });
  for (const s of [child.stdout, child.stderr]) {
    let buf = ''; // une ligne peut arriver en plusieurs morceaux
    s.setEncoding('utf8').on('data', (d) => { buf += d; const ls = buf.split(/\r?\n/); buf = ls.pop(); ls.filter(Boolean).forEach((l) => onLog(l)); });
    s.on('end', () => { if (buf) onLog(buf); });
  }
  child.on('exit', (c) => onExit(c));
  child.on('error', (e) => { onLog('Erreur : ' + e.message); onExit(-1); });
  return child;
}

module.exports = { manifest, installVanilla, installGame, loadVersion, baseId, ensureJava, javaExe, launch, buildLaunch };
