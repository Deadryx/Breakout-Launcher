// Fenêtres et pages ajoutées : plantages, sauvegardes, mises à jour des mods, import Modrinth App, duplication, captures.
// app.js est chargé après ce fichier : « guard » n'existe qu'au moment de l'appel.
const later = (fn) => (...a) => guard(fn)(...a);
const LOADER_NAME = { vanilla: 'Vanilla', fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' };
const fdate = (t) => new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const fsize = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' Go' : Math.max(1, Math.round(b / 1048576)) + ' Mo');
const played = (s) => (!s || s < 60 ? '' : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`);
const PROG = '<div class="row" style="justify-content:space-between;color:var(--mute);font-size:13px;margin:18px 0 6px"><span id="c-label">Préparation…</span><span id="c-pct"></span></div><div class="progress"><i id="c-bar"></i></div>';

function modal(html) { const root = $('#modal-root'); root.innerHTML = `<div class="ov"><div class="modal">${html}</div></div>`; return root; }
function closeModal() { $('#modal-root').innerHTML = ''; }
/** Affiche une progression pendant fn, puis ferme la fenêtre. Renvoie undefined en cas d'erreur (déjà affichée). */
async function withProgress(title, sub, fn) {
  modal(`<h1>${esc(title)}</h1><p class="sub">${esc(sub)}</p>${PROG}`);
  try { return await fn(); } catch (e) { toast(e.message, true); } finally { prog = null; closeModal(); }
}

// ───────────── Plantage ─────────────
function showCrash(id, c) {
  const i = S.instances.find((x) => x.id === id);
  if (!i) return;
  const when = { lancement: 'Pendant le lancement du jeu', menu: 'Dans le menu du jeu', monde: c.world ? `À l’ouverture du monde « ${c.world} »` : 'À l’ouverture d’un monde ou d’un serveur', jeu: c.world ? `En jouant dans « ${c.world} »` : 'En pleine partie' }[c.phase] || '';
  const plan = c.plan || [];
  const root = modal(`<h1>${esc(c.title)}</h1><p class="sub">${esc(when)} · ${esc(i.name)} (${esc(i.mc)})</p>
    <p style="margin-top:14px">${esc(c.cause === 'conflit' && plan.length ? 'Il manque un mod, ou l’un d’eux n’est pas à la bonne version.' : c.text)}</p>
    ${c.mods.length ? `<div class="list" style="margin-top:12px">${c.mods.map((m, n) => `<div class="mod">${tileFor(m)}<div><b>${esc(m.title)}</b><div class="meta">${esc(m.file)}</div></div><button class="btn sm" data-off="${n}">Désactiver</button></div>`).join('')}</div>` : ''}
    ${c.details.length ? `<div class="console" style="height:auto;max-height:160px">${c.details.map(esc).join('\n')}</div>` : ''}
    ${plan.length ? `<div class="sect">Réparation proposée</div><ul class="plan">${plan.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      <div class="hint">${c.running ? 'Le jeu sera fermé d’abord. ' : ''}Tes mondes sont sauvegardés avant de toucher aux mods. Si ça ne suffit pas, la réparation suivante essaiera autre chose.</div>`
      : c.cause === 'gpu' || c.cause === 'natif' ? '' : '<div class="hint">Aucune réparation automatique n’est possible pour ce plantage.</div>'}
    <div class="row wrap" style="justify-content:space-between;margin-top:22px">
      <div class="row">${c.report ? '<button class="btn sm" id="x-rep">Ouvrir le rapport</button>' : ''}<button class="btn sm" id="x-copy">Copier les détails</button></div>
      <div class="row"><button class="btn" id="x-close">Fermer</button>${plan.length ? '<button class="btn pri" id="x-fix">Réparer et relancer</button>' : ''}</div></div>`);
  if ($('#x-fix')) $('#x-fix').onclick = async () => {
    const r = await withProgress('Réparation en cours', i.name, () => call('crash:repair', id));
    await refresh();
    if (!r) return;
    for (const f of r.failed) toast(f, true);
    if (!r.done.length) return;
    toast('Réparé. Le jeu redémarre…');
    await call('select', id); page = 'home'; await refresh(); doPlay();
  };
  $('#x-close').onclick = closeModal;
  if ($('#x-rep')) $('#x-rep').onclick = guard(() => call('crash:report'));
  $('#x-copy').onclick = guard(async () => {
    await call('copy', [`Minecraft ${i.mc} · ${i.loader} · ${i.mods.length} mods · code ${c.code}`, c.title, c.text, ...c.details, '', ...logs.slice(-60)].join('\n'));
    toast('Détails copiés');
  });
  root.querySelectorAll('[data-off]').forEach((b) => (b.onclick = guard(async () => {
    const m = c.mods[b.dataset.off], cur = S.instances.find((x) => x.id === id)?.mods.find((x) => x.file === m.file);
    if (cur && cur.enabled) await call('mods:toggle', id, m.file);
    b.disabled = true; b.textContent = 'Désactivé';
    await refresh();
  })));
}

// ───────────── Minecraft Bedrock ─────────────
let BR = null;
const BEDROCK_SERVERS = [['The Hive', 'geo.hivebedrock.network'], ['CubeCraft', 'mco.cubecraft.net'], ['Lifeboat', 'mco.lbsg.net']];
function renderBedrock(m) {
  if (!BR) {
    m.innerHTML = '<div class="head"><div><h1>Minecraft Bedrock</h1><p class="sub">Recherche du jeu…</p></div></div>';
    call('bedrock:state', true).then((s) => { BR = s; if (page === 'bedrock') render(); }).catch((e) => toast(e.message, true));
    return;
  }
  const main = BR.editions.find((e) => e.key === 'release'), beta = BR.editions.find((e) => e.key === 'preview');
  const key = main.installed || !beta.installed ? 'release' : 'preview', cur = key === 'release' ? main : beta;
  const st = BR.stats, dis = cur.installed ? '' : 'disabled';
  m.innerHTML = `<div class="head"><div><h1>Minecraft Bedrock</h1><p class="sub">Le jeu officiel de Microsoft, pour jouer avec les amis sur console et mobile.</p></div><button class="btn" id="br-re">Actualiser</button></div>
    <div class="card brcard"><div><h2>${esc(cur.name)}</h2><p class="sub">${cur.installed ? `Version ${esc(cur.version)}${st && played(st.playTime) ? ` · ${played(st.playTime)} de jeu` : ''}${st && st.lastPlayed ? ` · ${ago(st.lastPlayed)}` : ''}` : 'Pas installé sur ce PC. Il s’achète et s’installe depuis le Microsoft Store.'}</p></div>
      ${cur.installed ? `<button class="play" id="br-play" ${BR.running ? 'disabled' : ''}><b>${BR.running ? 'EN JEU' : 'JOUER'}</b><small>${BR.running ? 'Lancé' : 'Bedrock ' + esc(cur.version)}</small></button>` : '<button class="btn pri" id="br-store">Ouvrir le Microsoft Store</button>'}</div>
    ${key === 'release' && beta.installed ? `<div class="card brcard" style="margin-top:12px"><div><h2>${esc(beta.name)}</h2><p class="sub">Version ${esc(beta.version)}</p></div><button class="btn" id="br-beta" ${BR.running ? 'disabled' : ''}>Jouer</button></div>` : ''}
    <div class="sect">Serveurs Bedrock</div>
    <div class="row" style="margin-bottom:12px"><input class="input" id="br-addr" placeholder="Adresse (port 19132 par défaut)" style="max-width:360px"><button class="btn pri" id="br-join" ${dis}>Rejoindre</button></div>
    ${BEDROCK_SERVERS.map(([n, a]) => `<div class="card srvrow"><div class="tile">${esc(n[0])}</div><div><b>${esc(n)}</b><div class="meta">${esc(a)}</div></div><span></span><button class="btn sm" data-bs="${esc(a)}" ${dis}>Rejoindre</button></div>`).join('')}
    <div class="sect">Packs et mondes</div>
    <div class="card brcard"><span class="sub" style="margin:0">Fichiers .mcpack, .mcworld, .mcaddon ou .mctemplate : le jeu s’ouvre et les importe.</span><button class="btn" id="br-imp" ${dis}>Importer un fichier</button></div>
    <div class="hint" style="margin-top:14px">Bedrock et Java sont deux jeux séparés : les mods, les mondes et les serveurs de l’un ne marchent pas dans l’autre. La connexion Xbox se fait dans le jeu.</div>`;
  const go = (fn) => guard(async () => { BR = await fn(); render(); });
  const join = (a) => go(() => call('bedrock:join', key, a));
  $('#br-re').onclick = () => { BR = null; render(); };
  if ($('#br-play')) $('#br-play').onclick = go(() => call('bedrock:play', key));
  if ($('#br-beta')) $('#br-beta').onclick = go(() => call('bedrock:play', 'preview'));
  if ($('#br-store')) $('#br-store').onclick = guard(() => call('bedrock:store', 'release'));
  $('#br-join').onclick = () => join($('#br-addr').value)();
  m.querySelectorAll('[data-bs]').forEach((b) => (b.onclick = join(b.dataset.bs)));
  $('#br-imp').onclick = guard(async () => { if (await call('bedrock:import')) toast('Import lancé dans Minecraft Bedrock'); });
}
nova.on('bedrock', (s) => { BR = s; if (s.never) toast('Minecraft Bedrock ne s’est pas ouvert. Lance-le une fois depuis le menu Démarrer pour voir son message.', true); if (S && page === 'bedrock') render(); });

// ───────────── Sauvegardes ─────────────
const openBackups = later(async (id) => {
  const i = S.instances.find((x) => x.id === id);
  const ws = await call('backup:list', id);
  const root = modal(`<h1>Sauvegardes des mondes</h1>
    <p class="sub">${S.settings.backup === false ? 'La sauvegarde automatique est désactivée dans les Réglages.' : `Avant chaque lancement, chaque monde modifié est sauvegardé. Les ${S.settings.backupKeep} dernières sauvegardes sont gardées.`}</p>
    ${ws.map((w, n) => `<div class="sect">${esc(w.world)}${w.exists ? '' : ' (monde supprimé)'}</div>
      ${w.items.map((b) => `<div class="bk"><div><b>${fdate(+b.stamp)}</b> <span class="meta">${fsize(b.size)}${b.reason === 'auto' ? '' : ` · ${esc(b.reason)}`}</span></div><div class="row"><button class="btn sm" data-re="${n}|${b.stamp}">Restaurer</button><button class="btn sm danger" data-de="${n}|${b.stamp}">Supprimer</button></div></div>`).join('') || '<div class="hint">Pas encore de sauvegarde.</div>'}`).join('') || '<div class="empty">Aucun monde dans cette instance.</div>'}
    <div class="row" style="justify-content:flex-end;margin-top:22px"><button class="btn" id="b-close">Fermer</button><button class="btn pri" id="b-now" ${ws.some((w) => w.exists) ? '' : 'disabled'}>Sauvegarder maintenant</button></div>`);
  $('#b-close').onclick = closeModal;
  $('#b-now').onclick = async () => {
    const r = await withProgress('Sauvegarde en cours', i.name, () => call('backup:now', id));
    if (r) toast(r.errors.length ? `Non sauvegardé — ${r.errors.join(' ; ')}` : r.done ? 'Mondes sauvegardés' : 'Rien n’a changé depuis la dernière sauvegarde', !!r.errors.length);
    openBackups(id);
  };
  const on = (a, fn) => root.querySelectorAll(`[data-${a}]`).forEach((b) => (b.onclick = guard(async () => { const [n, s] = b.dataset[a].split('|'); await fn(ws[n].world, s); })));
  on('re', async (w, s) => {
    if (!confirm(`Remettre « ${w} » comme il était le ${fdate(+s)} ? L’état actuel sera sauvegardé d’abord.`)) return;
    if (await withProgress('Restauration en cours', w, async () => { await call('backup:restore', id, w, s); return true; })) toast(`« ${w} » restauré`);
    openBackups(id);
  });
  on('de', async (w, s) => { if (confirm(`Supprimer définitivement la sauvegarde de « ${w} » du ${fdate(+s)} ?`)) { await call('backup:remove', id, w, s); openBackups(id); } });
});

// ───────────── Mises à jour des mods ─────────────
const openUpdates = later(async (id) => {
  const i = S.instances.find((x) => x.id === id);
  const last = (i.modUpdates || [])[0];
  const undo = last ? `<button class="btn sm" id="u-undo" title="${esc(last.changes.map((c) => c.title).join(', '))}">Annuler celle du ${fdate(last.t)} (${last.changes.length})</button>` : '<span></span>';
  modal('<h1>Mises à jour des mods</h1><p class="sub">Recherche en cours…</p>');
  let ups;
  try { ups = await call('updates:check', id); } catch (e) { closeModal(); throw e; }
  if (!$('#modal-root').innerHTML) return;
  const root = modal(`<h1>Mises à jour des mods</h1><p class="sub">${ups.length ? 'Les anciennes versions sont gardées : tu peux revenir en arrière si le jeu ne se lance plus.' : 'Tous les mods sont à jour.'}</p>
    ${ups.length ? `<label class="row" style="margin:14px 0 4px;color:var(--mute)"><input type="checkbox" id="u-all" checked> Tout sélectionner (${ups.length})</label>
    <div>${ups.map((u, n) => `<label class="mod" style="grid-template-columns:auto 44px 1fr"><input type="checkbox" data-u="${n}" checked>${tileFor(u)}<div><b>${esc(u.title)}</b><div class="meta">${esc(u.from)} → ${esc(u.to)}</div></div></label>`).join('')}</div>` : ''}
    <div class="row wrap" style="justify-content:space-between;margin-top:22px">${undo}<div class="row"><button class="btn" id="u-close">Fermer</button>${ups.length ? '<button class="btn pri" id="u-ok">Mettre à jour</button>' : ''}</div></div>`);
  const boxes = [...root.querySelectorAll('[data-u]')];
  const sync = () => { const n = boxes.filter((b) => b.checked).length; $('#u-ok').disabled = !n; $('#u-ok').textContent = `Mettre à jour (${n})`; $('#u-all').checked = n === boxes.length; };
  $('#u-close').onclick = closeModal;
  if (ups.length) {
    sync();
    boxes.forEach((b) => (b.onchange = sync));
    $('#u-all').onchange = (e) => { boxes.forEach((b) => (b.checked = e.target.checked)); sync(); };
    $('#u-ok').onclick = async () => {
      const files = boxes.filter((b) => b.checked).map((b) => ups[b.dataset.u].file);
      const r = await withProgress('Mise à jour des mods', i.name, () => call('updates:apply', id, files));
      if (r) toast(`${r.updated} mod${r.updated > 1 ? 's' : ''} mis à jour${r.added ? `, ${r.added} dépendance${r.added > 1 ? 's' : ''} ajoutée${r.added > 1 ? 's' : ''}` : ''}`);
      await refresh();
    };
  }
  if ($('#u-undo')) $('#u-undo').onclick = guard(async () => { const n = await call('updates:rollback', id); closeModal(); toast(`${n} mod${n > 1 ? 's' : ''} remis à l’ancienne version`); await refresh(); });
});

// ───────────── Dupliquer ─────────────
function openDuplicate(id) {
  const i = S.instances.find((x) => x.id === id);
  modal(`<h1>Dupliquer « ${esc(i.name)} »</h1><p class="sub">Mods, réglages et packs sont copiés. L’original ne change pas.</p>
    <label class="f">Nom</label><input class="input" id="d-name" maxlength="40" value="${esc(i.name.slice(0, 32))} (copie)">
    <label class="row" style="margin-top:14px;color:var(--mute)"><input type="checkbox" id="d-saves"> Copier aussi les mondes</label>
    <div class="row" style="justify-content:flex-end;margin-top:22px"><button class="btn" id="d-no">Annuler</button><button class="btn pri" id="d-ok">Dupliquer</button></div>`);
  $('#d-no').onclick = closeModal;
  $('#d-ok').onclick = async () => {
    const o = { name: $('#d-name').value.trim(), saves: $('#d-saves').checked };
    if (await withProgress('Copie de l’instance', i.name, () => call('instance:duplicate', id, o))) { toast('Instance dupliquée'); page = 'inst'; }
    await refresh();
  };
}

// ───────────── Importer ─────────────
const openImport = later(async () => {
  modal('<h1>Importer</h1><p class="sub">Recherche de tes instances…</p>');
  const list = await call('modrinth:list').catch(() => null);
  if (!$('#modal-root').innerHTML) return;
  const root = modal(`<h1>Importer</h1><p class="sub">Un modpack, ou une instance de Modrinth App.</p>
    <div class="row" style="margin-top:16px"><button class="btn pri" id="i-file">Choisir un fichier .mrpack ou .brkt</button></div>
    <div class="sect">Modrinth App</div>
    ${list === null ? '<div class="hint">Modrinth App n’est pas installé sur ce PC.</div>' : list.map((x, n) => `<div class="bk"><div><b>${esc(x.name)}</b><div class="meta">Minecraft ${esc(x.mc)} · ${esc(LOADER_NAME[x.loader] || x.loader)}${x.done ? ' · déjà importée' : ''}</div></div><button class="btn sm" data-mr="${n}">${x.done ? 'Réimporter' : 'Importer'}</button></div>`).join('') || '<div class="hint">Aucune instance trouvée.</div>'}
    ${list && list.length ? '<div class="hint">Tout est copié (mods, mondes, réglages, serveurs). Rien ne change dans Modrinth App.</div>' : ''}
    <div class="row" style="justify-content:flex-end;margin-top:22px"><button class="btn" id="i-no">Fermer</button></div>`);
  $('#i-no').onclick = closeModal;
  $('#i-file').onclick = () => { closeModal(); importPack(); };
  root.querySelectorAll('[data-mr]').forEach((b) => (b.onclick = async () => {
    const x = list[b.dataset.mr];
    const r = await withProgress(`Import de « ${x.name} »`, 'Cela peut prendre quelques minutes. Garde le launcher ouvert.', () => call('modrinth:import', x.path));
    if (r) { toast(`${r.name} importée (${r.mods} mods)`); page = 'home'; }
    await refresh();
  }));
});

// ───────────── Captures d'écran ─────────────
const shotView = { inst: '', max: 60 };
function renderShots(m) {
  const v = shotView;
  m.innerHTML = '<div class="head"><div><h1>Captures</h1><p class="sub">Les captures d’écran prises en jeu avec F2.</p></div><div id="sh-sel"></div></div><div id="sh-body"></div>';
  call('shots:list').then((all) => {
    const body = $('#sh-body');
    if (!body || page !== 'shots') return;
    const insts = [...new Map(all.map((s) => [s.id, s.inst])).entries()];
    if (!insts.some(([id]) => id === v.inst)) v.inst = '';
    $('#sh-sel').innerHTML = insts.length > 1 ? `<select class="input" id="sh-inst" style="width:260px"><option value="">Toutes les instances</option>${insts.map(([id, n]) => `<option value="${id}" ${id === v.inst ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>` : '';
    if ($('#sh-inst')) $('#sh-inst').onchange = (e) => { v.inst = e.target.value; v.max = 60; renderShots(m); };
    const list = all.filter((s) => !v.inst || s.id === v.inst), shown = list.slice(0, v.max);
    body.innerHTML = shown.length ? `<div class="shots">${shown.map((s, n) => `<button class="shot" data-s="${n}"><img src="${esc(s.url)}" loading="lazy" decoding="async" alt=""><span>${esc(s.inst)}<small>${fdate(s.t)}</small></span></button>`).join('')}</div>${list.length > v.max ? '<div class="pages"><button class="btn" id="sh-more">Voir plus</button></div>' : ''}` : '<div class="empty">Aucune capture pour le moment. En jeu, appuie sur F2.</div>';
    if ($('#sh-more')) $('#sh-more').onclick = () => { v.max += 60; keepScroll(async () => renderShots(m)); };
    body.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => openShot(shown, +b.dataset.s)));
  }).catch((e) => toast(e.message, true));
}
function openShot(list, n) {
  const s = list[n];
  $('#modal-root').innerHTML = `<div class="ov" id="s-ov"><div class="modal shotbig"><img src="${esc(s.url)}" alt="">
    <div class="row wrap" style="justify-content:space-between;margin-top:14px"><div><b>${esc(s.inst)}</b> <span class="meta">${fdate(s.t)}</span></div>
    <div class="row wrap"><button class="btn sm" id="s-prev" ${n ? '' : 'disabled'}>Précédente</button><button class="btn sm" id="s-next" ${n < list.length - 1 ? '' : 'disabled'}>Suivante</button><button class="btn sm danger" id="s-del">Corbeille</button><button class="btn sm" id="s-dir">Dossier</button><button class="btn sm pri" id="s-copy">Copier</button><button class="btn sm" id="s-close">Fermer</button></div></div></div></div>`;
  $('#s-ov').onclick = (e) => { if (e.target.id === 's-ov') closeModal(); };
  $('#s-close').onclick = closeModal;
  $('#s-prev').onclick = () => openShot(list, n - 1);
  $('#s-next').onclick = () => openShot(list, n + 1);
  $('#s-copy').onclick = guard(async () => { await call('shots:copy', s.id, s.file); toast('Copiée : colle-la dans Discord avec Ctrl+V'); });
  $('#s-dir').onclick = guard(() => call('shots:show', s.id, s.file));
  $('#s-del').onclick = guard(async () => { await call('shots:trash', s.id, s.file); closeModal(); toast('Capture mise à la corbeille'); render(); });
}
