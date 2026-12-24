# Breakout Launcher
Launcher Minecraft (Electron). Lancer : double-clic sur `Breakout.bat` (ou `npm install` puis `npm start`). Nécessite Node.js.
- Versions Mojang (1.21.11, 1.8.9, toutes les autres), loaders Vanilla / Fabric / Forge, Java Mojang téléchargé automatiquement.
- Packs : Optimisation, HUD, Shaders, Utilitaires. Mods : Modrinth (sans clé) + CurseForge (clé API gratuite dans Paramètres).
- Modpacks (`lib/packs.js`) : import `.mrpack` (Modrinth) et `.brkt`, export `.brkt` depuis Modifier l'instance. Un `.brkt` est un zip avec `brkt.json` (version, loader, liens et empreintes des fichiers) et `overrides/` (réglages, mods introuvables en ligne).
- Compte : Microsoft (fenêtre officielle) ou hors-ligne.
- Héberger : ouvre un monde à ses amis avec un code, sans mod ni port à ouvrir. Serveur officiel Mojang en local (`lib/host.js`) + tunnel P2P WebRTC chiffré (`renderer/net.js`, `lib/tunnel.js`). La mise en relation passe par un relais ntfy public, messages chiffrés (`lib/signal.js`).
- Menu Échap : `ingame/` contient notre module « Inviter des amis » (1.8.9 Forge, 1.21.11 Fabric), ajouté au lancement par `lib/ingame.js`. Ailleurs, « Ouvrir au réseau local » est détecté dans les logs. Recompiler : `ingame/build.sh`.
- Invitations par pseudo : `lib/social.js` (comptes Microsoft, identité prouvée par Mojang des deux côtés).
