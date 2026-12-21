"""publish のテスト。SQL にはつながず、書き込む表の組み立てだけ見る（specs/004）。"""
import numpy as np
import pandas as pd

from flood_price import publish as pb

TOWN = pd.DataFrame({"town_code": ["A", "B"], "city_code": ["1", "1"], "city_name": ["市", "市"],
                     "town_name": ["a", "b"], "flood_ratio": [0.5, np.nan], "depth_band": [2, 0],
                     "ratio_band1": [0.0, 0.0], "ratio_band2": [0.5, 0.0], "ratio_band3": [0.0, 0.0],
                     "center_lat": [35.1234567, 35.2], "center_lon": [136.9, 137.0],
                     "exposure_class": ["区域にかかる", "区域外"], "geometry_wkt": ["x", "y"],
                     "population": [120, 0], "households": [50, 0], "age65": pd.array([30, pd.NA], dtype="Int64"),
                     "age_hidden": [False, True], "n_res_land": [3, 0], "n_res_house": [4, 1], "n_all_tx": [9, 2]})


def test_town_has_stable_ids_and_no_geometry():
    t = pb.app_town(TOWN)
    assert "geometry_wkt" not in t.columns and t["id"].is_unique
    assert t["id"].tolist() == pb.app_town(TOWN)["id"].tolist()  # 何度作っても同じ
    assert t.loc[1, "flood_ratio"] is None  # NaN は NULL にする
    assert t.loc[1, "age65"] is None and bool(t.loc[1, "age_hidden"])
    assert list(t.columns) == ["id", *pb.APP_TOWN_COLS]
    assert "compare_status" not in t.columns and "n_tx_valid" not in t.columns  # 価格の比較の列は外した


def test_town_center_is_rounded_and_ratios_become_percent():
    t = pb.app_town(TOWN)
    assert t.loc[0, "center_lat"] == 35.123457
    assert t.loc[0, "flood_ratio"] == 50.0 and t.loc[0, "ratio_band2"] == 50.0


def test_town_carries_the_primary_station_from_the_relationship():
    rel = pd.DataFrame({"town_code": ["A", "A"], "station_key": ["徳重", "鳴海"], "is_primary": [True, False]})
    out = pb.app_town(TOWN, rel).set_index("town_code")["primary_station"]
    assert out["A"] == "徳重" and out["B"] is None


def test_res_band_is_percent_and_has_one_row_per_band_and_comparison():
    band = pd.DataFrame({"band": [0, 3, 3], "comparison": [None, "all", "station"],
                         "n_res_land": [10, 2, 2], "n_res_house": [5, 1, 1], "n_all": [30, 6, 6],
                         "share": [0.5, 0.5, 0.6], "ref_share": [None, 0.5, 0.55],
                         "diff": [None, 0.0, 0.05], "diff_low": [None, -0.1234, -0.02], "diff_high": [None, 0.1, 0.12],
                         "n_towns": pd.array([4, 1, 1], dtype="Int64"), "n_ref_towns": pd.array([pd.NA, 4, 2], dtype="Int64")})
    out = pb.app_res_band(band)
    assert out["id"].is_unique and list(out["comparison"]) == ["", "all", "station"]
    assert out.loc[1, "diff_low"] == -12.34 and out.loc[2, "share"] == 60.0
    assert out.loc[0, "diff"] is None and out.loc[0, "n_ref_towns"] is None


def test_people_band_keeps_allocated_decimals():
    pe = pd.DataFrame({"band": [3, 3], "method": ["area", "whole"], "population": [123.456, 300.0],
                       "households": [50.04, 120.0], "age65": [30.06, 90.0], "share65": [0.2435, None],
                       "n_towns": [2, 1], "n_age_hidden_towns": [0, 0]})
    out = pb.app_people_band(pe)
    assert out.loc[0, "population"] == 123.5 and out.loc[0, "share65"] == 24.35 and out.loc[1, "share65"] is None
    assert out["id"].is_unique


