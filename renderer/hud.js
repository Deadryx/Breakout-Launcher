// Onglet HUD : réglages du mod maison, avec aperçu à la souris. Chargé avant app.js.
let HD = null, hudSel = 'fps', hudTimer = null;
const HUD_SAMPLE = {
  fps: ['144 FPS'], cps: ['7 | 3 CPS'], ping: ['32 ms'], coords: ['X 128.5  Y 64.0  Z -42.3', 'Nord (-Z)'], effects: ['Rapidité 2        1:32', 'Force                0:45'],
  food: ['Faim 18/20', 'Saturation 5.2'], info: ['Position  128.50 / 64.00 / -42.30', 'Chunk  8 -3  (bloc 0 6)', 'Direction  Nord (-Z)', 'Images  144 FPS (minimum 97)', 'Mémoire  1200 / 4096 Mo'],
  music: ['♪ Titre du morceau', 'Artiste'],
  note: ['Ta note ici', 'Deuxième ligne'],
};
function hudBox(k, h) {
  if (k === 'keys') return `<div class="hk"><i></i><b>Z</b><i></i><b>Q</b><b>S</b><b>D</b></div><div class="hk two"><b>7 CPS</b><b>3 CPS</b></div><div class="hk one"><b>—</b></div>`;
  if (k === 'armor') return ['363', '240', '225', '195', '1561'].map((n) => `<div class="ha"><i></i>${n}</div>`).join('');
  if (k === 'inv') return h && h.invCount ? `<div>58 objets</div><div class="acc">6/27 cases</div>` : `<div class="hi">${'<i></i>'.repeat(27)}</div>`;
  if (k === 'doll') return '<div class="hd"><i></i><i></i><i></i></div>';
  if (k === 'note' && h && h.noteImg) return '<div class="hn"></div>';
  if (k === 'note' && h && h.note) return h.note.split(/\n|\\n/).slice(0, 10).map((t) => `<div>${esc(t)}</div>`).join('');
  return HUD_SAMPLE[k].map((t, n) => `<div class="${n && /coords|music|note/.test(k) ? 'acc' : ''}">${esc(t)}</div>`).join('');
}
const hudSave = () => { clearTimeout(hudTimer); hudTimer = setTimeout(later(() => call('hud:set', HD.hud)), 150); };

