"""PR 3: 取り込み（raw 層）。

3 種類の公開データを Lakehouse の raw テーブルにする。加工（町への集約・結合）は PR 4 以降。

| raw テーブル       | 元データ                                   | 取り方                         |
|--------------------|--------------------------------------------|--------------------------------|
| raw_flood          | 国土数値情報 A31a（2024年度、想定最大規模） | 自動ダウンロード               |
| raw_boundary       | e-Stat 令和2年国勢調査 小地域（町丁・字等） | 自動ダウンロード               |
| raw_tx             | 不動産情報ライブラリ 取引価格 CSV（土地、土地と建物） | 手でダウンロードし Files/raw/tx_land・tx_house に置く |
| raw_zoning         | 国土数値情報 A29（2019年度、用途地域）      | 自動ダウンロード（PR 6）       |
| raw_landuse        | 国土数値情報 L03-b（2021年度、100m メッシュ）の建物用地 | 自動ダウンロード（PR 6） |
| raw_landprice      | 国土数値情報 L01・L02（2026年、地価公示・地価調査） | 自動ダウンロード（PR 6） |
| raw_census         | e-Stat 令和2年国勢調査 小地域集計（人口・世帯・年齢） | 自動ダウンロード（specs/004。people.py で読む） |

Fabric の Notebook（nb_ingest）からも、手元の Python からも同じ関数を呼ぶ。
"""
from __future__ import annotations

import io
import re
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

import geopandas as gpd
import pandas as pd

# ---------------------------------------------------------------- 設定

A31A_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/A31a/A31a-24/A31a-24_{area}_10_GEOJSON.zip"
ESTAT_URL = (
    "https://www.e-stat.go.jp/gis/statmap-search/data?dlserveyId=A002005212020"
    "&code={city}&coordSys=1&format=shape&downloadType=5&datum=2011"
)

# specs/004: 国勢調査 2020 小地域集計（愛知県）。T001081 = 人口・世帯、T001082 = 年齢（5 歳階級）
CENSUS_URL = "https://www.e-stat.go.jp/gis/statmap-search/data?statsId={sid}&code=23&downloadType=2"
CENSUS_TABLES = ("T001081", "T001082")
# 取引の zip を置く Files の下のフォルダ（種類ごと。specs/004）
TX_FOLDERS = ("raw/tx_land", "raw/tx_house")

# PR 6: 取引の場所の絞り込み（用途地域・土地利用）と、座標のある地価公示・地価調査
A29_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/A29/A29-19/A29-19_23_GML.zip"
L03B_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/L03-b/L03-b-21/L03-b-21_{mesh}-jgd2011_GML.zip"
L03B_MESHES = ("5236", "5237", "5336", "5337")  # 22 市区町村を覆う 1 次メッシュ
L0X_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/{kind}/{kind}-26/{kind}-26_23_GML.zip"

# 庄内川水系の河川を収録している A31a のファイル（85=中部地整、23=愛知県）
# 岐阜県（21: 土岐川）は対象外（#2）。85 に岐阜県側の区域が含まれても、PR 4 で愛知県の小地域と重ねた時点で落ちる
A31A_AREAS = ("85", "23")

# 浸水想定区域が庄内川水系（新川を除く）にかかる愛知県の 22 市区町村（#2。岐阜県は対象外）
BASIN_CITIES = (
    "23101", "23102", "23103", "23104", "23105", "23109", "23110", "23111", "23113", "23115",
    "23203", "23204", "23206", "23219", "23220", "23226", "23233", "23234", "23237", "23238",
    "23342", "23424",
)


@dataclass(frozen=True)
class RiverFilter:
    """対象河川。#2「対象河川」= 庄内川水系、新川は含めない。"""

    code_prefix: str = "850508"
    exclude_names: tuple[str, ...] = ("新川",)

    def match(self, code: str, name: str) -> bool:
        return code.startswith(self.code_prefix) and name not in self.exclude_names


