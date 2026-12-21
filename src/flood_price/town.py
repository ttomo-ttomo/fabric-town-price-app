"""PR 4: 町テーブル（丁目→町の集約と名寄せ）。

raw 層（PR 3）から、分析で使う 2 つのテーブルと確認用の 1 つを作る。

| テーブル        | 1 行      | 中身                                                                 |
|-----------------|-----------|----------------------------------------------------------------------|
| dim_town        | 町・大字  | 小地域（丁目）を町にまとめたポリゴン・面積・中心点・取引件数         |
| fact_tx         | 取引      | raw_tx を型付けし、町（town_code）に結びつけたもの。除外理由も持つ  |
| qa_town_match   | 市区町村  | 取引が町に結びついた件数・結びつかなかった件数と、その地区名         |

町の単位は「取引 CSV の地区名」にそろえる（#2「町の境界」）。地区名は町・大字の単位で、丁目を持たない。
"""
from __future__ import annotations

import re
import unicodedata

import geopandas as gpd
import pandas as pd

from flood_price.ingest import BASIN_CITIES, town_name

# 面積・中心点の計算に使う平面直角座標系（JGD2011 第 VII 系＝愛知県）
PLANE_CRS = "EPSG:6675"
GEO_CRS = "EPSG:6668"

# e-Stat 小地域の HCODE: 8101 = 町丁・字等、8154 = 水面調査区（川・池。町ではない）
HCODE_TOWN = 8101

# ---------------------------------------------------------------- 名寄せ

# 同じ町が資料によって違う字で書かれる例（取引 CSV と e-Stat）
_KANA_KE = str.maketrans({"ヶ": "ケ", "ヵ": "カ", "が": "ケ", "ガ": "ケ", "ｹ": "ケ"})
_NO = str.maketrans({"之": "ノ", "の": "ノ"})
_OLD = str.maketrans({"﨑": "崎", "嵜": "崎", "髙": "高", "邊": "辺", "邉": "辺", "濵": "浜", "濱": "浜", "冨": "富"})


def match_key(name: str | None) -> str | None:
    """名寄せ用のキー。表示には使わない。

    - 全角・半角をそろえる（NFKC）、空白を消す
    - 「大字」「字」の区切りを消す（「富田町大字千音寺」と「富田町千音寺」を同じにする）
    - ヶ／ケ／が、之／ノ／の、旧字体の揺れをそろえる
    """
    if name is None or (isinstance(name, float) and pd.isna(name)):
        return None
    s = unicodedata.normalize("NFKC", str(name))
    s = re.sub(r"\s", "", s)
    s = s.replace("大字", "")
    s = re.sub(r"^字", "", s)
    s = s.translate(_KANA_KE).translate(_NO).translate(_OLD)
    return s or None


# ---------------------------------------------------------------- dim_town


def from_wkt(df: pd.DataFrame, crs: str = GEO_CRS) -> gpd.GeoDataFrame:
    """Lakehouse から読んだ表（geometry_wkt 列）→ GeoDataFrame。"""
    geom = gpd.GeoSeries.from_wkt(df["geometry_wkt"], crs=crs)
    return gpd.GeoDataFrame(df.drop(columns=["geometry_wkt"]), geometry=geom, crs=crs)


