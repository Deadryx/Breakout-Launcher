#!/bin/bash
# Compile les modules du menu Échap. Usage : build.sh <dossier des jars de compilation>
#   mc189.jar (Minecraft 1.8.9 en noms SRG), forge189.jar, mc12111.jar (1.21.11 en noms intermediary), sponge-mixin, fabric-loader
cd "$(dirname "$0")"; L="$(cygpath -m "$1")"; W="$(mktemp -d)"
CP="$L/mc189.jar;$(find "$1" -name "*.jar" ! -name "mc*.jar" -exec cygpath -m {} \; | tr "\n" ";")"
javac -nowarn -encoding UTF-8 --release 8 -proc:none -cp "$CP" -d "$(cygpath -m "$W/a")" $(find src/common src/1.8.9 -name '*.java') || exit 1
javac -nowarn -encoding UTF-8 --release 21 -proc:none -cp "$L/mc12111.jar;$CP" -d "$(cygpath -m "$W/b")" $(find src/common src/1.21.11 -name '*.java') || exit 1
cp src/1.8.9/mcmod.info "$W/a/"; cp src/1.21.11/*.json "$W/b/"
jar cf breakout-1.8.9.jar -C "$(cygpath -m "$W/a")" . && jar cf breakout-1.21.11.jar -C "$(cygpath -m "$W/b")" .
rm -rf "$W"; ls -la *.jar
