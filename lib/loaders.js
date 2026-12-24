const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const AdmZip = require('adm-zip');
const U = require('./util');
const G = require('./game');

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

  const before = new Set(fs.readdirSync(path.join(root, 'versions')));
  if (!fs.existsSync(path.join(root, 'launcher_profiles.json'))) U.writeJSON(path.join(root, 'launcher_profiles.json'), { profiles: {}, version: 3 });
  const v = G.loadVersion(root, mc);
  const java = await G.ensureJava(root, v.javaVersion?.component || 'jre-legacy');
  P({ label: 'Installation de Forge (peut prendre quelques minutes)…', pct: 0.5 });
  const r = spawnSync(java, ['-jar', inst, '--installClient', root], { encoding: 'utf8', cwd: root, maxBuffer: 1 << 28 });
  const after = fs.readdirSync(path.join(root, 'versions')).filter((d) => !before.has(d) && /forge/i.test(d));
  const found = after[0] || fs.readdirSync(path.join(root, 'versions')).find((d) => /forge/i.test(d) && d.includes(fv));
  if (!found) throw new Error('Installation de Forge échouée :\n' + (r.stdout || '').slice(-800) + (r.stderr || '').slice(-400));
  return found;
}

/** want : version précise du loader (modpacks), sinon la version conseillée. */
async function installLoader(root, mc, loader, P, want) {
  if (loader === 'fabric') return installFabric(root, mc, want);
  if (loader === 'forge') return installForge(root, mc, P, want);
  return mc;
}

module.exports = { installLoader };