def assign_town_names(boundary: pd.DataFrame, district_names: pd.DataFrame | None = None) -> pd.Series:
    """小地域 → 町名。取引 CSV の地区名（district_names: city_code, district_name）を辞書にする。

    e-Stat の小地域は、丁目のほかに小字まで分かれていることがある（「字」が付かない例も多い）:
      「新居町木の本」「新居町西浦」…（取引では「新居町」）、「九之坪鴨田」…（取引では「九之坪」）
    小地域コードの上 9 桁も町単位とは限らない（長久手市の「岩作〜」は小字ごとに別コード）ので、名前で決める。

    1. town_name() で丁目・先頭の「大字」・「字〜」・かっこ書きを外す
    2. 名寄せキーが同じ市区町村の地区名と一致すれば、その地区名
    3. 一致しなければ、その小地域名で始まる地区名のうち最も長いもの（「新居町木の本」→「新居町」）。
       ただし次の場合は別の町とみなす
       - その地区名と同じ名前の小地域が e-Stat にある（小字に分かれていない普通の町。「小牧」は「小牧原新田」を吸収しない）
       - 残りが「町」「通」「丁目」で始まる（「中央」と「中央町」を混ぜない）
    4. どれでもなければ 1 の名前のまま（取引のない町）
    """
    base = boundary["s_name"].map(town_name)
    if district_names is None or len(district_names) == 0:
        return base
    dict_by_city: dict[str, dict[str, str]] = {}
    for c, n in district_names[["city_code", "district_name"]].drop_duplicates().itertuples(index=False):
        k = match_key(n)
        if k:
            dict_by_city.setdefault(str(c), {})[k] = re.sub(r"^大字", "", n)
    # e-Stat にその名前の小地域があれば、小字に分かれていない普通の町（前方一致でほかの町を吸収しない）
    base_keys: dict[str, set[str]] = {}
    for c, name in zip(boundary["city_code"].astype(str), base):
        base_keys.setdefault(c, set()).add(match_key(name))
    out = []
    for c, name in zip(boundary["city_code"].astype(str), base):
        names = dict_by_city.get(c, {})
        k = match_key(name)
        if k is None:
            out.append(name)
        elif k in names:
            out.append(names[k])
        else:
            hits = [d for d in names if k.startswith(d) and d not in base_keys[c]
                    and not re.match(r"^(町|通|丁目)", k[len(d):])]
            out.append(names[max(hits, key=len)] if hits else name)
    return pd.Series(out, index=boundary.index, dtype="object")


def build_dim_town(boundary: gpd.GeoDataFrame, district_names: pd.DataFrame | None = None) -> gpd.GeoDataFrame:
    """小地域（丁目・小字）→ 町・大字にまとめる。

    - 水面調査区（HCODE 8154）は町に入れない
    - 町名の決め方は assign_town_names()。同じ市区町村で名寄せキーが同じ小地域を 1 つの町にする
    - town_code: 市区町村コード（5桁）＋ 町の中でいちばん小さい小地域コードの町・大字部分（4桁）。文字列
    """
    b = boundary[boundary["hcode"] == HCODE_TOWN].copy()
    b["town_name"] = assign_town_names(b, district_names)
    b = b[b["town_name"].notna() & (b["town_name"] != "")]
    b["town_key"] = b["town_name"].map(match_key)
    b = b.to_crs(PLANE_CRS)
    # WKT（緯度経度、小数 6 桁ほど）で保存した境界は、丸めで自己交差することがあるので直してからまとめる
    b["geometry"] = b.geometry.make_valid()

    rows = []
    for (city, key), g in b.groupby(["city_code", "town_key"], sort=True):
        codes = sorted(g["key_code"].astype(str))
        geom = _polygonal(g.geometry.union_all())
        rows.append({
            "city_code": city,
            "city_name": g["city_name"].iloc[0],
            # 表示名: いちばん多いもの（同数なら短いほう）
            "town_name": sorted(g["town_name"].value_counts().items(), key=lambda kv: (-kv[1], len(kv[0]), kv[0]))[0][0],
            "town_key": key,
            "n_small_areas": len(g),
            "key_codes": " ".join(codes),
            "_code4": codes[0][5:9],
            "area_m2": float(geom.area),
            "geometry": geom,
        })
    town = gpd.GeoDataFrame(rows, geometry="geometry", crs=PLANE_CRS)
    town["town_code"] = _unique_codes(town)
    center = town.geometry.centroid
    # 中心点が町の外に出る形（L 字・飛び地）は、町の中の点にする
    inside = center.within(town.geometry)
    center = center.where(inside, town.geometry.representative_point())
    center = gpd.GeoSeries(center, crs=PLANE_CRS).to_crs(GEO_CRS)
    town["center_lon"] = center.x.round(6)
    town["center_lat"] = center.y.round(6)
    town = town.to_crs(GEO_CRS)
    cols = ["town_code", "city_code", "city_name", "town_name", "town_key", "n_small_areas", "key_codes",
            "area_m2", "center_lat", "center_lon", "geometry"]
    return town[cols].sort_values("town_code").reset_index(drop=True)


