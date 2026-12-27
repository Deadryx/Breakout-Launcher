const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const call = async (name, ...a) => {
  const r = await nova.call(name, ...a);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};

const ICONS = {
  home: '<path d="M6 4h12a3 3 0 0 1 3 3v6a4 4 0 0 1-4 4h-1l-2-2h-4l-2 2H7a4 4 0 0 1-4-4V7a3 3 0 0 1 3-3zM8 8v4M6 10h4M16 9h.01M18 11h.01"/>',
  inst: '<rect x="3" y="3" width="8" height="8"/><rect x="13" y="3" width="8" height="8"/><rect x="3" y="13" width="8" height="8"/><rect x="13" y="13" width="8" height="8"/>',
  mods: '<path d="M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10"/>',
  hud: '<rect x="2" y="4" width="20" height="14"/><path d="M6 8h5M6 12h8M17 8h1M8 21h8"/>',
  set: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  swap: '<path d="M4 8h14l-4-4M20 16H6l4 4"/>',
  edit: '<path d="M4 21v-4L17 4l4 4L8 21zM14 7l4 4"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  rp: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-8 8"/>',
  sh: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  srv: '<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h.01M7 17h.01"/>',
  host: '<path d="M5 12.5a10 10 0 0 1 14 0M8 15.5a6 6 0 0 1 8 0M2 9.5a14.5 14.5 0 0 1 20 0"/><circle cx="12" cy="19" r="1.5"/>',
  shots: '<path d="M4 7h4l2-3h4l2 3h4v13H4z"/><circle cx="12" cy="13" r="4"/>',
  bedrock: '<path d="M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5"/>',
  play: '<path d="M7 4v16l13-8z" fill="currentColor"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  client: '<rect x="2.5" y="4" width="19" height="13" rx="1.5"/><path d="M9 21h6M12 17v4"/>',
};
const ico = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;

// Badge « côté client / serveur / les deux » d'un mod — uniquement des icônes (écran = client, serveur = serveur).
const ENVB = {
  both: { t: 'Fonctionne côté client et côté serveur', k: ['client', 'srv'] },
  client: { t: 'Mod côté client uniquement', k: ['client'] },
  server: { t: 'Mod côté serveur uniquement', k: ['srv'] },
};
const envBadge = (env) => {
  const e = ENVB[env];
  if (!e) return `<span class="env env-unknown" title="Environnement inconnu">${ico('client')}${ico('srv')}</span>`;
  return `<span class="env env-${env}" title="${e.t}">${e.k.map(ico).join('')}</span>`;
};
const NAV = [['home', 'Jouer'], ['inst', 'Instances'], ['bedrock', 'Bedrock'], ['srv', 'Serveurs'], ['host', 'Héberger'], ['hud', 'HUD'], ['shots', 'Captures'], ['set', 'Paramètres']];
const HUD_CODE = { all: 'HUD', armor: 'ARM', music: 'MUS', food: 'FD', f3: 'F3', doll: 'DL', effects: 'FX', inv: 'INV' };

let S = null, page = 'home', prog = null, logs = [], versionsCache = null;
let upd = null, updNotified = false;
let avatarSkin = { key: null, url: null }; // tête du skin MC pour l'avatar (barre latérale + réglages)
const modsView = {};
const busyHud = new Set();

// Avatar : tête du skin si disponible, sinon l'initiale du pseudo. withDot = pastille « en ligne ».
function avatarHTML(withDot) {
  const a = S && S.account;
  const dot = withDot ? '<i></i>' : '';
  if (a && avatarSkin.url) return `<div class="avatar head" style="background-image:url(${avatarSkin.url})">${dot}</div>`;
  return `<div class="avatar">${a ? esc(a.name[0].toUpperCase()) : '?'}${dot}</div>`;
}
// Récupère la tête du skin du compte courant (une fois par compte), puis redessine.
function ensureAvatarSkin() {
  const a = S && S.account;
  if (!a) { avatarSkin = { key: null, url: null }; return; }
  const key = (a.uuid || '') + a.name;
  if (avatarSkin.key === key) return;
  avatarSkin = { key, url: null };
  call('skin').then((sk) => { if (avatarSkin.key === key && sk && sk.url) { avatarSkin.url = sk.url; render(); } }).catch(() => {});
}

// Segment « mise à jour » affiché dans la barre du bas selon la phase de téléchargement.
function updateSeg() {
  if (!upd) return '';
  if (upd.phase === 'checking') return `<i>•</i><span>Recherche de mise à jour…</span>`;
  if (upd.phase === 'downloading') return `<i>•</i><span>Téléchargement MAJ ${Math.round((upd.pct || 0) * 100)}%</span>`;
  if (upd.phase === 'ready') return `<i>•</i><button class="chip" id="upd-install" title="Redémarrer pour installer">⬇ Mise à jour ${esc(upd.version || '')} prête — Redémarrer</button>`;
  return '';
}

// ───────────── Thèmes (apparence) ─────────────
// Chaque thème redéfinit les variables CSS de :root. Appliqué au chargement et à chaque changement.
const THEMES = {
  amethyst: { name: 'Améthyste', swatch: '#8b5cf6', light: false, vars: {
    '--bg': '#08060d', '--side': '#0b0812', '--panel': '#110d1c', '--panel2': '#19132b', '--line': '#221b38', '--line2': '#322849',
    '--text': '#ece8f6', '--mute': '#9a90b8', '--dim': '#62597c', '--acc': '#8b5cf6', '--go': '#7c3aed', '--go2': '#8f5cf5' } },
  ocean: { name: 'Océan', swatch: '#38bdf8', light: false, vars: {
    '--bg': '#060b12', '--side': '#081019', '--panel': '#0d1826', '--panel2': '#12202f', '--line': '#1b2d3f', '--line2': '#294055',
    '--text': '#e6f1fb', '--mute': '#8aa6bd', '--dim': '#5a7389', '--acc': '#38bdf8', '--go': '#0ea5e9', '--go2': '#38bdf8' } },
  forest: { name: 'Forêt', swatch: '#34d399', light: false, vars: {
    '--bg': '#070f0b', '--side': '#0a140e', '--panel': '#0f1d16', '--panel2': '#142a1f', '--line': '#1d3528', '--line2': '#2a4a37',
    '--text': '#e7f6ec', '--mute': '#8fb8a0', '--dim': '#5e8470', '--acc': '#34d399', '--go': '#10b981', '--go2': '#34d399' } },
  ember: { name: 'Embre', swatch: '#fb923c', light: false, vars: {
    '--bg': '#0e0906', '--side': '#140d08', '--panel': '#1d130c', '--panel2': '#2a1c11', '--line': '#3a281a', '--line2': '#4f3826',
    '--text': '#f8ece2', '--mute': '#c0a289', '--dim': '#8a6f58', '--acc': '#fb923c', '--go': '#f97316', '--go2': '#fb923c' } },
  slate: { name: 'Ardoise', swatch: '#818cf8', light: false, vars: {
    '--bg': '#0a0b0f', '--side': '#0d0f15', '--panel': '#13151d', '--panel2': '#1b1e29', '--line': '#262a38', '--line2': '#373c4f',
    '--text': '#e9eaf2', '--mute': '#9398ad', '--dim': '#5f6479', '--acc': '#818cf8', '--go': '#6366f1', '--go2': '#818cf8' } },
  light: { name: 'Clair', swatch: '#7c3aed', light: true, vars: {
    '--bg': '#f4f2f9', '--side': '#ebe8f3', '--panel': '#ffffff', '--panel2': '#f0edf7', '--line': '#ddd7ec', '--line2': '#cbc2e0',
    '--text': '#1c1830', '--mute': '#5f5880', '--dim': '#8a82a6', '--acc': '#7c3aed', '--go': '#7c3aed', '--go2': '#9460f0' } },
};
const DEFAULT_THEME = 'amethyst';
// Décale la luminosité d'une couleur hex de d (-1..1) pour fabriquer les nuances d'accent personnalisé.
function shade(hex, d) {
  const n = hex.replace('#', ''); const h = n.length === 3 ? n.split('').map((c) => c + c).join('') : n;
  let r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(d < 0 ? v * (1 + d) : v + (255 - v) * d)));
  return '#' + [f(r), f(g), f(b)].map((v) => v.toString(16).padStart(2, '0')).join('');
}
function applyTheme(key, accent) {
  const t = THEMES[key] || THEMES[DEFAULT_THEME];
  const root = document.documentElement;
  for (const [k, v] of Object.entries(t.vars)) root.style.setProperty(k, v);
  if (accent && /^#?[0-9a-fA-F]{6}$/.test(accent)) {
    const a = accent[0] === '#' ? accent : '#' + accent;
    root.style.setProperty('--acc', a);
    root.style.setProperty('--go', shade(a, -0.12));
    root.style.setProperty('--go2', shade(a, 0.12));
  }
  root.classList.toggle('light', !!t.light);
  try { localStorage.setItem('ui-theme', key); localStorage.setItem('ui-accent', accent || ''); } catch {}
  syncOverlay();
}
// Aligne les boutons natifs de la fenêtre (réduire / agrandir / fermer) sur les couleurs du thème courant.
function syncOverlay() {
  try {
    const cs = getComputedStyle(document.documentElement);
    const color = cs.getPropertyValue('--bg').trim();
    const symbolColor = cs.getPropertyValue('--text').trim();
    if (window.nova && /^#[0-9a-fA-F]{6}$/.test(color) && /^#[0-9a-fA-F]{6}$/.test(symbolColor)) nova.call('window:overlay', { color, symbolColor }).catch(() => {});
  } catch {}
}
// Applique tôt la dernière préférence connue pour éviter un flash au démarrage.
try { applyTheme(localStorage.getItem('ui-theme') || DEFAULT_THEME, localStorage.getItem('ui-accent') || ''); } catch {}

// ───────────── utilitaires ─────────────
function toast(msg, err) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, err ? 7000 : 3500);
}
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, true); } };
const sel = () => S.instances.find((i) => i.id === S.selected) || S.instances[0];
const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' M' : n >= 1e3 ? (n / 1e3).toFixed(0) + ' k' : n);
const isLegacy = (mc) => /^1\.([0-9]|1[0-2])(\.|$)/.test(mc);
const hudKey = (i) => (i.loader === 'fabric' || i.loader === 'quilt' ? 'fabric' : i.loader === 'forge' && isLegacy(i.mc) ? 'legacy' : null);
const tileFor = (m) => (m.icon ? `<img class="tile" src="${esc(m.icon)}" loading="lazy">` : `<div class="tile">${esc((m.title || '?')[0].toUpperCase())}</div>`);
const gb = (mb) => (mb / 1024).toFixed(1) + ' Go';
async function refresh() { S = await call('state'); applyTheme(S.settings.theme || DEFAULT_THEME, S.settings.accent || ''); ensureAvatarSkin(); render(); }

