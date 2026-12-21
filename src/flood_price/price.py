"""specs/008: 住宅用の取引価格（町・境界で接する町・流域全体）。

使う取引: fact_tx のうち、町に結びつき、除外（exclude_reason）が空で、住宅用（is_residential）のもの。
値: 土地は ㎡単価（price_per_m2）、土地と建物は総額（price_total。建物の広さ・築年でも変わる）。値が空の取引は使わない。
中央値・25%・75% は、件数が MIN_TX（5 件）以上のときだけ作る（それより少ないと中央値が大きくぶれるため。research R2）。
接する町は Ontology の関係（rel_town_adjacent）。接する町の取引を合わせて計算する（町の中央値の中央値ではない）。
"""
from __future__ import annotations

import pandas as pd

from flood_price.town import KIND_HOUSE, KIND_LAND

MIN_TX = 5
FEW_TX = 10  # 画面で「件数が少ない」と薄く見せる上限（5〜9 件）。画面と同じ値

PRICE_VALUE = {KIND_LAND: "price_per_m2", KIND_HOUSE: "price_total"}
AGG_TOWN_PRICE_COLS = ("town_code", "kind", "n_tx", "median", "p25", "p75")
AGG_BORDER_PRICE_COLS = ("town_code", "kind", "n_tx", "n_towns", "median", "p25", "p75")
AGG_BASIN_PRICE_COLS = ("kind", "n_tx", "n_towns", "median", "p25", "p75")


def priced(fact_tx: pd.DataFrame) -> pd.DataFrame:
    """価格に使う取引: town_code・kind・value（円）。"""
    tx = fact_tx[fact_tx["town_code"].notna() & fact_tx["exclude_reason"].isna()
                 & fact_tx["is_residential"].astype(bool) & fact_tx["kind"].isin(list(PRICE_VALUE))]
    value = pd.Series(float("nan"), index=tx.index)
    for kind, col in PRICE_VALUE.items():
        m = tx["kind"] == kind
        value[m] = pd.to_numeric(tx.loc[m, col], errors="coerce")
    out = pd.DataFrame({"town_code": tx["town_code"], "kind": tx["kind"], "value": value})
    return out[out["value"].notna()].reset_index(drop=True)


def _price_stats(values: pd.Series) -> dict:
    n = int(len(values))
    if n < MIN_TX:
        return {"n_tx": n, "median": None, "p25": None, "p75": None}
    q = values.quantile([0.5, 0.25, 0.75])
    return {"n_tx": n, "median": int(round(q[0.5])), "p25": int(round(q[0.25])), "p75": int(round(q[0.75]))}


def _price_frame(rows: list[dict], cols: tuple[str, ...]) -> pd.DataFrame:
    df = pd.DataFrame(rows, columns=list(cols))
    for c in ("median", "p25", "p75"):
        df[c] = df[c].astype("Int64")
    return df


def town_price(fact_tx: pd.DataFrame) -> pd.DataFrame:
    """agg_town_price: 町 × 種類。取引のある組だけ。"""
    tx = priced(fact_tx)
    rows = [{"town_code": t, "kind": k, **_price_stats(g["value"])} for (t, k), g in tx.groupby(["town_code", "kind"])]
    return _price_frame(rows, AGG_TOWN_PRICE_COLS)


def border_price(fact_tx: pd.DataFrame, adjacent: pd.DataFrame) -> pd.DataFrame:
    """agg_border_price: 町 × 種類。接する町の取引を合わせる。接する町に取引のある組だけ。"""
    tx = priced(fact_tx)
    pairs = adjacent[["town_code", "adjacent_town_code"]].drop_duplicates()
    joined = pairs.merge(tx.rename(columns={"town_code": "adjacent_town_code"}), on="adjacent_town_code")
    rows = [{"town_code": t, "kind": k, "n_towns": int(g["adjacent_town_code"].nunique()), **_price_stats(g["value"])}
            for (t, k), g in joined.groupby(["town_code", "kind"])]
    return _price_frame(rows, AGG_BORDER_PRICE_COLS)


def basin_price(fact_tx: pd.DataFrame) -> pd.DataFrame:
    """agg_basin_price: 種類ごとの流域全体。"""
    tx = priced(fact_tx)
    rows = [{"kind": k, "n_towns": int(g["town_code"].nunique()), **_price_stats(g["value"])} for k, g in tx.groupby("kind")]
    return _price_frame(rows, AGG_BASIN_PRICE_COLS)


def run_price(lh, read_table=None) -> dict[str, int]:
    """fact_tx・rel_town_adjacent から agg_town_price・agg_border_price・agg_basin_price を書く。"""
    from flood_price.ingest import write_table

    if read_table is None:
        from deltalake import DeltaTable

        def read_table(name: str) -> pd.DataFrame:
            return DeltaTable(lh.table(name), storage_options=lh.storage_options or None).to_pandas()

    fact = read_table("fact_tx")
    basin = basin_price(fact)
    result = {
        "agg_town_price": write_table(town_price(fact), lh, "agg_town_price"),
        "agg_border_price": write_table(border_price(fact, read_table("rel_town_adjacent")), lh, "agg_border_price"),
        "agg_basin_price": write_table(basin, lh, "agg_basin_price"),
    }
    print(basin.to_string(index=False))
    return result
