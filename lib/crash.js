// Explique en clair pourquoi le jeu s'est arrêté, à partir de la console et du rapport de plantage.
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { levelOk } = require('./util');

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
  const out = [], bad = [];
  for (const m of mods) {
    if (m.enabled === false) continue;
    try {
      const zip = new AdmZip(await fs.promises.readFile(path.join(dir, 'mods', m.file)));
      const read = (n) => { const e = zip.getEntry(n); return e ? e.getData().toString('utf8') : ''; };
      const ids = [];
      for (const n of ['fabric.mod.json', 'quilt.mod.json', 'mcmod.info']) { const x = /"(?:id|modid)"\s*:\s*"([\w.-]+)"/.exec(read(n)); if (x) ids.push(x[1]); }
      for (const n of ['META-INF/mods.toml', 'META-INF/neoforge.mods.toml']) for (const x of read(n).split(/\[\[dependencies/)[0].matchAll(/^\s*modId\s*=\s*["']([\w.-]+)["']/gm)) ids.push(x[1]);
      out.push({ m, ids, zip });
    } catch (e) { if (e.code !== 'ENOENT') bad.push(m); } // archive illisible : téléchargement interrompu, disque…
  }
  out.bad = bad;
  return out;
}

/** Mods qui utilisent une classe absente. Le message d'erreur nomme souvent un autre mod que le vrai responsable. */
async function users(idx, cls, budget = 10000) {
  const end = Date.now() + budget, needle = Buffer.from(cls), out = [];
  for (const x of idx) {
    if (Date.now() > end) break;
    await new Promise((ok) => setImmediate(ok)); // laisse respirer la fenêtre
    if (x.zip.getEntry(cls + '.class')) continue;
    const own = cls.split('/').slice(0, 3).join('/') + '/';
    if (x.zip.getEntries().some((e) => e.entryName.endsWith('.class') && !e.entryName.startsWith(own) && e.getData().includes(needle))) out.push(x.m);
  }
  return out;
}

/** Où en était le joueur : lancement, menu, ouverture d'un monde, en jeu. */
function nextPhase(p, l) {
    if (/Starting integrated minecraft server|Connecting to [^ ]+, \d+/.test(l)) p = 'monde';
    else if (/logged in with entity id|joined the game/.test(l)) p = 'jeu';
    else if (/Stopping (singleplayer )?server/.test(l)) { if (p === 'jeu') p = 'menu'; }
    else if (p === 'lancement' && /Sound engine started|OpenAL initialized/.test(l)) p = 'menu';
    return p;
}
/** Le jeu tourne encore, mais il vient d'échouer (monde qui ne s'ouvre pas, fenêtre d'erreur du loader). */
const TROUBLE = /This crash report has been saved to|Failed to load (?:level|datapacks)|Couldn't load level|Exception (?:loading|reading) .*level|Encountered an unexpected exception|Incompatible mods? (?:set )?found!|see the full crash report file|Missing or unsupported mandatory dependencies|Mod Loading has failed|LoadingFailedException/;
/** Monde solo ouvert en dernier depuis le lancement (le jeu réécrit session.lock à l'ouverture). */
function worldOf(dir, since) {
  let best = null;
  try { for (const w of fs.readdirSync(path.join(dir, 'saves'))) for (const f of ['session.lock', 'level.dat']) try { const t = fs.statSync(path.join(dir, 'saves', w, f)).mtimeMs; if (t >= since && (!best || t > best.t)) best = { w, t }; } catch {} } catch {}
  return best && best.w;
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
  const out = [], ids = [], facts = [];
  const quoted = (s) => s.replace(/^mod /, '').replace(/'([^']+)' \([\w.-]+\)/, '« $1 »').trim();
  for (const m of text.matchAll(/Mod '([^']+)' \(([\w.-]+)\)[^\n]*? (requires|is incompatible with|conflicts with|breaks|recommends) ([^\n]+)/g)) {
    if (m[3] === 'recommends') continue;
    ids.push(m[2]);
    const [, what, why] = /^(.*?)(?:, (?:which is|but) (.*))?$/.exec(m[4]) || [, m[4], ''];
    const of = /(?:version (.+?) of|(.+?) version of|any version of) (.+)/.exec(what);
    const target = quoted(of ? of[3] : what).replace(/[!.]$/, '');
    const dep = /\(([\w.-]+)\)[!.]?$/.exec(what)?.[1] || /([\w.-]+?)[!.]?$/.exec(what)?.[1];
    facts.push({ by: m[2], dep, kind: m[3] !== 'requires' ? 'clash' : /missing/.test(why || '') ? 'missing' : 'version' });
    if (m[3] !== 'requires') out.push(`« ${m[1]} » est incompatible avec ${target}.`);
    else if (/missing/.test(why || '')) out.push(`« ${m[1]} » a besoin de ${target}, qui n’est pas installé.`);
    else out.push(`« ${m[1]} » a besoin d’une autre version de ${target}.`);
  }
  for (const m of text.matchAll(/Mod ID: '([\w.-]+)', Requested by: '([\w.-]+)', Expected range: '([^']*)', Actual version: '([^']*)'/g)) {
    ids.push(m[2]);
    facts.push({ by: m[2], dep: m[1], kind: /MISSING/i.test(m[4]) ? 'missing' : 'version' });
    out.push(/MISSING/i.test(m[4]) ? `« ${m[2]} » a besoin de « ${m[1]} », qui n’est pas installé.` : `« ${m[2]} » a besoin d’une autre version de « ${m[1]} » (${m[3]}).`);
  }
  // Quilt : « More Culling requires version [11, ∞) of cloth-config, which is missing! » puis « … is loaded from <mods>/x.jar »
  const files = [];
  for (const m of text.matchAll(/^(?!\s*-?\s*Mod ')([^\n']+?) requires (?:version [^\n]+? of|any version of) ([\w-]+), (which is missing|but)[^\n]*(?:\s+[^\n]*? is loaded from <mods>[\\/]([^\n]+))?/gm)) {
    if (m[4]) files.push(m[4].trim());
    facts.push({ byFile: m[4] && m[4].trim(), dep: m[2], kind: m[3] === 'but' ? 'version' : 'missing' });
    out.push(m[3] === 'but' ? `« ${m[1].trim()} » a besoin d’une autre version de « ${m[2]} ».` : `« ${m[1].trim()} » a besoin de « ${m[2]} », qui n’est pas installé.`);
  }
  for (const m of text.matchAll(/^Duplicate mandatory mod ids? \[([^\]]+)\]\s*((?:- <mods>[^\n]+\s*)+)/gm)) {
    const f = [...m[2].matchAll(/<mods>[\\/]([^\n]+)/g)].map((x) => x[1].trim());
    files.push(...f);
    facts.push({ kind: 'double', files: f });
    out.push(`Le même mod est installé deux fois (${m[1].split(',')[0]}) : ${f.join(' et ')}.`);
  }
  for (const m of text.matchAll(/^Description: .*?([A-Z][\w' ]+?) requires (\w+) in order to/gm)) {
    facts.push({ byName: m[1].trim(), dep: m[2].toLowerCase(), kind: 'missing' });
    out.push(`« ${m[1].trim()} » a besoin de « ${m[2]} », qui n’est pas installé.`);
  }
  return { out: uniq(out), ids: uniq(ids), files, facts };
}

/** Renvoie { title, text, details, mods, ram, report } ; toujours quelque chose de lisible. */
async function explain({ lines, dir, since, code, inst, ram, advised, seen, phase = lines.reduce(nextPhase, 'lancement') }) {
  let rep = report(dir, since);
  if (rep === seen) rep = null;
  let body = '';
  if (rep) try { body = fs.readFileSync(rep, 'utf8').slice(0, 200000); } catch {}
  // La liste des mods en fin de rapport contient tous les noms : elle fausserait la recherche.
  const text = lines.join('\n') + '\n' + body.split(/^-- System Details --/m)[0];
  // Un monde illisible échoue avant même que le jeu annonce son ouverture
  const refused = /Failed to load (?:level|data ?packs?)|Couldn't load level|Exception (?:loading|reading) .*level/.test(text);
  if (refused && phase === 'menu') phase = 'monde';
  const inWorld = phase === 'monde' || phase === 'jeu';
  let world = inWorld ? worldOf(dir, since) : null;
  const levelBad = (w) => { const f = path.join(dir, 'saves', w, 'level.dat'); return fs.existsSync(f) && !levelOk(f); };
  if (refused && !(world && levelBad(world))) { let all = []; try { all = fs.readdirSync(path.join(dir, 'saves')); } catch {} const broken = all.filter(levelBad); if (broken.length === 1) world = broken[0]; }
  const r = (title, txt, o = {}) => ({ title, text: txt, details: [], mods: [], ram: null, report: rep, code, phase, world, cause: 'inconnue', facts: [], ...o });
  const has = (re) => re.test(text);

  if (has(/Could not reserve enough space|insufficient memory for the Java Runtime|Native memory allocation .* failed|There is insufficient memory/)) {
    const less = Math.min(advised, ram - 1024);
    return r('Pas assez de mémoire libre sur le PC', `Le jeu demande ${gbs(ram)}, mais Windows ne peut pas les fournir. Ferme des programmes${less >= 2048 ? ' ou baisse la mémoire de cette instance' : ''}.`, { cause: 'ram', ram: less >= 2048 ? less : null });
  }
  if (has(/OutOfMemoryError: (Java heap space|GC overhead)|java\.lang\.OutOfMemoryError(?!: (Metaspace|unable to create))/)) {
    const more = Math.max(advised, ram + 1024);
    return r('Le jeu a manqué de mémoire', `Cette instance a droit à ${gbs(ram)}, et ça n’a pas suffi.`, { cause: 'ram', ram: advised > ram ? more : null });
  }
  if (has(/UnsupportedClassVersionError|requires? (?:at least )?Java \d+|compiled by a more recent version of the Java/i)) {
    const m = (!inst.java || inst.java.type === 'auto') && suspects(text, await index(dir, inst.mods));
    if (m && m.length) return r(`« ${m[0].title} » n’est pas fait pour cette version`, `Ce mod demande un Java plus récent que Minecraft ${inst.mc} : c’est sans doute sa version pour un autre Minecraft.`, { cause: 'mod', mods: m });
    return r('Mauvaise version de Java', 'Remets « Automatique » dans Modifier l’instance › Version de Java. Si c’est déjà le cas, un mod n’est pas prévu pour cette version de Minecraft.', { cause: 'java', mods: suspects(text, await index(dir, inst.mods)) });
  }
  if (has(/Unrecognized (VM )?option|Could not create the Java Virtual Machine|Invalid maximum heap size/)) return r('Un argument JVM est invalide', 'Vérifie les arguments JVM de l’instance et ceux des Réglages.', { cause: 'jvm', details: uniq(lines.filter((l) => /Unrecognized|Invalid|Error:/.test(l))).slice(0, 3) });
  if (has(/Pixel format not accelerated|GLFW error 6554[23]|WGL: The driver does not appear to support OpenGL|Could not create context|No OpenGL context/i)) return r('La carte graphique ne répond pas', 'Le jeu n’a pas pu démarrer l’affichage. Mets à jour le pilote de ta carte graphique (NVIDIA, AMD ou Intel), puis redémarre le PC.', { cause: 'gpu' });

  const idx = await index(dir, inst.mods);
  if (idx.bad.length) return r(idx.bad.length > 1 ? 'Des fichiers de mods sont abîmés' : `Le fichier de « ${idx.bad[0].title} » est abîmé`, 'Le téléchargement a sans doute été interrompu. Il faut le retélécharger.', { cause: 'abime', mods: idx.bad.slice(0, 6) });
  const c = conflicts(text);
  if (c.out.length) return r('Des mods ne vont pas ensemble', 'Désactive le mod en cause, ou installe ce qui manque depuis « Contenu ».', { cause: 'conflit', facts: c.facts.map((f) => ({ ...f, by: undefined, file: (idx.find((x) => (f.by && x.ids.includes(f.by)) || x.m.file === f.byFile || (f.byName && x.m.title.toLowerCase().replace(/\W/g, '').includes(f.byName.toLowerCase().replace(/\W/g, '')))) || {}).m?.file })), details: c.out.slice(0, 6), mods: uniq([...c.ids.map((id) => idx.find((x) => x.ids.includes(id))), ...c.files.map((f) => idx.find((x) => x.m.file === f))].filter(Boolean).map((x) => x.m)).slice(0, 4) });

  if (has(/NoClassDefFoundError: org\/lwjgl|ClassNotFoundException: (org\.lwjgl|net\.minecraft\.client\.main|joptsimple)|Could not find or load main class|UnsatisfiedLinkError: (Failed to locate library|no lwjgl)|(invalid LOC header|zip END header not found|error in opening zip file)/)) return r('Des fichiers de Minecraft manquent ou sont abîmés', 'Il faut les vérifier et retélécharger ceux qui ne vont pas.', { cause: 'fichiers' });
  const cfg = /(?:ParsingException|JsonSyntaxException|MalformedJsonException|JsonParseException|ParseException|Failed (?:to )?(?:load|loading|parse|read)[^\n]*config)/i.test(text) && [...text.matchAll(/config[\\/]([\w.\\/ -]+?\.(?:toml|json5?|cfg|conf|ya?ml|properties))/g)].map((m) => m[1].replace(/\\/g, '/')).find((f) => fs.existsSync(path.join(dir, 'config', f)));
  if (cfg) return r('Un fichier de réglages est abîmé', `Le jeu n’arrive pas à lire config/${cfg}. En l’écartant, le mod en recrée un neuf (ses réglages repartent de zéro).`, { cause: 'config', config: cfg });
  if (inWorld && ((refused && world && levelBad(world)) || has(/Not in GZIP format|Failed to (?:load|read) level|Exception (?:loading|reading) .*level\.dat|Couldn't load (?:level|chunk)|Failed to load level data|(?:RegionFile|ChunkStorage|NbtIo|class_2507)[^\n]*[\s\S]{0,400}(?:EOFException|ZipException)|(?:EOFException|ZipException)[\s\S]{0,600}(?:RegionFile|NbtIo|class_2507|LevelStorage)/))) return r(world ? `Le monde « ${world} » est abîmé` : 'Le monde est abîmé', 'Une partie de ses fichiers est illisible, souvent après une coupure ou un arrêt forcé.', { cause: 'monde' });

  const native = /^# (?:C|V|J)\s+\[?([\w.-]+\.dll)/m.exec(text);
  if (native || code === 3221225477 || code === -1073741819) {
    const gpu = native && /^(atio|atig|amd|nvogl|nvwgf|ig\d|igxelp)/i.test(native[1]);
    return r('Le jeu s’est fermé brutalement', gpu ? `Le pilote de la carte graphique a planté (${native[1]}). Mets-le à jour.` : 'Java s’est arrêté sans message d’erreur du jeu. Relance : si ça recommence, ferme les programmes qui se superposent au jeu et mets à jour le pilote graphique.', { cause: gpu ? 'gpu' : 'natif', details: native ? [native[0].replace(/^#\s*/, '')] : [] });
  }

  let mods = suspects(text, idx);
  const gone = [...text.matchAll(/(?:NoClassDefFoundError|ClassNotFoundException): ([\w$/.]+)/g)].map((m) => m[1].replace(/\./g, '/')).filter((x) => x.includes('/') && !/^(java|net\/minecraft)\//.test(x)).pop();
  if (gone) { const u = await users(idx, gone); if (u.length) mods = [...mods.filter((m) => u.includes(m)), ...u.filter((m) => !mods.includes(m))].slice(0, 3); }
  // « Block Entity: createmod:shaft // … » : l'objet du monde qui fait planter, et donc son mod
  const thing = /^\s*(?:Entity Type|Name|Block Entity Type|Block): (?:Block\{)?([a-z0-9_.-]+):([\w/]+)/m.exec(body);
  const owner = thing && thing[1] !== 'minecraft' && /Ticking|entity/i.test(body) && idx.find((x) => x.ids.includes(thing[1]));
  if (owner) mods = [owner.m, ...mods.filter((m) => m !== owner.m)].slice(0, 3);
  const desc = /^Description: (.+)$/m.exec(body);
  const err = /^(?:Caused by: )?((?:[\w$]+\.)+[\w$]*(?:Error|Exception)[^\n]{0,200})/gm;
  const errs = uniq([...(body || text).matchAll(err)].map((m) => m[1].trim()));
  const details = uniq([desc && desc[1], errs[errs.length - 1]].filter(Boolean));
  if (mods.length) return r(mods.length > 1 ? 'Des mods ont sans doute fait planter le jeu' : `« ${mods[0].title} » a sans doute fait planter le jeu`, mods.length > 1 ? 'L’erreur passe par ces mods, le plus suspect en premier.' : 'L’erreur passe par ce mod.', { cause: 'mod', mods, details, content: !!owner });
  if (refused) return r(world ? `Le monde « ${world} » n’a pas pu s’ouvrir` : 'Le monde n’a pas pu s’ouvrir', 'Il a sans doute été joué avec un mod ou un pack de données qui manque ou qui a changé.', { cause: 'inconnue', details });
  return r('Le jeu s’est arrêté', 'La cause exacte n’est pas reconnue. Tu peux copier les détails pour demander de l’aide.', { details });
}
module.exports = { explain, nextPhase, TROUBLE };
