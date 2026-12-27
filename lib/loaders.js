const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const AdmZip = require('adm-zip');
const U = require('./util');
const G = require('./game');

const parts = (v) => v.split(/[.+-]/).map((x) => +x || 0);
const newest = (a, b) => { const x = parts(a), y = parts(b); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0); return 0; };
const stable = (v) => !/(alpha|beta|rc|pre)/i.test(v);

/** Lance un installeur Java sans figer le launcher. */
const runJava = (java, args, cwd) => new Promise((ok) => {
  let out = '';
  const c = spawn(java, args, { cwd, windowsHide: true });
  for (const s of [c.stdout, c.stderr]) s.setEncoding('utf8').on('data', (d) => { out = (out + d).slice(-4000); });
  c.on('error', (e) => ok({ code: -1, out: e.message }));
  c.on('close', (code) => ok({ code, out }));
});
const versionDirs = (root) => fs.readdirSync(path.join(root, 'versions'));
async function runInstaller(root, mc, jar, flag) {
  if (!fs.existsSync(path.join(root, 'launcher_profiles.json'))) U.writeJSON(path.join(root, 'launcher_profiles.json'), { profiles: {}, version: 3 });
  const java = await G.ensureJava(root, G.loadVersion(root, mc).javaVersion?.component || 'jre-legacy');
  return runJava(java, ['-jar', jar, flag, root], root);
}

/** Installe Quilt (compatible avec la plupart des mods Fabric). */
async function installQuilt(root, mc, want) {
  const api = 'https://meta.quiltmc.org/v3/versions/loader';
  const all = await U.getJSON(`${api}/${mc}`).catch((e) => { if (/HTTP 404/.test(e.message)) return []; throw e; });
  const vs = all.map((x) => x.loader.version).sort(newest);
  if (!vs.length) throw new Error(`Quilt ne supporte pas Minecraft ${mc}`);
  const v = want ? vs.find((x) => x === want) : vs.find(stable) || vs[0];
  if (!v) throw new Error(`Quilt ${want} introuvable pour Minecraft ${mc}`);
  // La liste des loaders est la même pour toutes les versions du jeu : c'est ici qu'on apprend que Quilt ne la gère pas.
  const profile = await U.getJSON(`${api}/${mc}/${v}/profile/json`).catch((e) => { throw /HTTP 404/.test(e.message) ? new Error(`Quilt ne supporte pas Minecraft ${mc}`) : e; });
  U.writeJSON(path.join(root, 'versions', profile.id, profile.id + '.json'), profile);
  return profile.id;
}

/** Installe NeoForge. Sa version suit celle du jeu : 1.21.1 -> 21.1.x, 26.4 -> 26.4.0.x ; 1.20.1 est à part. */
async function installNeoForge(root, mc, P = () => {}, want) {
  const first = mc === '1.20.1';
  const art = first ? 'forge' : 'neoforge';
  const m = /^(?:1\.)?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(mc);
  const pre = first ? '1.20.1-' : !m ? null : mc.startsWith('1.') ? `${m[1]}.${m[2] || 0}.` : `${m[1]}.${m[2] || 0}.${m[3] || 0}.`;
  const { versions } = await U.getJSON(`https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/${art}`);
  const vs = pre ? versions.filter((v) => v.startsWith(pre)).sort(newest) : [];
  if (!vs.length) throw new Error(`NeoForge ne supporte pas Minecraft ${mc}`);
  const v = want ? vs.find((x) => x === want || x === pre + want) : vs.find(stable) || vs[0];
  if (!v) throw new Error(`NeoForge ${want} introuvable pour Minecraft ${mc}`);
  const jar = path.join(root, 'cache', `${art}-${v}-installer.jar`);
  P({ label: 'Installeur NeoForge', pct: 0 });
  await U.download(`https://maven.neoforged.net/releases/net/neoforged/${art}/${v}/${art}-${v}-installer.jar`, jar);
  P({ label: 'Installation de NeoForge (peut prendre quelques minutes)…', pct: 0.5 });
  const id = first ? v.replace('1.20.1-', '1.20.1-forge-') : `neoforge-${v}`;
  const r = await runInstaller(root, mc, jar, '--installClient');
  if (r.code !== 0 || !versionDirs(root).includes(id)) throw new Error('Installation de NeoForge échouée :\n' + r.out.slice(-1200));
  return id;
}

