// ───────────── Page « Héberger » ─────────────
let H = null;
const hostLogs = [];
const hv = { inst: null, save: '', saves: [], name: '', gamemode: 'survival', difficulty: 'normal', max: 8, ram: 2048, online: null, cheats: false, code: '', cmd: '', starting: '', who: '' };
const GM = { survival: 'Survie', creative: 'Créatif', adventure: 'Aventure', spectator: 'Spectateur' };
const DF = { peaceful: 'Paisible', easy: 'Facile', normal: 'Normal', hard: 'Difficile' };
const options = (o, cur) => Object.entries(o).map(([k, l]) => `<option value="${esc(k)}" ${k === String(cur) ? 'selected' : ''}>${esc(l)}</option>`).join('');
const isOnline = () => hv.online ?? !!(S.account && S.account.type === 'microsoft');
const CLUF = 'Coche d’abord l’acceptation du CLUF de Minecraft';

async function syncHost() { H = await call('host:state'); if (page === 'host') render(); }
async function loadHost() {
  H = await call('host:state');
  const i = S.instances.find((x) => x.id === hv.inst) || sel();
  hv.inst = i ? i.id : null;
  hv.saves = i ? await call('host:saves', i.id) : [];
  if (!hv.saves.includes(hv.save)) hv.save = '';
}

function renderHost(m) {
  const visit = !m.querySelector('.hostgrid');
  if (visit) loadHost().then(() => { if (page === 'host') drawHost(m); }).catch((e) => toast(e.message, true));
  if (!H) { m.innerHTML = '<div class="empty">Chargement…</div>'; return; }
  drawHost(m);
}

function drawHost(m) {
  const focus = document.activeElement && document.activeElement.id;
  const w = H.worlds.find((x) => x.id === H.id);
  m.innerHTML = `<div class="head"><div><h1>Héberger</h1><p class="sub">Joue avec tes amis sur ton monde : ils entrent ton code, rien à configurer sur la box.</p></div></div>
    <div class="hostgrid"><div>${H.phase === 'off' ? (H.live ? liveCard() : tipCard() + hostForm()) : hostLive(w)}</div><div>${H.phase === 'off' ? worldList() : ''}</div></div>`;
  bindHost(m);
  if (['h-cmd', 'j-code', 'h-who'].includes(focus)) { const el = document.getElementById(focus); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }
}

const tipCard = () => `<div class="banner">Le plus simple : lance ta partie solo, appuie sur <b>Échap</b>, puis <b>Inviter des amis</b>. Sur les versions sans ce bouton (autres que 1.8.9 Forge et 1.21.11 Fabric), clique sur <b>Ouvrir au réseau local</b> puis reviens ici.</div>`;

function codeBox() {
  const s = H.share;
  if (s.state === 'connecting') return '<p class="sub" style="margin-top:10px">Création du code…</p>';
  if (s.state === 'error') return `<div class="hint warn">Le monde tourne, mais les amis ne peuvent pas rejoindre : ${esc(s.error)}</div><button class="btn sm" id="h-retry" style="margin-top:8px">Réessayer</button>`;
  if (s.state !== 'ok') return '';
  return `<label class="f">Inviter par pseudo</label>
    ${H.canInvite ? `<div class="row"><input class="input" id="h-who" maxlength="16" placeholder="Pseudo de ton ami" value="${esc(hv.who)}"><button class="btn pri" id="h-invite">Inviter</button></div>
    ${H.invited.map((g) => `<div class="world"><div class="tile">${esc(g.name[0].toUpperCase())}</div><b>${esc(g.name)}</b><span class="sub">${esc(g.status)}</span></div>`).join('')}`
    : '<div class="hint">Connecte un compte Microsoft pour inviter par pseudo.</div>'}
    <label class="f">Ou avec un code</label>
    <div class="code" style="margin-top:0"><b>${esc(s.code)}</b><button class="btn" id="h-copy">Copier le code</button></div><div class="hint">À coller dans Breakout Launcher › Héberger › Rejoindre. Il change à chaque ouverture.</div>`;
}
const liveCard = () => `<div class="card"><div class="row" style="justify-content:space-between"><h2>${esc(H.live.name)}</h2><span class="state ok"><i></i>Monde ouvert</span></div>
  <p class="sub">Minecraft ${esc(H.live.mc)} · ouvert depuis le jeu · amis reliés : ${H.share.peers}</p>${codeBox()}
  <div class="hint" style="margin-top:14px">Pour fermer, quitte simplement ton monde.</div></div>`;

