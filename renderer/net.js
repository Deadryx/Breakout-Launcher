// Fenêtre invisible : tunnel P2P (WebRTC) entre le serveur local de l'hôte et le jeu de l'ami.
// Chaque connexion TCP de Minecraft passe dans son propre canal, chiffré de bout en bout (DTLS).
const { ipcRenderer } = require('electron');
const net = require('net');
const timers = require('timers');
const crypto = require('crypto');
const Sig = require('../lib/signal');

const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const CHUNK = 16384, HIGH = 1 << 20, LOW = 1 << 18, MAX_CHANNELS = 8;
const emit = (type, data = {}) => ipcRenderer.send('net:event', { type, ...data });
const peers = new Map(); // hôte : id -> { pc, up }
let sub = null, local = null, mine = null;

// Dans une fenêtre Electron, la boucle de Node s'endort et retarde la fermeture des sockets :
// une minuterie Node la réveille tant qu'une connexion est ouverte.
const socks = new Set();
let ticker = null;
function keepAwake(sock) {
  socks.add(sock);
  ticker = ticker || timers.setInterval(() => {}, 25);
  sock.on('close', () => { socks.delete(sock); if (!socks.size) { timers.clearInterval(ticker); ticker = null; } });
}

function pipe(dc, sock) {
  keepAwake(sock);
  dc.binaryType = 'arraybuffer';
  dc.bufferedAmountLowThreshold = LOW;
  sock.setNoDelay(true);
  sock.pause();
  // Fermer un canal WebRTC prend plusieurs secondes : la fin est donc annoncée par un message texte.
  let gotFin = false;
  const finish = () => { try { dc.send('fin'); } catch {} if (gotFin) dc.close(); };
  const open = () => {
    if (sock.destroyed) return finish();
    sock.on('data', (b) => {
      try { for (let i = 0; i < b.length; i += CHUNK) dc.send(b.subarray(i, i + CHUNK)); } catch { sock.destroy(); return; }
      if (dc.bufferedAmount > HIGH) sock.pause();
    });
    sock.resume();
  };
  dc.onbufferedamountlow = () => sock.resume();
  dc.onmessage = (e) => {
    if (typeof e.data !== 'string') { if (!sock.destroyed) sock.write(Buffer.from(e.data)); return; }
    gotFin = true;
    if (sock.destroyed) return dc.close();
    sock.end();
    setTimeout(() => sock.destroy(), 10000);
  };
  dc.onclose = () => sock.end();
  sock.on('error', () => {});
  sock.on('close', () => { if (dc.readyState === 'open') finish(); });
  if (dc.readyState === 'open') open(); else dc.onopen = open;
}

/** Collecte les adresses : 4 s maximum, mais on n'attend pas les interfaces muettes (VPN…) une fois l'adresse publique connue. */
const gathered = (pc) => new Promise((r) => {
  if (pc.iceGatheringState === 'complete') return r();
  let quick;
  const t = setTimeout(r, 4000);
  const done = () => { clearTimeout(t); clearTimeout(quick); r(); };
  pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') done(); });
  pc.addEventListener('icecandidate', (e) => { if (e.candidate && e.candidate.type === 'srflx' && !quick) quick = setTimeout(done, 600); });
});

// ───────────── Côté hôte ─────────────
async function host({ code, port, meta, url, maxPeers }) {
  const { key, topic } = Sig.derive(code);
  const list = () => emit('peers', { count: [...peers.values()].filter((p) => p.up).length });

  async function accept(o) {
    if (typeof o.id !== 'string' || !/^[0-9a-f]{16}$/.test(o.id) || typeof o.sdp !== 'string' || peers.has(o.id) || peers.size >= maxPeers) return;
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const p = { pc, up: false };
    peers.set(o.id, p);
    const drop = () => { if (peers.delete(o.id)) { clearTimeout(p.timer); pc.close(); list(); } };
    p.timer = setTimeout(() => { if (!p.up) drop(); }, 45000);
    let n = 0;
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') { p.up = true; list(); }
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') drop();
    };
    pc.ondatachannel = ({ channel: dc }) => {
      if (dc.label === 'ctrl') {
        const hi = () => dc.send(JSON.stringify(meta));
        dc.onclose = drop; // l'ami a quitté
        if (dc.readyState === 'open') hi(); else dc.onopen = hi;
      } else if (dc.label === 'mc' && n < MAX_CHANNELS) {
        n++;
        // Seul le port du serveur Minecraft est accessible, jamais une autre adresse.
        const sock = net.connect(port, '127.0.0.1');
        sock.on('close', () => n--);
        pipe(dc, sock);
      } else dc.close();
    };
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: o.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      await Sig.publish(url, `${topic}-${o.id}`, Sig.seal(key, 'answer' + o.id, { sdp: pc.localDescription.sdp }));
    } catch { drop(); }
  }
  sub = Sig.subscribe(url, topic, (text) => { const o = Sig.unseal(key, 'offer', text); if (o) accept(o); });
  await sub.ready;
}

// ───────────── Côté ami ─────────────
const limit = (p, ms, msg) => {
  let t;
  return Promise.race([p, new Promise((_, ko) => { t = setTimeout(() => ko(new Error(msg)), ms); })]).finally(() => clearTimeout(t));
};
const NAT = 'Hôte trouvé, mais la connexion directe est bloquée par une des deux box. Essayez un autre réseau (partage de connexion du téléphone par exemple).';

async function join({ code, url }) {
  const { key, topic } = Sig.derive(code);
  const id = crypto.randomBytes(8).toString('hex');
  const pc = (mine = new RTCPeerConnection({ iceServers: ICE }));
  const ctrl = pc.createDataChannel('ctrl');
  const metaP = new Promise((ok, ko) => {
    ctrl.onmessage = (e) => {
      try { const m = JSON.parse(e.data); ok({ mc: String(m.mc).slice(0, 40), name: String(m.name).slice(0, 60), host: String(m.host).slice(0, 16) }); } catch (x) { ko(x); }
    };
    pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'failed') ko(new Error(NAT)); });
  });
  metaP.catch(() => {});
  await pc.setLocalDescription(await pc.createOffer());
  await gathered(pc);
  let got;
  const answer = new Promise((ok) => (got = ok));
  sub = Sig.subscribe(url, `${topic}-${id}`, (text) => { const a = Sig.unseal(key, 'answer' + id, text); if (a) got(a); });
  await sub.ready;
  await Sig.publish(url, topic, Sig.seal(key, 'offer', { id, sdp: pc.localDescription.sdp }));
  const a = await limit(answer, 20000, 'Aucun hôte ne répond : vérifie le code et que le monde est bien ouvert.');
  sub.close();
  await pc.setRemoteDescription({ type: 'answer', sdp: String(a.sdp) });
  const meta = await limit(metaP, 30000, NAT);

  local = net.createServer((sock) => pipe(pc.createDataChannel('mc'), sock));
  await new Promise((ok, ko) => { local.once('error', ko); local.listen(0, '127.0.0.1', ok); });
  const lost = () => emit('lost');
  ctrl.onclose = lost;
  pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'failed') lost(); });
  return { ...meta, port: local.address().port };
}

ipcRenderer.on('net:bye', () => {
  if (sub) sub.close();
  if (local) local.close();
  if (mine) mine.close();
  for (const p of peers.values()) p.pc.close();
});
ipcRenderer.on('net:cmd', async (_e, { cmd, args }) => {
  try { ipcRenderer.send('net:reply', { ok: true, data: await ({ host, join })[cmd](args) }); } catch (e) { ipcRenderer.send('net:reply', { ok: false, error: e.message }); }
});