def _polygonal(geom):
    """面だけ残す（make_valid・union で線や点が混じることがあるため）。"""
    from shapely.geometry import MultiPolygon, Polygon

    if isinstance(geom, (Polygon, MultiPolygon)):
        return geom
    polys = [g for g in getattr(geom, "geoms", []) for g in ([g] if isinstance(g, Polygon) else getattr(g, "geoms", []))
             if isinstance(g, Polygon)]
    return polys[0] if len(polys) == 1 else MultiPolygon(polys)


def _unique_codes(town: pd.DataFrame) -> list[str]:
    """市区町村コード＋4桁。まれに名前の違う町が同じ 4 桁を持つので、2 つ目以降は -2, -3 … を付ける。"""
    base = town["city_code"].astype(str) + town["_code4"].astype(str)
    seen: dict[str, int] = {}
    out = []
    for code in base:
        seen[code] = seen.get(code, 0) + 1
        out.append(code if seen[code] == 1 else f"{code}-{seen[code]}")
    return out


# ---------------------------------------------------------------- 取引 → 町


class TownMatcher:
    """取引の地区名 → town_code。上から順に試し、候補が 1 つに決まったものだけ結びつける。

    exact   地区名 ＝ 町名
    key     名寄せキーが一致
    prefix  町名から末尾の「町」を除いた部分（2 文字以上）で地区名が始まる。いちばん長いもの。
            ただし続きが「町」なら別の町（「祖父江町高熊西」を「祖父江町」にしない）
            例: 稲沢市は e-Stat の小地域が取引の地区名より粗い（「赤池北池田町」「赤池坂畑町」→「赤池町」、「儀長」→「儀長町」）
    old     地区名が「〇〇町」＋町名（2 文字以上）。住居表示で変わる前の町名が取引に残っている
            例: 清須市「西枇杷島町城並」→「城並」（2020 年の小地域は新しい町名）
    """

    def __init__(self, towns: pd.DataFrame):
        self.exact: dict[tuple[str, str], str] = {}
        self.by_key: dict[tuple[str, str], list[str]] = {}
        self.by_city: dict[str, list[tuple[str, str]]] = {}
        for c, n, k, code in zip(towns["city_code"].astype(str), towns["town_name"], towns["town_key"], towns["town_code"]):
            self.exact[(c, n)] = code
            self.by_key.setdefault((c, k), []).append(code)
            self.by_city.setdefault(c, []).append((k, code))

    def match(self, city: str, name: str | None) -> tuple[str | None, str]:
        if (city, name) in self.exact:
            return self.exact[(city, name)], "exact"
        k = match_key(name)
        if not k:
            return None, "none"
        cand = self.by_key.get((city, k), [])
        if len(cand) == 1:
            return cand[0], "key"
        if cand:
            return None, "none"
        towns = self.by_city.get(city, [])
        # prefix: 町名の語幹（末尾の「町」を除く）で地区名が始まる
        hits = [(len(stem), code) for tk, code in towns
                for stem in [re.sub(r"町$", "", tk)]
                if len(stem) >= 2 and k.startswith(stem) and not k[len(stem):].startswith("町")]
        if hits:
            best = max(h[0] for h in hits)
            top = [code for n, code in hits if n == best]
            return (top[0], "prefix") if len(top) == 1 else (None, "none")
        # old: 「〇〇町」＋町名
        m = re.match(r"^.+?町(?P<rest>.{2,})$", k)
        if m:
            top = [code for tk, code in towns if tk == m["rest"]]
            if len(top) == 1:
                return top[0], "old"
        return None, "none"


# ---------------------------------------------------------------- fact_tx

