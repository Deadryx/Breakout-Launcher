// Invitations par pseudo, sans serveur à nous.
// Chaque compte a une « boîte » sur le relais public. L'identité des deux joueurs est prouvée par Mojang
// (même mécanisme que la connexion à un serveur Minecraft) avant d'envoyer le code du monde :
//   1. l'hôte dépose {pseudo, clé publique} chez l'ami, et prouve que cette clé est la sienne ;
//   2. l'ami accepte : il renvoie sa propre clé publique, prouvée de la même façon ;
//   3. l'hôte chiffre le code du monde pour cette clé : personne d'autre ne peut le lire.
const crypto = require('crypto');
const Sig = require('./signal');

const SESSION = () => process.env.NOVA_SESSION || 'https://sessionserver.mojang.com/session/minecraft';
const API = () => process.env.NOVA_API || 'https://api.mojang.com';
const RELAY = () => process.env.NOVA_SIGNAL || Sig.DEFAULT_URL;
const TTL = 10 * 60e3, KNOCKS = 6, KNOCK_EVERY = 30e3;

const hash = (...p) => crypto.createHash('sha256').update(p.join('|')).digest();
const inbox = (uuid) => ({ topic: 'brki-' + hash('inbox-v1', uuid).toString('hex').slice(0, 40), key: hash('inbox-key-v1', uuid) });
const replyBox = (pub) => ({ topic: 'brkr-' + hash('reply-v1', pub).toString('hex').slice(0, 40), key: hash('reply-key-v1', pub) });
const serverId = (...p) => hash('proof-v1', ...p).toString('hex').slice(0, 40);
const plain = (u) => String(u || '').replace(/-/g, '').toLowerCase();

function keyPair() {
  const k = crypto.generateKeyPairSync('x25519');
  return { priv: k.privateKey, pub: k.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') };
}
function shared(priv, theirPub, hostPub, guestPub) {
  const publicKey = crypto.createPublicKey({ key: Buffer.from(theirPub, 'base64'), type: 'spki', format: 'der' });
  if (publicKey.asymmetricKeyType !== 'x25519') throw new Error('clé invalide');
  return Buffer.from(crypto.hkdfSync('sha256', crypto.diffieHellman({ privateKey: priv, publicKey }), hash(hostPub, guestPub), 'breakout-invite-v1', 32));
}
const validPub = (p) => typeof p === 'string' && /^[A-Za-z0-9+/=]{40,100}$/.test(p);

async function http(url, opts) {
  try { return await fetch(url, { ...opts, signal: AbortSignal.timeout(10000) }); } catch { throw new Error('Serveurs Mojang injoignables'); }
}
/** Prouve à Mojang que `id` vient bien de ce compte. Le jeton n'est envoyé qu'à Mojang. */
async function prove(acc, id) {
  const r = await http(`${SESSION()}/join`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accessToken: acc.token, selectedProfile: plain(acc.uuid), serverId: id }) });
  if (r.status === 429) throw new Error('Trop d’invitations d’un coup, attends 30 secondes');
  if (!r.ok) throw new Error('Mojang refuse la vérification du compte : reconnecte-toi dans Paramètres');
}
async function verify(name, id) {
  const r = await http(`${SESSION()}/hasJoined?username=${encodeURIComponent(name)}&serverId=${id}`);
  if (r.status !== 200) return null;
  const p = await r.json();
  return p && p.id ? { name: String(p.name), uuid: plain(p.id) } : null;
}
async function lookup(name) {
  if (!/^\w{2,16}$/.test(name)) throw new Error('Pseudo invalide');
  const r = await http(`${API()}/users/profiles/minecraft/${encodeURIComponent(name)}`);
  if (r.status === 404 || r.status === 204) throw new Error(`Aucun compte Minecraft « ${name} »`);
  if (!r.ok) throw new Error('Serveurs Mojang indisponibles, réessaie');
  const p = await r.json();
  return { name: p.name, uuid: plain(p.id) };
}

class Social {
  /** getAccount : compte avec jeton à jour ; onInvite(invitation) ; onChange() */
  constructor({ getAccount, onInvite, onChange }) {
    this.getAccount = getAccount; this.onInvite = onInvite; this.onChange = onChange;
    this.incoming = new Map(); // clé publique de l'hôte -> invitation reçue
    this.recent = [];
    this.sess = null; this.box = null; this.boxOf = null;
  }
  async account() {
    const a = await this.getAccount();
    if (!a || a.type !== 'microsoft') throw new Error('Les invitations par pseudo demandent un compte Microsoft. Utilise le code à la place.');
    return a;
  }

