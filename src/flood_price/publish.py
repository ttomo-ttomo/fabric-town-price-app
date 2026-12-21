"""計算結果を Fabric app（App_1）の SQL データベースに書く（specs/004）。

公開する表（App_1/packages/data/src）: Town・TownYear・ResBand・ResYear・PeopleBand。評価の列は持たない。
specs/007: Ontology の 3 つの関係（町 → 川・町 → 境界で接する町・町 → 駅）を TownRiver・TownBorder・TownStation に写す。
価格の比較の表（Compare・Partner・Profile・Trade・Breakdown・Basin）は、specs/004 で外した。
specs/008: 住宅用の取引価格（町・境界で接する町・流域全体。price.py）を TownPrice・BasinPrice に写す。比べる言葉の列は持たない。
"""
from __future__ import annotations

import uuid

import numpy as np
import pandas as pd

SQL_SERVER = "YOUR-SQL-SERVER.database.fabric.microsoft.com,1433"
SQL_DATABASE = "App_1-00000000-0000-0000-0000-000000000004"
SQL_SCOPE = "https://database.windows.net/"
_NS = uuid.UUID("6f1d3f7e-4c1a-4a8e-9a3b-5f1f0c2d7b11")

APP_TOWN_COLS = ["town_code", "city_code", "city_name", "town_name", "flood_ratio", "depth_band",
                 "ratio_band1", "ratio_band2", "ratio_band3", "center_lat", "center_lon", "exposure_class",
                 "primary_station", "population", "households", "age65", "age_hidden",
                 "n_res_land", "n_res_house", "n_all_tx"]
TOWN_YEAR_COLS = ["town_code", "trade_year", "kind", "n_res", "n_all", "provisional"]
RES_BAND_COLS = ["band", "comparison", "n_res_land", "n_res_house", "n_all", "share", "ref_share",
                 "diff", "diff_low", "diff_high", "n_towns", "n_ref_towns"]
RES_YEAR_COLS = ["band", "trade_year", "kind", "n_res", "n_all", "provisional"]
PEOPLE_BAND_COLS = ["band", "method", "population", "households", "age65", "share65", "n_towns", "n_age_hidden_towns"]
TOWN_RIVER_COLS = ["town_code", "river_code", "river_name", "flood_ratio", "depth_band",
                   "ratio_band1", "ratio_band2", "ratio_band3"]
TOWN_BORDER_COLS = ["town_code", "adjacent_town_code", "shared_border_m"]
TOWN_STATION_COLS = ["town_code", "station_key", "n_tx", "share", "median_minutes", "rank", "is_primary"]
TOWN_PRICE_COLS = ["town_code", "kind", "n_tx", "median", "p25", "p75",
                   "border_n_tx", "border_n_towns", "border_median", "border_p25", "border_p75"]
BASIN_PRICE_COLS = ["kind", "n_tx", "n_towns", "median", "p25", "p75"]
# Lakehouse では割合（0〜1）で持っている列。アプリの表は decimal(18,2) なので、% にして（×100）入れる。
# 割合のまま入れると 0.047 が 0.05 に丸められ、画面の数字が変わってしまう
TOWN_PERCENT = ["flood_ratio", "ratio_band1", "ratio_band2", "ratio_band3"]
RES_BAND_PERCENT = ["share", "ref_share", "diff", "diff_low", "diff_high"]  # diff は % ポイント


def _ids(df: pd.DataFrame, keys: list[str]) -> pd.Series:
    return df[keys].astype(str).agg("|".join, axis=1).map(lambda s: str(uuid.uuid5(_NS, s)))


def _frame(df: pd.DataFrame, cols: list[str], keys: list[str]) -> pd.DataFrame:
    out = df[cols].copy()
    out.insert(0, "id", _ids(out, keys))
    return out.astype(object).where(out.notna(), None)


def _to_percent(df: pd.DataFrame, cols: list[str]) -> pd.DataFrame:
    out = df.copy()
    for c in cols:
        out[c] = (out[c].astype("float64") * 100).round(2)
    return out


