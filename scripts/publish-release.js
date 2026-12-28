// Publie le contenu de dist/ comme release GitHub via `gh`, avec les noms de fichiers
// exactement ceux attendus par latest.yml (espaces -> tirets), pour que l'auto-update fonctionne.
// Usage : node scripts/publish-release.js [--dry]   (ou `npm run release` qui build d'abord)
// Prérequis : `gh auth login` fait une fois.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const dry = process.argv.includes('--dry');
const pkg = require('../package.json');
const v = pkg.version;
const pub = (pkg.build.publish || [])[0] || {};
const repo = `${pub.owner}/${pub.repo}`;
const dist = path.join(__dirname, '..', 'dist');
const gh = process.env.GH_PATH || 'gh';

if (!pub.owner || /CHANGE-ME/.test(pub.owner)) { console.error('Renseigne owner/repo dans package.json > build.publish.'); process.exit(1); }
if (!fs.existsSync(path.join(dist, 'latest.yml'))) { console.error('dist/latest.yml introuvable — lance d’abord `npm run dist`.'); process.exit(1); }

// Fichiers de cette version : l'installeur, son blockmap, et latest.yml. Renommés sans espaces.
const picked = fs.readdirSync(dist).filter((f) => f === 'latest.yml' || (f.includes(v) && /\.(exe|blockmap)$/i.test(f)));
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'brkt-release-'));
const files = picked.map((f) => { const d = path.join(stage, f.replace(/ /g, '-')); fs.copyFileSync(path.join(dist, f), d); return d; });

const run = (args) => { if (dry) { console.log('[dry]', gh, args.join(' ')); return; } execFileSync(gh, args, { stdio: 'inherit' }); };

console.log(`Publication de v${v} sur ${repo} (${files.length} fichiers)`);
// Si une release de même version existe déjà, on la remplace proprement.
try { execFileSync(gh, ['release', 'view', `v${v}`, '--repo', repo], { stdio: 'ignore' }); run(['release', 'delete', `v${v}`, '--repo', repo, '--yes', '--cleanup-tag']); } catch {}
run(['release', 'create', `v${v}`, '--repo', repo, '--target', 'main', '--title', `Breakout Launcher ${v}`, '--notes', `Version ${v}`, ...files]);
// version.txt en dernier : les launchers ne doivent la voir qu'une fois les fichiers en ligne.
const root = path.join(__dirname, '..');
if (dry) console.log('[dry] version.txt ->', v);
else {
  fs.writeFileSync(path.join(root, 'version.txt'), v + '\n');
  const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'inherit' });
  git('add', 'version.txt');
  if (execFileSync('git', ['status', '--porcelain', 'version.txt'], { cwd: root }).length) git('commit', '-m', `version.txt : ${v}`, '--', 'version.txt');
  git('push', 'origin', 'main');
}
console.log(dry ? 'Dry-run terminé.' : `Release v${v} publiée : https://github.com/${repo}/releases/tag/v${v}`);