  // ───────────── Réception ─────────────
  /** Écoute la boîte du compte connecté (à rappeler quand le compte change). */
  listen(acc) {
    const uuid = acc && acc.type === 'microsoft' ? plain(acc.uuid) : null;
    if (uuid === this.boxOf) return;
    if (this.box) this.box.close();
    this.box = null; this.boxOf = uuid; this.incoming.clear();
    if (!uuid) return;
    const { topic, key } = inbox(uuid);
    this.box = Sig.subscribe(RELAY(), topic, (t) => { const m = Sig.unseal(key, 'knock', t); if (m) this.onKnock(m).catch(() => {}); });
  }
  async onKnock(m) {
    if (!validPub(m.pub) || !/^\w{2,16}$/.test(m.from)) return;
    const old = this.incoming.get(m.pub);
    if (old) { old.until = Date.now() + TTL; return; }
    // Limite les vérifications si quelqu'un inonde la boîte
    const now = Date.now();
    this.recent = this.recent.filter((t) => now - t < 60e3);
    if (this.recent.length >= 10) return;
    this.recent.push(now);
    const who = await verify(m.from, serverId(m.pub));
    if (!who || this.incoming.has(m.pub)) return;
    for (const [k, i] of this.incoming) if (i.uuid === who.uuid || i.until < now) this.incoming.delete(k); // une seule invitation par hôte
    const inv = { id: m.pub, from: who.name, uuid: who.uuid, mc: String(m.mc || '').slice(0, 40), until: now + TTL };
    this.incoming.set(m.pub, inv);
    this.onChange();
    this.onInvite(inv);
  }
  invites() { const n = Date.now(); return [...this.incoming.values()].filter((i) => i.until > n).map(({ id, from, mc }) => ({ id, from, mc })); }
  dismiss(id) { this.incoming.delete(id); this.onChange(); }

  /** Accepte une invitation et renvoie le code du monde. */
  async accept(id) {
    const inv = this.incoming.get(id);
    if (!inv) throw new Error('Cette invitation a expiré');
    const acc = await this.account();
    const me = keyPair();
    const key = shared(me.priv, id, id, me.pub);
    let sub, timer;
    try {
      const code = await new Promise((ok, ko) => {
        sub = Sig.subscribe(RELAY(), replyBox(me.pub).topic, (t) => { const m = Sig.unseal(key, 'code', t); if (m) ok(m.code); });
        timer = setTimeout(() => ko(new Error(`${inv.from} ne répond plus : son monde est sûrement fermé.`)), 25000);
        (async () => {
          await sub.ready;
          await prove(acc, serverId(id, me.pub));
          const b = replyBox(id);
          await Sig.publish(RELAY(), b.topic, Sig.seal(b.key, 'accept', { pub: me.pub, name: acc.name }));
        })().catch(ko);
      });
      return Sig.normalize(code);
    } finally { clearTimeout(timer); if (sub) sub.close(); }
  }

  // ───────────── Envoi ─────────────
  invited() { return this.sess ? [...this.sess.guests.values()].map(({ name, status }) => ({ name, status })) : []; }

  /** Invite un joueur sur le monde ouvert. `getCode` donne le code actuel du monde. */
  async invite(name, { mc, getCode }) {
    const acc = await this.account();
    const who = await lookup(String(name).trim());
    if (who.uuid === plain(acc.uuid)) throw new Error('Tu ne peux pas t’inviter toi-même');
    if (!this.sess) {
      const s = (this.sess = { ...keyPair(), guests: new Map() });
      const b = replyBox(s.pub);
      s.sub = Sig.subscribe(RELAY(), b.topic, (t) => { const m = Sig.unseal(b.key, 'accept', t); if (m) this.onAccept(s, m).catch(() => {}); });
    }
    const s = this.sess;
    s.getCode = getCode;
    await s.sub.ready;
    const prev = s.guests.get(who.uuid);
    if (prev) clearTimeout(prev.timer);
    const g = { name: who.name, status: 'envoi…', n: 0 };
    s.guests.set(who.uuid, g);
    this.onChange();
    const box = inbox(who.uuid);
    // Répété quelques minutes : l'ami peut ouvrir son launcher juste après.
    const knock = async () => {
      if (this.sess !== s || s.guests.get(who.uuid) !== g) return;
      const a = g.n ? await this.account() : acc;
      await prove(a, serverId(s.pub));
      await Sig.publish(RELAY(), box.topic, Sig.seal(box.key, 'knock', { from: a.name, pub: s.pub, mc }));
      if (g.status === 'rejoint') return;
      g.status = 'invité';
      if (++g.n < KNOCKS) g.timer = setTimeout(() => { if (g.status === 'invité') knock().catch(() => {}); }, KNOCK_EVERY);
      else g.timer = setTimeout(() => { if (g.status === 'invité') { g.status = 'pas de réponse'; this.onChange(); } }, KNOCK_EVERY);
      this.onChange();
    };
    try { await knock(); } catch (e) { s.guests.delete(who.uuid); this.onChange(); throw e; }
    return who.name;
  }
  async onAccept(s, m) {
    if (!validPub(m.pub) || !/^\w{2,16}$/.test(m.name)) return;
    if (![...s.guests.values()].some((g) => g.name.toLowerCase() === m.name.toLowerCase())) return;
    const who = await verify(m.name, serverId(s.pub, m.pub));
    const g = who && s.guests.get(who.uuid);
    if (!g || this.sess !== s) return; // seulement les joueurs invités, et vérifiés
    await Sig.publish(RELAY(), replyBox(m.pub).topic, Sig.seal(shared(s.priv, m.pub, s.pub, m.pub), 'code', { code: s.getCode() }));
    clearTimeout(g.timer);
    g.status = 'rejoint';
    this.onChange();
  }
  /** Fin de la partie : les invitations envoyées ne valent plus rien. */
  endSession() {
    const s = this.sess;
    this.sess = null;
    if (!s) return;
    s.sub.close();
    for (const g of s.guests.values()) clearTimeout(g.timer);
  }
}
module.exports = { Social };
