"""town（PR 4）のテスト。小地域・取引の偽データをその場で作る。"""
import geopandas as gpd
import pandas as pd
import pytest
from shapely.geometry import box

from flood_price import ingest as ig
from flood_price import town as tw


def _boundary(rows):
    """rows: (key_code, city_code, s_name, hcode, (x0, y0, x1, y1))"""
    return gpd.GeoDataFrame(
        {
            "city_code": [r[1] for r in rows],
            "key_code": [r[0] for r in rows],
            "pref_name": "愛知県",
            "city_name": ["小牧市" if r[1] == "23219" else "名古屋市守山区" for r in rows],
            "s_name": [r[2] for r in rows],
            "hcode": [r[3] for r in rows],
            "area_m2": 0.0,
        },
        geometry=[box(*r[4]) for r in rows],
        crs="EPSG:6668",
    )


B = _boundary([
    ("23219001001", "23219", "小牧一丁目", 8101, (136.90, 35.29, 136.91, 35.30)),
    ("23219001002", "23219", "小牧二丁目", 8101, (136.91, 35.29, 136.92, 35.30)),
    ("23219002000", "23219", "大字小牧原新田", 8101, (136.92, 35.29, 136.93, 35.30)),
    ("23219003000", "23219", "桜ケ丘", 8101, (136.93, 35.29, 136.94, 35.30)),
    ("23219009000", "23219", None, 8154, (136.94, 35.29, 136.95, 35.30)),  # 水面
    ("23110005000", "23110", "大字上志段味", 8101, (137.00, 35.20, 137.01, 35.21)),
])


def test_match_key():
    assert tw.match_key("大字上志段味") == tw.match_key("上志段味")
    assert tw.match_key("富田町大字千音寺") == tw.match_key("富田町千音寺")
    assert tw.match_key("桜が丘") == tw.match_key("桜ヶ丘") == tw.match_key("桜ケ丘")
    assert tw.match_key("池之内") == tw.match_key("池ノ内")
    assert tw.match_key("中央") != tw.match_key("中央町")
    assert tw.match_key(None) is None


def test_build_dim_town_merges_chome_and_drops_water():
    town = tw.build_dim_town(B)
    assert sorted(town["town_name"]) == ["上志段味", "小牧", "小牧原新田", "桜ケ丘"]
    komaki = town[town["town_name"] == "小牧"].iloc[0]
    assert komaki["town_code"] == "232190010"
    assert komaki["n_small_areas"] == 2
    assert komaki["key_codes"] == "23219001001 23219001002"
    # 0.02° × 0.01° ≒ 1.8km × 1.1km
    assert 1.5e6 < komaki["area_m2"] < 2.5e6
    assert 136.90 < komaki["center_lon"] < 136.92 and 35.29 < komaki["center_lat"] < 35.30
    assert komaki.geometry.geom_type == "Polygon"  # 丁目どうしがつながって 1 つの形になる
    assert town.crs.to_epsg() == 6668
    assert town["town_code"].is_unique


def test_unique_codes_when_4digit_collides():
    b = _boundary([
        ("23219001001", "23219", "小牧一丁目", 8101, (136.90, 35.29, 136.91, 35.30)),
        ("23219001050", "23219", "別の町", 8101, (136.91, 35.29, 136.92, 35.30)),
    ])
    assert sorted(tw.build_dim_town(b)["town_code"]) == ["232190010", "232190010-2"]


TX_COLS = ["city_code", "city_name", "district_name", "price_total", "price_per_m2", "area_m2", "region",
           "city_planning", "coverage_ratio", "floor_area_ratio", "land_shape", "frontage_m", "road_direction",
           "road_type", "road_width_m", "station_name", "station_minutes", "future_use", "remarks",
           "trade_year", "trade_quarter"]


def _raw_tx(rows, kind="宅地(土地)", use=None):
    df = pd.DataFrame(rows, columns=TX_COLS)
    df["kind"] = kind
    df["use"] = use
    df["trade_year"] = df["trade_year"].astype("Int64")
    df["trade_quarter"] = df["trade_quarter"].astype("Int64")
    df["data_as_of"] = "2026-12-18"
    return df