// ───────────── Skin 3D (un seul viewer réutilisé) ─────────────
let viewer = null, skinCanvas = null, skinFor = null;
function initViewer() {
  if (viewer || !window.skinview3d) return;
  skinCanvas = document.createElement('canvas');
  viewer = new skinview3d.SkinViewer({ canvas: skinCanvas, width: 300, height: 300 });
  // Suit la taille de la carte quand la fenêtre change
  new ResizeObserver(() => { const b = skinCanvas.parentElement; if (b && b.clientWidth && b.clientHeight) viewer.setSize(b.clientWidth, b.clientHeight); }).observe(skinCanvas);
  viewer.animation = new skinview3d.IdleAnimation();
  viewer.controls.enableZoom = false;
  viewer.controls.enablePan = false;
  viewer.zoom = 1.05;
  viewer.autoRotate = false;
  viewer.playerObject.rotation.y = 0.45;
}
async function loadSkin() {
  if (!S.account) return;
  const key = S.account.uuid + S.account.name;
  if (skinFor === key) return;
  skinFor = key;
  const sk = await call('skin').catch(() => null);
  if (sk && sk.url && viewer) viewer.loadSkin(sk.url, { model: sk.slim ? 'slim' : 'default' });
}
const anyRunning = () => S && S.instances.some((i) => i.running);
function syncPaused() {
  document.body.classList.toggle('paused', document.hidden || !document.hasFocus() || anyRunning());
  if (viewer) viewer.renderPaused = page !== 'home' || document.hidden || !document.hasFocus() || !!anyRunning();
}
['blur', 'focus', 'visibilitychange'].forEach((e) => window.addEventListener(e, syncPaused));

// ───────────── Navigation / rendu ─────────────
let lastPage = null;
function renderNav() {
  const nav = $('#nav');
  if (!nav.dataset.built) {
    nav.innerHTML = NAV.map(([k, l]) => `<button class="nav" data-p="${k}">${ico(k)}<span>${l}</span></button>`).join('');
    nav.dataset.built = 1;
  }
  nav.querySelectorAll('.nav').forEach((b) => b.classList.toggle('on', b.dataset.p === (page === 'content' ? 'inst' : page)));
}
function render() {
  renderNav();
  const a = S.account;
  $('#account').innerHTML = a
    ? `${avatarHTML(true)}<div><b>${esc(a.name)}</b><small>${a.type === 'microsoft' ? 'Microsoft connecté' : 'Mode hors-ligne'}</small></div>`
    : `<div class="avatar">?</div><div><b>Se connecter</b><small>Aucun compte</small></div>`;
  const m = $('#main');
  const changed = lastPage !== page;
  lastPage = page;
  m.classList.remove('enter');
  m.classList.toggle('home-page', page === 'home');
  ({ home: renderHome, inst: renderInstances, content: renderContent, srv: renderServers, host: renderHost, hud: renderHud, shots: renderShots, bedrock: renderBedrock, set: renderSettings })[page](m);
  if (changed) { void m.offsetWidth; m.classList.add('enter'); }
  const i0 = sel();
  $('#status').innerHTML = `<span>Prêt</span><i>•</i><span>Mémoire allouée : ${gb((i0 && i0.ram) || S.settings.ram)} / ${Math.round(S.sysRam / 1024)} Go</span><i>•</i><span>Java : fourni par Mojang</span><i>•</i><span>Version ${esc((upd && upd.current) || '0.2.0')}</span>${updateSeg()}`;
  const ub = $('#upd-install'); if (ub) ub.onclick = guard(() => call('update:install'));
  syncPaused();
}
document.addEventListener('click', (e) => {
  const n = e.target.closest('[data-p]');
  if (n) { page = n.dataset.p; render(); }
  if (e.target.closest('#account')) { page = 'set'; render(); }
  if (!e.target.closest('.playrow')) { const p = $('#pop'); if (p) p.hidden = true; }
});

// ───────────── Lancement ─────────────
const doPlay = guard(async (server) => {
  const i = sel();
  if (!S.account) { page = 'set'; render(); throw new Error('Choisissez d’abord un compte.'); }
  logs = []; prog = { task: 'play', label: 'Préparation…', pct: 0 }; render();
  try { for (const w of await call('play', i.id, server)) toast(w, true); } finally { prog = null; await refresh(); }
});

// ───────────── Bannière pixel (générée une fois) ─────────────
let artURL = null;
function makeArt() {
  if (artURL) return artURL;
  const W = 1200, H = 270, B = 6;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const top = [8, 5, 18], mid = [42, 22, 84], low = [104, 62, 176];
  for (let y = 0; y < H; y += B) { const t = y / H; const col = t < .6 ? mix(top, mid, t / .6) : mix(mid, low, (t - .6) / .4); g.fillStyle = `rgb(${col})`; g.fillRect(0, y, W, B); }
  g.fillStyle = '#e4d9ff'; g.fillRect(900, 36, B * 7, B * 7); g.fillStyle = '#bba8ee'; g.fillRect(900 + B * 5, 36 + B * 4, B * 2, B * 3);
  const layer = (base, amp, f1, f2, ph, colTop, colMid, colLow, trees) => {
    for (let x = 0; x < W; x += B) {
      const h = Math.round((base + amp * (Math.sin(x * f1 + ph) * .6 + Math.sin(x * f2 + ph * 2) * .4)) / B) * B;
      g.fillStyle = colTop; g.fillRect(x, h, B, B);
      g.fillStyle = colMid; g.fillRect(x, h + B, B, B * 3);
      for (let y = h + B * 4; y < H; y += B) { g.fillStyle = rnd() < .12 ? colLow[1] : colLow[0]; g.fillRect(x, y, B, B); }
      if (trees && rnd() < .035) {
        g.fillStyle = '#2a1d44'; g.fillRect(x, h - B * 4, B * 2, B * 4);
        g.fillStyle = '#5a34a8'; g.fillRect(x - B * 2, h - B * 7, B * 6, B * 3); g.fillRect(x - B, h - B * 9, B * 4, B * 2);
        g.fillStyle = '#7a4fd0'; g.fillRect(x - B * 2, h - B * 7, B * 2, B);
      }
    }
  };
  layer(150, 38, .006, .017, 1, '#3a2470', '#2e1b5c', ['#271650', '#2e1b5c'], false);
  layer(178, 34, .009, .022, 4, '#7447d4', '#2b1f45', ['#3a2f58', '#31274c'], true);
  layer(214, 20, .013, .03, 9, '#5a34a8', '#1e1533', ['#2a2145', '#231a3b'], true);
  artURL = c.toDataURL();
  return artURL;
}
const ago = (t) => { if (!t) return 'Jamais lancé'; const m = Math.floor((Date.now() - t) / 60000); if (m < 1) return 'Joué à l’instant'; if (m < 60) return `Joué il y a ${m} min`; const h = Math.floor(m / 60); if (h < 24) return `Joué il y a ${h} h`; return `Joué il y a ${Math.floor(h / 24)} j`; };
const LOADER = { fabric: ['fabric', 'FAB', 'Fabric'], forge: ['forge', 'FRG', 'Forge'], quilt: ['quilt', 'QLT', 'Quilt'], neoforge: ['neoforge', 'NEO', 'NeoForge'], vanilla: ['vanilla', 'VAN', 'Vanilla'] };

