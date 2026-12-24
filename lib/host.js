// Hébergement d'un monde : serveur officiel Mojang lancé en local (écoute sur 127.0.0.1 uniquement).
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const U = require('./util');
const G = require('./game');

const GAMEMODES = ['survival', 'creative', 'adventure', 'spectator'];
const DIFFICULTIES = ['peaceful', 'easy', 'normal', 'hard'];
const minor = (mc) => { const m = /^1\.(\d+)/.exec(mc); return m ? +m[1] : 99; };
const clamp = (v, a, b, d) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, Math.round(+v))) : d);

const freePort = () => new Promise((ok, ko) => {
  const s = net.createServer();
  s.once('error', ko);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
});

/** Correctif officiel Mojang contre Log4Shell pour les anciens serveurs. */
async function log4jArgs(root, mc) {
  const n = minor(mc);
  if (n >= 17 && n <= 18) return ['-Dlog4j2.formatMsgNoLookups=true'];
  if (n < 7 || n > 16) return [];
  const [sha, name] = n < 12 ? ['dd2b723346a8dcd48e7f4d245f6bf09e98db9696', 'log4j2_17-111.xml'] : ['02937d122c86ce73319ef9975b58896fc1b491d1', 'log4j2_112-116.xml'];
  const f = path.join(root, 'cache', name);
  await U.download(`https://launcher.mojang.com/v1/objects/${sha}/${name}`, f, { sha1: sha });
  return [`-Dlog4j.configurationFile=${f}`];
}

class Host {
  constructor(svc, onChange = () => {}, onLog = () => {}) {
    this.svc = svc; this.onChange = onChange; this.onLog = onLog;
    this.db = svc.db;
    this.db.hosted = this.db.hosted || [];
    this.reset();
  }
  reset() { this.child = null; this.id = null; this.phase = 'off'; this.port = 0; this.players = []; }
  dir(id) { return path.join(this.svc.root, 'servers', id); }
  world(id) { const w = this.db.hosted.find((x) => x.id === id); if (!w) throw new Error('Monde introuvable'); return w; }
  status() { return { phase: this.phase, id: this.id, port: this.port, players: this.players }; }
  copy(from, to) { return fs.promises.cp(from, to, { recursive: true, filter: (s) => path.basename(s) !== 'session.lock' }); }

  /** Mondes solo d'une instance. */
  saves(instId) {
    const d = path.join(this.svc.root, 'instances', this.svc.inst(instId).id, 'saves');
    try { return fs.readdirSync(d).filter((n) => fs.existsSync(path.join(d, n, 'level.dat'))); } catch { return []; }
  }

  async create({ instId, save, name, ...o }) {
    const inst = this.svc.inst(instId);
    const id = 'w' + Date.now().toString(36);
    fs.mkdirSync(this.dir(id), { recursive: true });
    if (save) {
      try {
        if (!this.saves(instId).includes(save)) throw new Error('Monde solo introuvable');
        if (this.svc.running.has(instId)) throw new Error('Ferme d’abord le jeu : ce monde est peut-être ouvert.');
        await this.copy(path.join(this.svc.root, 'instances', instId, 'saves', save), path.join(this.dir(id), 'world'));
      } catch (e) { fs.rmSync(this.dir(id), { recursive: true, force: true }); throw e; }
    }
    const w = {
      id, instId, mc: G.baseId(this.svc.root, inst.versionId),
      name: String(name || save || '').replace(/[\r\n§\\]/g, ' ').trim().slice(0, 40) || 'Mon monde',
      gamemode: GAMEMODES.includes(o.gamemode) ? o.gamemode : 'survival',
      difficulty: DIFFICULTIES.includes(o.difficulty) ? o.difficulty : 'normal',
      max: clamp(o.max, 2, 20, 8), ram: clamp(o.ram, 1024, 16384, 2048),
      online: !!o.online, cheats: !!o.cheats, created: Date.now(),
    };
    this.db.hosted.push(w);
    this.svc.save();
    return w;
  }

  remove(id) {
    this.world(id);
    if (this.id === id) throw new Error('Ferme d’abord ce monde');
    fs.rmSync(this.dir(id), { recursive: true, force: true });
    this.db.hosted = this.db.hosted.filter((x) => x.id !== id);
    this.svc.save();
  }