def _tx(city, district, price="100000", area="200", cp="１種住居", minutes="8", remarks="", y=2024, q=1):
    return [city, "x", district, "20000000", price, area, "住宅地", cp, "60", "200", "長方形", "10.0", "南",
            "市道", "6.0", "小牧", minutes, "住宅", remarks, y, q]


def test_build_fact_tx_matching_and_types():
    town = tw.build_dim_town(B)
    raw = _raw_tx([
        _tx("23219", "小牧"),                                 # exact
        _tx("23219", "小牧原新田"),                           # exact（e-Stat は「大字」付き、町名は外したもの）
        _tx("23219", "桜が丘", area="2,000㎡以上", cp="調整区域", minutes="30分～60分"),  # key
        _tx("23110", "大字上志段味", remarks="関係者間取引"),  # key ＋ 除外
        _tx("23219", "どこにもない町", price=""),              # none
        _tx("23999", "小牧"),                                  # 対象外の市区町村 → 落ちる
    ])
    f = tw.build_fact_tx(raw, town)
    assert len(f) == 5
    assert list(f["match_method"]) == ["exact", "exact", "key", "key", "none"]
    assert f["town_code"].isna().sum() == 1
    assert f["tx_id"].is_unique
    r = f.iloc[2]
    assert r["area_m2"] == 2000 and bool(r["area_capped"]) and r["area_band"] == "500㎡以上"
    assert r["zoning_class"] == "市街化調整区域"
    assert pd.isna(r["station_minutes"]) and r["station_band"] == "30〜60分"
    r = f.iloc[0]
    assert r["price_per_m2"] == 100000 and r["station_minutes"] == 8 and r["station_band"] == "6〜10分"
    assert r["zoning_class"] == "市街化区域" and r["area_band"] == "250㎡未満" and r["far_band"] == "300%未満"
    assert pd.isna(r["exclude_reason"])
    assert r["kind"] == "土地" and bool(r["is_residential"])
    assert f.iloc[3]["exclude_reason"] == "related"
    assert pd.isna(f.iloc[4]["exclude_reason"])  # ㎡単価がなくても外さない（specs/004）


def test_residential_and_exclusion_rules():
    """specs/004 FR-002: 住宅は「住宅」と完全一致だけ。外すのは競売・関係者間・未確定だけ。"""
    town = tw.build_dim_town(B)
    land = _raw_tx([
        _tx("23219", "小牧"),                                   # 住宅
        _tx("23219", "小牧", remarks="私道を含む取引"),          # 住宅、外さない
        _tx("23219", "小牧", remarks="調停・競売等"),            # 外す（auction）
        _tx("23219", "小牧"),                                   # 今後の利用目的が空欄 → 住宅でない
    ])
    land.loc[3, "future_use"] = ""
    house = _raw_tx([_tx("23219", "小牧", price="")] * 4, kind="宅地(土地と建物)")
    house["use"] = ["住宅", "共同住宅", "住宅、店舗", None]
    raw = pd.concat([land, house], ignore_index=True)
    f = tw.build_fact_tx(raw, town)
    assert list(f["kind"]) == ["土地"] * 4 + ["土地と建物"] * 4
    assert list(f["is_residential"]) == [True, True, True, False, True, False, False, False]
    assert list(f["exclude_reason"].fillna("")) == ["", "", "auction", "", "", "", "", ""]
    t = tw.add_tx_counts(town, f).set_index("town_name")
    assert t.loc["小牧", "n_tx"] == 8 and t.loc["小牧", "n_all_tx"] == 7
    assert t.loc["小牧", "n_res_land"] == 2 and t.loc["小牧", "n_res_house"] == 1


def test_kind_label():
    assert tw.kind_label("宅地(土地)") == "土地"
    assert tw.kind_label("宅地(土地と建物)") == "土地と建物"
    assert tw.kind_label("中古マンション等") is None and tw.kind_label(None) is None


def test_provisional_quarters():
    # 直前 4 期は 100 件ずつ → 49 件の期は未確定、50 件の期は確定
    rows = []
    for (y, q), n in {(2025, 1): 100, (2025, 2): 100, (2025, 3): 100, (2025, 4): 100, (2026, 1): 50}.items():
        rows += [{"trade_year": y, "trade_quarter": q}] * n
    df = pd.DataFrame(rows)
    assert tw.provisional_quarters(df) == set()
    df2 = pd.concat([df[df.trade_quarter.ne(1) | df.trade_year.ne(2026)],
                     pd.DataFrame([{"trade_year": 2026, "trade_quarter": 1}] * 49)])
    assert tw.provisional_quarters(df2) == {(2026, 1)}