/** Installe Fabric et retourne l'id de version à lancer. */
async function installFabric(root, mc, want) {
  const loaders = await U.getJSON(`https://meta.fabricmc.net/v2/versions/loader/${mc}`);
  if (!loaders.length) throw new Error(`Fabric ne supporte pas Minecraft ${mc}`);
  const l = want ? loaders.find((x) => x.loader.version === want) : loaders.find((x) => x.loader.stable) || loaders[0];
  if (!l) throw new Error(`Fabric ${want} introuvable pour Minecraft ${mc}`);
  const profile = await U.getJSON(`https://meta.fabricmc.net/v2/versions/loader/${mc}/${l.loader.version}/profile/json`);
  U.writeJSON(path.join(root, 'versions', profile.id, profile.id + '.json'), profile);
  return profile.id;
}

async function head(url) {
  try {
    const r = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': U.UA } });
    return r.ok;
  } catch { return false; }
}

/** Installe Forge via l'installeur officiel en mode client. */
async function installForge(root, mc, P = () => {}, want) {
  const promos = want ? null : await U.getJSON('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json');
  const fv = want || promos.promos[`${mc}-recommended`] || promos.promos[`${mc}-latest`];
  if (!fv) throw new Error(`Forge ne supporte pas Minecraft ${mc}`);
  const M = 'https://maven.minecraftforge.net/net/minecraftforge/forge';
  const cands = [`${mc}-${fv}`, `${mc}-${fv}-${mc}`];
  let full = null;
  for (const c of cands) if (await head(`${M}/${c}/forge-${c}-installer.jar`)) { full = c; break; }
  if (!full) throw new Error('Installeur Forge introuvable');

  const dir = path.join(root, 'cache');
  const inst = path.join(dir, `forge-${full}-installer.jar`);
  P({ label: 'Installeur Forge', pct: 0 });
  await U.download(`${M}/${full}/forge-${full}-installer.jar`, inst);

  // Anciens installeurs (1.8.9…) : pas de --installClient, on extrait install_profile.json à la main.
  const zip = new AdmZip(inst);
  if (!zip.getEntry('version.json')) {
    const prof = JSON.parse(zip.readAsText('install_profile.json'));
    const vi = prof.versionInfo;
    vi.inheritsFrom = vi.inheritsFrom || prof.install.minecraft || mc;
    delete vi.jar;
    U.writeJSON(path.join(root, 'versions', vi.id, vi.id + '.json'), vi);
    const lib = path.join(root, 'libraries', U.mavenPath(prof.install.path));
    fs.mkdirSync(path.dirname(lib), { recursive: true });
    fs.writeFileSync(lib, zip.getEntry(prof.install.filePath).getData());
    return vi.id;
  }

  const forges = () => versionDirs(root).filter((d) => /forge/i.test(d) && !/neoforge/i.test(d));
  const before = new Set(forges());
  P({ label: 'Installation de Forge (peut prendre quelques minutes)…', pct: 0.5 });
  const r = await runInstaller(root, mc, inst, '--installClient');
  const found = forges().find((d) => !before.has(d)) || forges().find((d) => d.includes(fv));
  if (!found) throw new Error('Installation de Forge échouée :\n' + r.out.slice(-1200));
  return found;
}

/** want : version précise du loader (modpacks), sinon la version conseillée. */
async function installLoader(root, mc, loader, P, want) {
  if (loader === 'fabric') return installFabric(root, mc, want);
  if (loader === 'quilt') return installQuilt(root, mc, want);
  if (loader === 'forge') return installForge(root, mc, P, want);
  if (loader === 'neoforge') return installNeoForge(root, mc, P, want);
  return mc;
}

module.exports = { installLoader, isNewer: (a, b) => newest(a || '0', b || '0') < 0 };
