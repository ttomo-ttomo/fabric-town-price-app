"""PR 9: Map に重ねる浸水想定区域の GeoJSON を作る。

町の中心点は Ontology（dim_town の center_lat / center_lon）のレイヤーで出すので、ここでは作らない。
浸水想定区域は浸水深区分（1〜3）ごとに 1 つの形にまとめ、簡略化して Files/map/ に書く。町の中心点も GeoJSON にして置く。
"""
from __future__ import annotations

import json

import geopandas as gpd
import pandas as pd

MAP_FILE = "map/flood_depth_band.geojson"
TOWN_FILE = "map/town_points.geojson"
TOWN_COLS = ["town_code", "city_name", "town_name", "flood_ratio", "depth_band", "exposure_class", "n_all_tx"]
SIMPLIFY_DEG = 0.0001  # 約 10m。地図の表示用なので形を少し粗くして、ファイルを小さくする
BAND_LABEL = {1: "0.5m未満", 2: "0.5〜3m", 3: "3m以上"}


def build_flood_geojson(flood: gpd.GeoDataFrame) -> dict:
    """raw_flood（depth_band 列つき）→ 浸水深区分ごとに 1 地物の GeoJSON（辞書）。"""
    g = flood[["depth_band", "geometry"]].copy()
    g = g[g["depth_band"].isin(BAND_LABEL)]
    g["geometry"] = g.geometry.make_valid()
    rows = []
    for band, part in g.groupby("depth_band"):
        geom = part.geometry.union_all().simplify(SIMPLIFY_DEG, preserve_topology=True)
        rows.append({"depth_band": int(band), "depth_band_label": BAND_LABEL[int(band)], "geometry": geom})
    out = gpd.GeoDataFrame(rows, geometry="geometry", crs=flood.crs or "EPSG:6668").to_crs("EPSG:4326")
    return json.loads(out.to_json(ensure_ascii=False))


def build_town_points(town: pd.DataFrame) -> dict:
    """dim_town → 町の中心点（center_lon / center_lat）の GeoJSON（辞書）。Maps が Ontology を直接読めないときの代わり。"""
    t = town.dropna(subset=["center_lat", "center_lon"])
    cols = [c for c in TOWN_COLS if c in t.columns]
    g = gpd.GeoDataFrame(t[cols].reset_index(drop=True),
                         geometry=gpd.points_from_xy(t["center_lon"], t["center_lat"]), crs="EPSG:6668")
    return json.loads(g.to_crs("EPSG:4326").to_json(ensure_ascii=False))


def run_map(lh, read_table=None, put=None) -> dict[str, int]:
    """raw_flood を読み、Files/map/flood_depth_band.geojson を書く。"""
    from flood_price.overlay import from_wkt

    if read_table is None:
        from deltalake import DeltaTable

        def read_table(name: str) -> pd.DataFrame:
            return DeltaTable(lh.table(name), storage_options=lh.storage_options or None).to_pandas()

    if put is None:
        import notebookutils

        def put(path: str, text: str) -> None:
            notebookutils.fs.put(path, text, True)

    flood = from_wkt(read_table("raw_flood"))
    fc = build_flood_geojson(flood)
    text = json.dumps(fc, ensure_ascii=False)
    put(lh.files(MAP_FILE), text)
    pts = build_town_points(read_table("dim_town"))
    put(lh.files(TOWN_FILE), json.dumps(pts, ensure_ascii=False))
    print(f"{TOWN_FILE}: {len(pts['features'])} 点")
    print(f"{MAP_FILE}: {len(fc['features'])} 地物, {len(text) / 1e6:.1f} MB")
    return {"map_flood_features": len(fc["features"]), "map_town_points": len(pts["features"])}
