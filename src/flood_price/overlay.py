"""PR 5: 重ね合わせ（浸水影響・隣接・最寄駅）。

PR 4 の町テーブルと PR 3 の浸水想定区域から、比較相手を選ぶための表を作る。

| テーブル           | 1 行          | 中身                                                                     |
|--------------------|---------------|--------------------------------------------------------------------------|
| dim_river          | 河川          | 河川コード・名前・管理者、区域にかかる町の数                             |
| exposure           | 町 × 河川     | その河川の浸水想定区域が町にかかる面積・割合（浸水深区分ごと）           |
| rel_town_adjacent  | 町 → 町       | 境界が線で接している組（両方向）と、接している長さ                       |
| dim_station        | 駅            | 取引 CSV の「最寄駅：名称」                                              |
| rel_town_station   | 町 → 駅       | 町の取引に出てくる駅と件数。いちばん多い駅が町の最寄駅（is_primary）    |

あわせて dim_town に、全河川をまとめた浸水の列（浸水割合・代表浸水深区分・3m以上の割合・浸水の区分）を足して書き直す。

浸水深区分（#2）: 0 区域外／1 0.5m未満／2 0.5〜3m／3 3m以上。河川どうし・区分どうしで重なる場所は深いほうをとる。
"""
from __future__ import annotations

import geopandas as gpd
import pandas as pd

from flood_price.town import GEO_CRS, PLANE_CRS, from_wkt

BANDS = (3, 2, 1)  # 深い順（重なりは深いほうをとる）
MIN_RATIO = 0.10  # 浸水割合の下限（#2）。0% より大きく 10% 未満は比較に入れない
MIN_SHARED_M = 10.0  # 隣接とみなす境界の長さ（m）。点や数 m だけ接する組を除く
_BUF = 1.0  # 境界の長さを測るときのバッファ（m）。WKT の丸めで境界がぴったり重ならないため

# 町に足す浸水の列（overlay で書き直すたびに一度消してから足す）
TOWN_FLOOD_COLS = ["flood_area_m2", "flood_ratio", "depth_band", "ratio_band1", "ratio_band2", "ratio_band3",
                   "exposure_class"]


# ---------------------------------------------------------------- 浸水