// ───────────── Accueil ─────────────
function renderHome(m) {
  initViewer();
  const i = sel();
  const running = i && i.running;
  const p = prog && prog.task === 'play' ? prog : null;
  const L = i ? LOADER[i.loader] || LOADER.vanilla : null;
  m.innerHTML = i ? `
    <div class="hero">
      ${(() => { const bg = i.imageUrl || (!S.settings.heroPlain && S.heroUrl); return `<div class="art ${bg ? 'photo' : 'plain'}" style="${bg ? `background-image:url(${bg})` : ''}"></div>`; })()}
      <i class="cloud cl1"></i><i class="cloud cl2"></i><i class="cloud cl3"></i>
      <div class="shade"></div>
      <div class="hero-l">
        <h1>${esc(i.name)}</h1>
        <div class="tagline">Minecraft ${esc(i.mc)} · ${L[2]}${played(i.playTime) ? ` · ${played(i.playTime)} de jeu` : ''}</div>
        <div class="playrow">
          ${running ? `<button class="play stop" id="stop"><b>ARRÊTER</b><small>Le jeu est en cours</small></button>`
          : `<button class="play" id="play" ${p ? 'disabled' : ''}><b>JOUER</b><small id="plabel">${p ? esc(p.label) : `${L[2]} ${esc(i.mc)} · ${i.mods.length} mods`}</small>${p ? `<div class="pbar"><i id="pbar" style="width:${p.pct * 100}%"></i></div>` : ''}</button>`}
          <button class="swap" id="swap" title="Changer d’instance">${ico('layers')}</button><button class="swap" id="edit" title="Modifier l’instance">${ico('edit')}</button><button class="swap" id="cont" title="Voir le contenu">${ico('mods')}</button>
          <div class="pop" id="pop" hidden>${S.instances.map((x) => `<button data-sw="${x.id}" class="${x.id === i.id ? 'on' : ''}"><span class="tile ${(LOADER[x.loader] || LOADER.vanilla)[0]}">${(LOADER[x.loader] || LOADER.vanilla)[1]}</span><span>${esc(x.name)}</span><small>${esc(x.mc)}</small></button>`).join('')}</div>
        </div>
        <div><span class="badge ${running || p ? 'busy' : ''}"><i></i>${running ? 'En jeu' : p ? 'Préparation' : 'Prêt'}</span></div>
      </div>
      <div class="skincard"><div class="cap">SKIN DU JOUEUR</div><div class="nm">${esc(S.account ? S.account.name : 'Aucun compte')}</div><div class="skinslot"></div>
        <div class="acts"><button class="btn ${viewer && viewer.autoRotate ? 'on' : ''}" id="rot">Rotation 3D</button><button class="btn" id="skin">Changer le skin</button></div></div>
    </div>
    <div class="secthead"><h2>Mes instances</h2><div class="row"><button class="btn" data-p="bedrock">Jouer à Bedrock</button><button class="btn" id="speed">⏱️ Speedrun 1.16.1</button><button class="btn pri" id="new">+ Créer une instance</button></div></div>
    <div class="igrid list">${S.instances.map((x) => {
      const X = LOADER[x.loader] || LOADER.vanilla;
      const packs = (x.packs || []).map((k) => (S.packs[k] || {}).name).filter(Boolean);
      return `<div class="icard ${x.id === i.id ? 'sel' : ''}" data-ic="${x.id}">${x.imageUrl ? `<div class="cover" style="background-image:url(${x.imageUrl})"></div>` : ''}<div class="top"><span class="tile ${X[0]}">${X[1]}</span><div><b>${esc(x.name)}</b><span class="n">${x.mods.length} mods installés</span></div></div><hr>
        <div class="l">${ico('gear')}${esc(packs.length ? packs.join(' · ') : x.loader === 'vanilla' ? 'Version officielle' : 'Aucun pack')}</div>
        <div class="l ${x.lastPlayed ? '' : 'ok'}">${ico(x.lastPlayed ? 'clock' : 'check')}${x.lastPlayed ? ago(x.lastPlayed) : 'Prêt'}${played(x.playTime) ? ` · ${played(x.playTime)} de jeu` : ''}</div>
        <span class="go" data-go="${x.id}" title="Jouer">${ico('play')}</span></div>`;
    }).join('') || '<div class="empty" style="grid-column:1/-1">Aucune instance.</div>'}</div>`
    : `<div class="empty"><h1>Bienvenue</h1><p class="sub" style="margin:8px 0 20px">Créez votre première instance pour commencer.</p><div class="row" style="justify-content:center"><button class="btn" id="speed">⏱️ Instance Speedrun 1.16.1</button><button class="btn pri" id="new">Créer une instance</button></div></div>`;
  const slot = $('.skinslot');
  if (slot && skinCanvas) { slot.append(skinCanvas); viewer.setSize(slot.clientWidth || 190, slot.clientHeight || 190); loadSkin(); }
  $('#new').onclick = openCreate;
  $('#speed') && ($('#speed').onclick = doSpeedrun);
  if (!i) return;
  $('#play') && ($('#play').onclick = () => doPlay());
  $('#stop') && ($('#stop').onclick = () => call('stop', i.id));
  $('#edit').onclick = () => openEdit(i.id);
  $('#cont').onclick = () => openContent(i.id);
  $('#swap').onclick = (e) => { e.stopPropagation(); const pp = $('#pop'); pp.hidden = !pp.hidden; };
  m.querySelectorAll('[data-sw]').forEach((b) => (b.onclick = guard(async () => { await call('select', b.dataset.sw); await refresh(); })));
  m.querySelectorAll('[data-ic]').forEach((c) => (c.onclick = guard(async (e) => {
    const id = c.dataset.ic;
    await call('select', id);
    if (e.target.closest('[data-go]')) { await refresh(); doPlay(); } else await openContent(id);
  })));
  $('#rot').onclick = () => { viewer.autoRotate = !viewer.autoRotate; $('#rot').classList.toggle('on', viewer.autoRotate); };
  $('#skin').onclick = () => call('open', 'https://www.minecraft.net/msaprofile/mygames/editskin');
}

async function toggleHud(h, i, on) {
  const k = hudKey(i);
  const slugs = k ? h[k] : [];
  if (!slugs.length) return toast('Non disponible pour cette version', true);
  busyHud.add(h.key); render();
  try {
    if (on) {
      for (const s of slugs) { const e = i.mods.find((x) => x.slug === s); if (e) await call('mods:remove', i.id, e.file); }
      toast(`${h.title} désactivé`);
    } else {
      const skipped = await call('instance:slugs', i.id, slugs);
      toast(skipped.length ? `Indisponible : ${skipped.join(', ')}` : `${h.title} installé`, !!skipped.length);
    }
  } catch (e) { toast(e.message, true); }
  busyHud.delete(h.key); await refresh();
}

// ───────────── Instances ─────────────
function renderInstances(m) {
  m.innerHTML = `
    <div class="head"><div><h1>Instances</h1><p class="sub">Chaque instance a ses versions, mods et réglages.</p></div><div class="row"><button class="btn" id="imp">Importer</button><button class="btn pri" id="new">+ Nouvelle instance</button></div></div>
    <div class="grid">
      ${S.instances.map((i) => `
        <div class="card inst ${i.id === S.selected ? 'sel' : ''}" data-id="${i.id}">${i.imageUrl ? `<div class="cover" style="background-image:url(${i.imageUrl})"></div>` : ''}
          <div><h2>${esc(i.name)}</h2><div class="row wrap" style="margin-top:8px"><span class="chip v">${esc(i.mc)}</span><span class="chip l">${esc(i.loader)}</span><span class="chip">${i.mods.length} mods</span></div></div>
          <div class="row" style="margin-top:auto">
            <button class="btn pri sm" data-a="play">Jouer</button><button class="btn sm" data-a="mods">Contenu</button><button class="btn sm" data-a="edit">Modifier</button>
          </div>
        </div>`).join('')}
      <button class="card new inst" id="new2"><div><b>+</b>Nouvelle instance</div></button>
    </div>`;
  $('#new').onclick = $('#new2').onclick = openCreate;
  $('#imp').onclick = openImport;
  m.querySelectorAll('.inst[data-id]').forEach((el) => {
    const id = el.dataset.id;
    el.onclick = guard(async (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      await call('select', id);
      if (a === 'play') { page = 'home'; await refresh(); doPlay(); return; }
      if (a === 'edit') { await refresh(); return openEdit(id); }
      await openContent(id);
    });
  });
}

