// Protection contre Log4Shell (CVE-2021-44228), pour le jeu comme pour les mondes hébergés.
// Le bon correctif dépend de la version de Log4j fournie avec le jeu, pas du numéro de Minecraft (snapshots, loaders).
const fs = require('fs');
const path = require('path');

const config = (msg, filter) => `<?xml version="1.0" encoding="UTF-8"?>
<Configuration status="WARN">
  <Appenders>
    <Console name="SysOut" target="SYSTEM_OUT"><PatternLayout pattern="[%d{HH:mm:ss}] [%t/%level]: ${msg}%n" /></Console>
    <RollingRandomAccessFile name="File" fileName="logs/latest.log" filePattern="logs/%d{yyyy-MM-dd}-%i.log.gz">
      <PatternLayout pattern="[%d{HH:mm:ss}] [%t/%level]: ${msg}%n" />
      <Policies><TimeBasedTriggeringPolicy /><OnStartupTriggeringPolicy /></Policies>
    </RollingRandomAccessFile>
  </Appenders>
  <Loggers>
    <Root level="info">
      <filters><MarkerFilter marker="NETWORK_PACKETS" onMatch="DENY" onMismatch="NEUTRAL" />${filter}</filters>
      <AppenderRef ref="SysOut"/><AppenderRef ref="File"/>
    </Root>
  </Loggers>
</Configuration>
`;
// Avant 2.7, « nolookups » n'existe pas : tout message contenant ${…} est écarté. (?s) : même s'il y a un retour à la ligne.
const OLD = config('%msg', '<RegexFilter regex="(?s).*\\$\\{.*" onMatch="DENY" onMismatch="NEUTRAL"/>');
const MID = config('%msg{nolookups}', '');

/** version : « 2.8.1 », « 2.0-beta9 »… */
function kind(version) {
  const m = /^(\d+)\.(\d+)/.exec(version || '');
  if (!m || +m[1] !== 2) return null;
  const n = +m[2];
  return n < 7 ? 'old' : n < 10 ? 'mid' : n < 16 ? 'flag' : null;
}

/** Arguments JVM à ajouter pour cette version (JSON déjà fusionné avec son loader). */
function args(root, v) {
  const core = (v.libraries || []).find((l) => l.name.startsWith('org.apache.logging.log4j:log4j-core:'));
  const k = kind(core && core.name.split(':')[2]);
  if (!k) return [];
  if (k === 'flag') return ['-Dlog4j2.formatMsgNoLookups=true'];
  const f = path.join(root, 'cache', `log4j-${k}.xml`), data = k === 'old' ? OLD : MID;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  let cur = null;
  try { cur = fs.readFileSync(f, 'utf8'); } catch {}
  if (cur !== data) fs.writeFileSync(f, data);
  return [`-Dlog4j.configurationFile=${f}`];
}
module.exports = { args, kind };