def _plane(gdf: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    g = gdf.to_crs(PLANE_CRS)
    g["geometry"] = g.geometry.make_valid()
    return g


def _band_areas(pieces: gpd.GeoDataFrame, keys: list[str]) -> pd.DataFrame:
    """町と重ねた断片（keys・river_code・depth_band・geometry）→ keys ごとの区分別面積。重なりは深いほうをとる。

    A31a は 1 つの河川の中ではポリゴンが重ならない（実データで確認: 面積の和と結合の差は 0.0003% 未満）。
    重なりがあり得るのは河川どうしだけなので、1 河川だけの組は面積を足すだけにする（結合は遅い）。
    """
    rows = []
    for k, g in pieces.groupby(keys, sort=True):
        k = k if isinstance(k, tuple) else (k,)
        if g["river_code"].nunique() == 1:
            a = g.geometry.area.groupby(g["depth_band"]).sum()
            rows.append({**dict(zip(keys, k)), **{f"area_band{b}": float(a.get(b, 0.0)) for b in BANDS}})
            continue
        covered = None
        areas = {}
        for band in BANDS:
            part = g[g["depth_band"] == band].geometry
            if part.empty:
                areas[band] = 0.0
                continue
            u = part.union_all()
            if covered is not None:
                u = u.difference(covered)
            areas[band] = float(u.area)
            covered = u if covered is None else covered.union(u)
        rows.append({**dict(zip(keys, k)), **{f"area_band{b}": areas[b] for b in BANDS}})
    cols = keys + [f"area_band{b}" for b in BANDS]
    return pd.DataFrame(rows, columns=cols)


def _add_ratios(df: pd.DataFrame, town_area: pd.Series) -> pd.DataFrame:
    df = df.copy()
    area = df["town_code"].map(town_area)
    df["flood_area_m2"] = df[[f"area_band{b}" for b in BANDS]].sum(axis=1)
    df["flood_ratio"] = (df["flood_area_m2"] / area).clip(upper=1.0)
    for b in BANDS:
        df[f"ratio_band{b}"] = (df[f"area_band{b}"] / area).clip(upper=1.0)
    # 代表浸水深区分 = 区域にかかる部分で面積がいちばん広い区分（同じなら深いほう）
    df["depth_band"] = [
        max(BANDS, key=lambda b: (r[f"area_band{b}"], b)) if r["flood_area_m2"] > 0 else 0
        for _, r in df.iterrows()
    ]
    return df


def exposure_class(ratio: float) -> str:
    """浸水割合 → 区分。比較（PR 6）では「区域にかかる」と「区域外」だけを使う。"""
    if ratio <= 0:
        return "区域外"
    if ratio < MIN_RATIO:
        return "わずか"  # 0% より大きく 10% 未満（#2「浸水割合の下限」）
    return "区域にかかる"


def overlay_flood(town: gpd.GeoDataFrame, flood: gpd.GeoDataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """町 × 浸水想定区域。(exposure: 町×河川, town_flood: 町ごと・全河川) を返す。"""
    t = _plane(town[["town_code", "area_m2", "geometry"]])
    f = _plane(flood[["river_code", "depth_band", "geometry"]])
    pieces = gpd.overlay(t[["town_code", "geometry"]], f, how="intersection", keep_geom_type=True)
    town_area = t.set_index("town_code")["area_m2"]

    exp = _add_ratios(_band_areas(pieces, ["town_code", "river_code"]), town_area)
    exp = exp[exp["flood_area_m2"] > 0].reset_index(drop=True)

    whole = _band_areas(pieces, ["town_code"])
    whole = t[["town_code"]].merge(whole, on="town_code", how="left").fillna(0.0)
    whole = _add_ratios(whole, town_area)
    whole["exposure_class"] = whole["flood_ratio"].map(exposure_class)

    exp_cols = ["town_code", "river_code", "flood_area_m2", "flood_ratio", "depth_band",
                "ratio_band1", "ratio_band2", "ratio_band3"]
    return exp[exp_cols], whole[["town_code"] + TOWN_FLOOD_COLS]


def build_dim_river(flood: pd.DataFrame, exposure: pd.DataFrame) -> pd.DataFrame:
    r = (flood[["river_code", "river_name", "manager_code", "manager_name"]]
         .drop_duplicates("river_code").sort_values("river_code").reset_index(drop=True))
    n = exposure[exposure["flood_ratio"] >= MIN_RATIO].groupby("river_code")["town_code"].nunique()
    r["n_towns_exposed"] = r["river_code"].map(n).fillna(0).astype(int)
    return r


# 浸水深区分（#2 の定義。先行研究の区切りに合わせる）。Ontology の「浸水深区分」エンティティのもと
DEPTH_BANDS = (
    (0, "区域外", "浸水想定区域の外", None, None),
    (1, "0.5m未満", "床下相当", 0.0, 0.5),
    (2, "0.5〜3m", "1階床上相当", 0.5, 3.0),
    (3, "3m以上", "2階床上相当", 3.0, None),
)


def build_dim_depth_band() -> pd.DataFrame:
    return pd.DataFrame(
        [{"depth_band_key": k, "depth_band_label": label, "depth_band_note": note,
          "lower_m": lo, "upper_m": hi} for k, label, note, lo, hi in DEPTH_BANDS]
    ).astype({"depth_band_key": "int64", "lower_m": "Float64", "upper_m": "Float64"})


# ---------------------------------------------------------------- 隣接


def build_adjacent(town: gpd.GeoDataFrame, min_shared_m: float = MIN_SHARED_M) -> pd.DataFrame:
    """境界が線で接している町の組（両方向）。

    接している長さ ≒ 両方を 1m 太らせて重なった面積 ÷ 2。点で接するだけなら数 m² にしかならない。
    """
    t = _plane(town[["town_code", "geometry"]]).reset_index(drop=True)
    buf = t.copy()
    buf["geometry"] = t.geometry.buffer(_BUF)
    pairs = gpd.sjoin(buf, buf, predicate="intersects", how="inner")
    pairs = pairs[pairs["town_code_left"] < pairs["town_code_right"]]
    geom = buf.geometry
    rows = []
    for i, j, a, b in zip(pairs.index, pairs["index_right"], pairs["town_code_left"], pairs["town_code_right"]):
        shared = geom.iloc[i].intersection(geom.iloc[j]).area / (2 * _BUF)
        if shared >= min_shared_m:
            rows.append((a, b, round(shared, 1)))
    one = pd.DataFrame(rows, columns=["town_code", "adjacent_town_code", "shared_border_m"])
    other = one.rename(columns={"town_code": "adjacent_town_code", "adjacent_town_code": "town_code"})
    return (pd.concat([one, other[one.columns]], ignore_index=True)
            .sort_values(["town_code", "adjacent_town_code"]).reset_index(drop=True))


# ---------------------------------------------------------------- 駅


def build_stations(fact_tx: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """(dim_station, rel_town_station)。

    町の最寄駅（#2）: 町の取引に出てくる「最寄駅：名称」のうち、いちばん多い駅。
    同数なら駅距離（分）の中央値が短い駅、それも同じなら駅名の順。除外する取引（exclude_reason）も数える
    （駅は取引の価格ではなく場所の情報なので）。
    """
    tx = fact_tx[fact_tx["town_code"].notna() & (fact_tx["station_name"].fillna("").str.strip() != "")]
    rel = (tx.groupby(["town_code", "station_name"])
           .agg(n_tx=("tx_id", "size"), median_minutes=("station_minutes", "median"))
           .reset_index())
    rel["share"] = rel["n_tx"] / rel.groupby("town_code")["n_tx"].transform("sum")
    rel = rel.sort_values(["town_code", "n_tx", "median_minutes", "station_name"],
                          ascending=[True, False, True, True], na_position="last")
    rel["rank"] = rel.groupby("town_code").cumcount() + 1
    rel["is_primary"] = rel["rank"] == 1
    rel = rel.rename(columns={"station_name": "station_key"}).reset_index(drop=True)
    rel["share"] = rel["share"].round(4)

    st = (tx.groupby("station_name")
          .agg(n_tx=("tx_id", "size"), median_minutes=("station_minutes", "median"))
          .reset_index())
    primary = rel[rel["is_primary"]].groupby("station_key")["town_code"].nunique()
    st["n_towns_primary"] = st["station_name"].map(primary).fillna(0).astype(int)
    st.insert(0, "station_key", st["station_name"])  # キーは駅名（取引 CSV の表記のまま。例「春日井(ＪＲ)」）
    rel_cols = ["town_code", "station_key", "n_tx", "share", "median_minutes", "rank", "is_primary"]
    return st.sort_values("station_key").reset_index(drop=True), rel[rel_cols]


# ---------------------------------------------------------------- まとめて実行


def run_overlay(lh, read_table=None) -> dict[str, int]:
    """dim_town・fact_tx・raw_flood を読み、PR 5 の表を書く。dim_town には浸水の列を足して書き直す。"""
    from flood_price.ingest import write_table

    if read_table is None:
        from deltalake import DeltaTable

        def read_table(name: str) -> pd.DataFrame:
            return DeltaTable(lh.table(name), storage_options=lh.storage_options or None).to_pandas()

    town = from_wkt(read_table("dim_town"))
    town = town.drop(columns=[c for c in TOWN_FLOOD_COLS if c in town.columns])
    flood = from_wkt(read_table("raw_flood"))
    fact = read_table("fact_tx")

    exposure, town_flood = overlay_flood(town, flood)
    town = town.merge(town_flood, on="town_code", how="left")
    river = build_dim_river(flood, exposure)
    adjacent = build_adjacent(town)
    station, rel_station = build_stations(fact)

    result = {
        "dim_river": write_table(river, lh, "dim_river"),
        "dim_depth_band": write_table(build_dim_depth_band(), lh, "dim_depth_band"),
        "exposure": write_table(exposure, lh, "exposure"),
        "rel_town_adjacent": write_table(adjacent, lh, "rel_town_adjacent"),
        "dim_station": write_table(station, lh, "dim_station"),
        "rel_town_station": write_table(rel_station, lh, "rel_town_station"),
        "dim_town": write_table(gpd.GeoDataFrame(town, geometry="geometry", crs=GEO_CRS), lh, "dim_town"),
    }
    print(town["exposure_class"].value_counts().to_string())
    print(town.loc[town["exposure_class"] == "区域にかかる", "depth_band"].value_counts().sort_index().to_string())
    return result