// ───────────── Contenu d'une instance ─────────────
const TYPES = [['mods', 'mods', 'Mods', 'Mod'], ['rp', 'resourcepacks', 'Packs de ressources', 'Pack de ressources'], ['sh', 'shaderpacks', 'Shaders', 'Shader']];
// type : all | mods | rp | sh ; mode : inst (installés) | browse (parcourir)
const contentView = { type: 'all', q: '', mode: 'inst' };
async function openContent(id) {
  contentView.type = 'all'; contentView.q = ''; contentView.mode = 'inst';
  await call('select', id);
  page = 'content'; await refresh();
  // Fichiers ajoutés ou retirés à la main dans les dossiers
  const changed = await call('content:sync', id).catch(() => false);
  if (changed) { S = await call('state'); if (page === 'content' && sel().id === id) render(); }
  // Retrouve l'environnement (client/serveur) des mods installés avant cette fonctionnalité
  const envChanged = await call('mods:env', id).catch(() => false);
  if (envChanged) { S = await call('state'); if (page === 'content' && sel().id === id) render(); }
}
function renderContent(m) {
  const i = sel();
  if (!i) { page = 'inst'; return render(); }
  const v = contentView;
  const browsing = v.type !== 'all' && v.mode === 'browse';
  const all = TYPES.flatMap(([k, key, , one]) => (i[key] || []).map((x) => ({ k, one, x }))).sort((a, b) => a.x.title.localeCompare(b.x.title, 'fr'));
  const count = (k) => (k === 'all' ? all.length : all.filter((e) => e.k === k).length);
  m.innerHTML = `
    <div class="head"><div><h1>${esc(i.name)}</h1><p class="sub">Minecraft ${esc(i.mc)} · ${esc(i.loader)}</p></div>
      <div class="row"><button class="btn" id="ct-back">Retour</button><button class="swap" id="ct-edit" title="Modifier l’instance">${ico('edit')}</button><button class="btn pri" id="ct-play" ${i.running ? 'disabled' : ''}>${i.running ? 'En jeu' : 'Jouer'}</button></div></div>
    <div class="row wrap" style="margin-bottom:14px;gap:12px">
      <div class="tabs">${[['all', , 'Tout'], ...TYPES].map(([k, , l]) => `<button class="tab ${v.type === k ? 'on' : ''}" data-ct="${k}">${l} (${count(k)})</button>`).join('')}</div>
      ${v.type === 'all' ? '' : `<div class="tabs"><button class="tab ${v.mode === 'inst' ? 'on' : ''}" data-cm="inst">Installés (${count(v.type)})</button><button class="tab ${v.mode === 'browse' ? 'on' : ''}" data-cm="browse">Parcourir</button></div>`}
      <div class="row" style="margin-left:auto">${i.mods.length ? '<button class="btn sm" id="ct-up">Mises à jour</button>' : ''}<button class="btn sm" id="ct-bk">Sauvegardes</button></div>
    </div>
    <div id="ct-body"></div>`;
  $('#ct-back').onclick = () => { page = 'inst'; render(); };
  $('#ct-edit').onclick = () => openEdit(i.id);
  if ($('#ct-up')) $('#ct-up').onclick = () => openUpdates(i.id);
  $('#ct-bk').onclick = () => openBackups(i.id);
  $('#ct-play').onclick = () => { page = 'home'; doPlay(); };
  m.querySelectorAll('[data-ct]').forEach((b) => (b.onclick = () => { v.type = b.dataset.ct; v.mode = 'inst'; render(); }));
  m.querySelectorAll('[data-cm]').forEach((b) => (b.onclick = () => { v.mode = b.dataset.cm; render(); }));
  if (browsing) renderBrowse($('#ct-body'), i, v.type);
  else renderInstalled($('#ct-body'), i, v, all);
}
function renderInstalled(body, i, v, all) {
  body.innerHTML = `
    <div class="row wrap" style="margin-bottom:14px;gap:12px">
      <input class="input" id="ct-q" style="flex:1;min-width:160px" placeholder="Filtrer par nom…" value="${esc(v.q)}">
      ${v.type === 'all' ? '' : `<button class="btn pri" id="ct-add">+ Ajouter</button>`}
    </div>
    <div id="ct-list" class="list"></div>`;
  const list = $('#ct-list');
  const draw = () => {
    const q = v.q.trim().toLowerCase();
    const shown = all.filter((e) => (v.type === 'all' || e.k === v.type) && (!q || (e.x.title + ' ' + e.x.file).toLowerCase().includes(q)));
    list.innerHTML = shown.map(({ k, one, x }, n) => `<div class="mod ${x.enabled === false ? 'off' : ''}">${tileFor(x)}
      <div><b>${esc(x.title)}</b>${k === 'mods' ? envBadge(x.env) : ''} <span class="chip ${k === 'mods' ? '' : k === 'rp' ? 'v' : 'l'}">${one}</span><div class="meta">${esc(x.file)}</div></div>
      <div class="row">${k === 'mods' ? `<div class="sw ${x.enabled ? 'on' : ''}" data-tog="${n}" title="Activer ou désactiver"></div>` : ''}<button class="btn sm danger" data-rm="${n}">Retirer</button></div></div>`).join('')
      || `<div class="empty">${q ? 'Rien ne correspond à ce nom.' : v.type === 'all' ? 'Rien d’installé ici pour le moment.' : 'Rien d’installé. Clique sur « Parcourir » pour en ajouter.'}</div>`;
    list.querySelectorAll('[data-tog]').forEach((b) => (b.onclick = guard(async () => { await call('mods:toggle', i.id, shown[b.dataset.tog].x.file); await keepScroll(refresh); })));
    list.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = guard(async () => { const e = shown[b.dataset.rm]; await call(KIND[e.k].rm, i.id, e.x.file); toast(`${e.x.title} retiré`); await keepScroll(refresh); })));
  };
  draw();
  $('#ct-q').oninput = (e) => { v.q = e.target.value; draw(); };
  if ($('#ct-add')) $('#ct-add').onclick = () => { v.mode = 'browse'; render(); };
}
async function keepScroll(fn) { const y = $('#main').scrollTop; await fn(); $('#main').scrollTop = y; }

// ───────────── Importer un modpack (.mrpack / .brkt) ─────────────
async function importPack() {
  const root = $('#modal-root');
  try {
    const r = await call('pack:import');
    if (!r) return;
    root.innerHTML = ''; prog = null;
    toast(`${r.name} importé (${r.mods} mods)`);
    page = 'home'; await refresh();
  } catch (e) { root.innerHTML = ''; prog = null; toast(e.message, true); }
}
nova.on('pack:start', () => {
  $('#modal-root').innerHTML = `<div class="ov"><div class="modal">
    <h1>Importation du modpack</h1><p class="sub">Cela peut prendre quelques minutes. Garde le launcher ouvert.</p>
    <div class="row" style="justify-content:space-between;color:var(--mute);font-size:13px;margin:18px 0 6px"><span id="c-label">Lecture du modpack</span><span id="c-pct"></span></div><div class="progress"><i id="c-bar"></i></div>
    <div class="hint">Un modpack contient des programmes : n’importe que ceux de personnes ou de sites de confiance.</div></div></div>`;
});

// ───────────── Modifier une instance ─────────────
async function openEdit(id) {
  const inst = S.instances.find((x) => x.id === id);
  if (!inst) return;
  const javas = await call('java:list').catch(() => []);
  const f = { name: inst.name, ram: inst.ram || 0, jvmArgs: inst.jvmArgs || '', fullscreen: !!inst.fullscreen, java: inst.java || { type: 'auto', value: '' } };
  const root = $('#modal-root');
  const key = (j) => `${j.type}|${j.value || ''}`;
  const draw = () => {
    const cur = S.instances.find((x) => x.id === id);
    const need = cur.needJava;
    const chosen = javas.find((j) => key(j) === key(f.java));
    const bad = chosen && chosen.major && need && chosen.major < need;
    root.innerHTML = `<div class="ov"><div class="modal">
      <div class="head" style="margin-bottom:6px"><div><h1>Modifier l’instance</h1><p class="sub">Minecraft ${esc(cur.mc)} · ${esc(cur.loader)}</p></div></div>
      <label class="f">Nom</label><input class="input" id="e-name" value="${esc(f.name)}" maxlength="40">
      <label class="f">Image ou GIF de la bannière</label>
      <div class="imgbox" style="${cur.imageUrl ? `background-image:url(${cur.imageUrl})` : ''}">${cur.imageUrl ? '' : '<span>Aucune image — la bannière par défaut est utilisée</span>'}</div>
      <div class="row" style="margin-top:8px"><button class="btn sm" id="e-img">Choisir un fichier…</button><button class="btn sm danger" id="e-imgrm" ${cur.imageUrl ? '' : 'disabled'}>Retirer</button><span class="sub" style="margin:0">PNG, JPG, GIF ou WebP</span></div>
      <label class="f">Version de Java</label>
      <select class="input" id="e-java">${javas.map((j) => `<option value="${esc(key(j))}" ${key(j) === key(f.java) ? 'selected' : ''}>${esc(j.label)}${j.type === 'mojang' ? (j.installed ? ' · installé' : ' · à télécharger') : ''}</option>`).join('')}</select>
      <div class="hint ${bad ? 'warn' : ''}">${bad ? `Attention : Minecraft ${esc(cur.mc)} demande Java ${need} minimum, cette version risque de ne pas démarrer.` : need ? `Cette version de Minecraft utilise Java ${need} (choisi automatiquement en mode Automatique).` : ''}</div>
      <label class="f">Mémoire (RAM)</label>
      <label class="row" style="color:var(--mute);margin-bottom:8px"><input type="checkbox" id="e-gram" ${f.ram ? '' : 'checked'}> Utiliser la valeur globale (${gbm(S.settings.ram)})</label>
      <div class="row" style="${f.ram ? '' : 'opacity:.4;pointer-events:none'}"><input type="range" id="e-ram" min="1024" max="${Math.max(4096, Math.min(32768, S.sysRam))}" step="512" value="${f.ram || S.settings.ram}"><b id="e-ramv" style="min-width:64px;text-align:right">${gbm(f.ram || S.settings.ram)}</b></div>
      <div class="hint">Conseillé pour cette instance : ${gbm(cur.ramAdvice)} ${(f.ram || S.settings.ram) === cur.ramAdvice ? '✓' : '<button class="btn sm" id="e-adv" style="margin-left:6px">Appliquer</button>'}</div>
      <label class="f">Arguments JVM supplémentaires</label><input class="input" id="e-jvm" value="${esc(f.jvmArgs)}" placeholder="-Dexemple=1">
      <label class="row" style="margin-top:14px;color:var(--mute)"><input type="checkbox" id="e-fs" ${f.fullscreen ? 'checked' : ''}> Lancer en plein écran</label>
      <div class="row wrap" style="justify-content:space-between;margin-top:22px">
        <div class="row wrap"><button class="btn sm" id="e-folder">Ouvrir le dossier</button><button class="btn sm" id="e-asdef" title="Réutiliser ces réglages pour les futures instances">Définir par défaut</button><button class="btn sm" id="e-dup">Dupliquer</button><button class="btn sm" id="e-exp">Exporter (.brkt)</button><button class="btn sm danger" id="e-del">Supprimer</button></div>
        <div class="row"><button class="btn" id="e-cancel">Annuler</button><button class="btn pri" id="e-ok">Enregistrer</button></div>
      </div></div></div>`;
    $('#e-name').oninput = (e) => (f.name = e.target.value);
    $('#e-jvm').oninput = (e) => (f.jvmArgs = e.target.value);
    $('#e-fs').onchange = (e) => (f.fullscreen = e.target.checked);
    $('#e-java').onchange = (e) => { const j = javas.find((x) => key(x) === e.target.value); f.java = { type: j.type, value: j.value }; draw(); };
    $('#e-gram').onchange = (e) => { f.ram = e.target.checked ? 0 : S.settings.ram; draw(); };
    $('#e-ram').oninput = (e) => { f.ram = +e.target.value; $('#e-ramv').textContent = gbm(f.ram); };
    $('#e-ram').onchange = draw;
    if ($('#e-adv')) $('#e-adv').onclick = () => { f.ram = cur.ramAdvice; draw(); };
    $('#e-dup').onclick = () => openDuplicate(id);
    $('#e-img').onclick = guard(async () => { f.name = $('#e-name').value; if (await call('instance:image', id)) { S = await call('state'); draw(); } });
    $('#e-imgrm').onclick = guard(async () => { await call('instance:image:clear', id); S = await call('state'); draw(); });
    $('#e-folder').onclick = () => call('instance:folder', id);
    $('#e-asdef').onclick = guard(async () => {
      await call('settings:set', { instanceDefaults: { ram: f.ram || 0, jvmArgs: f.jvmArgs.trim(), fullscreen: f.fullscreen, java: f.java } });
      S = await call('state');
      toast('Enregistré : ces réglages seront appliqués aux nouvelles instances.');
    });
    $('#e-exp').onclick = guard(async () => {
      const b = $('#e-exp'); b.disabled = true; b.textContent = 'Exportation…';
      try { const r = await call('pack:export', id); if (r) toast('Modpack exporté ! Envoie le fichier .brkt à tes amis.'); }
      finally { prog = null; b.disabled = false; b.textContent = 'Exporter (.brkt)'; }
    });
    $('#e-del').onclick = guard(async () => { if (confirm('Supprimer définitivement cette instance, ses mods, ses mondes et leurs sauvegardes ?')) { await call('instance:delete', id); root.innerHTML = ''; toast('Instance supprimée'); await refresh(); } });
    $('#e-cancel').onclick = async () => { root.innerHTML = ''; await refresh(); };
    $('#e-ok').onclick = guard(async () => {
      await call('instance:update', id, { name: f.name.trim() || cur.name, ram: f.ram || null, jvmArgs: f.jvmArgs.trim(), fullscreen: f.fullscreen, java: f.java });
      root.innerHTML = ''; toast('Instance mise à jour'); await refresh();
    });
  };
  draw();
}
const gbm = (mb) => (mb / 1024).toFixed(1) + ' Go';