AREA_BANDS = ((250, "250㎡未満"), (500, "250〜499㎡"), (None, "500㎡以上"))
STATION_BANDS = ((5, "5分以内"), (10, "6〜10分"), (15, "11〜15分"), (30, "16〜30分"))
# 範囲で書かれた駅距離（分）→ 距離帯
STATION_RANGE = {"30分～60分": "30〜60分", "1H～1H30": "60分超", "1H30～2H": "60分超", "2H～": "60分超"}


def _num(s: pd.Series) -> pd.Series:
    """「1,200」「50.0m以上」「2,000㎡以上」→ 数値。空は欠損。"""
    t = s.astype("string").str.replace(",", "", regex=False).str.extract(r"^\s*([0-9]+(?:\.[0-9]+)?)")[0]
    return pd.to_numeric(t, errors="coerce")


def zoning_class(city_planning: str | None) -> str:
    """都市計画 → 区域区分（比較の層に使う）。

    取引 CSV の「都市計画」は、市街化区域なら用途地域（１種住居など）が入り、
    市街化調整区域は「調整区域」になる。それ以外（都計外・準都計・非線引き・空欄）は層に入れない。
    """
    v = (city_planning or "").strip()
    if v == "調整区域":
        return "市街化調整区域"
    if v in ("", "都計外", "準都計", "非線引き"):
        return "その他"
    return "市街化区域"


def area_band(area: float | None) -> str | None:
    if area is None or pd.isna(area):
        return None
    for upper, label in AREA_BANDS:
        if upper is None or area < upper:
            return label
    return None


def station_band(raw: str | None) -> str | None:
    v = (raw or "").strip()
    if v in STATION_RANGE:
        return STATION_RANGE[v]
    if not v.isdigit():
        return None
    m = int(v)
    for upper, label in STATION_BANDS:
        if m <= upper:
            return label
    return "16〜30分"  # 数値は 29 分までしか来ない（30 分以上は範囲で書かれる）


def provisional_quarters(raw_tx: pd.DataFrame, ratio: float = 0.5, window: int = 4) -> set[tuple[int, int]]:
    """公表の遅れで件数が少ない「未確定」の四半期（#2）。

    件数が直前 `window` 四半期の平均の `ratio` 倍未満の四半期。件数は取り込んだ取引すべて（愛知県全体）で数える。
    """
    n = raw_tx.dropna(subset=["trade_year", "trade_quarter"]).groupby(["trade_year", "trade_quarter"]).size().sort_index()
    out = set()
    for i, (yq, count) in enumerate(n.items()):
        if i < window:
            continue
        prev = n.iloc[i - window:i].mean()
        if count < ratio * prev:
            out.add((int(yq[0]), int(yq[1])))
    return out


KIND_LAND, KIND_HOUSE = "土地", "土地と建物"
RESIDENTIAL = "住宅"


def kind_label(raw: str | None) -> str | None:
    """取引 CSV の種類「宅地(土地)」「宅地(土地と建物)」→「土地」「土地と建物」。ほかは None。"""
    s = "" if raw is None or pd.isna(raw) else str(raw)
    if "土地と建物" in s:
        return KIND_HOUSE
    if "土地" in s:
        return KIND_LAND
    return None


def is_residential(kind: pd.Series, future_use: pd.Series, use: pd.Series) -> pd.Series:
    """住宅用の取引（specs/004 FR-002）。値は前後の空白を除いて「住宅」と完全一致したものだけ。"""
    fu = future_use.astype("string").str.strip() if future_use is not None else pd.Series(pd.NA, index=kind.index)
    us = use.astype("string").str.strip() if use is not None else pd.Series(pd.NA, index=kind.index)
    land = (kind == KIND_LAND) & (fu == RESIDENTIAL).fillna(False)
    house = (kind == KIND_HOUSE) & (us == RESIDENTIAL).fillna(False)
    return (land | house).astype(bool)