# ---------------------------------------------------------------- 浸水想定区域

# A31a のファイル名: A31a-20-24_85_8505080001_10.geojson
#   20 = 想定最大規模（L2）。10 は計画規模、30 は継続時間、41/42 は家屋倒壊等氾濫想定区域
_A31A_NAME = re.compile(r"A31a-(?P<kind>\d{2})-24_(?P<area>\d{2})_(?P<river>\d{10})_10\.geojson$")

# A31a_205（浸水深ランク）→ 浸水深の範囲（m）
DEPTH_RANK_M = {
    1: (0.0, 0.5),
    2: (0.5, 3.0),
    3: (3.0, 5.0),
    4: (5.0, 10.0),
    5: (10.0, 20.0),
    6: (20.0, None),
}


def depth_band(rank: int) -> int:
    """浸水深ランク → #2 の浸水深区分（1: 0.5m未満 / 2: 0.5〜3m / 3: 3m以上）。区域外は 0。"""
    if rank == 1:
        return 1
    if rank == 2:
        return 2
    if rank >= 3:
        return 3
    raise ValueError(f"浸水深ランクが想定外: {rank}")


def read_flood_zip(data: bytes, rivers: RiverFilter = RiverFilter()) -> gpd.GeoDataFrame:
    """A31a の zip から、想定最大規模（20_）の対象河川だけを読む。

    zip 内のフォルダ名は Shift-JIS が化けているので、ファイル名の規則で選ぶ。
    """
    frames = []
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for name in z.namelist():
            m = _A31A_NAME.search(name)
            if not m or m["kind"] != "20" or not m["river"].startswith(rivers.code_prefix):
                continue
            gdf = gpd.read_file(io.BytesIO(z.read(name)))
            frames.append(gdf)
    if not frames:
        return _empty_flood()
    gdf = pd.concat(frames, ignore_index=True)
    gdf = gpd.GeoDataFrame(gdf, geometry="geometry", crs=frames[0].crs)
    out = gpd.GeoDataFrame(
        {
            "river_code": gdf["A31a_201"].astype(str),
            "river_name": gdf["A31a_202"].astype(str),
            "manager_code": gdf["A31a_203"].astype(str),
            "manager_name": gdf["A31a_204"].astype(str),
            "depth_rank": gdf["A31a_205"].astype(int),
        },
        geometry=gdf.geometry,
        crs=gdf.crs,
    )
    keep = [rivers.match(c, n) for c, n in zip(out["river_code"], out["river_name"])]
    out = out[keep].reset_index(drop=True)
    out["depth_band"] = out["depth_rank"].map(depth_band).astype(int)
    return out


def _empty_flood() -> gpd.GeoDataFrame:
    cols = ["river_code", "river_name", "manager_code", "manager_name", "depth_rank", "depth_band"]
    return gpd.GeoDataFrame({c: [] for c in cols}, geometry=[], crs="EPSG:6668")


# ---------------------------------------------------------------- 小地域境界

def read_boundary_zip(data: bytes, city: str) -> gpd.GeoDataFrame:
    """e-Stat 小地域（shape）の zip を読む。町への集約は PR 4（ここでは丁目単位のまま）。"""
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        shp = [n for n in z.namelist() if n.lower().endswith(".shp")]
        if len(shp) != 1:
            raise ValueError(f"{city}: shp が {len(shp)} 個ある")
        gdf = gpd.read_file(io.BytesIO(data), layer=Path(shp[0]).stem, encoding="cp932")
    cols = {
        "KEY_CODE": "key_code",
        "PREF_NAME": "pref_name",
        "CITY_NAME": "city_name",
        "S_NAME": "s_name",
        "HCODE": "hcode",
        "AREA": "area_m2",
    }
    missing = [c for c in cols if c not in gdf.columns]
    if missing:
        raise ValueError(f"{city}: 小地域の列が足りない {missing}")
    out = gdf[list(cols)].rename(columns=cols)
    out.insert(0, "city_code", city)
    out["hcode"] = out["hcode"].astype(int)
    return gpd.GeoDataFrame(out, geometry=gdf.geometry, crs=gdf.crs)