def test_year_tables():
    y = pd.DataFrame({"town_code": ["A", "A"], "trade_year": [2025, 2026], "kind": ["土地", "土地"],
                      "n_res": [1, 0], "n_all": [2, 1], "provisional": [False, True]})
    t = pb.app_town_year(y)
    assert t["id"].is_unique and list(t.columns) == ["id", *pb.TOWN_YEAR_COLS]
    r = pb.app_res_year(y.drop(columns="town_code").assign(band=3))
    assert list(r.columns) == ["id", *pb.RES_YEAR_COLS]


EXPOSURE = pd.DataFrame({"town_code": ["A", "A"], "river_code": [8505080001, 8505080079], "flood_area_m2": [1.0, 2.0],
                         "flood_ratio": [0.999026, 0.952841], "depth_band": [2, 2],
                         "ratio_band1": [0.002237, 0.351138], "ratio_band2": [0.962091, 0.601703], "ratio_band3": [0.034699, 0.0]})
RIVER = pd.DataFrame({"river_code": ["8505080001", "8505080079"], "river_name": ["庄内川", "八田川"]})
ADJ = pd.DataFrame({"town_code": ["A", "B", "A"], "adjacent_town_code": ["B", "A", "Z"], "shared_border_m": [652.94, 652.94, 10.0]})
STATION = pd.DataFrame({"town_code": ["A", "A"], "station_key": ["味美(名鉄)", "味鋺"], "n_tx": [20, 2],
                        "share": [0.8333, 0.0833], "median_minutes": [14.5, np.nan], "rank": [1, 2], "is_primary": [True, False]})


def test_town_river_is_percent_with_the_river_name():
    r = pb.app_town_river(EXPOSURE, RIVER)
    assert list(r.columns) == ["id", *pb.TOWN_RIVER_COLS] and r["id"].is_unique
    assert list(r["river_name"]) == ["庄内川", "八田川"] and list(r["river_code"]) == ["8505080001", "8505080079"]
    assert r.loc[0, "flood_ratio"] == 99.9 and r.loc[0, "ratio_band1"] == 0.22 and r.loc[1, "ratio_band3"] == 0.0
    assert r["id"].tolist() == pb.app_town_river(EXPOSURE, RIVER)["id"].tolist()


def test_town_border_keeps_only_towns_in_the_town_table():
    b = pb.app_town_border(ADJ, ["A", "B"])
    assert list(b.columns) == ["id", *pb.TOWN_BORDER_COLS] and len(b) == 2  # Z は町の表に無いので外す
    assert b.loc[0, "shared_border_m"] == 652.9 and b["id"].is_unique


def test_town_station_is_percent_and_keeps_missing_minutes():
    s = pb.app_town_station(STATION)
    assert list(s.columns) == ["id", *pb.TOWN_STATION_COLS]
    assert s.loc[0, "share"] == 83.33 and s.loc[1, "median_minutes"] is None and s.loc[0, "rank"] == 1
    assert bool(s.loc[0, "is_primary"]) and not bool(s.loc[1, "is_primary"])


TOWN_PRICE = pd.DataFrame({"town_code": ["A", "A"], "kind": ["土地", "土地と建物"], "n_tx": [5, 3],
                           "median": pd.array([300, pd.NA], dtype="Int64"), "p25": pd.array([200, pd.NA], dtype="Int64"),
                           "p75": pd.array([400, pd.NA], dtype="Int64")})
BORDER_PRICE = pd.DataFrame({"town_code": ["A", "B"], "kind": ["土地", "土地"], "n_tx": [5, 5], "n_towns": [2, 1],
                             "median": pd.array([800, 300], dtype="Int64"), "p25": pd.array([700, 200], dtype="Int64"),
                             "p75": pd.array([1000, 400], dtype="Int64")})
BASIN_PRICE = pd.DataFrame({"kind": ["土地", "土地と建物"], "n_tx": [10, 3], "n_towns": [3, 1],
                            "median": pd.array([550, pd.NA], dtype="Int64"), "p25": pd.array([300, pd.NA], dtype="Int64"),
                            "p75": pd.array([800, pd.NA], dtype="Int64")})


