import numpy as np
import pandas as pd

from flood_price import residential as rs


def _town(rows):
    # (town_code, exposure_class, depth_band)
    return pd.DataFrame(rows, columns=["town_code", "exposure_class", "depth_band"])


def _tx(town_code, kind="土地", res=True, reason=None, year=2020, prov=False):
    return {"town_code": town_code, "kind": kind, "is_residential": res, "exclude_reason": reason,
            "trade_year": year, "is_provisional_quarter": prov}


TOWN = _town([("A", "区域にかかる", 3), ("B", "区域にかかる", 3), ("C", "区域外", 0), ("D", "わずか", 1),
              ("E", "区域外", 0), ("F", "区域にかかる", 2)])
FACT = pd.DataFrame(
    [_tx("A"), _tx("A", res=False), _tx("A", kind="土地と建物"),
     _tx("B", res=False), _tx("B"),
     _tx("C"), _tx("C", res=False), _tx("C", res=False), _tx("C", reason="auction"),
     _tx("D"),
     _tx("E", kind="土地と建物"), _tx("E", res=False),
     _tx("F", year=2026, prov=True, reason="provisional"), _tx("F", year=2026),
     _tx(None)])
STATION = pd.Series({"A": "駅1", "B": "駅2", "C": "駅1", "D": "駅1", "E": "駅3", "F": "駅3"})


def test_town_counts_and_bands():
    c = rs.town_counts(FACT, TOWN).set_index("town_code")
    assert c.loc["D", "band"] == 0  # 浸水割合 10% 未満は区域外
    assert c.loc["A", "n_all"] == 3 and c.loc["A", "n_res_land"] == 1 and c.loc["A", "n_res_house"] == 1
    assert c.loc["C", "n_all"] == 3  # 競売は外す
    assert c.loc["F", "n_all"] == 1  # 未確定は外す


def test_band_totals_match_all_residential():
    """SC-002: 区分ごとの件数の合計 ＝ 除外後の住宅用の全件数。"""
    counts = rs.town_counts(FACT, TOWN)
    band = rs.build_res_band(counts, STATION)
    per_band = band.drop_duplicates("band")
    total_res = rs.usable(FACT)["is_residential"].sum()
    assert (per_band["n_res_land"] + per_band["n_res_house"]).sum() == total_res
    assert per_band["n_all"].sum() == len(rs.usable(FACT))


def test_compare_all_and_station():
    counts = rs.town_counts(FACT, TOWN)
    band = rs.build_res_band(counts, STATION).set_index(["band", "comparison"])
    r = band.loc[(3, "all")]
    # 区分 3: A(2/3) + B(1/2) = 3/5。区域外: C(1/3) + D(1/1) + E(1/2) = 3/6
    assert np.isclose(r["share"], 0.6) and np.isclose(r["ref_share"], 0.5) and np.isclose(r["diff"], 0.1)
    assert r["n_towns"] == 2 and r["n_ref_towns"] == 3
    s = band.loc[(3, "station")]
    # 駅1: A の相手は C と D（1+1 / 3+1 = 2/4）。B（駅2）は相手なし → 外す
    assert s["n_towns"] == 1 and np.isclose(s["share"], 2 / 3) and np.isclose(s["ref_share"], 0.5)
    assert s["diff_low"] <= s["diff"] + 1e-12 and s["diff"] <= s["diff_high"] + 1e-12
    out = rs.build_res_band(counts, STATION)
    zero = out[out["band"] == 0]
    assert len(zero) == 1 and zero["comparison"].isna().all() and zero["diff"].isna().all()


def test_bootstrap_is_reproducible():
    counts = rs.town_counts(FACT, TOWN)
    a = rs.build_res_band(counts, STATION)
    b = rs.build_res_band(counts, STATION)
    pd.testing.assert_frame_equal(a, b)


def test_interval_crossing_zero():
    lo, hi = rs._interval(np.array([-0.1, 0.0, 0.1, 0.2]))
    assert lo < 0 < hi


def test_year_counts_mark_provisional():
    counts = rs.town_counts(FACT, TOWN)
    y = rs.build_res_year(FACT, counts)
    r2026 = y[y["trade_year"] == 2026]
    assert r2026["provisional"].all() and r2026["n_all"].sum() == 1  # 未確定の四半期は数えない
    assert not y.loc[y["trade_year"] == 2020, "provisional"].any()
    t = rs.build_town_year(FACT)
    assert set(t.columns) == {"town_code", "trade_year", "kind", "n_res", "n_all", "provisional"}
    assert t.loc[(t["town_code"] == "A") & (t["kind"] == "土地") & (t["trade_year"] == 2020), "n_res"].item() == 1


def test_town_year_fills_zero_years():
    """取引のない年・種類・町も 0 件の行にする（specs/009 research R10）。"""
    t = rs.build_town_year(FACT, ["A", "B", "C", "D", "E", "F", "G"])
    assert len(t) == 7 * 7 * 2  # 7 町 × 2020〜2026 年 × 2 種類
    assert not t.duplicated(["town_code", "trade_year", "kind"]).any()
    g = t[t["town_code"] == "G"]  # 取引のない町
    assert (g["n_res"] == 0).all() and (g["n_all"] == 0).all()
    a2021 = t[(t["town_code"] == "A") & (t["trade_year"] == 2021)]
    assert set(a2021["kind"]) == {"土地", "土地と建物"} and (a2021["n_res"] == 0).all()
    assert t.loc[t["trade_year"] == 2026, "provisional"].all()
    assert not t.loc[t["trade_year"] == 2021, "provisional"].any()
    # 件数の合計は、0 件の行を足す前と同じ
    before = rs.year_counts(FACT, ["town_code"])
    assert t["n_res"].sum() == before["n_res"].sum() and t["n_all"].sum() == before["n_all"].sum()
    assert t["n_res"].dtype.kind == "i" and t["n_all"].dtype.kind == "i"