// ───────────── Création d'instance ─────────────
/** Loaders proposés selon la version : Fabric et Quilt dès 1.14, NeoForge dès 1.20.1. */
function loaderOk(l, mc) {
  const m = /^1\.(\d+)(?:\.(\d+))?/.exec(mc);
  if (l === 'fabric' || l === 'quilt') return !isLegacy(mc);
  return l !== 'neoforge' || !m || +m[1] > 20 || (+m[1] === 20 && +(m[2] || 0) >= 1);
}
async function openCreate(_e, mcWanted) {
  if (!versionsCache) versionsCache = await call('versions').catch((e) => { toast(e.message, true); return []; });
  const f = { name: '', mc: mcWanted && versionsCache.some((v) => v.id === mcWanted) ? mcWanted : versionsCache.some((v) => v.id === '1.21.11') ? '1.21.11' : versionsCache.find((v) => v.type === 'release')?.id, loader: 'fabric', packs: new Set(['perf', 'hud']), snaps: !!mcWanted && versionsCache.some((v) => v.id === mcWanted && v.type !== 'release') };
  if (isLegacy(f.mc)) f.loader = 'forge';
  const root = $('#modal-root');
  const draw = () => {
    const list = versionsCache.filter((v) => f.snaps || v.type === 'release');
    const legacy = isLegacy(f.mc);
    if (!loaderOk(f.loader, f.mc)) f.loader = legacy ? 'forge' : 'fabric';
    root.innerHTML = `<div class="ov"><div class="modal">
      <h1>Nouvelle instance</h1><p class="sub">Choisissez une version, un loader et les packs de mods.</p>
      <label class="f">Nom</label><input class="input" id="c-name" placeholder="Minecraft ${esc(f.mc)}" value="${esc(f.name)}">
      <label class="f">Version de Minecraft</label>
      <div class="pins"><button class="btn sm ${f.mc === '1.21.11' ? 'pri' : ''}" data-mc="1.21.11">1.21.11</button><button class="btn sm ${f.mc === '1.8.9' ? 'pri' : ''}" data-mc="1.8.9">1.8.9</button></div>
      <select class="input" id="c-mc" style="margin-top:8px">${list.map((v) => `<option ${v.id === f.mc ? 'selected' : ''}>${v.id}</option>`).join('')}</select>
      <label style="display:flex;gap:8px;margin-top:8px;color:var(--mute);font-size:13px"><input type="checkbox" id="c-snap" ${f.snaps ? 'checked' : ''}> Afficher les snapshots</label>
      <label class="f">Loader</label>
      <div class="seg">${Object.entries(LOADER_NAME).map(([l, n]) => `<button data-l="${l}" class="${f.loader === l ? 'on' : ''}" ${loaderOk(l, f.mc) ? '' : 'disabled'}>${n}</button>`).join('')}</div>
      <label class="f">Packs de mods ${f.loader === 'vanilla' ? '(indisponible en vanilla)' : ''}</label>
      <div class="packs">${Object.entries(S.packs).map(([k, p]) => `<button class="pack ${f.packs.has(k) && f.loader !== 'vanilla' ? 'on' : ''} ${f.loader === 'vanilla' ? 'dis' : ''}" data-pk="${k}"><span class="tile">${esc(p.name.slice(0, 3).toUpperCase())}</span><span><b>${p.name}</b><small>${esc(p.desc)}</small></span></button>`).join('')}</div>
      <div id="c-prog" style="margin-top:18px;display:none"><div class="row" style="justify-content:space-between;color:var(--mute);font-size:13px;margin-bottom:6px"><span id="c-label"></span><span id="c-pct"></span></div><div class="progress"><i id="c-bar"></i></div></div>
      <div class="row" style="justify-content:flex-end;margin-top:22px"><button class="btn" id="c-cancel">Annuler</button><button class="btn pri" id="c-ok">Créer l'instance</button></div>
    </div></div>`;
    $('#c-name').oninput = (e) => (f.name = e.target.value);
    $('#c-mc').onchange = (e) => { f.mc = e.target.value; f.loader = isLegacy(f.mc) ? 'forge' : 'fabric'; draw(); };
    $('#c-snap').onchange = (e) => { f.snaps = e.target.checked; draw(); };
    root.querySelectorAll('[data-mc]').forEach((b) => (b.onclick = () => { f.mc = b.dataset.mc; f.loader = isLegacy(f.mc) ? 'forge' : 'fabric'; draw(); }));
    root.querySelectorAll('[data-l]').forEach((b) => (b.onclick = () => { f.loader = b.dataset.l; draw(); }));
    root.querySelectorAll('[data-pk]').forEach((b) => (b.onclick = () => { f.packs.has(b.dataset.pk) ? f.packs.delete(b.dataset.pk) : f.packs.add(b.dataset.pk); draw(); }));
    $('#c-cancel').onclick = () => (root.innerHTML = '');
    $('#c-ok').onclick = async () => {
      $('#c-ok').disabled = $('#c-cancel').disabled = true;
      $('#c-prog').style.display = 'block';
      prog = { task: 'create', label: 'Démarrage…', pct: 0 };
      try {
        const r = await call('instance:create', { name: f.name.trim() || `Minecraft ${f.mc}`, mc: f.mc, loader: f.loader, packs: f.loader === 'vanilla' ? [] : [...f.packs] });
        await call('select', r.id);
        root.innerHTML = ''; prog = null;
        toast(r.skipped.length ? `Instance créée. Mods indisponibles pour cette version : ${r.skipped.join(', ')}` : 'Instance créée !');
        page = 'home'; await refresh();
      } catch (e) { prog = null; toast(e.message, true); draw(); }
    };
  };
  draw();
}

// ───────────── Modèle Speedrun (1.16.1) ─────────────
const doSpeedrun = guard(async () => {
  const root = $('#modal-root');
  root.innerHTML = `<div class="ov"><div class="modal">
    <h1>Instance Speedrun 1.16.1</h1><p class="sub">SpeedRunIGT (chrono à l'écran), Atum (reset instantané F6), LazyDFU (lancement rapide). Téléchargement de Minecraft 1.16.1, Fabric et des mods…</p>
    <div class="row" style="justify-content:space-between;color:var(--mute);font-size:13px;margin:18px 0 6px"><span id="c-label">Démarrage…</span><span id="c-pct"></span></div><div class="progress"><i id="c-bar"></i></div>
    <div class="hint">Les forks d'optimisation 1.16.1 (Sodium/Lithium MCSR) ne sont pas sur Modrinth : ajoute-les à la main si besoin.</div></div></div>`;
  prog = { task: 'create', label: 'Démarrage…', pct: 0 };
  try {
    const r = await call('instance:speedrun');
    await call('select', r.id);
    root.innerHTML = ''; prog = null;
    toast(r.skipped.length ? `Instance Speedrun créée. Mods indisponibles : ${r.skipped.join(', ')}` : 'Instance Speedrun créée !');
    page = 'home'; await refresh();
  } catch (e) { root.innerHTML = ''; prog = null; toast(e.message, true); }
});

