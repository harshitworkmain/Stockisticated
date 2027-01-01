#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
out=$PWD/build
rm -rf "$out"
mkdir -p "$out"

cp -r src/widgets/gnome "$out/gnome"
cp -r src/core/src "$out/gnome/core"
rm "$out/gnome/core/index.d.ts"
(cd "$out/gnome" && zip -qr ../stockisticated-gnome.zip .)

cp -r src/widgets/plasma "$out/plasma"
# Plasma's JavaScript has no async functions or object spread, so they are compiled away.
npx --yes esbuild@0.25 src/core/src/index.js --bundle --format=esm --target=es2016 --log-level=warning \
  --outfile="$out/plasma/contents/ui/core.mjs"
(cd "$out/plasma" && zip -qr ../stockisticated-kde.plasmoid .)
ls "$out"