  /** Recopie le monde hébergé dans les mondes solo, sans jamais écraser l'existant. */
  async exportSolo(id) {
    const w = this.world(id);
    if (this.id === id) throw new Error('Ferme d’abord ce monde');
    const src = path.join(this.dir(id), 'world');
    if (!fs.existsSync(path.join(src, 'level.dat'))) throw new Error('Ce monde n’a pas encore été lancé');
    const saves = path.join(this.svc.root, 'instances', this.svc.inst(w.instId).id, 'saves');
    const base = (w.name.replace(/[<>:"/\\|?*.]/g, '').trim() || 'Monde') + ' (hébergé)';
    let n = base, i = 2;
    while (fs.existsSync(path.join(saves, n))) n = `${base} ${i++}`;
    await this.copy(src, path.join(saves, n));
    return n;
  }

  properties(w, port) {
    const old = minor(w.mc) < 14; // les anciennes versions attendent des nombres
    return {
      'server-ip': '127.0.0.1', 'server-port': port, 'level-name': 'world', motd: w.name,
      gamemode: old ? GAMEMODES.indexOf(w.gamemode) : w.gamemode,
      difficulty: old ? DIFFICULTIES.indexOf(w.difficulty) : w.difficulty,
      'max-players': w.max, 'online-mode': w.online, 'enforce-secure-profile': false,
      'spawn-protection': 0, 'enable-rcon': false, 'enable-query': false,
    };
  }

  async start(id, P = () => {}) {
    if (this.phase !== 'off') throw new Error('Un monde est déjà ouvert');
    const w = this.world(id);
    if (!this.db.settings.eula) throw new Error('Accepte d’abord le CLUF de Minecraft');
    this.phase = 'starting'; this.id = id; this.aborted = false; this.onChange();
    try {
      const { root } = this.svc;
      const v = G.loadVersion(root, w.mc);
      const dl = v.downloads && v.downloads.server;
      if (!dl) throw new Error(`Mojang ne fournit pas de serveur pour ${w.mc}`);
      P({ label: 'Serveur Minecraft', pct: 0 });
      const jar = path.join(root, 'versions', w.mc, 'server.jar');
      await U.download(dl.url, jar, { sha1: dl.sha1, size: dl.size });
      const java = await G.ensureJava(root, v.javaVersion?.component || 'jre-legacy', U.makeProgress(P, 'Java'));
      const extra = await log4jArgs(root, w.mc);
      const port = await freePort();
      const dir = this.dir(id);
      fs.mkdirSync(dir, { recursive: true });
      const pf = path.join(dir, 'server.properties');
      const ours = this.properties(w, port);
      const kept = (fs.existsSync(pf) ? fs.readFileSync(pf, 'utf8').split(/\r?\n/) : []).filter((l) => l && !l.startsWith('#') && !(l.split('=')[0] in ours));
      // Format .properties : les accents sont échappés, lisible par toutes les versions
      const ascii = (s) => String(s).replace(/[^\x20-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
      fs.writeFileSync(pf, [...kept, ...Object.entries(ours).map(([k, x]) => `${k}=${ascii(x)}`)].join('\n') + '\n');
      fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n');
      if (this.aborted) throw new Error('Démarrage annulé');
      P({ label: 'Démarrage du monde…', pct: 1 });
      await this.spawn(java, [`-Xmx${w.ram}M`, '-Xms512M', ...extra, `-DbundlerRepoDir=${path.join(root, 'versions', w.mc, 'server')}`, '-jar', jar, 'nogui'], dir, port);
      if (w.cheats && this.db.account) this.command('op ' + this.db.account.name);
    } catch (e) {
      if (!this.child) this.reset();
      this.onChange();
      throw e;
    }
  }

  spawn(java, args, cwd, port) {
    return new Promise((resolve, reject) => {
      const tail = [];
      const c = (this.child = spawn(java, args, { cwd, windowsHide: true }));
      const line = (l) => {
        tail.push(l); if (tail.length > 12) tail.shift();
        this.onLog(l);
        if (this.phase === 'starting' && !this.aborted && /\]: Done \(/.test(l)) { this.phase = 'on'; this.port = port; this.onChange(); resolve(); }
        const m = /\]: (\w{1,16}) (joined|left) the game$/.exec(l);
        if (m) {
          this.players = this.players.filter((x) => x !== m[1]);
          if (m[2] === 'joined') this.players.push(m[1]);
          this.onChange();
        }
      };
      let buf = '';
      c.stdout.setEncoding('utf8').on('data', (d) => { buf += d; const ls = buf.split(/\r?\n/); buf = ls.pop(); ls.filter(Boolean).forEach(line); });
      c.stderr.setEncoding('utf8').on('data', (d) => d.split(/\r?\n/).filter(Boolean).forEach(line));
      c.stdin.on('error', () => {});
      let ended = false;
      const end = (why) => {
        if (ended) return;
        ended = true;
        clearTimeout(this.killer);
        const starting = this.phase === 'starting', aborted = this.aborted;
        this.reset(); this.onChange();
        if (starting) reject(new Error(aborted ? 'Démarrage annulé' : 'Le serveur n’a pas démarré : ' + (why || tail.slice(-3).join(' / '))));
      };
      c.on('error', (e) => end(e.message));
      c.on('close', () => end());
    });
  }

  command(l) {
    const s = String(l).replace(/[\r\n]+/g, ' ').trim().replace(/^\//, '');
    if (this.child && s) this.child.stdin.write(s + '\n');
  }
  kick(name) { if (this.players.includes(name)) this.command('kick ' + name); }

  /** Arrêt propre (sauvegarde du monde), forcé au bout d'une minute. */
  stop() {
    this.aborted = true;
    const c = this.child;
    if (!c) return Promise.resolve();
    return new Promise((ok) => {
      c.once('close', () => ok());
      if (this.phase === 'on') { this.phase = 'stopping'; this.onChange(); }
      c.stdin.write('stop\n');
      clearTimeout(this.killer);
      this.killer = setTimeout(() => c.kill(), 60000);
    });
  }
}
module.exports = { Host };
