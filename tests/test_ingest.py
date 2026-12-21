"""ingest のテスト。データはリポジトリに入れないので、小さい偽データをその場で作る。"""
import io
import json
import zipfile

import geopandas as gpd
import pandas as pd
import pytest
from shapely.geometry import box

from flood_price import ingest as ig


def _a31a_zip(features_by_file: dict[str, list[dict]]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, feats in features_by_file.items():
            fc = {
                "type": "FeatureCollection",
                "crs": {"type": "name", "properties": {"name": "urn:ogc:def:crs:EPSG::6668"}},
                "features": [
                    {"type": "Feature", "properties": p,
                     "geometry": json.loads(gpd.GeoSeries([box(136.9, 35.2, 137.0, 35.3)]).to_json())["features"][0]["geometry"]}
                    for p in feats
                ],
            }
            z.writestr(name, json.dumps(fc, ensure_ascii=False))
    return buf.getvalue()


def _p(code, name, rank):
    return {"A31a_201": code, "A31a_202": name, "A31a_203": "85", "A31a_204": "中部地方整備局", "A31a_205": rank}


def test_read_flood_zip_filters_l2_and_system():
    data = _a31a_zip({
        # 想定最大規模・庄内川 → 残る
        "x/20_化け/A31a-20-24_85_8505080001_10.geojson": [_p("8505080001", "庄内川", 2), _p("8505080001", "庄内川", 4)],
        # 計画規模 → 落ちる
        "x/10_化け/A31a-10-24_85_8505080001_10.geojson": [_p("8505080001", "庄内川", 1)],
        # 別水系 → 落ちる
        "x/20_化け/A31a-20-24_85_8505070001_10.geojson": [_p("8505070001", "木曽川", 1)],
        # 同じ水系コードでも新川という名前なら落ちる（念のため）
        "x/20_化け/A31a-20-24_23_8505080999_10.geojson": [_p("8505080999", "新川", 1)],
    })
    gdf = ig.read_flood_zip(data)
    assert list(gdf["river_name"]) == ["庄内川", "庄内川"]
    assert list(gdf["depth_band"]) == [2, 3]
    assert gdf.crs.to_epsg() == 6668


@pytest.mark.parametrize("rank,band", [(1, 1), (2, 2), (3, 3), (6, 3)])
def test_depth_band(rank, band):
    assert ig.depth_band(rank) == band


@pytest.mark.parametrize("s,town", [
    ("大字小牧原新田", "小牧原新田"),
    ("小牧一丁目", "小牧"),
    ("中央３丁目", "中央"),
    ("篠岡", "篠岡"),
    ("田代町字岩谷", "田代町"),
    ("猪高町大字猪子石字山之端", "猪高町大字猪子石"),
    ("大字上志段味字青里掛", "上志段味"),
    ("森後町（字・丁目なし）", "森後町"),
    ("中島通五丁目（一宮北住宅二棟）", "中島通"),
    (None, None),
])
def test_town_name(s, town):
    assert ig.town_name(s) == town


def _tx_csv(cols, rows):
    return pd.DataFrame(rows, columns=cols).to_csv(index=False).encode("cp932")


TX_COLS = ["種類", "地域", "市区町村コード", "都道府県名", "市区町村名", "地区名", "最寄駅：名称", "最寄駅：距離（分）",
           "取引価格（総額）", "面積（㎡）", "取引価格（㎡単価）", "都市計画", "取引時期", "取引の事情等"]


def test_read_tx_csv_renames_and_parses_period():
    data = _tx_csv(TX_COLS, [["宅地(土地)", "住宅地", "23219", "愛知県", "小牧市", "篠岡", "桃花台", "30分～60分",
                              "15000000", "200", "75000", "市街化調整区域", "2020年第３四半期", ""]])
    df = ig.read_tx_csv(data, "a.csv")
    assert {"kind", "price_per_m2", "remarks", "trade_period"} <= set(df.columns)
    assert df.loc[0, "trade_year"] == 2020 and df.loc[0, "trade_quarter"] == 3
    assert df.loc[0, "source_file"] == "a.csv"


def test_read_tx_csv_accepts_halfwidth_parens():
    cols = [c.replace("（", "(").replace("）", ")") for c in TX_COLS]
    df = ig.read_tx_csv(_tx_csv(cols, [["宅地(土地)"] + [""] * (len(cols) - 1)]), "b.csv")
    assert "price_per_m2" in df.columns


def test_read_tx_csv_unknown_column_strict():
    with pytest.raises(ValueError, match="対応表にない列"):
        ig.read_tx_csv(_tx_csv(TX_COLS + ["謎の列"], [[""] * (len(TX_COLS) + 1)]), "c.csv", strict=True)


def test_read_tx_csv_keeps_unknown_column_as_extra():
    df = ig.read_tx_csv(_tx_csv(TX_COLS + ["謎の列（％）"], [[""] * len(TX_COLS) + ["x"]]), "c.csv")
    assert df.loc[0, "extra_1"] == "x"


def test_read_tx_csv_utf8():
    data = pd.DataFrame([["宅地(土地)", "2025年第1四半期"]], columns=["種類", "取引時期"]).to_csv(index=False).encode("utf-8-sig")
    df = ig.read_tx_csv(data, "u.csv")
    assert df.loc[0, "kind"] == "宅地(土地)" and df.loc[0, "trade_year"] == 2025


def test_ingest_tx_reads_zip(tmp_path):
    pytest.importorskip("deltalake")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("Aichi Prefecture_20214_20231.csv", _tx_csv(TX_COLS, [["宅地(土地)"] + [""] * (len(TX_COLS) - 2) + [""]]))
    n = ig.ingest_tx(ig.Lakehouse(str(tmp_path)), {"Aichi Prefecture_20214_20231.zip": buf.getvalue()}, "2026-12-18")
    assert n == 1


def test_write_table_roundtrip(tmp_path):
    pytest.importorskip("deltalake")
    from deltalake import DeltaTable

    gdf = gpd.GeoDataFrame({"river_code": ["8505080001"], "depth_band": [2]},
                           geometry=[box(136.9, 35.2, 137.0, 35.3)], crs="EPSG:6668")
    lh = ig.Lakehouse(str(tmp_path))
    assert ig.write_table(gdf, lh, "raw_flood") == 1
    out = DeltaTable(lh.table("raw_flood")).to_pandas()
    assert out.loc[0, "geometry_wkt"].startswith("POLYGON")
    # 2 回目も上書きで通る（冪等）
    assert ig.write_table(gdf, lh, "raw_flood") == 1


def test_write_table_all_null_column_is_string(tmp_path):
    """全部空の列は Arrow の null 型にせず文字列で書く（Fabric の deltalake で null 型は書けなかった）。"""
    pytest.importorskip("deltalake")
    import pyarrow as pa
    from deltalake import DeltaTable

    df = pd.DataFrame({"tx_id": ["t1", "t2"], "data_as_of": [None, None]})
    assert pa.types.is_null(pa.Table.from_pandas(df).schema.field("data_as_of").type)
    assert pa.types.is_string(ig.to_arrow_table(df).schema.field("data_as_of").type)
    lh = ig.Lakehouse(str(tmp_path))
    assert ig.write_table(df, lh, "t") == 2
    out = DeltaTable(lh.table("t")).to_pyarrow_table()
    assert pa.types.is_string(out.schema.field("data_as_of").type) or pa.types.is_large_string(out.schema.field("data_as_of").type)


def test_ingest_flood_with_fake_fetch(tmp_path):
    pytest.importorskip("deltalake")
    data = _a31a_zip({"x/20_/A31a-20-24_85_8505080055_10.geojson": [_p("8505080055", "矢田川", 1)]})
    n = ig.ingest_flood(ig.Lakehouse(str(tmp_path)), areas=["85"], get=lambda url: data)
    assert n == 1


def test_notebook_is_up_to_date():
    import subprocess, sys
    from pathlib import Path
    root = Path(__file__).resolve().parents[1]
    r = subprocess.run([sys.executable, str(root / "scripts/build_notebook.py"), "--check"], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr


def test_notebook_cells_compile():
    import json
    from pathlib import Path
    nb = json.loads((Path(__file__).resolve().parents[1] / "fabric/nb_ingest.Notebook/notebook-content.ipynb").read_text(encoding="utf-8"))
    assert nb["metadata"]["microsoft"]["language_group"] == "jupyter_python"
    assert nb["cells"][0]["metadata"].get("tags") == ["parameters"]
    for c in nb["cells"]:
        compile("".join(c["source"]), c["id"], "exec")


def test_semantic_model_is_up_to_date():
    """TMDL の説明文・書式・関係が scripts/semantic_model.py と合っている（BRIEF PR 7）。"""
    import subprocess
    import sys
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    r = subprocess.run([sys.executable, str(root / "scripts/semantic_model.py"), "--check"], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr


def test_parse_elevation_keeps_numbers_and_blanks_the_rest():
    raw = "town_code,elevation_m,source\n1,10.5,5m\n2,,error\n3,-----,\n1,99,dup\n".encode("utf-8")
    d = ig.parse_elevation(raw).set_index("town_code")
    assert list(d.index) == ["1", "2", "3"]  # 重複は最初の行だけ
    assert d.at["1", "elevation_m"] == 10.5
    assert d["elevation_m"].isna().tolist() == [False, True, True]


def test_parse_elevation_needs_its_columns():
    with pytest.raises(ValueError):
        ig.parse_elevation("a,b\n1,2\n".encode("utf-8"))


def test_fetch_census_urls():
    seen = []

    def get(url):
        seen.append(url)
        return b"zip"
    out = ig.fetch_census(get=get)
    assert set(out) == {"T001081", "T001082"}
    assert all("code=23" in u and "downloadType=2" in u for u in seen)
    assert ig.TX_FOLDERS == ("raw/tx_land", "raw/tx_house")
