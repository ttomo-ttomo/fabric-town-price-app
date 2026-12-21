"""specs/004: 浸水想定区域の中で、住宅用の取引がどれだけあるか（件数・割合・年ごと）。

取引は町で区分に振り分ける（取引に座標がないため）。町の区分は people.town_band（浸水割合 10% 未満の町は区域外）。
使う取引: fact_tx の除外（exclude_reason）が空のもの（競売・関係者間・未確定の四半期を除く）。

住宅用の割合の比較（FR-004、Q1 C）。差 = 区域内の割合 − 相手の割合:
  all      相手 = 区域外（区分 0）の町すべて
  station  相手 = 区域内の町ごとに、最寄駅（rel_town_station の第 1 位）が同じ区域外の町。
           区域内の町ごとに相手の取引を足す（1 つの相手が複数の区域内の町に使われたら、その回数ぶん数える）。
           同じ駅の区域外の町が無い（または取引が無い）区域内の町は、この比較から外す
90% の範囲: 町を単位にしたブートストラップ（research R4）。範囲が 0 をまたげば「差があるとは言えない」。
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from flood_price.people import ALL_BANDS, town_band
from flood_price.town import KIND_HOUSE, KIND_LAND

N_BOOT = 1000
SEED = 20261219
LEVEL = 0.90


def usable(fact_tx: pd.DataFrame) -> pd.DataFrame:
    """集計に使う取引（町に結びつき、除外が無い）。"""
    return fact_tx[fact_tx["town_code"].notna() & fact_tx["exclude_reason"].isna()]


def town_counts(fact_tx: pd.DataFrame, town: pd.DataFrame) -> pd.DataFrame:
    """町ごとの住宅用・全件数と区分。取引の無い町も 0 件で残す。"""
    tx = usable(fact_tx)
    t = town[["town_code"]].copy()
    t["band"] = town_band(town).values
    t["n_all"] = t["town_code"].map(tx.groupby("town_code").size()).fillna(0).astype(int)
    res = tx[tx["is_residential"]]
    for col, kind in (("n_res_land", KIND_LAND), ("n_res_house", KIND_HOUSE)):
        t[col] = t["town_code"].map(res[res["kind"] == kind].groupby("town_code").size()).fillna(0).astype(int)
    t["n_res"] = t["n_res_land"] + t["n_res_house"]
    return t.reset_index(drop=True)


def primary_station(rel_town_station: pd.DataFrame) -> pd.Series:
    """町 → 最寄駅（第 1 位）。"""
    p = rel_town_station[rel_town_station["is_primary"].astype(bool)]
    return p.drop_duplicates("town_code").set_index("town_code")["station_key"]


def _share(res: float, n: float) -> float | None:
    return float(res / n) if n > 0 else None


def _interval(draws: np.ndarray) -> tuple[float | None, float | None]:
    draws = draws[~np.isnan(draws)]
    if len(draws) == 0:
        return None, None
    lo, hi = np.quantile(draws, [(1 - LEVEL) / 2, 1 - (1 - LEVEL) / 2])
    return float(lo), float(hi)


def compare_all(zone: pd.DataFrame, ref: pd.DataFrame, rng: np.random.Generator) -> dict:
    """相手 = 区域外の町すべて。区域内の町と区域外の町を、それぞれ選び直す。"""
    share = _share(zone["n_res"].sum(), zone["n_all"].sum())
    ref_share = _share(ref["n_res"].sum(), ref["n_all"].sum())
    zr, zn = zone["n_res"].to_numpy(float), zone["n_all"].to_numpy(float)
    rr, rn = ref["n_res"].to_numpy(float), ref["n_all"].to_numpy(float)
    draws = np.full(N_BOOT, np.nan)
    if len(zr) and len(rr):
        for i in range(N_BOOT):
            a = rng.integers(0, len(zr), len(zr))
            b = rng.integers(0, len(rr), len(rr))
            if zn[a].sum() > 0 and rn[b].sum() > 0:
                draws[i] = zr[a].sum() / zn[a].sum() - rr[b].sum() / rn[b].sum()
    lo, hi = _interval(draws)
    return {"share": share, "ref_share": ref_share,
            "diff": None if share is None or ref_share is None else share - ref_share,
            "diff_low": lo, "diff_high": hi, "n_towns": int((zone["n_all"] > 0).sum()),
            "n_ref_towns": int((ref["n_all"] > 0).sum())}


def compare_station(zone: pd.DataFrame, ref: pd.DataFrame, station: pd.Series, rng: np.random.Generator) -> dict:
    """相手 = 区域内の町ごとに、最寄駅が同じ区域外の町。区域内の町を（相手ごと）選び直す。"""
    ref = ref.assign(station=ref["town_code"].map(station))
    by_station = ref.dropna(subset=["station"]).groupby("station")[["n_res", "n_all"]].sum()
    z = zone.assign(station=zone["town_code"].map(station))
    z = z.join(by_station.rename(columns={"n_res": "ref_res", "n_all": "ref_all"}), on="station")
    z = z[(z["ref_all"].fillna(0) > 0) & (z["n_all"] > 0)]
    if z.empty:
        return {"share": None, "ref_share": None, "diff": None, "diff_low": None, "diff_high": None,
                "n_towns": 0, "n_ref_towns": 0}
    share = _share(z["n_res"].sum(), z["n_all"].sum())
    ref_share = _share(z["ref_res"].sum(), z["ref_all"].sum())
    cols = z[["n_res", "n_all", "ref_res", "ref_all"]].to_numpy(float)
    draws = np.full(N_BOOT, np.nan)
    for i in range(N_BOOT):
        s = cols[rng.integers(0, len(cols), len(cols))].sum(axis=0)
        draws[i] = s[0] / s[1] - s[2] / s[3]
    lo, hi = _interval(draws)
    n_ref = ref[ref["station"].isin(set(z["station"])) & (ref["n_all"] > 0)]
    return {"share": share, "ref_share": ref_share, "diff": share - ref_share, "diff_low": lo, "diff_high": hi,
            "n_towns": len(z), "n_ref_towns": len(n_ref)}


def build_res_band(counts: pd.DataFrame, station: pd.Series, seed: int = SEED) -> pd.DataFrame:
    """agg_res_band（data-model.md）。区分 0 は比較なしの 1 行、区分 1〜3 は比較 all・station の 2 行。

    件数（n_res_land・n_res_house・n_all）は、比較の行でも区分の全体の件数（比較から外した町を含む）。
    share・ref_share・diff は比較ごと（station は相手のある町だけ）。
    """
    rng = np.random.default_rng(seed)
    ref = counts[counts["band"] == 0]
    rows = []
    for b in ALL_BANDS:
        g = counts[counts["band"] == b]
        base = {"band": b, "n_res_land": int(g["n_res_land"].sum()), "n_res_house": int(g["n_res_house"].sum()),
                "n_all": int(g["n_all"].sum())}
        if b == 0:
            rows.append({**base, "comparison": None, "share": _share(g["n_res"].sum(), g["n_all"].sum()),
                         "ref_share": None, "diff": None, "diff_low": None, "diff_high": None,
                         "n_towns": int((g["n_all"] > 0).sum()), "n_ref_towns": None})
            continue
        rows.append({**base, "comparison": "all", **compare_all(g, ref, rng)})
        rows.append({**base, "comparison": "station", **compare_station(g, ref, station, rng)})
    cols = ["band", "comparison", "n_res_land", "n_res_house", "n_all", "share", "ref_share",
            "diff", "diff_low", "diff_high", "n_towns", "n_ref_towns"]
    out = pd.DataFrame(rows)[cols]
    return out.astype({"n_towns": "Int64", "n_ref_towns": "Int64"})


def year_counts(fact_tx: pd.DataFrame, keys: list[str]) -> pd.DataFrame:
    """keys × 年 × 種類の住宅用・全件数。未確定の四半期の取引は数えず、その年に provisional の印を付ける。"""
    tx = fact_tx[fact_tx["town_code"].notna() & fact_tx["kind"].notna() & fact_tx["trade_year"].notna()]
    prov_years = set(tx.loc[tx["is_provisional_quarter"].astype(bool), "trade_year"].astype(int))
    ok = tx[tx["exclude_reason"].isna()]
    g = ok.groupby(keys + ["trade_year", "kind"])
    out = pd.DataFrame({"n_res": g["is_residential"].sum(), "n_all": g.size()}).reset_index()
    out["trade_year"] = out["trade_year"].astype(int)
    out["n_res"] = out["n_res"].astype(int)
    out["provisional"] = out["trade_year"].isin(prov_years)
    return out


def build_res_year(fact_tx: pd.DataFrame, counts: pd.DataFrame) -> pd.DataFrame:
    """agg_res_year（data-model.md）: 区分 × 年 × 種類。"""
    tx = fact_tx.merge(counts[["town_code", "band"]], on="town_code", how="inner")
    return year_counts(tx, ["band"]).sort_values(["band", "trade_year", "kind"]).reset_index(drop=True)


def build_town_year(fact_tx: pd.DataFrame, town_codes=None) -> pd.DataFrame:
    """TownYear（data-model.md）: 町 × 年 × 種類。

    取引のない年も 0 件の行として入れる（specs/009 research R10）。行がないと、Data Agent が
    「この表からは分かりません」と答えるため。町は town_codes（dim_town の全町）、年は取引の
    最初の年から最後の年まで、種類は土地・土地と建物。
    """
    counts = year_counts(fact_tx, ["town_code"])
    tx = fact_tx[fact_tx["trade_year"].notna()]
    if tx.empty:
        return counts
    prov_years = set(tx.loc[tx["is_provisional_quarter"].astype(bool), "trade_year"].astype(int))
    codes = sorted(set(town_codes) if town_codes is not None else set(counts["town_code"]))
    years = range(int(tx["trade_year"].min()), int(tx["trade_year"].max()) + 1)
    grid = pd.MultiIndex.from_product([codes, years, [KIND_LAND, KIND_HOUSE]],
                                      names=["town_code", "trade_year", "kind"]).to_frame(index=False)
    out = grid.merge(counts[["town_code", "trade_year", "kind", "n_res", "n_all"]],
                     on=["town_code", "trade_year", "kind"], how="left")
    out[["n_res", "n_all"]] = out[["n_res", "n_all"]].fillna(0).astype(int)
    out["provisional"] = out["trade_year"].isin(prov_years)
    return out.sort_values(["town_code", "trade_year", "kind"]).reset_index(drop=True)


def run_residential(lh, read_table=None) -> dict[str, int]:
    """fact_tx・dim_town・rel_town_station から agg_res_band・agg_res_year・agg_town_year を書く。"""
    from flood_price.ingest import write_table

    if read_table is None:
        from deltalake import DeltaTable

        def read_table(name: str) -> pd.DataFrame:
            return DeltaTable(lh.table(name), storage_options=lh.storage_options or None).to_pandas()

    fact = read_table("fact_tx")
    town = read_table("dim_town")
    counts = town_counts(fact, town)
    band = build_res_band(counts, primary_station(read_table("rel_town_station")))
    result = {
        "agg_res_band": write_table(band, lh, "agg_res_band"),
        "agg_res_year": write_table(build_res_year(fact, counts), lh, "agg_res_year"),
        "agg_town_year": write_table(build_town_year(fact, town["town_code"]), lh, "agg_town_year"),
    }
    print(band.to_string(index=False))
    return result