def town_name(s_name: str | None) -> str | None:
    """小地域名 → 町・大字名（PR 4 で集約に使う）。取引 CSV の地区名と同じ単位にする。

    - 先頭の「大字」を外す: 「大字小牧原新田」→「小牧原新田」
    - 丁目を外す: 「小牧一丁目」→「小牧」
    - 小字（「字〜」以降）を外す: 「田代町字岩谷」→「田代町」、「猪高町大字猪子石字山之端」→「猪高町大字猪子石」
    - かっこ書きを外す: 「森後町（字・丁目なし）」→「森後町」
    """
    if s_name is None or (isinstance(s_name, float) and pd.isna(s_name)):
        return None
    name = re.sub(r"[（(].*?[）)]", "", str(s_name)).strip()
    name = re.sub(r"^大字", "", name)
    name = re.sub(r"(?<=.)(?<!大)字.*$", "", name)
    name = re.sub(r"[一二三四五六七八九十〇０-９0-9]+丁目$", "", name)
    return name


# ---------------------------------------------------------------- 取引価格

# 不動産情報ライブラリの CSV の列名 → 英語名。
# 列名は年によって少し違う（全角/半角カッコ、「（㎡単価）」の表記）ので候補を並べる。
# ここにない列が来たら止める（列を黙って落とさないため）。
TX_COLUMNS: dict[str, tuple[str, ...]] = {
    "kind": ("種類",),
    "price_info_type": ("価格情報区分",),
    "region": ("地域",),
    "city_code": ("市区町村コード",),
    "pref_name": ("都道府県名",),
    "city_name": ("市区町村名",),
    "district_name": ("地区名",),
    "station_name": ("最寄駅：名称",),
    "station_minutes": ("最寄駅：距離（分）",),
    "price_total": ("取引価格（総額）",),
    "price_per_tsubo": ("坪単価",),
    "layout": ("間取り",),
    "area_m2": ("面積（㎡）",),
    "price_per_m2": ("取引価格（㎡単価）",),
    "land_shape": ("土地の形状",),
    "frontage_m": ("間口",),
    "floor_area_m2": ("延床面積（㎡）",),
    "building_year": ("建築年",),
    "structure": ("建物の構造",),
    "use": ("用途",),
    "future_use": ("今後の利用目的",),
    "road_direction": ("前面道路：方位",),
    "road_type": ("前面道路：種類",),
    "road_width_m": ("前面道路：幅員（ｍ）",),
    "city_planning": ("都市計画",),
    "coverage_ratio": ("建ぺい率（％）",),
    "floor_area_ratio": ("容積率（％）",),
    "trade_period": ("取引時期",),
    "renovation": ("改装",),
    "remarks": ("取引の事情等",),
}

_TRADE_PERIOD = re.compile(r"(?P<y>\d{4})年第(?P<q>[1-4１-４])四半期")
_ZEN = str.maketrans("０１２３４５６７８９", "0123456789")


def _norm(col: str) -> str:
    """全角/半角カッコやスペースの揺れを吸収する。"""
    return re.sub(r"\s", "", col).replace("(", "（").replace(")", "）").replace(":", "：")


