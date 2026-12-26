#!/usr/bin/env bash
# Puts the website at / and the game (straight from ../mahjong) at /play/.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist && mkdir -p dist/play
cp -r site/. dist/
cp -r ../mahjong/. dist/play/
rm -f dist/play/README.md
v=$(git rev-parse --short=12 HEAD 2>/dev/null || date +%s)
echo "{\"v\":\"$v\",\"at\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}" > dist/play/version.json
