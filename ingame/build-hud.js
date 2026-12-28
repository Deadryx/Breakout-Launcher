// Construit le mod HUD : node ingame/build-hud.js <dossier libraries d'un launcher> (JDK 9 ou plus dans le PATH)
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const AdmZip = require('adm-zip');
const libs = process.argv[2], src = path.join(__dirname, 'src', 'hud'), out = path.join(__dirname, 'hud'), tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'brkt-hud-'));
const find = (d, re) => fs.readdirSync(d, { recursive: true }).filter((f) => re.test(f.replace(/\\/g, '/'))).sort().map((f) => path.join(d, f));
const pick = (re) => { const f = find(libs, re); if (!f.length) throw new Error(`introuvable : ${re}`); return f[f.length - 1]; };
const java = (d) => find(path.join(src, d), /\.java$/);
const run = (dest, files, cp) => { fs.mkdirSync(dest, { recursive: true }); execFileSync('javac', ['--release', '8', '-Xlint:-options', '-encoding', 'UTF-8', '-d', dest, ...(cp.length ? ['-cp', cp.join(path.delimiter)] : []), ...files], { stdio: 'inherit' }); };
const jar = (name, dir, attrs = {}, skip) => {
  const z = new AdmZip(), t = new Date(2026, 0, 1);
  z.addFile('META-INF/MANIFEST.MF', Buffer.from('Manifest-Version: 1.0\r\n' + Object.entries(attrs).map(([k, v]) => `${k}: ${v}\r\n`).join('') + '\r\n'));
  for (const f of find(dir, /\.class$/)) z.addFile(path.relative(dir, f).replace(/\\/g, '/'), fs.readFileSync(f));
  for (const e of z.getEntries()) e.header.time = t;
  z.writeZip(path.join(out, name));
};
const boot = path.join(tmp, 'boot'), core = path.join(tmp, 'core'), agent = path.join(tmp, 'agent');
const asm = pick(/org\/ow2\/asm\/asm\/9[^/]*\/asm-9[\d.]+\.jar$/);
fs.mkdirSync(out, { recursive: true });
run(boot, java('boot'), []);
run(core, java('core'), []);
run(core, java('lw2'), [core, pick(/org\/lwjgl\/lwjgl\/lwjgl\/2\.9[^/]*\/lwjgl-2[^/]*(?<!natives-\w+)\.jar$/)]);
run(core, java('lw3'), [core, ...['lwjgl', 'lwjgl-glfw', 'lwjgl-opengl'].map((n) => pick(new RegExp(`org/lwjgl/${n}/3\\.[^/]*/${n}-3[\\d.]+\\.jar$`)))]);
run(agent, java('agent'), [boot, asm]);
// ASM est renommé (même longueur) : le jeu et les loaders ont le leur, dans une autre version.
for (const e of new AdmZip(asm).getEntries()) if (/^org\/objectweb\/asm\/[^/]+\.class$/.test(e.entryName)) { const f = path.join(agent, e.entryName); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, e.getData()); }
const swap = (b) => Buffer.from(b.toString('latin1').replace(/org([/.])objectweb\1asm/g, 'brk$1objectweb$1asm'), 'latin1');
for (const f of find(agent, /\.class$/)) fs.writeFileSync(f, swap(fs.readFileSync(f)));
fs.renameSync(path.join(agent, 'org'), path.join(agent, 'brk'));
jar('boot.jar', boot);
jar('core.jar', core);
jar('agent.jar', agent, { 'Premain-Class': 'breakout.hud.agent.Agent', 'Can-Retransform-Classes': 'false' });
fs.rmSync(tmp, { recursive: true, force: true });
for (const f of fs.readdirSync(out)) console.log(f, fs.statSync(path.join(out, f)).size);
