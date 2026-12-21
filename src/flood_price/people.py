"""specs/004: 浸水深区分ごとに、何人・何世帯が住み、65 歳以上の割合はどうか（国勢調査 2020 小地域）。

町への振り分け（FR-006、Q2 C）:
  area   主。町の人口を、浸水深区分ごとの面積の割合で分ける（ratio_band1〜3、残り 1 − flood_ratio は区域外）。
         町の中に人が均等に住んでいると仮定する
  whole  参考。町の全員を、町の代表浸水深区分に入れる。浸水割合 10% 未満の町（exposure_class が「区域外」「わずか」）は区域外

伏せた値（research R2）: 人口・世帯の「-」は該当なし（0 人）。年齢の「X」は伏せた値で、その小地域を含む町は
65 歳以上の割合の計算から外し、町の数を数える（人口・世帯の合計には入れる）。
"""
from __future__ import annotations

import io
import zipfile

import pandas as pd

ALL_BANDS = (0, 1, 2, 3)  # 0 = 区域外（浸水割合 10% 未満の町を含む）、1 = 0.5m 未満、2 = 0.5〜3m、3 = 3m 以上
EXPOSED = "区域にかかる"
HIDDEN_AGE = "X"
COL_POP, COL_HH, COL_AGE65 = "T001081001", "T001081004", "T001082019"  # 人口総数・世帯総数・総数６５歳以上


def read_census_table(data: bytes) -> pd.DataFrame:
    """e-Stat 小地域集計の zip（cp932 の CSV。1 行目が列コード、2 行目が列名）を、文字列のまま読む。"""
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = [n for n in z.namelist() if n.lower().endswith(".txt") or n.lower().endswith(".csv")]
        if len(names) != 1:
            raise ValueError(f"国勢調査の zip の中のファイルが 1 つでない: {names}")
        text = z.read(names[0]).decode("cp932")
    return pd.read_csv(io.StringIO(text), dtype=str, skiprows=[1], keep_default_na=False)


def leaf_codes(codes: pd.Series) -> pd.Series:
    """いちばん細かい小地域だけ True（11 桁、または 11 桁の子を持たない 9 桁）。上の階層と二重に数えないため。"""
    codes = codes.astype(str)
    has_child = {c[:9] for c in codes if len(c) == 11}
    return codes.map(lambda c: len(c) == 11 or (len(c) == 9 and c not in has_child))


def _count(s: pd.Series) -> pd.Series:
    return pd.to_numeric(s.replace("-", "0"), errors="coerce")


def build_raw_census(pop: pd.DataFrame, age: pd.DataFrame) -> pd.DataFrame:
    """T001081（人口・世帯）と T001082（年齢）→ raw_census（data-model.md）。いちばん細かい小地域だけ。"""
    p = pop[leaf_codes(pop["KEY_CODE"])]
    out = pd.DataFrame({
        "key_code": p["KEY_CODE"].astype(str).values,
        "hyosyo": pd.to_numeric(p["HYOSYO"]).astype("int64").values,
        "population": _count(p[COL_POP]).fillna(0).astype("int64").values,
        "households": _count(p[COL_HH]).fillna(0).astype("int64").values,
    })
    a = age.set_index(age["KEY_CODE"].astype(str))[COL_AGE65]
    raw65 = out["key_code"].map(a)
    out["age_hidden"] = (raw65 == HIDDEN_AGE).fillna(False).astype(bool)
    out["age65"] = _count(raw65.where(~out["age_hidden"])).astype("Int64")
    return out


