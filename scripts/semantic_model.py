"""セマンティックモデル sm_flood_price の TMDL に、説明文・書式・関係を書き込む。

最初の定義は UI で作って fab export したもの（BRIEF PR 7）。このスクリプトはその TMDL に
#2 の「定義の置き場」としての情報を足す。何度実行しても同じ結果になる（UI で直して export し直した後に流してよい）。

- 説明文: テーブルと列に `///` で付ける（単位は説明文の先頭に書く）
- 書式: 割合は 0.0%、金額・面積・距離は桁区切り
- 集計: すべての列を summarizeBy: none（#2「DAX で再計算しない」。件数や中央値を足し合わせて別の数字を作らせない）
- 非表示: 地図用の geometry_wkt（町の形の WKT。とても長い）
- 関係: relationships.tmdl を作り直す（同じ組の関係は同じ名前になる）

    python scripts/semantic_model.py          # 書き込み
    python scripts/semantic_model.py --check  # 最新か確認（テストで使う）
"""
from __future__ import annotations

import re
import sys
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEF = ROOT / "fabric/sm_flood_price.SemanticModel/definition"

PCT = "0.0%"
NUM = "#,0"
NUM1 = "#,0.0"

# ---------------------------------------------------------------- テーブルの説明

TABLES: dict[str, str] = {
    "dim_town": "町（取引CSVの地区名の単位。e-Stat の小地域をこの単位にまとめた）。浸水割合と代表浸水深区分、住宅用の取引件数、国勢調査2020の人口を持つ。キーは town_code",
    "dim_river": "河川（庄内川水系のうち浸水想定区域を取り込んだ5河川）",
    "dim_station": "駅（取引CSVの「最寄駅：名称」の表記のまま）。駅の座標は持たない",
    "dim_depth_band": "浸水深区分（0 区域外／1 0.5m未満 床下相当／2 0.5〜3m 1階床上相当／3 3m以上 2階床上相当）。先行研究の区切りに合わせた",
    "exposure": "浸水影響（町 × 河川）。その河川の浸水想定区域が町にかかる割合（浸水深区分ごと）",
    "fact_tx": (
        "取引（不動産取引価格情報・土地、土地と建物、2016年第1四半期〜2026年第2四半期）。除外する取引も消さずに exclude_reason を入れている。\n"
        "取引CSVの列名との対応: 地区名=district_name／最寄駅：名称=station_name／最寄駅：距離（分）=station_minutes／"
        "取引価格（総額）=price_total／取引価格（㎡単価）=price_per_m2／面積（㎡）=area_m2／土地の形状=land_shape／間口=frontage_m／"
        "今後の利用目的=future_use／前面道路：方位=road_direction／前面道路：種類=road_type／前面道路：幅員（ｍ）=road_width_m／"
        "都市計画=city_planning／建ぺい率（％）=coverage_ratio／容積率（％）=floor_area_ratio／取引時期=trade_year・trade_quarter／"
        "取引の事情等=remarks／地域=region／市区町村コード=city_code／市区町村名=city_name"
    ),
    "agg_res_band": (
        "浸水深区分ごとの住宅用の取引（specs/004）。件数と割合、区域内の区分は2つの相手（all＝流域の区域外すべて／"
        "station＝同じ最寄駅の区域外の町）との割合の差と、町を選び直すブートストラップ（1,000回）の90%範囲。"
        "区域外（band 0）は1行で comparison は空"
    ),
    "agg_res_year": "浸水深区分 × 取引年 × 種類ごとの住宅用の取引件数（2016〜2026年）。未確定の四半期は数えず、その年に provisional を付ける",
    "agg_town_year": "町 × 取引年 × 種類ごとの住宅用の取引件数（町のパネルの年ごとの棒）",
    "agg_people_band": (
        "浸水深区分ごとの住んでいる人（国勢調査2020の小地域を町にまとめたもの）。method = area は町の人口を浸水深ごとの"
        "面積の割合で按分（主）、whole は町の全員を町の代表浸水深区分に入れる（参考）"
    ),
    "rel_town_adjacent": "町 → 町（境界が線で接している組。両方向）。参考の比較（2つ隣）に使う",
    "rel_town_station": "町 → 駅（その町の取引に出てくる駅。is_primary がその町の最寄駅）",
    "qa_town_match": "市区町村ごとの名寄せ結果（取引の地区名を町に結びつけられたか）",
}