const inviteList = () => (H.invites.length ? `<div class="card" style="margin-bottom:14px"><h2 style="margin-bottom:10px">Invitations reçues</h2>${H.invites.map((i) => `
  <div class="world"><div class="tile">${esc(i.from[0].toUpperCase())}</div><div><b>${esc(i.from)}</b><br><small>Minecraft ${esc(i.mc)}</small></div><div class="row"><button class="btn sm pri" data-acc="${esc(i.id)}">Rejoindre</button><button class="btn sm" data-dis="${esc(i.id)}">Ignorer</button></div></div>`).join('')}</div>` : '');

/** Accepte une invitation et lance le jeu si une instance convient. */
const acceptInvite = (id) => guard(async () => {
  page = 'srv'; H = { ...H, join: { phase: 'connecting' } }; render();
  await call('invite:accept', id);
  S = await call('state'); await syncHost();
  const ok = S.instances.filter((x) => x.mc === H.join.mc);
  const i = ok.find((x) => x.id === S.selected) || ok[0];
  if (!i) return toast(`Il te faut une instance en ${H.join.mc} : clique sur « Créer l’instance »`, true);
  if (i.running) return toast(`Dans le jeu : Multijoueur › Connexion directe › 127.0.0.1:${H.join.port}`);
  await playOn(i.id, H.join.port);
})();