def test_town_price_joins_the_town_and_its_touching_towns():
    t = pb.app_town_price(TOWN_PRICE, BORDER_PRICE)
    assert list(t.columns) == ["id", *pb.TOWN_PRICE_COLS] and t["id"].is_unique
    by = t.set_index(["town_code", "kind"])
    a = by.loc[("A", "土地")]
    assert a["n_tx"] == 5 and a["median"] == 300 and a["border_n_tx"] == 5 and a["border_median"] == 800
    h = by.loc[("A", "土地と建物")]  # 接する町に取引がない組: 接する町の件数は 0、価格は NULL
    assert h["n_tx"] == 3 and h["median"] is None and h["border_n_tx"] == 0 and h["border_median"] is None
    b = by.loc[("B", "土地")]  # その町に取引がなく、接する町にだけある組
    assert b["n_tx"] == 0 and b["median"] is None and b["border_median"] == 300 and b["border_n_towns"] == 1
    assert t["id"].tolist() == pb.app_town_price(TOWN_PRICE, BORDER_PRICE)["id"].tolist()


def test_basin_price_keeps_missing_medians():
    s = pb.app_basin_price(BASIN_PRICE)
    assert list(s.columns) == ["id", *pb.BASIN_PRICE_COLS] and s["id"].is_unique
    assert s.loc[0, "median"] == 550 and s.loc[1, "median"] is None


def test_run_publish_writes_the_ten_tables():
    written = {}

    class Conn:
        def close(self):
            pass

    tables = {
        "dim_town": TOWN,
        "rel_town_station": STATION,
        "agg_town_year": pd.DataFrame({"town_code": ["A"], "trade_year": [2025], "kind": ["土地"], "n_res": [1],
                                       "n_all": [2], "provisional": [False]}),
        "agg_res_band": pd.DataFrame({c: [None] for c in pb.RES_BAND_COLS}).assign(band=0),
        "agg_res_year": pd.DataFrame({"band": [0], "trade_year": [2025], "kind": ["土地"], "n_res": [1], "n_all": [2],
                                      "provisional": [False]}),
        "agg_people_band": pd.DataFrame({c: [0] for c in pb.PEOPLE_BAND_COLS}).assign(method="area", share65=None),
        "exposure": EXPOSURE,
        "dim_river": RIVER,
        "rel_town_adjacent": ADJ,
        "agg_town_price": TOWN_PRICE,
        "agg_border_price": BORDER_PRICE,
        "agg_basin_price": BASIN_PRICE,
    }
    orig = pb.write_app_table
    pb.write_app_table = lambda conn, name, df: written.setdefault(name, len(df))
    try:
        out = pb.run_publish(None, connect_fn=Conn, read_table=tables.__getitem__)
    finally:
        pb.write_app_table = orig
    assert set(written) == {"Towns", "TownYears", "ResBands", "ResYears", "PeopleBands",
                            "TownRivers", "TownBorders", "TownStations", "TownPrices", "BasinPrices"}
    assert out["app_Towns"] == 2 and out["app_TownRivers"] == 2 and out["app_TownBorders"] == 2 and out["app_TownStations"] == 2
    assert out["app_TownPrices"] == 3 and out["app_BasinPrices"] == 2


def test_no_top_level_name_is_defined_in_two_modules():
    """Notebook は全モジュールを同じ名前空間に並べる。同じ名前を 2 つのモジュールで定義すると、後のものが前のものを黙って置き換える。"""
    import ast
    import collections
    import pathlib

    owner = collections.defaultdict(list)
    for f in sorted(pathlib.Path(pb.__file__).parent.glob("*.py")):
        for node in ast.parse(f.read_text()).body:
            names = []
            if isinstance(node, (ast.FunctionDef, ast.ClassDef)):
                names = [node.name]
            elif isinstance(node, ast.Assign):
                names = [t.id for t in node.targets if isinstance(t, ast.Name)]
            for n in names:
                owner[n].append(f.name)
    dup = {n: fs for n, fs in owner.items() if len(fs) > 1 and n != "__all__"}
    assert not dup, dup