def rename_tx_columns(df: pd.DataFrame, strict: bool = False) -> pd.DataFrame:
    """日本語の列名 → 英語名。

    対応表にない列は、strict=True なら止める。False なら extra_1, extra_2 … にして残し、
    元の列名を表示する（Delta の列名に使えない文字があるため。列は黙って落とさない）。
    """
    lookup = {_norm(jp): en for en, jps in TX_COLUMNS.items() for jp in jps}
    unknown = [c for c in df.columns if _norm(c) not in lookup and c != "No"]
    if unknown and strict:
        raise ValueError(f"取引 CSV に対応表にない列がある: {unknown}（TX_COLUMNS に足す）")
    names = {c: lookup[_norm(c)] for c in df.columns if _norm(c) in lookup}
    names.update({c: f"extra_{i}" for i, c in enumerate(unknown, 1)})
    if unknown:
        print("対応表にない列（extra_N として残した）:", {f"extra_{i}": c for i, c in enumerate(unknown, 1)})
    return df.drop(columns=[c for c in ["No"] if c in df.columns]).rename(columns=names)


def parse_trade_period(s: str | None) -> tuple[int | None, int | None]:
    """「2020年第3四半期」→ (2020, 3)。"""
    if not isinstance(s, str):
        return None, None
    m = _TRADE_PERIOD.search(s.translate(_ZEN))
    if not m:
        return None, None
    return int(m["y"]), int(m["q"].translate(_ZEN))


def _decode_csv(data: bytes) -> pd.DataFrame:
    """文字コードは Shift-JIS（cp932）を先に試し、だめなら UTF-8（BOM 付き含む）。"""
    for enc in ("cp932", "utf-8-sig"):
        try:
            return pd.read_csv(io.BytesIO(data), encoding=enc, dtype=str, keep_default_na=False)
        except UnicodeDecodeError:
            continue
    raise ValueError("取引 CSV の文字コードが cp932 でも UTF-8 でもない")


def read_tx_csv(data: bytes, source: str, strict: bool = False) -> pd.DataFrame:
    """取引 CSV を読む。値は文字列のまま（型の整理は PR 4）。年・四半期だけ足す。"""
    df = rename_tx_columns(_decode_csv(data), strict=strict)
    yq = [parse_trade_period(v) for v in df.get("trade_period", pd.Series([None] * len(df)))]
    df["trade_year"] = pd.array([y for y, _ in yq], dtype="Int64")
    df["trade_quarter"] = pd.array([q for _, q in yq], dtype="Int64")
    df["source_file"] = source
    return df


# ---------------------------------------------------------------- 用途地域・土地利用・地価（PR 6）


def _zip_member(z: zipfile.ZipFile, suffix: str) -> list[str]:
    """zip 内のフォルダ名は Shift-JIS が化けているので、ファイル名の終わりで選ぶ。"""
    return [n for n in z.namelist() if n.endswith(suffix) and "/._" not in n]


def a29_city_codes(cities: Iterable[str]) -> list[str]:
    """A29 は名古屋市を区ではなく市（23100）で 1 ファイルにしている。"""
    return sorted({"23100" if c.startswith("231") else c for c in cities})


def read_zoning_zip(data: bytes, cities: Iterable[str] = BASIN_CITIES) -> gpd.GeoDataFrame:
    """A29（用途地域）の zip から、対象の市の GeoJSON を読む。用途地域のデータが無い市（瀬戸市）は飛ばす。"""
    frames = []
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for c in a29_city_codes(cities):
            names = _zip_member(z, f"A29-19_{c}.geojson")
            if names:
                frames.append(gpd.read_file(io.BytesIO(z.read(names[0]))).to_crs("EPSG:6668"))
    if not frames:
        return gpd.GeoDataFrame({"city_code": [], "zoning_code": [], "zoning_name": [],
                                 "coverage_ratio": [], "floor_area_ratio": []}, geometry=[], crs="EPSG:6668")
    g = pd.concat(frames, ignore_index=True)
    return gpd.GeoDataFrame({
        "city_code": g["A29_001"].astype(str),
        "zoning_code": pd.to_numeric(g["A29_004"], errors="coerce").astype("Int64"),
        "zoning_name": g["A29_005"].astype(str),
        "coverage_ratio": pd.to_numeric(g["A29_006"], errors="coerce"),
        "floor_area_ratio": pd.to_numeric(g["A29_007"], errors="coerce"),
    }, geometry=g.geometry, crs="EPSG:6668")