def app_town(dim_town: pd.DataFrame, rel_station: pd.DataFrame | None = None) -> pd.DataFrame:
    town = _to_percent(dim_town, TOWN_PERCENT)
    primary = (rel_station[rel_station["is_primary"]].drop_duplicates("town_code").set_index("town_code")["station_key"]
               if rel_station is not None else pd.Series(dtype="object"))
    town["primary_station"] = town["town_code"].map(primary)  # Ontology の関係「町 → 最寄駅」。同じ駅の区域外の町を引く
    for c in ("center_lat", "center_lon"):  # decimal(9,6)。小数 6 桁（約 10cm）に丸める
        town[c] = town[c].astype("float64").round(6)
    for c in ("population", "households", "n_res_land", "n_res_house", "n_all_tx"):
        town[c] = town[c].fillna(0).astype("int64") if c in town else 0
    town["age65"] = town["age65"].astype("Int64") if "age65" in town else pd.NA
    town["age_hidden"] = town["age_hidden"].fillna(False).astype(bool) if "age_hidden" in town else False
    return _frame(town, APP_TOWN_COLS, ["town_code"])


def app_town_river(exposure: pd.DataFrame, dim_river: pd.DataFrame) -> pd.DataFrame:
    """町 → 川（Lakehouse exposure）。割合は %。川の名前は dim_river から。"""
    d = _to_percent(exposure, TOWN_PERCENT)
    d["river_code"] = d["river_code"].astype(str)
    d["river_name"] = d["river_code"].map(dim_river.assign(river_code=dim_river["river_code"].astype(str))
                                          .set_index("river_code")["river_name"])
    d["depth_band"] = d["depth_band"].astype("int64")
    return _frame(d, TOWN_RIVER_COLS, ["town_code", "river_code"])


def app_town_border(adjacent: pd.DataFrame, town_codes) -> pd.DataFrame:
    """町 → 境界で接する町（Lakehouse rel_town_adjacent、両方向）。両方の町が公開の町の表にある組だけ（画面が名前と位置を引けるもの）。"""
    keep = set(town_codes)
    d = adjacent[adjacent["town_code"].isin(keep) & adjacent["adjacent_town_code"].isin(keep)].copy()
    d["shared_border_m"] = d["shared_border_m"].astype("float64").round(1)
    return _frame(d, TOWN_BORDER_COLS, ["town_code", "adjacent_town_code"])


def app_town_station(rel_station: pd.DataFrame) -> pd.DataFrame:
    """町 → 取引に出てくる駅（Lakehouse rel_town_station）。share は %。駅までの時間の中央値は空のまま。"""
    d = _to_percent(rel_station, ["share"])
    d["median_minutes"] = d["median_minutes"].astype("float64").round(1)
    d["n_tx"] = d["n_tx"].astype("int64")
    d["rank"] = d["rank"].astype("int64")
    d["is_primary"] = d["is_primary"].astype(bool)
    return _frame(d, TOWN_STATION_COLS, ["town_code", "station_key"])


def app_town_price(town_price: pd.DataFrame, border_price: pd.DataFrame) -> pd.DataFrame:
    """TownPrice（specs/008）: その町の価格と、接する町をまとめた価格を 1 行に。どちらかに取引がある (町, 種類) だけ。"""
    border = border_price.rename(columns={c: f"border_{c}" for c in ("n_tx", "n_towns", "median", "p25", "p75")})
    d = town_price.merge(border, on=["town_code", "kind"], how="outer")
    for c in ("n_tx", "border_n_tx", "border_n_towns"):
        d[c] = d[c].fillna(0).astype(int)
    d = d.sort_values(["town_code", "kind"]).reset_index(drop=True)
    return _frame(d, TOWN_PRICE_COLS, ["town_code", "kind"])


def app_basin_price(df: pd.DataFrame) -> pd.DataFrame:
    """BasinPrice（specs/008）: 種類ごとの流域全体。"""
    return _frame(df.sort_values("kind").reset_index(drop=True), BASIN_PRICE_COLS, ["kind"])


def app_town_year(df: pd.DataFrame) -> pd.DataFrame:
    return _frame(df, TOWN_YEAR_COLS, ["town_code", "trade_year", "kind"])


def app_res_band(df: pd.DataFrame) -> pd.DataFrame:
    d = _to_percent(df, RES_BAND_PERCENT)
    d["comparison"] = d["comparison"].fillna("")  # 区分 0（区域外）は比較なし。キーにするため空文字
    return _frame(d, RES_BAND_COLS, ["band", "comparison"])


def app_res_year(df: pd.DataFrame) -> pd.DataFrame:
    return _frame(df, RES_YEAR_COLS, ["band", "trade_year", "kind"])