// ───────────── Mods / Packs de ressources ─────────────
const KIND = {
  mods: { title: 'Mods', sub: 'Installez des mods depuis Modrinth ou CurseForge.', many: 'mods', inst: 'mods:install', rm: 'mods:remove', ph: 'Rechercher un mod…' },
  rp: { title: 'Packs de ressources', sub: 'Textures et sons depuis Modrinth. À activer ensuite dans Options › Packs de ressources en jeu.', many: 'packs', inst: 'rp:install', rm: 'rp:remove', ph: 'Rechercher un pack…' },
  sh: { title: 'Shaders', sub: 'Shaders depuis Modrinth. À activer ensuite en jeu : touche O avec Iris ou Oculus.', many: 'shaders', inst: 'sh:install', rm: 'sh:remove', ph: 'Rechercher un shader…' },
};
const PER_PAGE = 20;
/** Numéros affichés : première, dernière et voisines de la page en cours (0 = trou). */
function pageNumbers(cur, last) {
  const keep = [...new Set([1, cur - 1, cur, cur + 1, last])].filter((n) => n >= 1 && n <= last).sort((a, b) => a - b);
  return keep.flatMap((n, k) => (k && n - keep[k - 1] > 1 ? [0, n] : [n]));
}
const hasShaderMod = (i) => i.mods.some((x) => x.enabled !== false && /^(iris|oculus)$/.test(x.slug)) || i.mods.some((x) => x.enabled !== false && /^(iris|oculus|optifine|optifabric)[-_+ ]/i.test(x.file));
/** Section « Parcourir » repliée dans la vue d'une instance. Modrinth ou CurseForge. */
function renderBrowse(body, i, kind) {
  const K = KIND[kind];
  const v = (modsView[kind] = modsView[kind] || { source: 'modrinth', q: '', results: null, loading: false, installing: new Set(), page: 1, total: 0, seq: 0 });
  if (v.inst !== i.id) { v.inst = i.id; v.results = null; v.error = null; v.page = 1; }
  const key = TYPES.find((t) => t[0] === kind)[1];
  let installed = i[key] || [];
  const vanilla = kind === 'mods' && i.loader === 'vanilla';
  body.innerHTML = `
    <div class="row wrap" style="margin-bottom:14px;gap:12px">
      <div class="tabs"><button class="tab ${v.source === 'modrinth' ? 'on' : ''}" data-s="modrinth">Modrinth</button><button class="tab ${v.source === 'curseforge' ? 'on' : ''}" data-s="curseforge">CurseForge${S.cfReady ? '' : ' · bientôt'}</button></div>
      <input class="input" id="m-q" style="flex:1;min-width:200px" placeholder="${K.ph}" value="${esc(v.q)}">
    </div>
    ${vanilla ? '<div class="banner">Cette instance est en <b>vanilla</b> : crée une instance Fabric ou Forge pour utiliser des mods.</div>' : ''}
    ${kind === 'sh' && !hasShaderMod(i) ? `<div class="banner row" style="justify-content:space-between"><span>${i.loader === 'vanilla' ? 'Les shaders ne marchent pas en <b>vanilla</b> : utilise une instance Fabric ou Forge.' : i.loader === 'forge' && isLegacy(i.mc) ? 'Sur cette version, les shaders ont besoin d’<b>OptiFine</b>, à ajouter dans le dossier mods.' : `Cette instance a besoin d’<b>${i.loader === 'forge' || (i.loader === 'neoforge' && i.mc === '1.20.1') ? 'Oculus' : 'Iris'}</b> pour afficher les shaders.`}</span>${i.loader === 'vanilla' || (i.loader === 'forge' && isLegacy(i.mc)) ? '' : '<button class="btn pri sm" id="m-iris">Installer</button>'}</div>` : ''}
    <div id="m-list" class="list"></div><div id="m-pages" class="pages"></div>`;
  if ($('#m-iris')) $('#m-iris').onclick = guard(async () => {
    const b = $('#m-iris'); b.disabled = true; b.textContent = 'Installation…';
    try { const sk = await call('instance:packs', i.id, ['shaders']); toast(sk.length ? `Indisponible pour cette version : ${sk.join(', ')}` : 'Shaders prêts à être utilisés !', !!sk.length); } finally { prog = null; await refresh(); }
  });
  body.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => { v.source = b.dataset.s; v.results = null; v.error = null; v.page = 1; render(); }));
  const list = $('#m-list');
  const q = $('#m-q');
  let timer;
  q.oninput = () => { v.q = q.value; clearTimeout(timer); timer = setTimeout(() => { v.page = 1; search(); }, 350); };
  const drawPages = () => {
    const el = $('#m-pages');
    if (!el) return;
    const last = Math.max(1, Math.ceil(v.total / PER_PAGE));
    if (!v.results || v.loading || v.error || last < 2) { el.innerHTML = ''; return; }
    el.innerHTML = `<button class="btn sm" data-pg="${v.page - 1}" ${v.page <= 1 ? 'disabled' : ''}>Précédent</button>${pageNumbers(v.page, last).map((n) => (n ? `<button class="btn sm ${n === v.page ? 'pri' : ''}" data-pg="${n}">${n}</button>` : '<span>…</span>')).join('')}<button class="btn sm" data-pg="${v.page + 1}" ${v.page >= last ? 'disabled' : ''}>Suivant</button>`;
    el.querySelectorAll('[data-pg]').forEach((b) => (b.onclick = () => { if (+b.dataset.pg === v.page) return; v.page = +b.dataset.pg; $('#main').scrollTop = 0; search(); }));
  };
  const soon = () => v.source === 'curseforge' && !S.cfReady;
  const draw = () => {
    if (!list.isConnected) return; // une autre vue a été ouverte entre-temps
    drawPages();
    if (soon()) { const el = $('#m-pages'); if (el) el.innerHTML = ''; list.innerHTML = '<div class="empty">CurseForge arrive <b>bientôt</b> — en attente de la clé API officielle.<br>Utilise Modrinth en attendant.</div>'; return; }
    if (v.loading) { list.innerHTML = Array.from({ length: 7 }, () => '<div class="mod sk"><div class="tile"></div><div><b></b><p></p></div><span></span></div>').join(''); return; }
    if (v.error) { list.innerHTML = `<div class="empty">${esc(v.error)}${v.source === 'curseforge' ? '<br><br><button class="btn" id="m-toset">Ouvrir les paramètres</button>' : ''}</div>`; const s = $('#m-toset'); if (s) s.onclick = () => { page = 'set'; render(); }; return; }
    if (!v.results) return;
    list.innerHTML = v.results.length ? v.results.map((r, n) => {
      const done = installed.some((x) => (x.source ? x.source === r.source : true) && (x.id === r.id || x.slug === r.slug));
      const busy = v.installing.has(r.id);
      return `<div class="mod">${tileFor(r)}
        <div><b>${esc(r.title)}</b> <span class="meta">par ${esc(r.author || '?')} · ${fmt(r.downloads)} téléch.</span><p>${esc(r.desc)}</p></div>
        <button class="btn sm ${done ? '' : 'pri'}" data-in="${n}" ${done || busy ? 'disabled' : ''}>${done ? 'Installé' : busy ? '…' : 'Installer'}</button></div>`;
    }).join('') : `<div class="empty">Aucun résultat pour cette version${kind === 'mods' ? ' / ce loader' : ''}.</div>`;
    list.querySelectorAll('[data-in]').forEach((b) => (b.onclick = async () => {
      const r = v.results[b.dataset.in];
      v.installing.add(r.id); draw();
      try { const n = await call(K.inst, i.id, r); toast(`${r.title} installé${kind === 'mods' && n > 1 ? ` (+${n - 1} dépendance${n > 2 ? 's' : ''})` : ''}`); S = await call('state'); }
      catch (e) { toast(e.message, true); }
      v.installing.delete(r.id);
      installed = (S.instances.find((x) => x.id === i.id) || {})[key] || [];
      if (list.isConnected) {
        const im = $('#main [data-cm="inst"]'); if (im) im.textContent = `Installés (${installed.length})`;
        const tf = $(`#main [data-ct="${kind}"]`); if (tf) tf.textContent = `${K.title} (${installed.length})`;
      }
      draw();
    }));
  };
  async function search() {
    if (soon()) { v.results = null; v.loading = false; draw(); return; }
    const seq = ++v.seq; // seule la dernière recherche compte
    v.loading = true; v.error = null; draw();
    let r = null, err = null;
    try { r = await call('mods:search', { source: v.source, q: v.q, id: i.id, offset: (v.page - 1) * PER_PAGE, kind }); } catch (e) { err = e.message; }
    if (seq !== v.seq) return;
    v.results = r && r.items; v.total = r ? r.total : 0; v.error = err;
    v.loading = false; if (list.isConnected) draw(); else if (page === 'content') render();
  }
  if (v.results === null && !v.error) search(); else draw();
}