def build_fact_tx(raw_tx: pd.DataFrame, towns: pd.DataFrame,
                  cities: tuple[str, ...] = BASIN_CITIES) -> pd.DataFrame:
    """raw_tx を型付けし、町に結びつける。対象の市区町村の取引だけ残す。

    結びつけ方（match_method）:
      exact   取引の地区名 ＝ 町名（同じ市区町村）
      key     名寄せキーが一致（「大字」の有無、ヶ／ケ など）
      prefix  e-Stat の町のほうが粗い（取引「赤池北池田町」→ 町「赤池町」）。TownMatcher を参照
      old     住居表示で変わる前の町名（取引「西枇杷島町城並」→ 町「城並」）。TownMatcher を参照
      none    結びつかない（town_code は空）

    種類（kind）: 土地／土地と建物。住宅用（is_residential）: 土地は「今後の利用目的」が「住宅」、
    土地と建物は建物の「用途」が「住宅」だけ（共同住宅・「住宅、店舗」などは数えない。specs/004 FR-002）。

    除外（exclude_reason）は行を消さずに理由を入れる。集計で落とす（specs/004 FR-002。ユーザー判断 2026-12-19）:
      auction      「取引の事情等」に「調停・競売等」（市場の取引でない）
      related      「取引の事情等」に「関係者間取引」
      provisional  未確定の四半期
    ほかの取引の事情（私道を含む取引など）は外さない。㎡単価がなくても外さない（土地と建物には ㎡単価がない）。
    """
    prov = provisional_quarters(raw_tx)
    tx = raw_tx[raw_tx["city_code"].astype(str).isin(cities)].copy().reset_index(drop=True)

    matcher = TownMatcher(towns)
    codes, methods = zip(*[matcher.match(c, n) for c, n in zip(tx["city_code"].astype(str), tx["district_name"])]) \
        if len(tx) else ((), ())

    out = pd.DataFrame({
        "tx_id": [f"tx{i + 1:06d}" for i in range(len(tx))],
        "town_code": pd.array(codes, dtype="string"),
        "match_method": methods,
        "city_code": tx["city_code"].astype(str),
        "city_name": tx["city_name"],
        "district_name": tx["district_name"],
        "trade_year": tx["trade_year"].astype("Int64"),
        "trade_quarter": tx["trade_quarter"].astype("Int64"),
        "price_total": _num(tx["price_total"]).astype("Int64"),
        "price_per_m2": _num(tx["price_per_m2"]),
        "area_m2": _num(tx["area_m2"]).astype("float64"),  # 型を dim_town と同じにする（Ontology は同名のプロパティの型をそろえる必要がある）
        "area_capped": tx["area_m2"].astype("string").str.contains("以上", na=False),
        "region": tx["region"],
        "city_planning": tx["city_planning"],
        "coverage_ratio": _num(tx["coverage_ratio"]).astype("Int64"),
        "floor_area_ratio": _num(tx["floor_area_ratio"]).astype("Int64"),
        "land_shape": tx["land_shape"],
        "frontage_m": _num(tx["frontage_m"]),
        "road_direction": tx["road_direction"],
        "road_type": tx["road_type"],
        "road_width_m": _num(tx["road_width_m"]),
        "station_name": tx["station_name"],
        "station_minutes": _num(tx["station_minutes"]).astype("Int64"),
        "kind": tx["kind"].map(kind_label) if "kind" in tx else None,
        "future_use": tx["future_use"],
        "use": tx["use"] if "use" in tx else None,
        "remarks": tx["remarks"],
        "data_as_of": tx["data_as_of"] if "data_as_of" in tx else None,
    })
    # 範囲で書かれた駅距離（「30分～60分」）は数値にしない（下限だけ取ると誤解されるため）
    out.loc[~tx["station_minutes"].astype("string").str.fullmatch(r"\d+", na=False), "station_minutes"] = pd.NA
    out["zoning_class"] = out["city_planning"].map(zoning_class)
    out["area_band"] = out["area_m2"].map(area_band)
    out["station_band"] = tx["station_minutes"].map(station_band)
    out["far_band"] = out["floor_area_ratio"].map(
        lambda v: None if pd.isna(v) else ("300%以上" if v >= 300 else "300%未満"))
    out["is_provisional_quarter"] = [
        (int(y), int(q)) in prov if pd.notna(y) and pd.notna(q) else False
        for y, q in zip(out["trade_year"], out["trade_quarter"])
    ]
    out["is_residential"] = is_residential(out["kind"], out["future_use"], out["use"])
    reason = pd.Series([None] * len(out), dtype="string")
    reason[out["is_provisional_quarter"]] = "provisional"
    remarks = out["remarks"].fillna("")
    reason[remarks.str.contains("関係者間取引", regex=False)] = "related"
    reason[remarks.str.contains("競売", regex=False)] = "auction"
    out["exclude_reason"] = reason
    return out


