// Mise en relation : échange deux petits messages chiffrés via un relais HTTP public (API ntfy).
// Le relais ne voit ni le code, ni les adresses du message : tout est chiffré avec une clé dérivée du code.
const crypto = require('crypto');
const zlib = require('zlib');
const http = require('http');
const https = require('https');

const DEFAULT_URL = 'https://ntfy.sh';
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 symboles, sans 0/O/1/I
const MAX_AGE = 5 * 60e3; // marge pour les horloges décalées

function newCode() {
  const c = [...crypto.randomBytes(12)].map((b) => ALPHABET[b & 31]).join('');
  return c.match(/.{4}/g).join('-');
}
function normalize(code) {
  const c = String(code || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (c.length !== 12 || [...c].some((x) => !ALPHABET.includes(x))) throw new Error('Code invalide (format XXXX-XXXX-XXXX)');
  return c;
}
function derive(code) {
  const k = crypto.scryptSync(normalize(code), 'breakout-host-v1', 48);
  return { key: k.subarray(0, 32), topic: 'brk-' + k.subarray(32).toString('hex') };
}

// `ctx` lie le message à son rôle : une offre ne peut pas être rejouée comme réponse.
function seal(key, ctx, obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(ctx));
  const body = Buffer.concat([c.update(zlib.deflateRawSync(JSON.stringify({ ...obj, t: Date.now() }))), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
function unseal(key, ctx, text) {
  try {
    const b = Buffer.from(text, 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(ctx)).setAuthTag(b.subarray(12, 28));
    const o = JSON.parse(zlib.inflateRawSync(Buffer.concat([d.update(b.subarray(28)), d.final()]), { maxOutputLength: 65536 }));
    return Math.abs(Date.now() - o.t) > MAX_AGE ? null : o;
  } catch { return null; }
}

const lib = (u) => (u.startsWith('http:') ? http : https);

function publish(base, topic, text) {
  return new Promise((resolve, reject) => {
    const u = `${base}/${topic}`;
    const r = lib(u).request(u, { method: 'POST', headers: { 'Content-Length': Buffer.byteLength(text) }, timeout: 10000 }, (res) => {
      res.resume();
      if (res.statusCode === 429) reject(new Error('Relais saturé, réessaie dans quelques minutes'));
      else if (res.statusCode >= 300) reject(new Error(`Relais indisponible (HTTP ${res.statusCode})`));
      else resolve();
    });
    r.on('timeout', () => r.destroy(new Error('Relais injoignable')));
    r.on('error', reject);
    r.end(text);
  });
}

/** Écoute un sujet, avec reconnexion automatique. `ready` se résout à la première connexion. */
function subscribe(base, topic, onText) {
  let closed = false, req, timer, since = Math.floor(Date.now() / 1000) - 5, wait = 1000;
  const seen = new Set();
  let ok, ko;
  const ready = new Promise((a, b) => { ok = a; ko = b; });
  ready.catch(() => {});
  const retry = (e) => {
    if (closed) return;
    ko(e || new Error('Relais injoignable')); // sans effet si déjà prêt
    clearTimeout(timer);
    timer = setTimeout(connect, wait);
    wait = Math.min(wait * 2, 30000);
  };
  function connect() {
    const u = `${base}/${topic}/json?since=${since}`;
    let done = false;
    const again = (e) => { if (!done) { done = true; retry(e); } };
    req = lib(u).get(u, { timeout: 90000 }, (res) => { // le relais envoie régulièrement un signal de vie
      if (res.statusCode !== 200) { res.resume(); return again(new Error(`Relais indisponible (HTTP ${res.statusCode})`)); }
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (d) => {
        buf += d;
        const lines = buf.split('\n'); buf = lines.pop();
        if (buf.length > 65536) buf = '';
        for (const l of lines) {
          let m; try { m = JSON.parse(l); } catch { continue; }
          if (m.event === 'open') { wait = 1000; ok(); }
          if (m.event !== 'message' || seen.has(m.id)) continue;
          seen.add(m.id); since = m.time || since;
          onText(m.message);
        }
      });
      res.on('error', () => {});
      res.on('close', () => again());
    });
    req.on('timeout', () => req.destroy(new Error('Relais injoignable')));
    req.on('error', again);
  }
  connect();
  return { ready, close() { closed = true; clearTimeout(timer); if (req) req.destroy(); } };
}

module.exports = { DEFAULT_URL, newCode, normalize, derive, seal, unseal, publish, subscribe };