# ---------------------------------------------------------------- 列の説明と書式
# (説明, 書式) 。書式 None は元のまま

COMMON: dict[str, tuple[str, str | None]] = {
    "town_code": ("町コード（市区町村コード5桁＋e-Stat の町の番号4桁）", None),
    "city_code": ("市区町村コード（5桁）", None),
    "city_name": ("市区町村名", None),
    "town_name": ("町名（取引CSVの地区名の表記）", None),
    "river_code": ("河川コード（国土数値情報 A31a）", None),
    "station_key": ("駅のキー（取引CSVの最寄駅の名称そのまま。例「春日井(ＪＲ)」）", None),
    "station_name": ("最寄駅の名称（取引CSVの表記）", None),
    "depth_band": ("浸水深区分（0 区域外／1 0.5m未満／2 0.5〜3m／3 3m以上）。dim_depth_band の depth_band_key", "0"),
    "flood_ratio": ("浸水割合（%）。町の面積のうち浸水想定区域にかかる割合", PCT),
    "flood_area_m2": ("浸水想定区域にかかる面積（㎡）", NUM),
    "ratio_band1": ("浸水深 0.5m未満の区域が町にかかる割合（%）", PCT),
    "ratio_band2": ("浸水深 0.5〜3m の区域が町にかかる割合（%）", PCT),
    "ratio_band3": ("浸水深 3m以上の区域が町にかかる割合（%）", PCT),
    "area_m2": ("面積（㎡）", NUM),
    "n_tx": ("取引件数（件）", NUM),
    "geometry_wkt": ("形（WKT、緯度経度 EPSG:6668）。地図用で表には出さない", None),
    "trade_year": ("取引年", "0"),
    "trade_quarter": ("取引の四半期（1〜4）", "0"),
    "is_provisional_quarter": ("未確定の四半期（件数が直前4四半期の平均の半分未満。今回は2026年第2四半期）なら true。集計から外す", None),
}