function hostForm() {
  if (!S.instances.length) return '<div class="card"><h2>Ouvrir un monde</h2><p class="sub">Crée d’abord une instance.</p></div>';
  const i = S.instances.find((x) => x.id === hv.inst);
  return `<div class="card"><h2>Ouvrir un monde</h2>
    <label class="f">Instance</label><select class="input" data-h="inst">${options(Object.fromEntries(S.instances.map((x) => [x.id, `${x.name} (${x.mc})`])), hv.inst)}</select>
    <label class="f">Monde</label><select class="input" data-h="save"><option value="">+ Nouveau monde</option>${hv.saves.map((s) => `<option value="${esc(s)}" ${s === hv.save ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
    ${hv.save ? `<div class="hint">Le monde est copié : ta partie solo n’est pas modifiée.${i && i.loader !== 'vanilla' ? ' Le serveur est sans mods : les blocs ajoutés par des mods disparaîtront de la copie.' : ''}</div>` : ''}
    <label class="f">Nom</label><input class="input" data-h="name" maxlength="40" value="${esc(hv.name)}" placeholder="${esc(hv.save || 'Mon monde')}">
    <div class="two">
      <div><label class="f">Mode de jeu</label><select class="input" data-h="gamemode">${options(GM, hv.gamemode)}</select></div>
      <div><label class="f">Difficulté</label><select class="input" data-h="difficulty">${options(DF, hv.difficulty)}</select></div>
      <div><label class="f">Joueurs max</label><input class="input" type="number" min="2" max="20" data-h="max" value="${esc(hv.max)}"></div>
      <div><label class="f">Mémoire du serveur</label><select class="input" data-h="ram">${options({ 1024: '1 Go', 2048: '2 Go', 3072: '3 Go', 4096: '4 Go', 6144: '6 Go', 8192: '8 Go' }, hv.ram)}</select></div>
    </div>
    <label class="check"><input type="checkbox" data-h="online" ${isOnline() ? 'checked' : ''}> Comptes Microsoft uniquement</label>
    ${isOnline() ? '' : '<div class="hint warn">Sans vérification, un ami peut prendre n’importe quel pseudo, y compris le tien. Ne donne le code qu’à des gens de confiance.</div>'}
    <label class="check"><input type="checkbox" data-h="cheats" ${hv.cheats ? 'checked' : ''}> Me donner les commandes (opérateur)</label>
    <div class="check"><input type="checkbox" id="h-eula" ${H.eula ? 'checked' : ''}><label for="h-eula">J’accepte le CLUF de Minecraft</label><a id="h-eulalink">Lire</a></div>
    <button class="btn pri big" id="h-create">Créer et ouvrir</button></div>`;
}

function worldList() {
  if (!H.worlds.length) return '';
  return `<div class="card" style="margin-top:14px"><h2 style="margin-bottom:10px">Mes mondes hébergés</h2>${H.worlds.map((x) => `
    <div class="world"><div class="tile">${esc(x.name[0].toUpperCase())}</div><div><b>${esc(x.name)}</b><br><small>${esc(x.mc)} · ${GM[x.gamemode]} · ${x.max} joueurs max</small></div>
    <div class="row wrap"><button class="btn sm pri" data-open="${x.id}">Ouvrir</button><button class="btn sm" data-exp="${x.id}" title="Copier dans tes mondes solo">Vers solo</button><button class="btn sm danger" data-del="${x.id}">Supprimer</button></div></div>`).join('')}</div>`;
}

function hostLive(w) {
  const on = H.phase === 'on', s = H.share;
  const label = { starting: 'Démarrage…', stopping: 'Sauvegarde et fermeture…', on: 'Monde ouvert' }[H.phase];
  return `<div class="card"><div class="row" style="justify-content:space-between"><h2>${esc(w ? w.name : '')}</h2><span class="state ${on ? 'ok' : ''}"><i></i>${label}</span></div>
    <p class="sub">Minecraft ${esc(w ? w.mc : '')}</p>
    ${H.phase === 'starting' ? `<p class="sub" id="h-prog">${esc(hv.starting || 'Préparation…')}</p>` : ''}
    ${on ? codeBox() : ''}
    <div class="row" style="margin-top:14px">${on ? '<button class="btn pri" id="h-play">Jouer sur ce monde</button>' : ''}<button class="btn danger" id="h-stop" ${H.phase === 'stopping' ? 'disabled' : ''}>Fermer le monde</button></div>
    ${on ? `<label class="f">En jeu (${H.players.length}) · amis reliés (${s.peers})</label>${H.players.map((p) => `<div class="world"><div class="tile">${esc(p[0].toUpperCase())}</div><b>${esc(p)}</b><button class="btn sm danger" data-kick="${esc(p)}">Expulser</button></div>`).join('') || '<p class="sub">Personne pour l’instant.</p>'}` : ''}
    <label class="f">Console</label><div class="console" id="h-console" style="margin-top:0">${hostLogs.map(logLine).join('')}</div>
    <input class="input" id="h-cmd" style="margin-top:8px" placeholder="Commande (ex : time set day)" value="${esc(hv.cmd)}" ${on ? '' : 'disabled'}></div>`;
}

function joinCard() {
  const j = H.join;
  if (j.phase === 'on') {
    const ok = S.instances.filter((x) => x.mc === j.mc);
    return `<div class="card"><div class="row" style="justify-content:space-between"><h2>${esc(j.name)}</h2><span class="state ok"><i></i>Connecté</span></div>
      <p class="sub">Monde de ${esc(j.host || '?')} · Minecraft ${esc(j.mc)}</p>
      ${ok.length ? `<label class="f">Instance</label><select class="input" id="j-inst">${ok.map((x) => `<option value="${x.id}" ${x.id === S.selected ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><button class="btn pri big" id="j-play">Lancer et rejoindre</button>`
      : `<div class="hint warn" style="margin:12px 0">Il te faut une instance en ${esc(j.mc)}.</div><button class="btn pri" id="j-new">Créer l’instance</button>`}
      <div class="hint">Adresse en jeu : 127.0.0.1:${+j.port}. Garde le launcher ouvert pendant la partie.</div>
      <button class="btn danger" id="j-leave" style="margin-top:12px">Se déconnecter</button></div>`;
  }
  const busy = j.phase === 'connecting';
  return `<div class="card"><h2>Rejoindre un ami</h2><p class="sub">Colle le code qu’il t’a envoyé.</p>
    <div class="row" style="margin-top:12px"><input class="input" id="j-code" placeholder="XXXX-XXXX-XXXX" maxlength="20" value="${esc(hv.code)}" ${busy ? 'disabled' : ''}><button class="btn pri" id="j-go" ${busy ? 'disabled' : ''}>${busy ? 'Connexion…' : 'Rejoindre'}</button></div>
    <div class="hint">Connexion directe et chiffrée entre vos deux PC : chacun peut donc voir l’adresse IP de l’autre.</div></div>`;
}

async function openWorld(id) {
  if (!H.eula) throw new Error(CLUF);
  hostLogs.length = 0; hv.starting = '';
  try { await call('host:start', id); } finally { await syncHost(); }
}
// Lance le jeu sur une adresse locale avec l'instance voulue
async function playOn(inst, port) { await call('select', inst); S = await call('state'); page = 'home'; render(); await doPlay(`127.0.0.1:${port}`); }

function bindHost(m) {
  const on = (id, fn) => { const e = document.getElementById(id); if (e) e.onclick = guard(fn); };
  m.querySelectorAll('[data-h]').forEach((el) => {
    const k = el.dataset.h;
    const read = () => (hv[k] = el.type === 'checkbox' ? el.checked : el.value);
    if (k === 'name' || k === 'max') el.oninput = read;
    else el.onchange = guard(async () => { read(); if (k === 'inst') await loadHost(); render(); });
  });
  const eula = $('#h-eula');
  if (eula) eula.onchange = guard(async () => { await call('host:eula', eula.checked); await syncHost(); });
  on('h-eulalink', () => call('open', 'https://www.minecraft.net/eula'));
  on('h-create', async () => {
    if (!H.eula) throw new Error(CLUF);
    const b = $('#h-create'); b.disabled = true; b.textContent = hv.save ? 'Copie du monde…' : 'Création…';
    let w;
    try {
      const { save, name, gamemode, difficulty, max, ram, cheats } = hv;
      w = await call('host:create', { instId: hv.inst, save, name, gamemode, difficulty, max, ram, cheats, online: isOnline() });
    } catch (e) { render(); throw e; }
    hv.name = '';
    await openWorld(w.id);
  });
  on('h-copy', async () => { await navigator.clipboard.writeText(H.share.code); toast('Code copié'); });
  on('h-retry', () => call('host:share'));
  on('h-stop', () => call('host:stop'));
  const who = $('#h-who');
  if (who) { who.oninput = () => (hv.who = who.value); who.onkeydown = (e) => { if (e.key === 'Enter') $('#h-invite').click(); }; }
  on('h-invite', async () => {
    const n = hv.who.trim();
    if (!n) return;
    $('#h-invite').disabled = true;
    try { toast(`Invitation envoyée à ${await call('host:invite', n)}`); hv.who = ''; } finally { render(); }
  });
  m.querySelectorAll('[data-acc]').forEach((b) => (b.onclick = () => acceptInvite(b.dataset.acc)));
  m.querySelectorAll('[data-dis]').forEach((b) => (b.onclick = guard(() => call('invite:dismiss', b.dataset.dis))));
  on('h-play', async () => {
    const w = H.worlds.find((x) => x.id === H.id);
    const i = S.instances.find((x) => x.id === w.instId) || S.instances.find((x) => x.mc === w.mc);
    if (!i) throw new Error(`Il te faut une instance en ${w.mc}`);
    await playOn(i.id, H.port);
  });
  m.querySelectorAll('[data-kick]').forEach((b) => (b.onclick = guard(() => call('host:kick', b.dataset.kick))));
  m.querySelectorAll('[data-open]').forEach((b) => (b.onclick = guard(() => openWorld(b.dataset.open))));
  m.querySelectorAll('[data-exp]').forEach((b) => (b.onclick = guard(async () => {
    b.disabled = true;
    try { toast(`Copié dans tes mondes solo : « ${await call('host:export', b.dataset.exp)} »`); } finally { b.disabled = false; }
  })));
  m.querySelectorAll('[data-del]').forEach((b) => (b.onclick = guard(async () => {
    if (!confirm('Supprimer définitivement ce monde hébergé ?')) return;
    await call('host:remove', b.dataset.del); await syncHost();
  })));
  const c = $('#h-console');
  if (c) c.scrollTop = c.scrollHeight;
  const cmd = $('#h-cmd');
  if (cmd) {
    cmd.oninput = () => (hv.cmd = cmd.value);
    cmd.onkeydown = (e) => { if (e.key === 'Enter' && cmd.value.trim()) { call('host:cmd', cmd.value).catch(() => {}); cmd.value = hv.cmd = ''; } };
  }
  const code = $('#j-code');
  if (code) { code.oninput = () => (hv.code = code.value); code.onkeydown = (e) => { if (e.key === 'Enter') $('#j-go').click(); }; }
  on('j-go', () => call('join:connect', hv.code));
  on('j-leave', () => call('join:leave'));
  on('j-new', () => openCreate(null, H.join.mc));
  on('j-play', () => playOn($('#j-inst').value, H.join.port));
}

nova.on('host', (h) => { H = h; if ((page === 'host' || page === 'srv') && S) render(); });
nova.on('hostlog', (l) => {
  hostLogs.push(l); if (hostLogs.length > 400) hostLogs.shift();
  const c = document.getElementById('h-console');
  if (c) { c.insertAdjacentHTML('beforeend', logLine(l)); c.scrollTop = c.scrollHeight; }
});
nova.on('progress', (p) => {
  if (p.task !== 'host') return;
  hv.starting = `${p.label} ${Math.round(p.pct * 100)} %`;
  const e = document.getElementById('h-prog');
  if (e) e.textContent = hv.starting;
});
nova.on('joinlost', () => toast('Connexion perdue avec l’hôte', true));
// Invitation reçue : petite carte en bas à droite, quelle que soit la page
nova.on('invite', (i) => {
  const t = document.createElement('div');
  t.className = 'toast inv';
  t.innerHTML = `<b>${esc(i.from)} t’invite à jouer</b><div class="sub">Minecraft ${esc(i.mc)}</div><div class="row" style="margin-top:10px"><button class="btn sm pri">Rejoindre</button><button class="btn sm">Ignorer</button></div>`;
  const [yes, no] = t.querySelectorAll('button');
  yes.onclick = () => { t.remove(); acceptInvite(i.id); };
  no.onclick = () => { t.remove(); call('invite:dismiss', i.id).catch(() => {}); };
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 120000);
});