def app_people_band(df: pd.DataFrame) -> pd.DataFrame:
    """人口・世帯・65 歳以上は按分の小数のまま（小数 1 桁）入れ、画面で丸める。share65 は %。"""
    d = _to_percent(df, ["share65"])
    for c in ("population", "households", "age65"):
        d[c] = d[c].astype("float64").round(1)
    return _frame(d, PEOPLE_BAND_COLS, ["band", "method"])


def to_int(v):
    return None if v is None or (isinstance(v, float) and np.isnan(v)) else v


def connect(token: str):
    """Entra のトークンで SQL データベースにつなぐ。"""
    import struct

    import pyodbc

    raw = token.encode("utf-16-le")
    attrs = {1256: struct.pack(f"<I{len(raw)}s", len(raw), raw)}  # SQL_COPT_SS_ACCESS_TOKEN
    drivers = [d for d in pyodbc.drivers() if "SQL Server" in d]
    if not drivers:
        raise RuntimeError(f"SQL Server の ODBC ドライバが無い: {pyodbc.drivers()}")
    drv = sorted(drivers)[-1]
    return pyodbc.connect(
        f"Driver={{{drv}}};Server={SQL_SERVER};Database={SQL_DATABASE};Encrypt=yes;TrustServerCertificate=no",
        attrs_before=attrs, timeout=30)


def describe(conn) -> str:
    cur = conn.cursor()
    cur.execute("SELECT TABLE_SCHEMA, TABLE_NAME, COLUMN_NAME, DATA_TYPE, IS_NULLABLE, CHARACTER_MAXIMUM_LENGTH, NUMERIC_PRECISION, NUMERIC_SCALE "
                "FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA NOT IN ('sys','INFORMATION_SCHEMA') "
                "ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION")
    return "\n".join("\t".join(str(c) for c in r) for r in cur.fetchall())


def write_app_table(conn, name: str, df: pd.DataFrame, schema: str = "dbo") -> int:
    """全部消して入れ直す（何度流しても同じ結果になる）。"""
    cols = list(df.columns)
    cur = conn.cursor()
    cur.execute(f"DELETE FROM [{schema}].[{name}]")
    sql = f"INSERT INTO [{schema}].[{name}] ({','.join(f'[{c}]' for c in cols)}) VALUES ({','.join('?' * len(cols))})"
    rows = [tuple(to_int(v) for v in r) for r in df.itertuples(index=False, name=None)]
    cur.fast_executemany = True
    cur.executemany(sql, rows)
    conn.commit()
    return len(rows)


def run_publish(lh, connect_fn=None, read_table=None) -> dict[str, int]:
    """dim_town・rel_town_station・agg_*（residential.py・people.py）と、Ontology の関係の表（exposure・rel_town_adjacent）、価格の集計（agg_*_price、price.py）を読み、App_1 の SQL データベースに書く。"""
    if read_table is None:
        from deltalake import DeltaTable

        def read_table(name: str) -> pd.DataFrame:
            return DeltaTable(lh.table(name), storage_options=lh.storage_options or None).to_pandas()

    if connect_fn is None:
        import notebookutils

        def connect_fn():
            return connect(notebookutils.credentials.getToken(SQL_SCOPE))

    rel_station = read_table("rel_town_station")
    towns = app_town(read_table("dim_town"), rel_station)
    tables = {
        "Towns": towns,
        "TownYears": app_town_year(read_table("agg_town_year")),
        "ResBands": app_res_band(read_table("agg_res_band")),
        "ResYears": app_res_year(read_table("agg_res_year")),
        "PeopleBands": app_people_band(read_table("agg_people_band")),
        "TownRivers": app_town_river(read_table("exposure"), read_table("dim_river")),
        "TownBorders": app_town_border(read_table("rel_town_adjacent"), towns["town_code"]),
        "TownStations": app_town_station(rel_station),
        "TownPrices": app_town_price(read_table("agg_town_price"), read_table("agg_border_price")),
        "BasinPrices": app_basin_price(read_table("agg_basin_price")),
    }
    conn = connect_fn()
    try:
        return {f"app_{name}": write_app_table(conn, name, df) for name, df in tables.items()}
    finally:
        conn.close()


def run_dbinfo() -> str:
    """App_1 の SQL データベースの表と列を返す（表の名前・型を確かめる診断）。"""
    import notebookutils

    conn = connect(notebookutils.credentials.getToken(SQL_SCOPE))
    try:
        return describe(conn)
    finally:
        conn.close()