COLUMNS: dict[str, dict[str, tuple[str, str | None]]] = {
    "dim_depth_band": {
        "depth_band_key": ("浸水深区分のキー（0〜3）", "0"),
        "depth_band_label": ("浸水深区分の名前", None),
        "depth_band_note": ("目安（床下相当など）", None),
        "lower_m": ("浸水深の下限（m）", "0.0"),
        "upper_m": ("浸水深の上限（m）。3m以上は空", "0.0"),
    },
    "dim_town": {
        "town_key": ("名寄せのキー（表記の揺れをそろえた町名）", None),
        "n_small_areas": ("まとめた e-Stat の小地域の数", NUM),
        "key_codes": ("まとめた e-Stat の小地域のコード", None),
        "center_lat": ("町の中心の緯度（町の外に出る形は町の中の点）", "0.000000"),
        "center_lon": ("町の中心の経度（町の外に出る形は町の中の点）", "0.000000"),
        "n_tx": ("取引件数（件、除外する取引を含む）", NUM),
        "n_tx_valid": ("取引件数（件、除外する取引を除く。調停・競売等・関係者間取引・未確定の四半期を除く）", NUM),
        "depth_band": ("代表浸水深区分。町のうち浸水想定区域にかかる部分で、面積がいちばん広い区分（区域外は 0）", "0"),
        "exposure_class": ("区域にかかる（浸水割合10%以上）／わずか（0%より大きく10%未満。集計では区域外に入れる）／区域外（0%）", None),
        "n_all_tx": ("取引件数（件、除外する取引を除く。住宅用の割合の分母）", NUM),
        "n_res_land": ("住宅用の取引件数（件、土地。今後の利用目的＝住宅）", NUM),
        "n_res_house": ("住宅用の取引件数（件、土地と建物。建物の用途＝住宅）", NUM),
        "population": ("人口（人、国勢調査2020）", NUM),
        "households": ("世帯数（国勢調査2020）", NUM),
        "age65": ("65歳以上の人口（人、国勢調査2020）。年齢が伏せられた小地域を含む町は空", NUM),
        "age_hidden": ("国勢調査で年齢の数字が伏せられた小地域を含むなら true", None),
    },
    "dim_river": {
        "river_name": ("河川名", None),
        "manager_code": ("管理者のコード", None),
        "manager_name": ("管理者（国・県）", None),
        "n_towns_exposed": ("浸水割合10%以上でかかる町の数", NUM),
    },
    "dim_station": {
        "n_tx": ("この駅が最寄駅の取引件数（件）", NUM),
        "median_minutes": ("駅までの距離（分）の中央値", "0"),
        "n_towns_primary": ("この駅を最寄駅とする町の数", NUM),
    },
    "exposure": {
        "depth_band": ("この河川の区域のうち、町にかかる面積がいちばん広い浸水深区分", "0"),
    },
    "fact_tx": {
        "tx_id": ("取引のキー", None),
        "match_method": ("町への結びつけ方（exact そのまま／key 表記の揺れ／prefix e-Stat 側が大きい単位／old 住居表示前の町名／none 結びつかない）", None),
        "district_name": ("地区名（取引CSV）", None),
        "price_total": ("取引価格の総額（円）", NUM),
        "price_per_m2": ("取引価格の㎡単価（円/㎡）", NUM),
        "area_m2": ("面積（㎡）。2,000㎡以上は 2000 で頭打ち（取引CSVの表記）", NUM),
        "area_capped": ("面積が「2,000㎡以上」の表記なら true", None),
        "region": ("地域（宅地・林地など）", None),
        "city_planning": ("都市計画（用途地域。取引CSVの表記）", None),
        "coverage_ratio": ("建ぺい率（%の数値）", "0"),
        "floor_area_ratio": ("容積率（%の数値）", "0"),
        "land_shape": ("土地の形状", None),
        "frontage_m": ("間口（m）", NUM1),
        "road_direction": ("前面道路の方位", None),
        "road_type": ("前面道路の種類", None),
        "road_width_m": ("前面道路の幅員（m）", NUM1),
        "station_minutes": ("最寄駅までの距離（分）。「30分～60分」のような範囲の表記は空", "0"),
        "future_use": ("今後の利用目的（土地の取引。「住宅」なら住宅用として数える）", None),
        "remarks": ("取引の事情等（調停・競売等と関係者間取引は、市場の取引でないので除外）", None),
        "data_as_of": ("取引CSVをダウンロードした日", None),
        "zoning_class": ("区域区分（市街化区域／市街化調整区域）。比較の層に使う", None),
        "area_band": ("面積帯（250㎡未満／250〜499㎡／500㎡以上）。比較の層に使う", None),
        "station_band": ("駅距離帯（表示用。層には使わない）", None),
        "far_band": ("容積率の区分（300%以上／300%未満。表示用）", None),
        "exclude_reason": ("集計から外す理由（auction 調停・競売等／related 関係者間取引／provisional 未確定の四半期）。空なら集計に使う", None),
        "kind": ("取引の種類（土地／土地と建物）", None),
        "use": ("建物の用途（土地と建物の取引。取引CSVの表記）", None),
        "is_residential": ("住宅用なら true（土地は今後の利用目的、土地と建物は建物の用途が「住宅」と完全に一致）", None),
    },
    "agg_res_band": {
        "band": ("浸水深区分（0 区域外／1 0.5m未満／2 0.5〜3m／3 3m以上）。区域外の行は浸水割合10%未満の町を含む", "0"),
        "comparison": ("比べる相手（all 流域の区域外すべて／station 同じ最寄駅の区域外の町）。区域外の行は空", None),
        "n_res_land": ("住宅用の取引件数（件、土地）", NUM),
        "n_res_house": ("住宅用の取引件数（件、土地と建物）", NUM),
        "n_all": ("全取引件数（件、除外する取引を除く）", NUM),
        "share": ("住宅用の割合（0〜1）。station の行は相手のいる町だけで数えた割合", PCT),
        "ref_share": ("相手の住宅用の割合（0〜1）", PCT),
        "diff": ("割合の差（0〜1）＝share－ref_share", PCT),
        "diff_low": ("割合の差の90%範囲の下限（0〜1）", PCT),
        "diff_high": ("割合の差の90%範囲の上限（0〜1）", PCT),
        "n_towns": ("区分の町の数", NUM),
        "n_ref_towns": ("相手の町の数", NUM),
    },
    "agg_res_year": {
        "band": ("浸水深区分", "0"),
        "kind": ("取引の種類（土地／土地と建物）", None),
        "n_res": ("住宅用の取引件数（件）", NUM),
        "n_all": ("全取引件数（件、除外する取引を除く）", NUM),
        "provisional": ("届け出が揃っていない四半期を含む年なら true", None),
    },
    "agg_town_year": {
        "kind": ("取引の種類（土地／土地と建物）", None),
        "n_res": ("住宅用の取引件数（件）", NUM),
        "n_all": ("全取引件数（件、除外する取引を除く）", NUM),
        "provisional": ("届け出が揃っていない四半期を含む年なら true", None),
    },
    "agg_people_band": {
        "band": ("浸水深区分", "0"),
        "method": ("数え方（area 面積の割合で按分＝主／whole 町の全員を代表浸水深区分に入れる＝参考）", None),
        "population": ("人口（人）", NUM),
        "households": ("世帯数", NUM),
        "age65": ("65歳以上の人口（人）。年齢が伏せられた町を除く", NUM),
        "share65": ("65歳以上の割合（0〜1）。年齢が伏せられた町を除く", PCT),
        "n_towns": ("町の数", NUM),
        "n_age_hidden_towns": ("年齢の数字が伏せられた町の数", NUM),
    },
    "rel_town_adjacent": {
        "adjacent_town_code": ("接している町の町コード", None),
        "shared_border_m": ("接している境界の長さ（m）", NUM),
    },
    "rel_town_station": {
        "n_tx": ("その町でこの駅が最寄駅の取引件数（件）", NUM),
        "share": ("その町の取引のうちこの駅の割合（%）", PCT),
        "median_minutes": ("駅までの距離（分）の中央値", "0"),
        "rank": ("その町での順位（1 が最寄駅）", "0"),
        "is_primary": ("その町の最寄駅（取引がいちばん多い駅。同数なら距離の中央値が短い駅）なら true", None),
    },
    "qa_town_match": {
        "n_tx": ("取引件数（件）", NUM),
        "n_exact": ("そのまま一致した件数", NUM),
        "n_key": ("表記の揺れをそろえて一致した件数", NUM),
        "n_prefix": ("e-Stat 側の大きい単位に結びつけた件数", NUM),
        "n_old": ("住居表示前の町名で結びつけた件数", NUM),
        "n_unmatched": ("結びつかなかった件数", NUM),
        "unmatched_names": ("結びつかなかった地区名", None),
    },
}

