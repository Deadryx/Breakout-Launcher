// Mémoire conseillée pour une instance, en Mo.
const os = require('os');
const minor = (mc) => { const m = /^1\.(\d+)/.exec(mc); return m ? +m[1] : 99; };
const MB = 1048576;

function advise(inst, total = Math.round(os.totalmem() / MB)) {
  const n = (inst.mods || []).filter((m) => m.enabled !== false).length;
  let ram = minor(inst.mc) >= 17 ? 3072 : 2048;
  if (n) ram += n <= 20 ? 1024 : n <= 80 ? 2048 : n <= 180 ? 4096 : 6144;
  if ((inst.shaderpacks || []).length) ram += 1024;
  return Math.max(1024, Math.min(ram, Math.floor((total * 0.6) / 512) * 512));
}
const free = () => Math.round(os.freemem() / MB);
module.exports = { advise, free, minor };
