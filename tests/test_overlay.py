"""overlay（PR 5）のテスト。町と浸水想定区域の偽データ（平面直角座標で作って緯度経度に直す）。"""
import geopandas as gpd
import pandas as pd
import pytest
from shapely.geometry import box

from flood_price import ingest as ig
from flood_price import overlay as ov

PLANE = "EPSG:6675"


def _geo(df, geoms):
    return gpd.GeoDataFrame(df, geometry=geoms, crs=PLANE).to_crs("EPSG:6668")


# 100m × 100m の町を横に 4 つ並べる: A | B | C | D。E は D と角だけで接する
TOWN = _geo(
    pd.DataFrame({"town_code": list("ABCDE"), "area_m2": [10000.0] * 5}),
    [box(0, 0, 100, 100), box(100, 0, 200, 100), box(200, 0, 300, 100), box(300, 0, 400, 100),
     box(400, 100, 500, 200)],
)
# 庄内川: A の全部が 0.5〜3m、B の左半分が 3m以上。矢田川: A の左 30m が 0.5m未満（庄内川と重なる）。C の 5% が 0.5m未満
FLOOD = _geo(
    pd.DataFrame({"river_code": ["R1", "R1", "R2", "R2"], "river_name": ["庄内川", "庄内川", "矢田川", "矢田川"],
                  "manager_code": "85", "manager_name": "中部地方整備局", "depth_band": [2, 3, 1, 1]}),
    [box(0, 0, 100, 100), box(100, 0, 150, 100), box(0, 0, 30, 100), box(200, 0, 205, 100)],
)


def test_overlay_flood_deeper_wins_and_classes():
    exp, whole = ov.overlay_flood(TOWN, FLOOD)
    w = whole.set_index("town_code")
    # A: 庄内川 0.5〜3m が全面、矢田川 0.5m未満と重なる → 深いほう（区分 2）が 100%
    assert w.loc["A", "flood_ratio"] == pytest.approx(1.0, abs=1e-3)
    assert w.loc["A", "ratio_band2"] == pytest.approx(1.0, abs=1e-3) and w.loc["A", "ratio_band1"] == pytest.approx(0, abs=1e-3)
    assert w.loc["A", "depth_band"] == 2 and w.loc["A", "exposure_class"] == "区域にかかる"
    assert w.loc["B", "depth_band"] == 3 and w.loc["B", "ratio_band3"] == pytest.approx(0.5, abs=1e-3)
    assert w.loc["C", "exposure_class"] == "わずか"  # 5%
    assert w.loc["D", "depth_band"] == 0 and w.loc["D", "exposure_class"] == "区域外"
    # 町×河川: A には 2 河川、それぞれ自分の河川の中で数える
    e = exp.set_index(["town_code", "river_code"])
    assert e.loc[("A", "R2"), "flood_ratio"] == pytest.approx(0.3, abs=1e-3) and e.loc[("A", "R2"), "depth_band"] == 1
    assert e.loc[("A", "R1"), "depth_band"] == 2
    assert ("D", "R1") not in e.index


def test_dim_river_counts_only_exposed_towns():
    exp, _ = ov.overlay_flood(TOWN, FLOOD)
    r = ov.build_dim_river(FLOOD, exp).set_index("river_code")
    assert r.loc["R1", "n_towns_exposed"] == 2  # A・B
    assert r.loc["R2", "n_towns_exposed"] == 1  # A（C は 5% なので数えない）


def test_adjacent_excludes_corner_touch():
    adj = ov.build_adjacent(TOWN)
    pairs = set(zip(adj["town_code"], adj["adjacent_town_code"]))
    assert {("A", "B"), ("B", "A"), ("B", "C"), ("C", "D")} <= pairs
    assert ("D", "E") not in pairs and ("A", "C") not in pairs
    assert adj.loc[(adj.town_code == "A") & (adj.adjacent_town_code == "B"), "shared_border_m"].iloc[0] == pytest.approx(100, rel=0.05)


def test_build_stations_primary_and_tiebreak():
    fact = pd.DataFrame({
        "tx_id": [f"t{i}" for i in range(7)],
        "town_code": ["A", "A", "A", "B", "B", None, "C"],
        "station_name": ["甲", "甲", "乙", "乙", "丙", "甲", ""],
        "station_minutes": pd.array([5, 7, 3, 12, 8, 1, 2], dtype="Int64"),
    })
    st, rel = ov.build_stations(fact)
    p = rel[rel.is_primary].set_index("town_code")["station_key"]
    assert p["A"] == "甲"
    assert p["B"] == "丙"  # 同数なら駅距離の中央値が短いほう
    assert "C" not in p.index  # 駅名が空の取引しかない町は駅なし
    s = st.set_index("station_key")
    assert s.loc["甲", "n_tx"] == 2 and s.loc["甲", "n_towns_primary"] == 1  # 町に結びつかない取引は数えない
    assert rel.loc[(rel.town_code == "A") & (rel.station_key == "甲"), "share"].iloc[0] == pytest.approx(0.6667, abs=1e-4)


def test_run_overlay_roundtrip(tmp_path):
    pytest.importorskip("deltalake")
    lh = ig.Lakehouse(str(tmp_path))
    ig.write_table(TOWN.assign(town_name=list("ABCDE")), lh, "dim_town")
    ig.write_table(FLOOD, lh, "raw_flood")
    ig.write_table(pd.DataFrame({"tx_id": ["t1"], "town_code": ["A"], "station_name": ["甲"],
                                 "station_minutes": pd.array([5], dtype="Int64")}), lh, "fact_tx")
    r = ov.run_overlay(lh)
    assert r["dim_town"] == 5 and r["dim_river"] == 2 and r["dim_station"] == 1
    assert r["dim_depth_band"] == 4
    # 2 回目も通り、dim_town の浸水の列は二重にならない
    r2 = ov.run_overlay(lh)
    assert r2 == r
    from deltalake import DeltaTable
    d = DeltaTable(lh.table("dim_town")).to_pandas()
    assert list(d.columns).count("flood_ratio") == 1 and d["geometry_wkt"].str.startswith("POLYGON").all()


def test_dim_depth_band_covers_town_bands():
    d = ov.build_dim_depth_band()
    assert d["depth_band_key"].tolist() == [0, 1, 2, 3]
    assert d.set_index("depth_band_key").loc[3, "depth_band_label"] == "3m以上"
    # 町の代表浸水深区分（区域外は 0）はすべてこの表のキーにある
    exp, whole = ov.overlay_flood(TOWN, FLOOD)
    assert set(whole["depth_band"].astype(int)) <= set(d["depth_band_key"])