HIDDEN = {"geometry_wkt"}
CATEGORY = {("dim_town", "center_lat"): "Latitude", ("dim_town", "center_lon"): "Longitude"}
SORT_BY = {("dim_depth_band", "depth_band_label"): "depth_band_key"}

# ---------------------------------------------------------------- 関係（多 → 1）
# (多の側 テーブル.列, 1の側 テーブル.列, 有効か)
# 有効な関係で同じ2テーブルの間に道が2つできないようにする（あいまいな関係は Power BI が受け付けない）

RELATIONSHIPS: list[tuple[str, str, bool]] = [
    ("fact_tx.town_code", "dim_town.town_code", True),
    ("fact_tx.station_name", "dim_station.station_key", True),
    ("exposure.town_code", "dim_town.town_code", True),
    ("exposure.river_code", "dim_river.river_code", True),
    ("exposure.depth_band", "dim_depth_band.depth_band_key", True),
    ("rel_town_station.town_code", "dim_town.town_code", True),
    ("rel_town_station.station_key", "dim_station.station_key", True),
    ("rel_town_adjacent.town_code", "dim_town.town_code", True),
    ("agg_town_year.town_code", "dim_town.town_code", True),
    ("agg_res_band.band", "dim_depth_band.depth_band_key", True),
    ("agg_res_year.band", "dim_depth_band.depth_band_key", True),
    ("agg_people_band.band", "dim_depth_band.depth_band_key", True),
    # 無効（使うときは DAX の USERELATIONSHIP で。モデルでは計算しないので、Ontology の関係の下書き用）
    ("dim_town.depth_band", "dim_depth_band.depth_band_key", False),
    ("rel_town_adjacent.adjacent_town_code", "dim_town.town_code", False),
]

# ---------------------------------------------------------------- 書き換え

_DESC = re.compile(r"^\t*///")


def _doc(desc: str, indent: str) -> list[str]:
    return [f"{indent}/// {line}\n" for line in desc.splitlines()]


def column_meta(table: str, column: str) -> tuple[str | None, str | None]:
    if column in COLUMNS.get(table, {}):
        return COLUMNS[table][column]
    return COMMON.get(column, (None, None))