def summarize_match(fact_tx: pd.DataFrame) -> pd.DataFrame:
    """市区町村ごとの名寄せ結果（qa_town_match）。結びつかなかった地区名を件数の多い順に持つ。"""
    rows = []
    for (city, city_name), g in fact_tx.groupby(["city_code", "city_name"], sort=True):
        miss = g[g["match_method"] == "none"]["district_name"].value_counts()
        rows.append({
            "city_code": city,
            "city_name": city_name,
            "n_tx": len(g),
            "n_exact": int((g["match_method"] == "exact").sum()),
            "n_key": int((g["match_method"] == "key").sum()),
            "n_prefix": int((g["match_method"] == "prefix").sum()),
            "n_old": int((g["match_method"] == "old").sum()),
            "n_unmatched": len(g) - int(g["town_code"].notna().sum()),
            "unmatched_names": " ".join(f"{k}({v})" for k, v in miss.items()),
        })
    return pd.DataFrame(rows)


def add_tx_counts(town: gpd.GeoDataFrame, fact_tx: pd.DataFrame) -> gpd.GeoDataFrame:
    """町ごとの取引件数を dim_town に足す（specs/004 data-model dim_town）。

    n_tx: すべて。n_all_tx: 除外後（競売・関係者間・未確定を除く）。n_res_land / n_res_house: 除外後の住宅用（種類別）。
    """
    ok = fact_tx[fact_tx["exclude_reason"].isna()]
    res = ok[ok["is_residential"]]
    town = town.copy()
    town["n_tx"] = town["town_code"].map(fact_tx.groupby("town_code").size()).fillna(0).astype(int)
    town["n_all_tx"] = town["town_code"].map(ok.groupby("town_code").size()).fillna(0).astype(int)
    for col, kind in (("n_res_land", KIND_LAND), ("n_res_house", KIND_HOUSE)):
        n = res[res["kind"] == kind].groupby("town_code").size()
        town[col] = town["town_code"].map(n).fillna(0).astype(int)
    # セマンティックモデル（TMDL）が持っている列なので残す（中身は n_all_tx と同じ）。
    # specs/004 の表をモデルに足すとき（UI で直して fab export）に外す
    town["n_tx_valid"] = town["n_all_tx"]
    return town


# ---------------------------------------------------------------- まとめて実行


def run_town(lh, read_table=None) -> dict[str, int]:
    """raw_boundary・raw_tx を読み、dim_town・fact_tx・qa_town_match を書く。結びつかなかった件数を返す。"""
    from flood_price.ingest import write_table

    if read_table is None:
        from deltalake import DeltaTable

        def read_table(name: str) -> pd.DataFrame:
            return DeltaTable(lh.table(name), storage_options=lh.storage_options or None).to_pandas()

    boundary = from_wkt(read_table("raw_boundary"))
    raw_tx = read_table("raw_tx")
    town = build_dim_town(boundary, raw_tx[["city_code", "district_name"]])
    fact = build_fact_tx(raw_tx, town)
    town = add_tx_counts(town, fact)
    qa = summarize_match(fact)
    result = {
        "dim_town": write_table(town, lh, "dim_town"),
        "fact_tx": write_table(fact, lh, "fact_tx"),
        "qa_town_match": write_table(qa, lh, "qa_town_match"),
        "tx_unmatched": int(fact["town_code"].isna().sum()),
    }
    print(qa[["city_name", "n_tx", "n_exact", "n_key", "n_prefix", "n_old", "n_unmatched"]].to_string(index=False))
    print(f"町に結びつかなかった取引: {result['tx_unmatched']} / {len(fact)} 件")
    return result