L03B_BUILT = "0700"  # 建物用地


def read_landuse_zip(data: bytes, bbox: tuple[float, float, float, float] | None = None) -> gpd.GeoDataFrame:
    """L03-b（土地利用細分メッシュ）の zip から、建物用地のメッシュだけ読む。bbox（緯度経度）で範囲を絞れる。"""
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = _zip_member(z, ".geojson")
        if len(names) != 1:
            raise ValueError(f"L03-b の GeoJSON が {len(names)} 個ある")
        g = gpd.read_file(io.BytesIO(z.read(names[0])), bbox=bbox)
    # 列名は GeoJSON では日本語、シェープファイルでは記号
    code = "L03b_001" if "L03b_001" in g.columns else "細分メッシュコード"
    use = "L03b_002" if "L03b_002" in g.columns else "土地利用種別"
    g = g[g[use].astype(str) == L03B_BUILT]
    return gpd.GeoDataFrame({"mesh_code": g[code].astype(str), "land_use": g[use].astype(str)},
                            geometry=g.geometry, crs=g.crs or "EPSG:6668").to_crs("EPSG:6668")


# 地価公示（L01）・地価調査（L02）の 2026 年版の列。列の番号は年によって変わるので、年を変えたら確かめる
LANDPRICE_COLUMNS = {
    "L01": {"use_code": "L01_002", "price": "L01_008", "city_code": "L01_001", "address": "L01_025",
            "area_m2": "L01_027", "station_name": "L01_048", "station_m": "L01_050", "zoning": "L01_051",
            "area_division": "L01_053", "coverage_ratio": "L01_057", "floor_area_ratio": "L01_058",
            "year": "L01_007"},
    "L02": {"use_code": "L02_001", "price": "L02_006", "city_code": "L02_020", "address": "L02_022",
            "area_m2": "L02_024", "station_name": "L02_045", "station_m": "L02_046", "zoning": "L02_047",
            "area_division": "L02_049", "coverage_ratio": "L02_051", "floor_area_ratio": "L02_052",
            "year": "L02_005"},
}
LANDPRICE_USE = {"000": "住宅地", "003": "宅地見込地", "005": "商業地", "007": "準工業地", "009": "工業地",
                 "010": "調整区域内宅地", "013": "林地", "020": "林地"}


def read_landprice_zip(data: bytes, kind: str, cities: Iterable[str] = BASIN_CITIES) -> gpd.GeoDataFrame:
    """地価公示（kind="L01"）・地価調査（"L02"）の zip から、対象の市区町村の地点を読む。"""
    cols = LANDPRICE_COLUMNS[kind]
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = _zip_member(z, ".geojson")
        if len(names) != 1:
            raise ValueError(f"{kind} の GeoJSON が {len(names)} 個ある")
        g = gpd.read_file(io.BytesIO(z.read(names[0])))
    out = pd.DataFrame({k: g[v] for k, v in cols.items()})
    out["city_code"] = out["city_code"].astype(str)
    keep = out["city_code"].isin(set(cities)).to_numpy()
    out = out[keep].reset_index(drop=True)
    geom = g.geometry[keep].reset_index(drop=True)
    for c in ("price", "area_m2", "station_m", "coverage_ratio", "floor_area_ratio", "year"):
        out[c] = pd.to_numeric(out[c], errors="coerce")
    # price・area_m2 は小数にする（fact_point_compare・dim_town と型をそろえる。Ontology は同名のプロパティの型をそろえる必要がある）
    out[["price", "area_m2"]] = out[["price", "area_m2"]].astype("float64")
    if (out["price"].fillna(0) <= 0).any() or out["price"].median() < 1000:
        raise ValueError(f"{kind}: 価格の列が想定と違う（LANDPRICE_COLUMNS を確かめる）")
    out["use_code"] = out["use_code"].astype(str)
    out["use_class"] = out["use_code"].map(LANDPRICE_USE).fillna(out["use_code"])
    out.insert(0, "kind", "地価公示" if kind == "L01" else "地価調査")
    out.insert(0, "point_id", [f"{kind}-{c}-{i:04d}" for i, c in enumerate(out["city_code"])])
    return gpd.GeoDataFrame(out, geometry=geom, crs=g.crs).to_crs("EPSG:6668")