def rewrite_table(text: str, table: str) -> str:
    lines = text.splitlines(keepends=True)
    out: list[str] = []
    i = 0
    col: str | None = None
    while i < len(lines):
        line = lines[i]
        if _DESC.match(line):  # 古い説明は捨てて付け直す
            i += 1
            continue
        if line.startswith("table "):
            out += _doc(TABLES[table], "")
            out.append(line)
            col = None
        elif line.startswith("\tcolumn "):
            col = line.strip().split(" ", 1)[1].strip("'")
            desc, _ = column_meta(table, col)
            if desc:
                out += _doc(desc, "\t")
            out.append(line)
        elif line.startswith("\t") and not line.startswith("\t\t"):
            col = None  # partition など
            out.append(line)
        elif col and line.startswith("\t\t") and not line.startswith("\t\t\t"):
            key = line.strip().split(":", 1)[0]
            if key in ("formatString", "summarizeBy", "isHidden", "dataCategory", "sortByColumn"):
                pass  # 下で付け直す
            elif line.strip() == "annotation PBI_FormatHint = {\"isGeneralNumber\":true}" and column_meta(table, col)[1]:
                pass
            elif line.strip() == "annotation SummarizationSetBy = Automatic":
                out.append(line.replace("Automatic", "User"))  # summarizeBy はこのスクリプトが決めた
            else:
                out.append(line)
                if key == "dataType":
                    out += _props(table, col)
        else:
            out.append(line)
        i += 1
    text = "".join(out)
    return re.sub(r"\n{3,}", "\n\n", text)


def _props(table: str, col: str) -> list[str]:
    _, fmt = column_meta(table, col)
    props = []
    if fmt:
        props.append(f"\t\tformatString: {fmt}\n")
    props.append("\t\tsummarizeBy: none\n")
    if col in HIDDEN:
        props.append("\t\tisHidden\n")
    if (table, col) in CATEGORY:
        props.append(f"\t\tdataCategory: {CATEGORY[(table, col)]}\n")
    if (table, col) in SORT_BY:
        props.append(f"\t\tsortByColumn: {SORT_BY[(table, col)]}\n")
    return props


def relationships_tmdl() -> str:
    parts = []
    for many, one, active in RELATIONSHIPS:
        name = uuid.uuid5(uuid.NAMESPACE_URL, f"sm_flood_price/{many}->{one}")
        body = [f"relationship {name}\n"]
        if not active:
            body.append("\tisActive: false\n")
        body.append(f"\tfromColumn: {many}\n")
        body.append(f"\ttoColumn: {one}\n")
        parts.append("".join(body))
    return "\n".join(parts)


def build() -> dict[Path, str]:
    files: dict[Path, str] = {}
    for path in sorted((DEF / "tables").glob("*.tmdl")):
        table = path.stem
        if table not in TABLES:
            raise SystemExit(f"説明のないテーブル: {table}（TABLES に足す）")
        files[path] = rewrite_table(path.read_text(encoding="utf-8"), table)
    files[DEF / "relationships.tmdl"] = relationships_tmdl()
    return files


def check_columns() -> list[str]:
    """モデルにない列を COLUMNS に書いていないか（書き間違いを防ぐ）。"""
    errors = []
    for table, cols in COLUMNS.items():
        text = (DEF / "tables" / f"{table}.tmdl").read_text(encoding="utf-8")
        have = set(re.findall(r"^\tcolumn (\S+)", text, re.M))
        errors += [f"{table}.{c}" for c in cols if c not in have]
    for many, one, _ in RELATIONSHIPS:
        for ref in (many, one):
            table, col = ref.split(".")
            text = (DEF / "tables" / f"{table}.tmdl").read_text(encoding="utf-8")
            if not re.search(rf"^\tcolumn {re.escape(col)}$", text, re.M):
                errors.append(ref)
    return errors


def main() -> int:
    errors = check_columns()
    if errors:
        print("モデルにない列:", errors, file=sys.stderr)
        return 1
    files = build()
    if "--check" in sys.argv:
        stale = [p for p, t in files.items() if not p.exists() or p.read_text(encoding="utf-8") != t]
        if stale:
            print("TMDL が古い: python scripts/semantic_model.py を実行する", [str(p.relative_to(ROOT)) for p in stale],
                  file=sys.stderr)
            return 1
        return 0
    for p, t in files.items():
        p.write_text(t, encoding="utf-8")
    print(f"wrote {len(files)} files")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