// ───────────── Serveurs ─────────────
// Quelques serveurs publics connus, pour « Découvrir ».
const DISCOVER = [
  ['Hypixel', 'mc.hypixel.net', 'Le plus grand serveur mini-jeux (1.8 → dernière).'],
  ['CubeCraft', 'play.cubecraft.net', 'Mini-jeux, SkyWars, BedWars.'],
  ['Wynncraft', 'play.wynncraft.com', 'MMORPG massif : quêtes, classes, donjons.'],
  ['ManaCube', 'play.manacube.net', 'Parkour, survie, îles (Skyblock).'],
  ['Minehut', 'minehut.com', 'Lobby public : des milliers de serveurs gratuits.'],
  ['2b2t', '2b2t.org', 'Anarchie : aucune règle, file d’attente.'],
];
function renderServers(m) {
  const i = sel();
  const servers = S.settings.servers || [];
  const srvRow = (name, h, meta, extra) => `<div class="card srvrow"><div class="tile">${esc(name[0].toUpperCase())}</div><div><b>${esc(name)}</b>${meta ? `<div class="meta">${esc(meta)}</div>` : ''}</div><button class="btn sm pri" data-j="${esc(h)}" ${i ? '' : 'disabled'}>Rejoindre</button>${extra}</div>`;
  const join = H ? (inviteList() + joinCard()) : '';
  m.innerHTML = `
    <div class="head"><div><h1>Serveurs</h1><p class="sub">Rejoins un serveur public, ou la partie d’un ami qui héberge.</p></div>
      ${i ? `<select class="input" id="s-inst" style="width:260px">${S.instances.map((x) => `<option value="${x.id}" ${x.id === i.id ? 'selected' : ''}>${esc(x.name)} (${esc(x.mc)})</option>`).join('')}</select>` : ''}</div>
    ${join}
    <div class="sect">Mes serveurs</div>
    <div class="row" style="margin-bottom:16px"><input class="input" id="s-addr" placeholder="Adresse (ex : play.exemple.net)" style="max-width:360px"><button class="btn pri" id="s-add">Ajouter</button></div>
    <div class="list">${servers.map((h) => srvRow(h, h, '', `<button class="btn sm danger" data-d="${esc(h)}">Retirer</button>`)).join('') || '<div class="empty">Aucun serveur enregistré.</div>'}</div>
    <div class="sect">Découvrir des serveurs</div>
    <div class="list">${DISCOVER.map(([n, h, d]) => srvRow(n, h, `${h} · ${d}`, `<button class="btn sm" data-add="${esc(h)}" ${servers.includes(h) ? 'disabled' : ''}>${servers.includes(h) ? 'Ajouté' : 'Ajouter'}</button>`)).join('')}</div>`;
  if (!H) call('host:state').then((h) => { H = h; if (page === 'srv') render(); }).catch(() => {});
  $('#s-inst') && ($('#s-inst').onchange = async (e) => { await call('select', e.target.value); await refresh(); });
  $('#s-add').onclick = guard(async () => {
    const h = $('#s-addr').value.trim();
    if (!/^[\w.-]+(:\d+)?$/.test(h)) throw new Error('Adresse invalide');
    await call('server:add', h); await refresh();
  });
  m.querySelectorAll('[data-j]').forEach((b) => (b.onclick = () => doPlay(b.dataset.j)));
  m.querySelectorAll('[data-d]').forEach((b) => (b.onclick = guard(async () => { await call('server:remove', b.dataset.d); await refresh(); })));
  m.querySelectorAll('[data-add]').forEach((b) => (b.onclick = guard(async () => { await call('server:add', b.dataset.add); await refresh(); })));
  bindJoin(m);
}
// Rejoindre un ami (carte déplacée depuis « Héberger ») — s'appuie sur les fonctions de host.js.
function bindJoin(m) {
  const on = (id, fn) => { const e = document.getElementById(id); if (e) e.onclick = guard(fn); };
  const code = $('#j-code');
  if (code) { code.oninput = () => (hv.code = code.value); code.onkeydown = (e) => { if (e.key === 'Enter') $('#j-go').click(); }; }
  on('j-go', () => call('join:connect', hv.code));
  on('j-leave', () => call('join:leave'));
  on('j-new', () => openCreate(null, H.join.mc));
  on('j-play', () => playOn($('#j-inst').value, H.join.port));
  m.querySelectorAll('[data-acc]').forEach((b) => (b.onclick = () => acceptInvite(b.dataset.acc)));
  m.querySelectorAll('[data-dis]').forEach((b) => (b.onclick = guard(() => call('invite:dismiss', b.dataset.dis))));
}

// ───────────── HUD ─────────────
function renderHud(m) {
  const i = sel();
  if (!i) { m.innerHTML = '<div class="empty">Créez d’abord une instance.</div>'; return; }
  const k = hudKey(i);
  m.innerHTML = `
    <div class="head"><div><h1>HUD</h1><p class="sub">Activez les éléments d’interface affichés à l’écran en jeu.</p></div>
      <select class="input" id="h-inst" style="width:260px">${S.instances.map((x) => `<option value="${x.id}" ${x.id === i.id ? 'selected' : ''}>${esc(x.name)} (${esc(x.mc)})</option>`).join('')}</select></div>
    ${k ? `<div class="banner">Les HUD sont des mods installés dans l’instance <b>${esc(i.name)}</b>. En jeu, leurs options se règlent depuis leur menu de configuration (Mod Menu en Fabric).</div>` : '<div class="banner">Les HUD nécessitent une instance <b>Fabric</b> (1.14+) ou <b>Forge 1.8.x</b>.</div>'}
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(380px,1fr))">
    ${S.hud.map((h) => {
      const slugs = k ? h[k] : [];
      const on = slugs.length > 0 && slugs.every((s) => i.mods.some((x) => x.slug === s));
      return `<div class="card hud" style="${slugs.length ? '' : 'opacity:.4'}"><div class="tile">${HUD_CODE[h.key]}</div><div><h2>${esc(h.title)}</h2><p>${esc(h.desc)}</p></div>
        <div class="sw ${on ? 'on' : ''} ${busyHud.has(h.key) ? 'busy' : ''}" data-hud="${h.key}"></div></div>`;
    }).join('')}
    </div>`;
  $('#h-inst').onchange = async (e) => { await call('select', e.target.value); await refresh(); };
  m.querySelectorAll('[data-hud]').forEach((b) => (b.onclick = () => toggleHud(S.hud.find((x) => x.key === b.dataset.hud), i, b.classList.contains('on'))));
}

