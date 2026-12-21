"""mapdata（PR 9）のテスト。"""
import geopandas as gpd
import pandas as pd
from shapely.geometry import box

from flood_price import mapdata as md
from flood_price.town import from_wkt  # noqa: F401

FLOOD = gpd.GeoDataFrame(
    pd.DataFrame({"depth_band": [1, 2, 2, 3, 9]}),
    geometry=[box(136.9, 35.1, 136.91, 35.11), box(136.91, 35.1, 136.92, 35.11),
              box(136.92, 35.1, 136.93, 35.11), box(136.93, 35.1, 136.94, 35.11),
              box(136.94, 35.1, 136.95, 35.11)],
    crs="EPSG:6668",
)

TOWN = pd.DataFrame({"town_code": ["A", "B", "C"], "town_name": ["a", "b", "c"],
                     "center_lat": [35.1, 35.2, None], "center_lon": [136.9, 137.0, None]})


def test_one_feature_per_depth_band():
    fc = md.build_flood_geojson(FLOOD)
    props = [f["properties"] for f in fc["features"]]
    assert [p["depth_band"] for p in props] == [1, 2, 3]  # 想定外の 9 は入れない
    assert props[1]["depth_band_label"] == "0.5〜3m"
    assert fc["features"][1]["geometry"]["type"] in ("Polygon", "MultiPolygon")


def test_run_map_writes_file():
    class LH:
        def files(self, p):
            return "Files/" + p

    saved = {}
    out = md.run_map(LH(), read_table=lambda n: TOWN if n == "dim_town" else FLOOD.assign(geometry=FLOOD.geometry.to_wkt()).rename(columns={"geometry": "geometry_wkt"}),
                     put=lambda p, t: saved.update({p: t}))
    assert out["map_flood_features"] == 3 and out["map_town_points"] == 2
    assert "Files/map/flood_depth_band.geojson" in saved
    assert "Files/map/town_points.geojson" in saved

