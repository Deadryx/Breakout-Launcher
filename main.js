const { app, BrowserWindow, ipcMain, shell, dialog, Notification, net, clipboard, ClipboardItem, nativeImage } = require('electron');
const path = require('path');
const { Service } = require('./lib/service');
const A = require('./lib/auth');
const D = require('./lib/discord');
const M = require('./lib/mods');
const Sig = require('./lib/signal');
const { Host } = require('./lib/host');
const { Tunnel } = require('./lib/tunnel');
const { Social } = require('./lib/social');
const InGame = require('./lib/ingame');
const Bedrock = require('./lib/bedrock');
const HudMod = require('./lib/hud');
const PvpRp = require('./lib/pvprp');
const { SelfUpdate } = require('./lib/selfupdate');

// Les adresses locales sont échangées chiffrées entre amis : les masquer casserait le jeu en réseau local.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');

let win;
let svc;
let host;
let hostNet, joinNet;
const share = { state: 'off', code: null, error: null, peers: 0 }; // tunnel côté hôte
let joined = { phase: 'off' }; // connexion chez un ami
let social, bridge;
let presence; // Rich Presence Discord
let live = null; // monde solo ouvert depuis le jeu : { inst, port, mc, name }
// Pas de largeImageKey : une clé d'image inexistante fait rejeter toute l'activité par Discord.
const IDLE_PRESENCE = { details: 'Dans le menu', state: 'Breakout Launcher' };

const send = (ch, payload) => win && !win.isDestroyed() && win.webContents.send(ch, payload);
const progress = (task) => (p) => send('progress', { task, ...p });

let updater; // mise à jour du launcher
let hud;     // mod HUD

function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 760, minWidth: 980, minHeight: 640,
    backgroundColor: '#08060d', title: 'Breakout Launcher', icon: path.join(__dirname, 'renderer', 'assets', 'icon.ico'), autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#08060d', symbolColor: '#9a8fc0', height: 36 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

// ───────────── Hébergement ─────────────
const myName = () => (svc.db.account ? svc.db.account.name : '');
/** Monde actuellement ouvert : le solo ouvert en jeu, sinon le serveur hébergé. */
function target() {
  if (live) return live;
  if (host.phase !== 'on') return null;
  const w = host.world(host.id);
  return { port: host.port, mc: w.mc, name: w.name, max: w.max };
}
const hostState = () => ({
  worlds: svc.db.hosted, eula: !!svc.db.settings.eula, ...host.status(), share, join: joined,
  live: live && { inst: live.inst, mc: live.mc, name: live.name },
  invited: social.invited(), invites: social.invites(), canInvite: !!svc.db.account && svc.db.account.type === 'microsoft',
});
function hostChanged() {
  if (!target() && share.state !== 'off') {
    hostNet.close();
    social.endSession();
    Object.assign(share, { state: 'off', code: null, error: null, peers: 0 });
  }
  send('host', hostState());
}
/** Ouvre le monde aux amis : génère un code et attend les connexions. */
async function openShare() {
  const w = target();
  if (!w) throw new Error('Aucun monde n’est ouvert');
  const code = Sig.newCode();
  Object.assign(share, { state: 'connecting', code, error: null, peers: 0 });
  hostChanged();
  let error = null;
  try { await hostNet.run('host', { code, port: w.port, maxPeers: (w.max || 8) + 2, meta: { mc: w.mc, name: w.name, host: myName() } }); } catch (e) { error = e.message; }
  if (share.code !== code) return; // un autre monde a été ouvert entre-temps
  if (error) { hostNet.close(); Object.assign(share, { state: 'error', error }); } else share.state = 'ok';
  hostChanged();
}
/** Le jeu vient d'ouvrir un monde solo (module du menu Échap, ou « Ouvrir au réseau local »). */
async function openLive(inst, port) {
  if (live && live.inst === inst.id && live.port === port) return sharing;
  social.endSession();
  live = { inst: inst.id, port, mc: inst.mc, name: `Monde de ${myName() || 'ton ami'}` };
  return (sharing = openShare());
}
let sharing = Promise.resolve();
function closeLive(id) { if (live && live.inst === id) { live = null; hostChanged(); } }

