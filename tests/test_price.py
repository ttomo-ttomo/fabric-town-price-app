"""price のテスト（specs/008）。町・接する町・流域の、住宅用の取引価格の中央値と 25〜75%。"""
import numpy as np
import pandas as pd

from flood_price import price as pr


def _tx(town, kind, ppm2=np.nan, total=np.nan, res=True, exclude=None):
    return {"town_code": town, "kind": kind, "price_per_m2": ppm2, "price_total": total,
            "is_residential": res, "exclude_reason": exclude}


def _fact():
    rows = [_tx("A", "土地", ppm2=v) for v in (100, 200, 300, 400, 500)]  # A: 土地 5 件
    rows += [_tx("A", "土地と建物", total=v) for v in (10, 20, 30)]  # A: 土地と建物 3 件（下限未満）
    rows += [_tx("B", "土地", ppm2=v) for v in (1000, 2000)]  # B: 土地 2 件
    rows += [_tx("C", "土地", ppm2=v) for v in (600, 700, 800)]  # C: 土地 3 件
    rows += [_tx("A", "土地", ppm2=9999, exclude="auction"),  # 除外
             _tx("A", "土地", ppm2=9999, res=False),  # 住宅用でない
             _tx(None, "土地", ppm2=9999)]  # 町なし
    return pd.DataFrame(rows)


ADJ = pd.DataFrame({"town_code": ["A", "A", "B", "C"], "adjacent_town_code": ["B", "C", "A", "A"]})


def test_town_price_needs_five_trades():
    t = pr.town_price(_fact()).set_index(["town_code", "kind"])
    a = t.loc[("A", "土地")]
    assert a["n_tx"] == 5 and a["median"] == 300 and a["p25"] == 200 and a["p75"] == 400
    h = t.loc[("A", "土地と建物")]
    assert h["n_tx"] == 3 and pd.isna(h["median"]) and pd.isna(h["p25"]) and pd.isna(h["p75"])
    assert t.loc[("B", "土地")]["n_tx"] == 2
    assert list(pr.AGG_TOWN_PRICE_COLS) == list(t.reset_index().columns)


def test_excluded_and_non_residential_trades_are_not_used():
    t = pr.town_price(_fact()).set_index(["town_code", "kind"])
    assert t.loc[("A", "土地")]["n_tx"] == 5 and t["median"].max() < 9999


def test_border_price_pools_the_trades_of_the_touching_towns():
    b = pr.border_price(_fact(), ADJ).set_index(["town_code", "kind"])
    a = b.loc[("A", "土地")]  # B 2 件 + C 3 件 = 5 件を合わせた中央値（町の中央値の中央値ではない）
    assert a["n_tx"] == 5 and a["n_towns"] == 2 and a["median"] == 800
    assert a["p25"] == 700 and a["p75"] == 1000
    c = b.loc[("C", "土地")]  # 接する町は A だけ（5 件）
    assert c["n_tx"] == 5 and c["n_towns"] == 1 and c["median"] == 300
    assert ("B", "土地と建物") in b.index and pd.isna(b.loc[("B", "土地と建物")]["median"])  # A の 3 件だけ


def test_basin_price_uses_all_usable_trades():
    s = pr.basin_price(_fact()).set_index("kind")
    assert s.loc["土地", "n_tx"] == 10 and s.loc["土地", "n_towns"] == 3 and s.loc["土地", "median"] == 550
    assert s.loc["土地と建物", "n_tx"] == 3 and pd.isna(s.loc["土地と建物", "median"])


def test_prices_are_whole_yen():
    rows = [_tx("A", "土地", ppm2=v) for v in (100, 101, 102, 103, 104, 105)]
    t = pr.town_price(pd.DataFrame(rows))
    assert t.loc[0, "median"] == 102 or t.loc[0, "median"] == 103  # 102.5 を整数に丸める
    assert float(t.loc[0, "median"]).is_integer()
