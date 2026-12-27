// Explique en clair pourquoi le jeu s'est arrêté, à partir de la console et du rapport de plantage.
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const gbs = (mb) => `${(mb / 1024).toFixed(mb % 1024 ? 1 : 0).replace('.', ',')} Go`;
const uniq = (a) => [...new Set(a)];

/** Rapport le plus récent écrit depuis le lancement. */
function report(dir, since) {
  let best = null;
  const look = (d, re) => { try { for (const f of fs.readdirSync(d)) { if (!re.test(f)) continue; const p = path.join(d, f), t = fs.statSync(p).mtimeMs; if (t >= since && (!best || t > best.t)) best = { p, t }; } } catch {} };
  look(path.join(dir, 'crash-reports'), /\.txt$/i);
  look(dir, /^hs_err_pid\d+\.log$/);
  return best && best.p;
}

/** Fichiers des mods actifs : identifiants déclarés et contenu, pour retrouver à qui appartient une erreur. */
async function index(dir, mods) {
  const out = [];
  for (const m of mods) {
    if (m.enabled === false) continue;
    try {
      const zip = new AdmZip(await fs.promises.readFile(path.join(dir, 'mods', m.file)));
      const read = (n) => { const e = zip.getEntry(n); return e ? e.getData().toString('utf8') : ''; };
      const ids = [];
      for (const n of ['fabric.mod.json', 'quilt.mod.json', 'mcmod.info']) { const x = /"(?:id|modid)"\s*:\s*"([\w.-]+)"/.exec(read(n)); if (x) ids.push(x[1]); }
      for (const n of ['META-INF/mods.toml', 'META-INF/neoforge.mods.toml']) for (const x of read(n).split(/\[\[dependencies/)[0].matchAll(/^\s*modId\s*=\s*["']([\w.-]+)["']/gm)) ids.push(x[1]);
      out.push({ m, ids, zip });
    } catch {}
  }
  return out;
}

const NOT_MODS = /^(java|javax|jdk|sun|com\.sun|net\.minecraft|com\.mojang|net\.fabricmc\.(loader|devlaunch)|org\.quiltmc\.loader|org\.spongepowered|cpw\.mods|net\.minecraftforge|net\.neoforged|org\.lwjgl|com\.google|io\.netty|org\.apache|it\.unimi|kotlin|scala|oshi|class_\d)/;
function suspects(text, idx) {
  const found = [];
  const add = (x) => { if (x && !found.includes(x.m)) found.push(x.m); };
  const byId = (id) => add(idx.find((x) => x.ids.includes(id)));
  for (const re of [/provided by '([\w.-]+)'/g, /Mixin apply for mod ([\w.-]+) failed/g, /\.json(?::[\w.$]+)? from mod ([\w.-]+)/g, /Failure message: .*?\(([\w.-]+)\) (?:has failed|encountered)/g]) for (const m of text.matchAll(re)) byId(m[1]);
  // Première erreur puis ses causes : la dernière cause est la vraie.
  const traces = text.split(/^Caused by: /m);
  for (const tr of [traces[traces.length - 1], traces[0]]) {
    for (const f of [...tr.matchAll(/^\s*at (?:[^\s(/]+\/+)*([\w.$]+)\.([\w$<>]+)\(/gm)].slice(0, 25)) {
      const h = /^(?:handler|redirect|modify|wrapOperation|localvar|constant)\$\w+\$([\w-]+)\$/.exec(f[2]);
      if (h) byId(h[1]);
      if (NOT_MODS.test(f[1])) continue;
      const cls = f[1].split('$')[0].replace(/\./g, '/') + '.class';
      add(idx.find((x) => x.zip.getEntry(cls)));
    }
    if (found.length) break;
  }
  return found.slice(0, 3);
}

/** Phrases de Fabric / Quilt / Forge sur les mods incompatibles, traduites. */
function conflicts(text) {
  const out = [], ids = [];
  const quoted = (s) => s.replace(/^mod /, '').replace(/'([^']+)' \([\w.-]+\)/, '« $1 »').trim();
  for (const m of text.matchAll(/Mod '([^']+)' \(([\w.-]+)\)[^\n]*? (requires|is incompatible with|conflicts with|breaks|recommends) ([^\n]+)/g)) {
    if (m[3] === 'recommends') continue;
    ids.push(m[2]);
    const [, what, why] = /^(.*?)(?:, (?:which is|but) (.*))?$/.exec(m[4]) || [, m[4], ''];
    const of = /(?:version (.+?) of|(.+?) version of|any version of) (.+)/.exec(what);
    const target = quoted(of ? of[3] : what).replace(/[!.]$/, '');
    if (m[3] !== 'requires') out.push(`« ${m[1]} » est incompatible avec ${target}.`);
    else if (/missing/.test(why || '')) out.push(`« ${m[1]} » a besoin de ${target}, qui n’est pas installé.`);
    else out.push(`« ${m[1]} » a besoin d’une autre version de ${target}.`);
  }
  for (const m of text.matchAll(/Mod ID: '([\w.-]+)', Requested by: '([\w.-]+)', Expected range: '([^']*)', Actual version: '([^']*)'/g)) {
    ids.push(m[2]);
    out.push(/MISSING/i.test(m[4]) ? `« ${m[2]} » a besoin de « ${m[1]} », qui n’est pas installé.` : `« ${m[2]} » a besoin d’une autre version de « ${m[1]} » (${m[3]}).`);
  }
  // Quilt : « More Culling requires version [11, ∞) of cloth-config, which is missing! » puis « … is loaded from <mods>/x.jar »
  const files = [];
  for (const m of text.matchAll(/^(?!\s*-?\s*Mod ')([^\n']+?) requires (?:version [^\n]+? of|any version of) ([\w-]+), (which is missing|but)[^\n]*(?:\s+[^\n]*? is loaded from <mods>[\\/]([^\n]+))?/gm)) {
    if (m[4]) files.push(m[4].trim());
    out.push(m[3] === 'but' ? `« ${m[1].trim()} » a besoin d’une autre version de « ${m[2]} ».` : `« ${m[1].trim()} » a besoin de « ${m[2]} », qui n’est pas installé.`);
  }
  for (const m of text.matchAll(/^Duplicate mandatory mod ids? \[([^\]]+)\]\s*((?:- <mods>[^\n]+\s*)+)/gm)) {
    const f = [...m[2].matchAll(/<mods>[\\/]([^\n]+)/g)].map((x) => x[1].trim());
    files.push(...f);
    out.push(`Le même mod est installé deux fois (${m[1].split(',')[0]}) : ${f.join(' et ')}.`);
  }
  return { out: uniq(out), ids: uniq(ids), files };
}

/** Renvoie { title, text, details, mods, ram, report } ; toujours quelque chose de lisible. */
async function explain({ lines, dir, since, code, inst, ram, advised }) {
  const rep = report(dir, since);
  let body = '';
  if (rep) try { body = fs.readFileSync(rep, 'utf8').slice(0, 200000); } catch {}
  // La liste des mods en fin de rapport contient tous les noms : elle fausserait la recherche.
  const text = lines.join('\n') + '\n' + body.split(/^-- System Details --/m)[0];
  const r = (title, txt, o = {}) => ({ title, text: txt, details: [], mods: [], ram: null, report: rep, code, ...o });
  const has = (re) => re.test(text);

  if (has(/Could not reserve enough space|insufficient memory for the Java Runtime|Native memory allocation .* failed|There is insufficient memory/)) {
    const less = Math.min(advised, ram - 1024);
    return r('Pas assez de mémoire libre sur le PC', `Le jeu demande ${gbs(ram)}, mais Windows ne peut pas les fournir. Ferme des programmes${less >= 2048 ? ' ou baisse la mémoire de cette instance' : ''}.`, { ram: less >= 2048 ? less : null });
  }
  if (has(/OutOfMemoryError: (Java heap space|GC overhead)|java\.lang\.OutOfMemoryError(?!: (Metaspace|unable to create))/)) {
    const more = Math.max(advised, ram + 1024);
    return r('Le jeu a manqué de mémoire', `Cette instance a droit à ${gbs(ram)}, et ça n’a pas suffi.`, { ram: advised > ram ? more : null });
  }
  if (has(/UnsupportedClassVersionError|requires? (?:at least )?Java \d+|compiled by a more recent version of the Java/i)) return r('Mauvaise version de Java', 'Remets « Automatique » dans Modifier l’instance › Version de Java. Si c’est déjà le cas, un mod n’est pas prévu pour cette version de Minecraft.', { mods: suspects(text, await index(dir, inst.mods)) });
  if (has(/Unrecognized (VM )?option|Could not create the Java Virtual Machine|Invalid maximum heap size/)) return r('Un argument JVM est invalide', 'Vérifie les arguments JVM de l’instance et ceux des Réglages.', { details: uniq(lines.filter((l) => /Unrecognized|Invalid|Error:/.test(l))).slice(0, 3) });
  if (has(/Pixel format not accelerated|GLFW error 6554[23]|WGL: The driver does not appear to support OpenGL|Could not create context|No OpenGL context/i)) return r('La carte graphique ne répond pas', 'Le jeu n’a pas pu démarrer l’affichage. Mets à jour le pilote de ta carte graphique (NVIDIA, AMD ou Intel), puis redémarre le PC.');

  const idx = await index(dir, inst.mods);
  const c = conflicts(text);
  if (c.out.length) return r('Des mods ne vont pas ensemble', 'Désactive le mod en cause, ou installe ce qui manque depuis « Contenu ».', { details: c.out.slice(0, 6), mods: uniq([...c.ids.map((id) => idx.find((x) => x.ids.includes(id))), ...c.files.map((f) => idx.find((x) => x.m.file === f))].filter(Boolean).map((x) => x.m)).slice(0, 4) });

  const native = /^# (?:C|V|J)\s+\[?([\w.-]+\.dll)/m.exec(text);
  if (native || code === 3221225477 || code === -1073741819) {
    const gpu = native && /^(atio|atig|amd|nvogl|nvwgf|ig\d|igxelp)/i.test(native[1]);
    return r('Le jeu s’est fermé brutalement', gpu ? `Le pilote de la carte graphique a planté (${native[1]}). Mets-le à jour.` : 'Java s’est arrêté sans message d’erreur du jeu. Relance : si ça recommence, ferme les programmes qui se superposent au jeu et mets à jour le pilote graphique.', { details: native ? [native[0].replace(/^#\s*/, '')] : [] });
  }

  const mods = suspects(text, idx);
  const desc = /^Description: (.+)$/m.exec(body);
  const err = /^(?:Caused by: )?((?:[\w$]+\.)+[\w$]*(?:Error|Exception)[^\n]{0,200})/gm;
  const errs = uniq([...(body || text).matchAll(err)].map((m) => m[1].trim()));
  const details = uniq([desc && desc[1], errs[errs.length - 1]].filter(Boolean));
  if (mods.length) return r(mods.length > 1 ? 'Des mods ont sans doute fait planter le jeu' : `« ${mods[0].title} » a sans doute fait planter le jeu`, 'L’erreur passe par ce qui suit. Désactive-le puis relance pour vérifier : tu pourras le réactiver dans « Contenu ».', { mods, details });
  return r('Le jeu s’est arrêté', 'La cause n’est pas reconnue. Ouvre le rapport ou copie les détails pour demander de l’aide.', { details });
}
module.exports = { explain };