async function invite(name) {
  await sharing;
  const w = target();
  if (!w) throw new Error('Ouvre d’abord un monde');
  if (share.state === 'error') await (sharing = openShare());
  if (share.state !== 'ok') throw new Error(share.error || 'Le monde n’est pas encore prêt');
  return social.invite(name, { mc: w.mc, getCode: () => share.code });
}
async function join(code) {
  Sig.normalize(code);
  joined = { phase: 'connecting' }; hostChanged();
  try { joined = { ...(await joinNet.run('join', { code })), phase: 'on' }; hostChanged(); } catch (e) { leave(); throw e; }
}
function leave() { joinNet.close(); joined = { phase: 'off' }; hostChanged(); }

// Enveloppe : renvoie {ok, data} / {ok:false, error}
const handle = (name, fn) =>
  ipcMain.handle(name, async (e, ...a) => {
    try { return { ok: true, data: await fn(...a) }; } catch (err) { return { ok: false, error: err.message || String(err) }; }
  });

app.setAppUserModelId('app.breakout.launcher'); // nécessaire aux notifications Windows
app.whenReady().then(() => {
  svc = new Service(process.env.NOVA_ROOT || path.join(app.getPath('appData'), 'BreakoutLauncher'));
  host = new Host(svc, hostChanged, (line) => send('hostlog', line));
  hostNet = new Tunnel((m) => {
    if (m.type === 'peers') share.peers = m.count;
    if (m.type === 'lost') { hostNet.close(); Object.assign(share, { state: 'error', error: 'le tunnel s’est arrêté', peers: 0 }); }
    hostChanged();
  });
  joinNet = new Tunnel((m) => { if (m.type === 'lost') { leave(); send('joinlost'); } });
  social = new Social({
    getAccount: () => svc.freshAccount(),
    onChange: hostChanged,
    onInvite: (i) => {
      send('invite', { id: i.id, from: i.from, mc: i.mc });
      if (win.isDestroyed() || win.isFocused() || !Notification.isSupported()) return;
      const n = new Notification({ title: `${i.from} t’invite à jouer`, body: `Minecraft ${i.mc} — clique pour rejoindre`, icon: path.join(__dirname, 'renderer', 'assets', 'logo.png') });
      n.on('click', () => { if (!win.isDestroyed()) { win.restore(); win.focus(); } });
      n.show();
    },
  });
  // Commandes envoyées par le module du menu Échap
  const playing = () => { const id = [...svc.running.keys()].find((k) => InGame.supported(svc.inst(k))); if (!id) throw new Error('Jeu introuvable'); return svc.inst(id); };
  bridge = new InGame.Bridge({
    'GET /state': () => [share.state, share.state === 'error' ? share.error : share.state === 'ok' ? share.code : '', ...social.invited().map((g) => `${g.name} : ${g.status}`)].join('\n'),
    'POST /open': async (b) => { const p = +b; if (!Number.isInteger(p) || p < 1024 || p > 65535) throw new Error('Port invalide'); await openLive(playing(), p); if (share.state === 'error') throw new Error(share.error); },
    'POST /invite': (b) => invite(b),
  });
  bridge.start();
  social.listen(svc.db.account);
  hud = new HudMod.Hud({
    root: svc.root, settings: () => svc.db.settings, skin: () => svc.skin(),
    setSettings: (p) => svc.setSettings(p),
    onPositions: () => send('hud:refresh'),
  });
  createWindow();
  updater = new SelfUpdate({ root: svc.root, onChange: (s) => send('update', s), idle: () => !svc.running.size && !svc.starting.size && !svc.busy.size && host.phase === 'off' && !bedrock });
  presence = new D.Presence();
  presence.set(IDLE_PRESENCE); // tente de se connecter au Discord local (sans effet s'il n'est pas lancé)
  // À chaque lancement, puis toutes les heures (sans redémarrer tout seul dans ce cas)
  win.webContents.once('did-finish-load', () => { updater.check(true); setInterval(() => updater.check(), 60 * 60 * 1000); });
  win.on('close', (e) => {
    if (host.phase === 'off') return;
    const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Sauvegarder et quitter', 'Annuler'], cancelId: 1, title: 'Monde ouvert', message: 'Ton monde est ouvert aux amis. Quitter le launcher va le sauvegarder et le fermer.' });
    if (r === 1) e.preventDefault();
  });
  win.on('closed', () => app.quit()); // les fenêtres invisibles du tunnel ne doivent pas retenir l'app

  handle('state', () => svc.state());
  handle('versions', () => svc.versions());
  handle('select', (id) => svc.select(id));

  handle('instance:create', (o) => svc.createInstance(o, progress('create')));
  handle('instance:speedrun', () => svc.createSpeedrun(progress('create')));
  handle('pack:import', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Importer un modpack', properties: ['openFile'], filters: [{ name: 'Modpacks', extensions: ['brkt', 'mrpack'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    send('pack:start');
    return svc.importPack(r.filePaths[0], progress('import'));
  });
  handle('pack:export', async (id) => {
    const name = svc.inst(id).name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '') || 'modpack';
    const r = await dialog.showSaveDialog(win, { title: 'Exporter en .brkt', defaultPath: `${name}.brkt`, filters: [{ name: 'Modpack Breakout', extensions: ['brkt'] }] });
    if (r.canceled || !r.filePath) return null;
    return svc.exportPack(id, r.filePath, progress('export'));
  });
  handle('instance:delete', (id) => svc.deleteInstance(id));
  handle('instance:update', (id, p) => svc.updateInstance(id, p));
  handle('instance:folder', (id) => shell.openPath(path.join(svc.root, 'instances', id)));
  handle('instance:packs', (id, packs) => svc.applyPacks(id, packs, progress('packs')));
  handle('instance:slugs', (id, slugs) => svc.installMods(id, slugs, progress('packs')));
  handle('instance:get', (id) => svc.inst(id));

  handle('play', async (id, server) => {
    const inst = svc.inst(id);
    const onLog = (line) => {
      send('log', { id, line });
      const ev = InGame.readLog(line);
      if (ev && ev.open) openLive(inst, ev.open); else if (ev) closeLive(id);
    };
    let over = false;
    // Avant de préparer le HUD : désactive silencieusement les anciens mods HUD doublons (le mod maison les remplace).
    if (!svc.running.has(id) && !svc.starting.has(id) && !inst.hudOff) {
      try { for (const x of (inst.mods || []).filter((x) => x.enabled !== false && M.OLD_HUD.includes(x.slug))) await svc.toggleMod(id, x.file); } catch {}
    }
    const jvm = svc.running.has(id) || svc.starting.has(id) ? [] : [...InGame.prepare(svc.root, inst, bridge), ...await hud.prepare(inst)];
    const warnings = await svc.play(id, progress('play'), onLog, (code, crashed) => {
      over = true;
      hud.closed(id);
      closeLive(id);
      presence.set(IDLE_PRESENCE);
      send('exit', { id, code, crashed });
      if (win && !win.isDestroyed() && svc.db.settings.minimizeOnPlay) { win.restore(); win.focus(); }
    }, (crash) => {
      lastReport = crash.report;
      send('crash', { id, crash });
      // Le jeu couvre peut-être encore l'écran
      if (win.isDestroyed() || win.isFocused() || !Notification.isSupported()) return;
      const n = new Notification({ title: crash.title, body: crash.plan.length ? 'Breakout Launcher peut réparer — clique pour voir.' : 'Clique pour voir l’explication.', icon: path.join(__dirname, 'renderer', 'assets', 'logo.png') });
      n.on('click', () => { if (!win.isDestroyed()) { win.restore(); win.focus(); } });
      n.show();
    }, server, jvm).catch((e) => { if (!svc.running.has(id)) hud.closed(id); throw e; });
    if (over) return warnings;
    presence.set({ details: `Joue à Minecraft ${inst.mc}`, state: inst.name, startTimestamp: Date.now() });
    if (svc.db.settings.minimizeOnPlay) setTimeout(() => !over && win && !win.isDestroyed() && win.minimize(), 4000);
    return warnings;
  });
  let lastReport = null; // seul fichier que la fenêtre peut faire ouvrir
  handle('crash:report', () => { if (lastReport) return shell.openPath(lastReport); });

  handle('crash:repair', (id) => svc.repair(id, progress('task')));

  // Minecraft Bedrock : suivi par son processus, puisque c'est Windows qui le démarre.
  let bedrock = null; // { since, seen }
  const bedrockState = async (force) => ({ editions: await Bedrock.status(force), running: !!bedrock, stats: svc.db.bedrock || null });
  function followBedrock() {
    if (bedrock) return;
    bedrock = { start: Date.now(), last: Date.now(), seen: false };
    const t = setInterval(async () => {
      const on = (await Bedrock.pids()).length > 0, now = Date.now();
      if (on && !bedrock.seen) { bedrock.seen = true; bedrock.last = now; presence.set({ details: 'Joue à Minecraft Bedrock', state: 'Breakout Launcher', startTimestamp: now }); if (svc.db.settings.minimizeOnPlay && !win.isDestroyed()) win.minimize(); }
      if (bedrock.seen && (!on || now - bedrock.last >= 60000)) { svc.bedrockTime(Math.round((now - bedrock.last) / 1000)); bedrock.last = now; }
      if (on || (!bedrock.seen && now - bedrock.start < 90000)) return;
      clearInterval(t);
      const never = !bedrock.seen;
      bedrock = null;
      presence.set(IDLE_PRESENCE);
      send('bedrock', { ...(await bedrockState()), never });
      if (!never && !win.isDestroyed() && svc.db.settings.minimizeOnPlay) win.restore();
    }, 4000);
  }
  handle('bedrock:state', (force) => bedrockState(force));
  handle('bedrock:play', async (key) => { if (!(await Bedrock.pids()).length) await Bedrock.launch(key); followBedrock(); return bedrockState(); });
  handle('bedrock:join', async (key, addr) => { const u = Bedrock.joinUrl(key, addr); if (!(await Bedrock.status()).find((e) => e.key === key).installed) throw new Error('Minecraft Bedrock n’est pas installé'); await shell.openExternal(u); followBedrock(); return bedrockState(); });
  handle('bedrock:store', (key) => shell.openExternal(Bedrock.storeUrl(key)));
  handle('bedrock:import', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Importer dans Minecraft Bedrock', properties: ['openFile'], filters: [{ name: 'Contenu Bedrock', extensions: ['mcpack', 'mcworld', 'mcaddon', 'mctemplate'] }] });
    if (r.canceled || !r.filePaths[0]) return false;
    const err = await shell.openPath(r.filePaths[0]);
    if (err) throw new Error(err);
    followBedrock();
    return true;
  });
  handle('backup:list', (id) => svc.backups(id));
  handle('backup:now', (id) => svc.backupNow(id, progress('task')));
  handle('backup:restore', (id, w, s) => svc.backupRestore(id, w, s, progress('task')));
  handle('backup:remove', (id, w, s) => svc.backupRemove(id, w, s));
  handle('updates:check', (id) => svc.updatesCheck(id));
  handle('updates:apply', (id, files) => svc.updatesApply(id, files, progress('task')));
  handle('updates:rollback', (id) => svc.updatesRollback(id));
  handle('instance:duplicate', (id, o) => svc.duplicate(id, o, progress('task')));
  handle('modrinth:list', () => svc.modrinthList());
  handle('modrinth:import', (p) => svc.modrinthImport(p, progress('task')));
  handle('shots:list', () => svc.shots());
  handle('shots:copy', (id, f) => { const i = nativeImage.createFromPath(svc.shotPath(id, f)); if (i.isEmpty()) throw new Error('Image illisible'); return clipboard.write([new ClipboardItem({ 'image/png': new Blob([i.toPNG()], { type: 'image/png' }) })]); });
  handle('shots:show', (id, f) => shell.showItemInFolder(svc.shotPath(id, f)));
  handle('shots:trash', (id, f) => shell.trashItem(svc.shotPath(id, f)));
  handle('copy', (t) => clipboard.writeText(String(t).slice(0, 20000)));
  handle('skin', () => svc.skin());
  handle('java:list', () => svc.javaList());
  handle('instance:image', async (id) => {
    const r = await dialog.showOpenDialog(win, { title: 'Choisir une image ou un GIF', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }] });
    if (r.canceled || !r.filePaths[0]) return false;
    svc.setImage(id, r.filePaths[0]);
    return true;
  });
  handle('instance:image:clear', (id) => svc.clearImage(id));
  handle('hero:image', async () => {
    const r = await dialog.showOpenDialog(win, { title: "Image d'accueil (derrière le bouton Jouer)", properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }] });
    if (r.canceled || !r.filePaths[0]) return false;
    svc.setHeroImage(r.filePaths[0]);
    return true;
  });
  handle('hero:image:clear', () => svc.clearHeroImage());
  handle('server:add', (h) => svc.addServer(h));
  handle('server:remove', (h) => svc.removeServer(h));

  handle('host:state', hostState);
  handle('host:saves', (id) => host.saves(id));
  handle('host:eula', (v) => svc.setSettings({ eula: !!v }));
  handle('host:create', (o) => host.create(o));
  handle('host:remove', (id) => host.remove(id));
  handle('host:export', (id) => host.exportSolo(id));
  handle('host:start', async (id) => {
    if (live) throw new Error('Un monde solo est déjà ouvert aux amis');
    await host.start(id, progress('host'));
    await (sharing = openShare());
  });
  handle('host:share', () => (sharing = openShare()));
  handle('host:invite', invite);
  handle('invite:accept', async (id) => { await join(await social.accept(id)); social.dismiss(id); });
  handle('invite:dismiss', (id) => social.dismiss(id));
  handle('host:stop', () => host.stop());
  handle('host:cmd', (l) => host.command(l));
  handle('host:kick', (n) => host.kick(n));
  handle('join:connect', join);
  handle('join:leave', leave);
  handle('stop', (id) => svc.stop(id));

  handle('mods:search', async ({ source, q, id, offset, kind }) => {
    const inst = svc.inst(id);
    const CF_CLASS = { mods: 6, rp: 12, sh: 6552 };
    if (source === 'curseforge') return M.cfSearch({ q, mc: inst.mc, loader: kind === 'mods' ? inst.loader : undefined, offset, key: svc.db.settings.curseforgeKey, classId: CF_CLASS[kind] || 6 });
    if (kind === 'rp' || kind === 'sh') return M.mrSearch({ q, mc: inst.mc, type: kind === 'sh' ? 'shader' : 'resourcepack', offset });
    return M.mrSearch({ q, mc: inst.mc, loader: inst.loader, offset });
  });
  handle('hud:get', () => ({ items: HudMod.ITEMS, styles: HudMod.STYLES, editKeys: HudMod.EDIT_KEYS, hud: hud.get(), hasNoteImage: hud.hasNoteImage(), ok: Object.fromEntries(svc.db.instances.map((i) => [i.id, HudMod.supported(i)])) }));
  handle('hud:set', (h) => { svc.setSettings({ hud: HudMod.clean(h) }); hud.changed(); });
  handle('hud:instance', (id, on) => { svc.inst(id).hudOff = !on; svc.save(); });
  handle('hud:note-image', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Image pour la note HUD', filters: [{ name: 'PNG', extensions: ['png'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths.length) return false;
    hud.setNoteImage(r.filePaths[0]);
    return true;
  });
  handle('hud:note-image:clear', () => { hud.setNoteImage(null); return true; });
  handle('hud:disable-old', async (id) => {
    const inst = svc.inst(id), bad = (inst.mods || []).filter((x) => x.enabled !== false && M.OLD_HUD.includes(x.slug));
    for (const x of bad) await svc.toggleMod(id, x.file);
    return bad.length;
  });
  handle('pvprp:open', (id) => {
    svc.inst(id);
    PvpRp.open({
      dir: path.join(svc.root, 'instances', id, 'resourcepacks'), tmp: path.join(svc.root, 'cache', 'pvprp'), parent: win,
      onState: (s) => send('pvprp', { id, ...s }),
      onAdd: (file, title) => {
        const i = svc.inst(id);
        i.resourcepacks = (i.resourcepacks || []).filter((x) => x.file !== file);
        i.resourcepacks.push({ source: 'pvprp', id: file, slug: file, title, file });
        svc.save();
      },
    });
  });
  handle('rp:install', (id, ref) => svc.installPack(id, ref));
  handle('rp:remove', (id, file) => svc.removePack(id, file));
  handle('sh:install', (id, ref) => svc.installPack(id, ref, 'shaderpacks'));
  handle('sh:remove', (id, file) => svc.removePack(id, file, 'shaderpacks'));
  handle('content:sync', (id) => svc.syncContent(id));
  handle('mods:env', (id) => svc.ensureModEnv(id));
  handle('mods:install', (id, ref) => svc.installMod(id, ref));
  handle('mods:remove', (id, file) => svc.removeMod(id, file));
  handle('mods:toggle', (id, file) => svc.toggleMod(id, file));

  handle('settings:set', (p) => svc.setSettings(p));
  const setAccount = (a) => { svc.setAccount(a); social.endSession(); social.listen(a); };
  handle('auth:offline', (name) => setAccount(A.offlineAccount(name)));
  handle('auth:microsoft', async () => setAccount(await A.loginMicrosoft(BrowserWindow, win)));
  handle('auth:logout', () => setAccount(null));
  handle('discord:configured', () => D.configured());
  handle('discord:login', async () => { const d = await D.login(BrowserWindow, win); svc.setDiscord(d); return d; });
  handle('discord:logout', () => { svc.setDiscord(null); return true; });
  handle('open', (url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });

  // Couleurs des boutons natifs (réduire / agrandir / fermer) suivant le thème choisi.
  handle('window:overlay', (o) => {
    if (win && !win.isDestroyed() && o && /^#[0-9a-fA-F]{6}$/.test(o.color || '') && /^#[0-9a-fA-F]{6}$/.test(o.symbolColor || '')) {
      try { win.setTitleBarOverlay({ color: o.color, symbolColor: o.symbolColor, height: 36 }); } catch {}
    }
    return true;
  });

  handle('update:state', () => updater.state());
  handle('update:check', async () => { await updater.check(); return updater.state(); });
  handle('update:install', () => { updater.install(); return true; });
  handle('update:later', () => updater.later());
});

app.on('window-all-closed', () => app.quit());
// Le serveur est toujours arrêté proprement (monde sauvegardé) avant de quitter.
app.on('before-quit', (e) => {
  if (hud) hud.stop();
  if (!host || !host.child) return;
  e.preventDefault();
  host.stop().then(() => app.quit());
});
