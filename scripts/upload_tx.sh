#!/usr/bin/env bash
# 取引価格の静止点（土地: data/raw/tx_land/*.zip、土地と建物: data/raw/tx_house/*.zip）を、
# Lakehouse の Files/raw/tx_land/・Files/raw/tx_house/ に置く（specs/004）。
# 何度実行してもよい（同じ名前は上書き）。
#   bash scripts/upload_tx.sh [ワークスペース名] [Lakehouse 名]
set -euo pipefail
WS="${1:-fabric-flood-price-iq}"
LH="${2:-lh_flood_price}"
ROOT="${WS}.Workspace/${LH}.Lakehouse/Files/raw"
cd "$(dirname "$0")/.."
fab mkdir "$ROOT" 2>/dev/null || true
for kind in tx_land tx_house; do
  fab mkdir "$ROOT/$kind" 2>/dev/null || true
  for f in data/raw/$kind/*.zip; do
    echo "upload: $f"
    fab cp "$f" "$ROOT/$kind/" -f
  done
done