# ---------------------------------------------------------------- 書き込み


@dataclass
class Lakehouse:
    """書き込み先。Fabric では abfss://...、手元ではローカルのフォルダ。"""

    root: str  # 例: abfss://<ws>@onelake.dfs.fabric.microsoft.com/<lh>.Lakehouse
    storage_options: dict[str, str] = field(default_factory=dict)

    def table(self, name: str) -> str:
        return f"{self.root.rstrip('/')}/Tables/{name}"

    def files(self, path: str) -> str:
        return f"{self.root.rstrip('/')}/Files/{path.lstrip('/')}"


def to_arrow_frame(gdf: pd.DataFrame) -> pd.DataFrame:
    """GeoDataFrame → ジオメトリを WKT（緯度経度 EPSG:6668）にした普通の DataFrame。"""
    if isinstance(gdf, gpd.GeoDataFrame):
        g = gdf.to_crs("EPSG:6668") if gdf.crs and gdf.crs.to_epsg() != 6668 else gdf
        df = pd.DataFrame(g.drop(columns=g.geometry.name))
        df["geometry_wkt"] = g.geometry.to_wkt()
        return df
    return gdf


def write_table(df: pd.DataFrame, lh: Lakehouse, name: str) -> int:
    from deltalake import write_deltalake

    frame = to_arrow_table(to_arrow_frame(df))
    write_deltalake(
        lh.table(name), frame, mode="overwrite", schema_mode="overwrite",
        storage_options=lh.storage_options or None,
    )
    return frame.num_rows


def to_arrow_table(df: pd.DataFrame):
    """DataFrame → pyarrow Table。全部空の列（例: tx_as_of を渡さなかったときの data_as_of）は文字列にする。
    Arrow の null 型は Delta Lake に書けず、deltalake の版によっては
    「Invalid data type for Delta Lake: Null」で止まるため（Fabric で起きた）。"""
    import pyarrow as pa

    table = pa.Table.from_pandas(df, preserve_index=False)
    fields = [pa.field(f.name, pa.string()) if pa.types.is_null(f.type) else f for f in table.schema]
    return table.cast(pa.schema(fields))


# ---------------------------------------------------------------- まとめて実行


def fetch(url: str, timeout: int = 300) -> bytes:
    import requests

    r = requests.get(url, timeout=timeout, headers={"User-Agent": "fabric-flood-price-iq"})
    r.raise_for_status()
    return r.content


def ingest_flood(lh: Lakehouse, rivers: RiverFilter = RiverFilter(),
                 areas: Iterable[str] = A31A_AREAS, get=fetch) -> int:
    frames = [read_flood_zip(get(A31A_URL.format(area=a)), rivers) for a in areas]
    gdf = gpd.GeoDataFrame(pd.concat(frames, ignore_index=True), geometry="geometry", crs="EPSG:6668")
    return write_table(gdf, lh, "raw_flood")


def ingest_boundary(lh: Lakehouse, cities: Iterable[str] = BASIN_CITIES, get=fetch) -> int:
    frames = [read_boundary_zip(get(ESTAT_URL.format(city=c)), c) for c in cities]
    crs = frames[0].crs
    gdf = gpd.GeoDataFrame(pd.concat([f.to_crs(crs) for f in frames], ignore_index=True),
                           geometry="geometry", crs=crs)
    return write_table(gdf, lh, "raw_boundary")