@pytest.mark.parametrize("v,band", [("", None), ("0", "5分以内"), ("5", "5分以内"), ("6", "6〜10分"),
                                     ("15", "11〜15分"), ("29", "16〜30分"), ("1H～1H30", "60分超")])
def test_station_band(v, band):
    assert tw.station_band(v) == band


@pytest.mark.parametrize("v,cls", [("調整区域", "市街化調整区域"), ("１低住専", "市街化区域"),
                                    ("都計外", "その他"), ("", "その他")])
def test_zoning_class(v, cls):
    assert tw.zoning_class(v) == cls


def test_summarize_and_counts():
    town = tw.build_dim_town(B)
    raw = _raw_tx([_tx("23219", "小牧"), _tx("23219", "小牧", remarks="調停・競売等"), _tx("23219", "謎", )])
    f = tw.build_fact_tx(raw, town)
    qa = tw.summarize_match(f)
    assert qa.loc[0, "n_tx"] == 3 and qa.loc[0, "n_unmatched"] == 1 and qa.loc[0, "unmatched_names"] == "謎(1)"
    t = tw.add_tx_counts(town, f).set_index("town_name")
    assert t.loc["小牧", "n_tx"] == 2 and t.loc["小牧", "n_all_tx"] == 1 and t.loc["桜ケ丘", "n_tx"] == 0


def test_run_town_roundtrip(tmp_path):
    pytest.importorskip("deltalake")
    lh = ig.Lakehouse(str(tmp_path))
    ig.write_table(B, lh, "raw_boundary")
    ig.write_table(_raw_tx([_tx("23219", "小牧"), _tx("23219", "謎")]), lh, "raw_tx")
    r = tw.run_town(lh)
    assert r == {"dim_town": 4, "fact_tx": 2, "qa_town_match": 1, "tx_unmatched": 1}
    from deltalake import DeltaTable
    d = DeltaTable(lh.table("dim_town")).to_pandas()
    assert d["geometry_wkt"].str.startswith(("POLYGON", "MULTIPOLYGON")).all()


def test_assign_town_names_uses_tx_district_dictionary():
    b = pd.DataFrame({
        "city_code": ["23226"] * 6,
        "s_name": ["新居町木の本", "新居町西浦", "中央町", "大字大山", "小牧一丁目", "大字小牧原新田"],
    })
    b["city_code"] = ["23226", "23226", "23219", "23219", "23219", "23219"]
    d = pd.DataFrame({"city_code": ["23226", "23219", "23219", "23219"],
                      "district_name": ["新居町", "中央", "大字大山", "小牧"]})
    # 小字（字なし）は取引の地区名にまとめる。「中央町」は「中央」にしない。表示名から「大字」は外す。
    # 「小牧」は e-Stat にもある普通の町なので「小牧原新田」を吸収しない
    assert list(tw.assign_town_names(b, d)) == ["新居町", "新居町", "中央町", "大山", "小牧", "小牧原新田"]


def test_town_matcher_prefix_and_old_names():
    towns = pd.DataFrame({
        "city_code": ["23220", "23220", "23220", "23233", "23233"],
        "town_name": ["赤池町", "儀長町", "祖父江町", "城並", "春日"],
        "town_code": ["A", "B", "C", "D", "E"],
    })
    towns["town_key"] = towns["town_name"].map(tw.match_key)
    m = tw.TownMatcher(towns)
    assert m.match("23220", "赤池町") == ("A", "exact")
    assert m.match("23220", "赤池北池田町") == ("A", "prefix")  # e-Stat のほうが粗い
    assert m.match("23220", "儀長") == ("B", "prefix")
    assert m.match("23220", "祖父江町高熊西") == (None, "none")  # 語幹の後が「町」→ 別の町
    assert m.match("23233", "西枇杷島町城並") == ("D", "old")  # 住居表示の前の町名
    assert m.match("23233", "春日夢の森") == ("E", "prefix")
    assert m.match("23233", "どこか") == (None, "none")