// ───────────── Réglages ─────────────
let javaCache = null;
function renderSettings(m) {
  const s = S.settings, a = S.account, dc = S.discord;
  const d = s.instanceDefaults || { ram: 0, jvmArgs: '', fullscreen: false, java: { type: 'auto', value: '' } };
  if (javaCache === null) { javaCache = []; call('java:list').then((j) => { javaCache = j; if (page === 'set') render(); }).catch(() => {}); }
  const jkey = (j) => `${j.type}|${j.value || ''}`;
  const curJava = (d.java && d.java.type) ? `${d.java.type}|${d.java.value || ''}` : 'auto|';
  m.innerHTML = `
    <div class="head"><div><h1>Réglages</h1><p class="sub">Compte, apparence, performances et intégrations.</p></div></div>
    <div class="card"><h2>Compte</h2>
      ${a ? `<div class="row" style="margin-top:12px">${avatarHTML(false)}<div style="flex:1"><b>${esc(a.name)}</b><div class="sub">${a.type === 'microsoft' ? 'Compte Microsoft' : 'Mode hors-ligne'}</div></div><button class="btn sm" id="logout">Se déconnecter</button></div>`
      : `<div class="row wrap" style="margin-top:12px"><button class="btn pri" id="ms">Connexion Microsoft</button><span class="sub">ou</span><input class="input" id="off-name" style="width:200px" placeholder="Pseudo (hors-ligne)" maxlength="16"><button class="btn" id="off">Jouer hors-ligne</button></div>`}
      <div class="row wrap" style="margin-top:14px;padding-top:14px;border-top:1px solid var(--line)">
        ${dc
          ? `${dc.avatar ? `<img src="${esc(dc.avatar)}" class="avatar" style="object-fit:cover">` : `<div class="avatar" style="background:#5865f2;color:#fff">${esc((dc.username || '?')[0].toUpperCase())}</div>`}<div style="flex:1"><b>${esc(dc.username)}</b><div class="sub">Discord connecté</div></div><button class="btn sm" id="dc-out">Déconnecter</button>`
          : `<div class="avatar" style="background:#5865f2;color:#fff">D</div><div style="flex:1"><b>Discord</b><div class="sub">Affiche ton pseudo/avatar et ton statut « Joue à Minecraft ».</div></div><button class="btn" id="dc-in">Se connecter avec Discord</button>`}
      </div>
    </div>
    <div class="sect">Apparence</div>
    <div class="card">
      <h2>Thème de l'application</h2>
      <div class="themes">${Object.entries(THEMES).map(([k, t]) => `<button class="theme ${(s.theme || 'amethyst') === k ? 'on' : ''}" data-th="${k}"><span class="sw" style="background:${t.swatch}"></span><b>${t.name}</b></button>`).join('')}</div>
      <label class="f">Couleur d'accent personnalisée</label>
      <div class="row"><input type="color" id="acc-col" value="${/^#?[0-9a-fA-F]{6}$/.test(s.accent || '') ? (s.accent[0] === '#' ? s.accent : '#' + s.accent) : (THEMES[s.theme || 'amethyst'] || THEMES.amethyst).swatch}" style="width:52px;height:34px;padding:2px;border-radius:6px;background:var(--side);border:1px solid var(--line2)">
      <span class="sub" style="margin:0;flex:1">Remplace l'accent du thème choisi.</span><button class="btn sm" id="acc-reset" ${s.accent ? '' : 'disabled'}>Réinitialiser</button></div>
      <label class="f">Image d'accueil (derrière le bouton Jouer)</label>
      <div class="imgbox" style="${S.heroUrl ? `background-image:url(${S.heroUrl})` : ''}">${S.heroUrl ? '' : '<span>Aucune image — fond uni par défaut</span>'}</div>
      <div class="row wrap" style="margin-top:8px"><button class="btn sm" id="hero-img" ${s.heroPlain ? 'disabled' : ''}>Choisir une image…</button><button class="btn sm danger" id="hero-rm" ${S.heroUrl ? '' : 'disabled'}>Retirer</button><span class="sub" style="margin:0">PNG, JPG, GIF, WebP — mets ton screenshot Minecraft ici. S'applique sauf si l'instance a sa propre image.</span></div>
      <label class="row" style="margin-top:12px;color:var(--mute)"><input type="checkbox" id="hero-plain" ${s.heroPlain ? 'checked' : ''}> Aucune image de fond (fond uni)</label>
    </div>
    <div class="sect">Valeurs par défaut des instances</div>
    <div class="card">
      <p class="sub" style="margin:0 0 6px">Appliquées automatiquement à chaque instance que tu crées ou importes.</p>
      <label class="row" style="color:var(--mute)"><input type="checkbox" id="d-ramon" ${d.ram ? 'checked' : ''}> Forcer une mémoire (RAM) par défaut</label>
      <div class="row" id="d-ramrow" style="${d.ram ? '' : 'opacity:.4;pointer-events:none'};margin-top:6px"><input type="range" id="d-ram" min="1024" max="${Math.max(4096, Math.min(32768, S.sysRam))}" step="512" value="${d.ram || s.ram}"><b id="d-ramv" style="min-width:64px;text-align:right">${gbm(d.ram || s.ram)}</b></div>
      <label class="f">Version de Java par défaut</label>
      <select class="input" id="d-java">${(javaCache.length ? javaCache : [{ type: 'auto', value: '', label: 'Automatique (recommandé)' }]).map((j) => `<option value="${esc(jkey(j))}" ${jkey(j) === curJava ? 'selected' : ''}>${esc(j.label)}</option>`).join('')}</select>
      <label class="f">Arguments JVM par défaut</label><input class="input" id="d-jvm" value="${esc(d.jvmArgs || '')}" placeholder="-Dexemple=1">
      <label class="row" style="margin-top:12px;color:var(--mute)"><input type="checkbox" id="d-fs" ${d.fullscreen ? 'checked' : ''}> Lancer les nouvelles instances en plein écran</label>
    </div>
    <div class="sect">Performances</div>
    <div class="card">
      <div class="row" style="justify-content:space-between"><h2>Mémoire (RAM)</h2><b id="ram-v">${gb(s.ram)}</b></div>
      <input type="range" id="ram" min="1024" max="16384" step="512" value="${s.ram}" style="margin-top:10px">
      <label class="row" style="margin-top:14px;color:var(--mute)"><input type="checkbox" id="gc" ${s.gcFlags !== false ? 'checked' : ''}> Options JVM optimisées (G1GC)</label>
      <label class="row" style="margin-top:8px;color:var(--mute)"><input type="checkbox" id="minp" ${s.minimizeOnPlay !== false ? 'checked' : ''}> Réduire le launcher pendant le jeu (libère des ressources)</label>
      <label class="f">Arguments JVM supplémentaires</label><input class="input" id="jvm" value="${esc(s.jvmArgs)}" placeholder="-Dexemple=1">
      <label class="f">Chemin Java personnalisé (optionnel)</label><input class="input" id="java" value="${esc(s.javaPath)}" placeholder="Laisser vide : Java fourni par Mojang">
    </div>
    <div class="sect">Sauvegardes des mondes</div>
    <div class="card">
      <label class="row" style="color:var(--mute)"><input type="checkbox" id="bk-on" ${s.backup !== false ? 'checked' : ''}> Sauvegarder les mondes modifiés avant chaque lancement</label>
      <label class="f">Sauvegardes gardées par monde</label>
      <div class="seg" style="max-width:240px">${[3, 5, 10].map((n) => `<button data-keep="${n}" class="${s.backupKeep === n ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="hint">Pour restaurer un monde : ouvre l’instance, puis « Sauvegardes ».</div>
    </div>
    <div class="sect">CurseForge</div>
    <div class="card"><p class="sub" style="margin:0 0 10px">Une clé API gratuite est requise pour parcourir CurseForge (Modrinth fonctionne sans clé).</p>
      <div class="row"><input class="input" id="cf" type="password" value="${esc(s.curseforgeKey)}" placeholder="Clé API CurseForge"><button class="btn" id="cf-get">Obtenir une clé</button></div></div>
    <div class="sect">Console du jeu</div>
    <div class="console" id="console">${logs.map(logLine).join('') || '<span style="color:var(--dim)">Les logs du jeu apparaîtront ici.</span>'}</div>
    <div class="sect">Données</div>
    <div class="card"><span class="sub" style="user-select:text">${esc(S.root)}</span></div>`;
  $('#ms') && ($('#ms').onclick = guard(async () => { await call('auth:microsoft'); toast('Connecté !'); skinFor = null; await refresh(); }));
  $('#off') && ($('#off').onclick = guard(async () => {
    const n = $('#off-name').value.trim();
    if (!/^\w{3,16}$/.test(n)) throw new Error('Pseudo : 3 à 16 caractères (lettres, chiffres, _)');
    await call('auth:offline', n); skinFor = null; await refresh();
  }));
  $('#logout') && ($('#logout').onclick = guard(async () => { await call('auth:logout'); skinFor = null; avatarSkin = { key: null, url: null }; await refresh(); }));
  $('#dc-in') && ($('#dc-in').onclick = guard(async () => { await call('discord:login'); toast('Discord connecté !'); await refresh(); }));
  $('#dc-out') && ($('#dc-out').onclick = guard(async () => { await call('discord:logout'); await refresh(); }));
  $('#hero-img') && ($('#hero-img').onclick = guard(async () => { if (await call('hero:image')) { toast('Image d’accueil mise à jour'); await refresh(); } }));
  $('#hero-rm') && ($('#hero-rm').onclick = guard(async () => { await call('hero:image:clear'); await refresh(); }));
  $('#hero-plain') && ($('#hero-plain').onchange = guard(async (e) => { S.settings.heroPlain = e.target.checked; await call('settings:set', { heroPlain: e.target.checked }); render(); }));
  $('#ram').oninput = (e) => ($('#ram-v').textContent = gb(+e.target.value));
  $('#ram').onchange = (e) => call('settings:set', { ram: +e.target.value }).then(() => (S.settings.ram = +e.target.value));
  $('#gc').onchange = (e) => call('settings:set', { gcFlags: e.target.checked });
  $('#minp').onchange = (e) => call('settings:set', { minimizeOnPlay: e.target.checked });
  $('#jvm').onchange = (e) => call('settings:set', { jvmArgs: e.target.value });
  $('#java').onchange = (e) => call('settings:set', { javaPath: e.target.value });
  $('#cf').onchange = (e) => call('settings:set', { curseforgeKey: e.target.value.trim() }).then(() => toast('Clé enregistrée'));
  $('#cf-get').onclick = () => call('open', 'https://console.curseforge.com/');

  $('#bk-on').onchange = guard(async (e) => { S.settings.backup = e.target.checked; await call('settings:set', { backup: e.target.checked }); });
  m.querySelectorAll('[data-keep]').forEach((b) => (b.onclick = guard(async () => { S.settings.backupKeep = +b.dataset.keep; await call('settings:set', { backupKeep: +b.dataset.keep }); await keepScroll(async () => render()); })));

  // Apparence
  m.querySelectorAll('[data-th]').forEach((b) => (b.onclick = guard(async () => {
    S.settings.theme = b.dataset.th; applyTheme(b.dataset.th, S.settings.accent || '');
    await call('settings:set', { theme: b.dataset.th }); render();
  })));
  $('#acc-col').oninput = (e) => applyTheme(S.settings.theme || 'amethyst', e.target.value);
  $('#acc-col').onchange = guard(async (e) => { S.settings.accent = e.target.value; await call('settings:set', { accent: e.target.value }); render(); });
  $('#acc-reset').onclick = guard(async () => { S.settings.accent = ''; applyTheme(S.settings.theme || 'amethyst', ''); await call('settings:set', { accent: '' }); render(); });

  // Valeurs par défaut des instances
  const saveD = async (patch) => {
    const next = { ...(S.settings.instanceDefaults || {}), ...patch };
    S.settings.instanceDefaults = next;
    await call('settings:set', { instanceDefaults: next });
  };
  $('#d-ramon').onchange = guard(async (e) => { await saveD({ ram: e.target.checked ? (+$('#d-ram').value || s.ram) : 0 }); render(); });
  $('#d-ram').oninput = (e) => ($('#d-ramv').textContent = gbm(+e.target.value));
  $('#d-ram').onchange = (e) => saveD({ ram: +e.target.value });
  $('#d-java').onchange = guard(async (e) => { const [type, value] = e.target.value.split('|'); await saveD({ java: { type, value: value || '' } }); });
  $('#d-jvm').onchange = (e) => saveD({ jvmArgs: e.target.value.trim() });
  $('#d-fs').onchange = (e) => saveD({ fullscreen: e.target.checked });
}
const logLine = (l) => `<div class="${/ERROR|Exception|FATAL/.test(l) ? 'e' : /WARN/.test(l) ? 'w' : ''}">${esc(l)}</div>`;

// ───────────── Événements du processus principal ─────────────
nova.on('progress', (p) => {
  prog = p;
  const bar = $('#pbar') || $('#c-bar');
  if (bar) bar.style.width = p.pct * 100 + '%';
  const lab = $('#plabel') || $('#c-label'), pc = $('#c-pct');
  if (lab) lab.textContent = p.label;
  if (pc) pc.textContent = Math.round(p.pct * 100) + '%';
});
nova.on('log', ({ line }) => {
  logs.push(line); if (logs.length > 600) logs.shift();
  const c = $('#console');
  if (c) { if (logs.length === 1) c.innerHTML = ''; c.insertAdjacentHTML('beforeend', logLine(line)); c.scrollTop = c.scrollHeight; }
});
nova.on('exit', async ({ code, crashed }) => {
  logs.push(`— Jeu fermé (code ${code}) —`);
  await refresh();
  if (crashed) toast('Le jeu a planté. Recherche de la cause…', true); else if (code) toast(`Le jeu s'est arrêté (code ${code}). Voir Réglages › Console.`, true);
});

nova.on('crash', async ({ id, crash }) => { await refresh(); showCrash(id, crash); });

nova.on('update', (u) => {
  upd = u;
  if (u.phase === 'ready' && !updNotified) { updNotified = true; toast(`Mise à jour ${u.version} prête ! Redémarre le launcher pour l'installer (barre du bas).`); }
  if (S) render();
});
call('update:state').then((u) => { upd = u; if (S) render(); }).catch(() => {});

refresh().catch((e) => toast(e.message, true));