def expand_tx_files(files: dict[str, bytes]) -> dict[str, bytes]:
    """サイトからダウンロードした zip はそのまま置けるように、中の CSV を取り出す。"""
    out: dict[str, bytes] = {}
    for name, data in files.items():
        if name.lower().endswith(".zip"):
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                for inner in z.namelist():
                    if inner.lower().endswith(".csv"):
                        out[f"{name}/{inner}"] = z.read(inner)
        elif name.lower().endswith(".csv"):
            out[name] = data
    return out


def parse_elevation(raw: bytes) -> pd.DataFrame:
    """町の中心の標高 CSV（town_code, elevation_m, source）→ raw_elevation。数値にならない行は標高を空にする。"""
    import io

    d = pd.read_csv(io.BytesIO(raw), dtype={"town_code": str}, encoding="utf-8")
    if not {"town_code", "elevation_m"} <= set(d.columns):
        raise ValueError("標高 CSV には town_code と elevation_m の列が要る")
    d["elevation_m"] = pd.to_numeric(d["elevation_m"], errors="coerce")
    d = d.drop_duplicates("town_code")
    return d[["town_code", "elevation_m"] + (["source"] if "source" in d else [])].reset_index(drop=True)


def ingest_elevation(lh: "Lakehouse", raw: bytes) -> int:
    """Files/raw/elevation/town_elevation.csv（国土地理院の標高 API で、町の中心を引いたもの）→ raw_elevation。"""
    return write_table(parse_elevation(raw), lh, "raw_elevation")


def fetch_census(get=fetch) -> dict[str, bytes]:
    """国勢調査 2020 小地域集計の zip（CENSUS_TABLES）を取る。{表の ID: zip}。"""
    return {sid: get(CENSUS_URL.format(sid=sid)) for sid in CENSUS_TABLES}


def ingest_tx(lh: Lakehouse, csv_files: dict[str, bytes], data_as_of: str | None = None) -> int:
    """csv_files: {ファイル名: 中身}。Fabric では TX_FOLDERS（Files/raw/tx_land・tx_house）の *.csv / *.zip を読んで渡す。
    種類（土地／土地と建物）は CSV の「種類」列（kind）で分かる。

    data_as_of: CSV をダウンロードした日（YYYY-MM-DD）。デモでは 1 回だけ取った静止点を使うので記録しておく。
    """
    csv_files = expand_tx_files(csv_files)
    if not csv_files:
        raise ValueError("取引 CSV がない（Files/raw/tx_land・tx_house に置く）")
    df = pd.concat([read_tx_csv(b, n) for n, b in sorted(csv_files.items())], ignore_index=True)
    df["data_as_of"] = data_as_of or None
    return write_table(df, lh, "raw_tx")


def ingest_zoning(lh: Lakehouse, cities: Iterable[str] = BASIN_CITIES, get=fetch) -> int:
    return write_table(read_zoning_zip(get(A29_URL), cities), lh, "raw_zoning")


def ingest_landuse(lh: Lakehouse, meshes: Iterable[str] = L03B_MESHES,
                   bbox: tuple[float, float, float, float] | None = (136.65, 34.95, 137.20, 35.40), get=fetch) -> int:
    """建物用地のメッシュ。bbox は 22 市区町村を囲む範囲（緯度経度）。"""
    frames = [read_landuse_zip(get(L03B_URL.format(mesh=m)), bbox) for m in meshes]
    g = gpd.GeoDataFrame(pd.concat(frames, ignore_index=True), geometry="geometry", crs="EPSG:6668")
    return write_table(g, lh, "raw_landuse")


def ingest_landprice(lh: Lakehouse, cities: Iterable[str] = BASIN_CITIES, get=fetch) -> int:
    frames = [read_landprice_zip(get(L0X_URL.format(kind=k)), k, cities) for k in ("L01", "L02")]
    g = gpd.GeoDataFrame(pd.concat(frames, ignore_index=True), geometry="geometry", crs="EPSG:6668")
    return write_table(g, lh, "raw_landprice")
