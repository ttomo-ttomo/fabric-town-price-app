import io
import zipfile

import numpy as np
import pandas as pd

from flood_price import people as pp


def _zip(header_codes, header_names, rows):
    text = "\n".join([",".join(header_codes), ",".join(header_names)] + [",".join(r) for r in rows]) + "\n"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("tblT.txt", text.encode("cp932"))
    return buf.getvalue()


BASE = ["KEY_CODE", "HYOSYO", "CITYNAME", "NAME", "HTKSYORI", "HTKSAKI", "GASSAN"]
POP = _zip(BASE + ["T001081001", "T001081002", "T001081003", "T001081004"], [""] * 7 + ["人口総数", "男", "女", "世帯総数"], [
    ["23206", "1", "春日井市", "", "0", "", "", "160", "80", "80", "70"],
    ["232060010", "3", "春日井市", "藤山台", "0", "", "", "150", "75", "75", "65"],   # 子がある → 数えない
    ["23206001001", "4", "春日井市", "藤山台一丁目", "0", "", "", "100", "50", "50", "40"],
    ["23206001002", "4", "春日井市", "藤山台二丁目", "0", "", "", "50", "25", "25", "25"],
    ["232060020", "2", "春日井市", "高峯町", "0", "", "", "10", "5", "5", "5"],         # 子がない 9 桁 → 数える
    ["232060030", "2", "春日井市", "無人", "0", "", "", "-", "-", "-", "-"],
])
AGE_COLS = [f"T0010820{i:02d}" for i in range(1, 20)]
AGE = _zip(BASE + AGE_COLS, [""] * 26, [
    ["23206001001", "4", "", "", "0", "", ""] + ["0"] * 18 + ["30"],
    ["23206001002", "4", "", "", "0", "", ""] + ["X"] * 19,
    ["232060020", "2", "", "", "0", "", ""] + ["0"] * 18 + ["4"],
    ["232060030", "2", "", "", "0", "", ""] + ["-"] * 19,
])


def _census():
    return pp.build_raw_census(pp.read_census_table(POP), pp.read_census_table(AGE))


def test_raw_census_leaf_and_hidden():
    c = _census().set_index("key_code")
    assert set(c.index) == {"23206001001", "23206001002", "232060020", "232060030"}
    assert c["population"].sum() == 160  # 市区町村の合計と一致（上の階層と二重に数えない）
    assert c.loc["232060030", "population"] == 0  # 「-」は 0
    assert bool(c.loc["23206001002", "age_hidden"]) and pd.isna(c.loc["23206001002", "age65"])
    assert c.loc["23206001001", "age65"] == 30


def _town():
    return pd.DataFrame({
        "town_code": ["T1", "T2", "T3"],
        "key_codes": ["23206001001 23206001001", "23206001002", "232060020 232060030"],  # 重複は 1 回だけ数える
        "exposure_class": ["区域にかかる", "わずか", "区域外"],
        "depth_band": [3, 1, 0],
        "ratio_band1": [0.0, 0.05, 0.0], "ratio_band2": [0.2, 0.0, 0.0], "ratio_band3": [0.5, 0.0, 0.0],
    })


def test_add_people():
    t = pp.add_people(_town(), _census()).set_index("town_code")
    assert t.loc["T1", "population"] == 100 and t.loc["T1", "age65"] == 30
    assert bool(t.loc["T2", "age_hidden"]) and pd.isna(t.loc["T2", "age65"])
    assert t.loc["T3", "population"] == 10 and t.loc["T3", "households"] == 5


def test_people_band_sums_and_methods():
    t = pp.add_people(_town(), _census())
    b = pp.build_people_band(t).set_index(["method", "band"])
    for m in ("area", "whole"):
        assert np.isclose(b.loc[m]["population"].sum(), t["population"].sum())  # 按分しても合計は町の合計
    # 按分: T1 は 3m 以上に 50 人、0.5〜3m に 20 人、区域外に 30 人
    assert np.isclose(b.loc[("area", 3), "population"], 50) and np.isclose(b.loc[("area", 2), "population"], 20)
    # 町の全員: T1 は区分 3 に 100 人。T2（わずか）は区域外
    assert b.loc[("whole", 3), "population"] == 100 and b.loc[("whole", 1), "population"] == 0
    assert np.isclose(b.loc[("whole", 3), "share65"], 0.3)
    assert b.loc[("area", 1), "n_age_hidden_towns"] == 1  # T2 は区分 1 に 5% かかる
    assert b.loc[("whole", 0), "n_age_hidden_towns"] == 1
