const { Service } = require('./lib/service');
const A = require('./lib/auth');
(async () => {
  const s = new Service(process.argv[2]);
  s.setAccount(A.offlineAccount('NovaTest'));
  const P = (p) => process.stdout.write(`\r${p.label} ${(p.pct*100|0)}%      `);
  const [mc, loader, packs] = [process.argv[3], process.argv[4], (process.argv[5]||'').split(',').filter(Boolean)];
  const r = await s.createInstance({ name: mc+'-'+loader, mc, loader, packs }, P);
  console.log('\nCREATED', JSON.stringify(r));
  const inst = s.inst(r.id);
  console.log('mods:', inst.mods.map(m=>m.slug).join(', '));
  await s.play(r.id, P, (l)=>console.log('[game]', l), (c)=>{console.log('EXIT', c); process.exit(0)});
  setTimeout(()=>{ console.log('still running after 40s -> OK'); s.stop(r.id); setTimeout(()=>process.exit(0),1500); }, 40000);
})().catch(e=>{console.error('\nFAIL', e); process.exit(1)});