function renderHud(m) {
  if (!HD) {
    m.innerHTML = '<div class="head"><div><h1>HUD</h1></div></div>';
    call('hud:get').then((h) => { HD = h; if (page === 'hud') render(); }).catch((e) => toast(e.message, true));
    return;
  }
  const i = sel(), h = HD.hud, e = h.els[hudSel], it = HD.items.find((x) => x.key === hudSel);
  const old = i ? i.mods.filter((x) => x.enabled !== false && S.oldHud.includes(x.slug)) : [];
  m.innerHTML = `
    <div class="head"><div><h1>HUD</h1><p class="sub">Le mod HUD de Breakout, le même dans toutes tes instances. Les changements s’appliquent aussitôt, même en jeu.</p></div></div>
    ${i ? `<div class="card brcard" style="margin-bottom:12px"><div class="row"><select class="input" id="h-inst" style="width:260px">${S.instances.map((x) => `<option value="${x.id}" ${x.id === i.id ? 'selected' : ''}>${esc(x.name)} (${esc(x.mc)})</option>`).join('')}</select>
      <span class="sub" style="margin:0">${HD.ok[i.id] === false ? 'Trop ancienne : il faut Minecraft 1.7.2 ou plus' : `${LOADER_NAME[i.loader] || i.loader} : ${i.hudOff ? 'HUD masqué dans cette instance' : 'HUD affiché dans cette instance'}`}</span></div>
      ${HD.ok[i.id] === false ? '' : `<div class="sw ${i.hudOff ? '' : 'on'}" id="h-on"></div>`}</div>` : ''}
    ${old.length ? `<div class="banner row" style="justify-content:space-between"><span>Anciens mods HUD doublons (${esc(old.map((x) => x.title).join(', '))}) — mieux vaut les enlever puisque le HUD Breakout les remplace.</span><button class="btn sm" id="h-old">Désactiver tout</button></div>` : ''}
    <div class="hview" id="h-view" style="--ha:#${h.accent};--ht:#${h.text};--hb:rgba(0,0,0,${h.back / 100})">${HD.items.filter((x) => h.els[x.key].on).map((x) => `<div class="hel st${h.style} ${x.key === hudSel ? 'sel' : ''} ${/keys|doll/.test(x.key) ? 'bare' : ''}" data-h="${x.key}" style="width:${x.w}px;height:${x.h}px">${hudBox(x.key, h)}</div>`).join('')}<div class="hbar"></div></div>
    <div class="row wrap" style="gap:18px;margin:12px 0 18px">
      <label class="row">${e.on ? `Taille de « ${esc(it.title)} »` : 'Taille'} <input type="range" id="h-scale" min="0.5" max="2.5" step="0.1" value="${e.scale}" ${e.on ? '' : 'disabled'}></label>
      <label class="row">Fond <input type="range" id="h-back" min="0" max="100" step="5" value="${h.back}"></label>
      <label class="row">Texte <input type="color" id="h-text" value="#${h.text}"></label>
      <label class="row">Couleur <input type="color" id="h-acc" value="#${h.accent}"></label>
      <button class="btn sm" id="h-reset">Replacer tout</button></div>
    <div class="card brcard" style="margin-bottom:12px"><div class="col">
      <div class="row wrap" style="gap:18px">
        <label class="row">Style <select class="input" id="h-style" style="width:140px">${HD.styles.map((s) => `<option value="${s.key}" ${s.key === h.style ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}</select></label>
        <label class="row">Images/sec. maxi <input type="range" id="h-rate" min="10" max="120" step="5" value="${h.rate || 30}"><span class="sub" id="h-rate-v" style="margin:0;min-width:3ch">${h.rate || 30}</span></label>
        <label class="row"><div class="sw ${h.invCount ? 'on' : ''}" id="h-invcount"></div> Inventaire : nombre seul</label>
        <label class="row">Édition en jeu <select class="input" id="h-editkey" style="width:140px">${HD.editKeys.map((k) => `<option value="${k.key}" ${k.key === h.editKey ? 'selected' : ''}>${esc(k.label)}</option>`).join('')}</select></label>
      </div>
      <p class="sub" style="margin:4px 0 0">Édition en jeu : ouvre la pause du jeu puis appuie sur la touche pour basculer. Glisse les HUD à la souris — les positions reviennent ici.</p>
    </div></div>
    <div class="card brcard" style="margin-bottom:12px"><div class="col" style="flex:1">
      <div class="row" style="justify-content:space-between"><h2>Note / image</h2><div class="row"><div class="sw ${h.noteImg ? 'on' : ''}" id="h-noteimg"></div><span class="sub" style="margin:0">Mode image</span></div></div>
      ${h.noteImg ? `<div class="row wrap"><button class="btn sm" id="h-noteimg-pick">${HD.hasNoteImage ? 'Changer l’image…' : 'Choisir une image PNG…'}</button>${HD.hasNoteImage ? '<button class="btn sm ghost" id="h-noteimg-rm">Enlever</button>' : ''}<span class="sub" style="margin:0">PNG uniquement, 8 Mo max.</span></div>`
        : `<textarea class="input" id="h-note" rows="3" placeholder="Écris ce que tu veux voir dans le HUD : rappels, règles, infos de serveur…">${esc(h.note || '')}</textarea>`}
    </div></div>
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr))">${HD.items.map((x) => `<div class="card hud" style="grid-template-columns:1fr auto"><div><h2>${esc(x.title)}</h2><p>${esc(x.desc)}</p></div><div class="sw ${h.els[x.key].on ? 'on' : ''}" data-hud="${x.key}"></div></div>`).join('')}</div>`;

  const view = $('#h-view');
  const place = () => {
    const k = view.clientWidth / 640;
    view.querySelectorAll('.hel').forEach((b) => {
      const x = HD.items.find((q) => q.key === b.dataset.h), c = h.els[x.key], s = c.scale;
      b.style.transform = `translate(${c.x * (640 - x.w * s) * k}px,${c.y * (360 - x.h * s) * k}px) scale(${s * k})`;
    });
  };
  place();
  new ResizeObserver((_, o) => (view.isConnected ? place() : o.disconnect())).observe(view);
  view.querySelectorAll('.hel').forEach((b) => (b.onpointerdown = (ev) => {
    const x = HD.items.find((q) => q.key === b.dataset.h), c = h.els[x.key], k = view.clientWidth / 640, r = view.getBoundingClientRect();
    const mw = 640 - x.w * c.scale, mh = 360 - x.h * c.scale, ox = (ev.clientX - r.left) / k - c.x * mw, oy = (ev.clientY - r.top) / k - c.y * mh;
    const fit = (v, max) => { const q = max > 0 ? Math.min(1, Math.max(0, v / max)) : 0; return Math.abs(q - 0.5) < 0.012 ? 0.5 : q; }; // aimanté au centre
    view.querySelectorAll('.sel').forEach((q) => q.classList.remove('sel')); b.classList.add('sel');
    b.setPointerCapture(ev.pointerId);
    b.onpointermove = (q) => { c.x = fit((q.clientX - r.left) / k - ox, mw); c.y = fit((q.clientY - r.top) / k - oy, mh); place(); hudSave(); };
    b.onpointerup = b.onpointercancel = () => { b.onpointermove = null; hudSel = x.key; render(); };
  }));
  m.querySelectorAll('[data-hud]').forEach((b) => (b.onclick = () => { const c = h.els[b.dataset.hud]; c.on = !c.on; hudSel = b.dataset.hud; hudSave(); render(); }));
  $('#h-scale').oninput = (q) => { e.scale = +q.target.value; place(); hudSave(); };
  $('#h-back').oninput = (q) => { h.back = +q.target.value; view.style.setProperty('--hb', `rgba(0,0,0,${h.back / 100})`); hudSave(); };
  $('#h-text').oninput = (q) => { h.text = q.target.value.slice(1); view.style.setProperty('--ht', '#' + h.text); hudSave(); };
  $('#h-acc').oninput = (q) => { h.accent = q.target.value.slice(1); view.style.setProperty('--ha', '#' + h.accent); hudSave(); };
  $('#h-reset').onclick = () => { for (const x of HD.items) Object.assign(h.els[x.key], { x: x.x, y: x.y, scale: 1 }); hudSave(); render(); };
  $('#h-style').onchange = (q) => { h.style = +q.target.value; hudSave(); render(); };
  const rv = $('#h-rate-v'); $('#h-rate').oninput = (q) => { h.rate = +q.target.value; if (rv) rv.textContent = h.rate; hudSave(); };
  $('#h-invcount').onclick = () => { h.invCount = !h.invCount; hudSave(); render(); };
  $('#h-editkey').onchange = (q) => { h.editKey = +q.target.value; hudSave(); };
  $('#h-noteimg').onclick = () => { h.noteImg = !h.noteImg; hudSave(); render(); };
  if ($('#h-note')) $('#h-note').oninput = (q) => { h.note = q.target.value; hudSave(); };
  if ($('#h-noteimg-pick')) $('#h-noteimg-pick').onclick = guard(async () => { if (await call('hud:note-image')) { HD = await call('hud:get'); render(); toast('Image ajoutée à la note'); } });
  if ($('#h-noteimg-rm')) $('#h-noteimg-rm').onclick = guard(async () => { await call('hud:note-image:clear'); HD = await call('hud:get'); render(); });
  if ($('#h-inst')) $('#h-inst').onchange = async (q) => { await call('select', q.target.value); await refresh(); };
  if ($('#h-on')) $('#h-on').onclick = guard(async () => { await call('hud:instance', i.id, !!i.hudOff); await refresh(); });
  if ($('#h-old')) $('#h-old').onclick = guard(async () => { const n = await call('hud:disable-old', i.id); toast(`${n} ancien${n > 1 ? 's' : ''} mod${n > 1 ? 's' : ''} HUD désactivé${n > 1 ? 's' : ''}`); await refresh(); });
}
nova.on('pvprp', async (s) => {
  if (s.error) return toast(s.error, true);
  if (!s.done) return;
  toast(`« ${s.name.replace(/\.zip$/, '')} » installé. Active-le en jeu dans Options › Packs de ressources.`);
  await refresh();
});
nova.on('hud:refresh', async () => { if (page === 'hud') { HD = await call('hud:get').catch(() => HD); if (HD) render(); } });