def add_people(town: pd.DataFrame, census: pd.DataFrame) -> pd.DataFrame:
    """dim_town に population・households・age65・age_hidden を足す（町の key_codes の小地域を足す）。

    key_codes は重複することがある（境界の shape では、飛び地の小地域が複数の行になる）ので、町ごとに一意にする。
    age65 は、年齢が伏せられた小地域を含む町では空。
    """
    links = (town[["town_code", "key_codes"]].assign(key_code=town["key_codes"].fillna("").str.split())
             .explode("key_code").dropna(subset=["key_code"]).drop_duplicates(["town_code", "key_code"]))
    m = links.merge(census, on="key_code", how="left")
    g = m.groupby("town_code")
    agg = pd.DataFrame({
        "population": g["population"].sum(min_count=1),
        "households": g["households"].sum(min_count=1),
        "age_hidden": g["age_hidden"].any(),
        "age65": g["age65"].sum(min_count=1),
    })
    agg.loc[agg["age_hidden"], "age65"] = pd.NA
    out = town.drop(columns=[c for c in agg.columns if c in town.columns]).merge(
        agg, left_on="town_code", right_index=True, how="left")
    out["population"] = out["population"].fillna(0).astype("int64")
    out["households"] = out["households"].fillna(0).astype("int64")
    out["age_hidden"] = out["age_hidden"].fillna(False).astype(bool)
    out["age65"] = out["age65"].astype("Int64")
    return out


def town_band(town: pd.DataFrame) -> pd.Series:
    """町の代表浸水深区分（0〜3）。浸水割合 10% 未満の町は 0（区域外）。"""
    band = pd.to_numeric(town["depth_band"], errors="coerce").fillna(0).astype(int)
    return band.where(town["exposure_class"] == EXPOSED, 0)


def band_weights(town: pd.DataFrame) -> pd.DataFrame:
    """按分の重み（町 × 区分 0〜3）。区分 1〜3 は ratio_band、区分 0 は 1 − flood_ratio。行の合計は 1。"""
    w = pd.DataFrame(index=town.index)
    for b in (1, 2, 3):
        w[b] = pd.to_numeric(town[f"ratio_band{b}"], errors="coerce").fillna(0.0)
    w[0] = (1.0 - w[[1, 2, 3]].sum(axis=1)).clip(lower=0.0)
    return w[list(ALL_BANDS)]


def build_people_band(town: pd.DataFrame) -> pd.DataFrame:
    """agg_people_band（data-model.md）: 区分 × 方法（area／whole）の人口・世帯・65 歳以上。"""
    rows = []
    known = ~town["age_hidden"]
    w_area = band_weights(town)
    w_whole = pd.DataFrame({b: (town_band(town) == b).astype(float) for b in ALL_BANDS}, index=town.index)
    for method, w in (("area", w_area), ("whole", w_whole)):
        for b in ALL_BANDS:
            wb = w[b]
            inb = wb > 0
            pop_known = (town["population"] * wb)[known].sum()
            age65 = (town["age65"].astype("float64").fillna(0) * wb)[known].sum()
            rows.append({
                "band": b,
                "method": method,
                "population": float((town["population"] * wb).sum()),
                "households": float((town["households"] * wb).sum()),
                "age65": float(age65),
                "share65": float(age65 / pop_known) if pop_known > 0 else None,
                "n_towns": int(inb.sum()),
                "n_age_hidden_towns": int((inb & town["age_hidden"]).sum()),
            })
    return pd.DataFrame(rows)


def run_people(lh, census_files: dict[str, bytes], read_table=None) -> dict[str, int]:
    """国勢調査の zip（T001081・T001082）と dim_town から、raw_census・dim_town（人の列）・agg_people_band を書く。"""
    from flood_price.ingest import write_table
    from flood_price.town import from_wkt

    if read_table is None:
        from deltalake import DeltaTable

        def read_table(name: str) -> pd.DataFrame:
            return DeltaTable(lh.table(name), storage_options=lh.storage_options or None).to_pandas()

    census = build_raw_census(read_census_table(census_files["T001081"]), read_census_table(census_files["T001082"]))
    town = add_people(from_wkt(read_table("dim_town")), census)
    band = build_people_band(town)
    result = {
        "raw_census": write_table(census, lh, "raw_census"),
        "dim_town": write_table(town, lh, "dim_town"),
        "agg_people_band": write_table(band, lh, "agg_people_band"),
    }
    print(band.to_string(index=False))
    return result
