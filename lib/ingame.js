// Lien entre le jeu et le launcher : module maison ajouté au menu Échap + petit serveur HTTP local.
const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');

const JARS = { 'forge:1.8.9': 'breakout-1.8.9.jar', 'fabric:1.21.11': 'breakout-1.21.11.jar' };
const supported = (inst) => !!JARS[`${inst.loader}:${inst.mc}`];

/** Installe notre module dans l'instance et renvoie les arguments JVM à ajouter. */
function prepare(root, inst, bridge) {
  const jar = JARS[`${inst.loader}:${inst.mc}`];
  if (!jar || !bridge.port) return [];
  const data = fs.readFileSync(path.join(__dirname, '..', 'ingame', jar));
  const dest = inst.loader === 'forge' ? path.join(root, 'instances', inst.id, 'mods', jar) : path.join(root, 'cache', 'ingame', jar);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (!fs.existsSync(dest) || !fs.readFileSync(dest).equals(data)) fs.writeFileSync(dest, data);
  return [`-Dbreakout.bridge=${bridge.port}:${bridge.token}`, ...(inst.loader === 'fabric' ? [`-Dfabric.addMods=${dest}`] : [])];
}

/** Port du monde quand il est ouvert au réseau local. Ancré en début de ligne : un message du chat ne peut pas l'imiter. */
const LAN = /^\[[\d:]+\] \[(?:Server|Client|Render) thread\/INFO\](?: \[[^\]]*\])?: Started (?:serving )?on (\d{4,5})$/;
const STOP = /^\[[\d:]+\] \[Server thread\/INFO\](?: \[[^\]]*\])?: Stopping server$/;
function readLog(line) {
  const m = LAN.exec(line);
  if (m) return { open: +m[1] };
  return STOP.test(line) ? { closed: true } : null;
}

/** Serveur local pour le module en jeu. Jeton aléatoire, 127.0.0.1 seulement, navigateurs refusés. */
class Bridge {
  constructor(routes) { this.routes = routes; this.token = crypto.randomBytes(24).toString('hex'); this.port = 0; }
  start() {
    const want = Buffer.from(this.token);
    const s = http.createServer((q, r) => {
      const got = Buffer.from(String(q.headers['x-breakout'] || ''));
      const fn = this.routes[`${q.method} ${q.url}`];
      if (got.length !== want.length || !crypto.timingSafeEqual(got, want) || q.headers.origin || !fn) { r.writeHead(403).end(); return; }
      let b = '';
      q.setEncoding('utf8').on('data', (d) => { b += d; if (b.length > 1024) q.destroy(); });
      q.on('end', async () => {
        let code = 200, out;
        try { out = await fn(b); } catch (e) { code = 400; out = e.message; }
        r.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }).end(String(out ?? ''));
      });
    });
    s.on('error', () => {});
    return new Promise((ok) => s.listen(0, '127.0.0.1', () => { this.port = s.address().port; ok(); }));
  }
}
module.exports = { prepare, supported, readLog, Bridge };
