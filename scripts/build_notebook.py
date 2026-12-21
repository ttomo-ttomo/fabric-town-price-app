"""src/flood_price/*.py から fabric/nb_ingest.Notebook/notebook-content.ipynb のセルを作る。

処理の正本は src/ 側（テストできるため）。Notebook は手で直さず、このスクリプトで作り直す。
リポジトリが非公開で Notebook から pip install できないので、モジュールの中身をセルに埋め込む。
モジュール同士の import（from flood_price... import）は、同じ Notebook の中で定義済みなので消す。

    python scripts/build_notebook.py          # 書き出し
    python scripts/build_notebook.py --check  # 最新か確認（テストで使う）
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# 埋め込む順（後のモジュールが前のモジュールの関数を使う）
MODULES = ("ingest", "town", "overlay", "people", "residential", "price", "mapdata", "publish")
SRC = ROOT / "src/flood_price"
NB = ROOT / "fabric/nb_ingest.Notebook/notebook-content.ipynb"

PARAMS = '''# パラメータ（fab job run -P で上書きできる）
workspace_name = "fabric-flood-price-iq"
lakehouse_name = "lh_flood_price"
river_code_prefix = "850508"   # 庄内川水系
exclude_rivers = "新川"         # 複数ならスペース区切り（fab job run の -P はカンマでパラメータを区切るため）
cities = ""                     # 空なら BASIN_CITIES（愛知県の 22 市区町村）。スペース区切りで絞れる
steps = "flood boundary tx town overlay people residential price map"  # 動かす処理（スペース区切り）。specs/004: people は国勢調査、residential は住宅用の取引。specs/008: price は住宅用の取引価格。dbinfo publish は steps の既定には入れない
tx_as_of = ""                   # 取引 CSV をダウンロードした日（YYYY-MM-DD）
'''

SETUP = '''# 足りない・古いパッケージを入れる（Fabric の Python Notebook に最初から入っている版は古いことがあるため）
# 例: geopandas 0.x には GeoSeries.union_all が無く、town の段で止まる
import importlib.metadata, importlib.util, re, subprocess, sys
NEED = {"geopandas": "1.0", "shapely": "2.0", "deltalake": "1.0"}

def _too_old(pkg, need):
    if importlib.util.find_spec(pkg) is None:
        return True
    have = tuple(int(x) for x in re.findall(r"\\d+", importlib.metadata.version(pkg))[:2])
    return have < tuple(int(x) for x in need.split("."))

_todo = [f"{p}>={v}" for p, v in NEED.items() if _too_old(p, v)]
if _todo:
    subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "-U", *_todo])
print({p: importlib.metadata.version(p) for p in NEED})
'''

RUN = '''# 実行
import os, tempfile
import notebookutils

lh = Lakehouse(
    root=f"abfss://{workspace_name}@onelake.dfs.fabric.microsoft.com/{lakehouse_name}.Lakehouse",
    storage_options={"bearer_token": notebookutils.credentials.getToken("storage"), "use_fabric_endpoint": "true"},
)
rivers = RiverFilter(code_prefix=river_code_prefix,
                     exclude_names=tuple(exclude_rivers.split()))
city_list = tuple(cities.split()) or BASIN_CITIES
todo = set(steps.split())
result = {}
current = "準備"
# 結果を Files/logs/nb_ingest_last.txt に書く。止まったときは段の名前とエラー（fab job run には中身が出ないため）
#   fab cp fabric-flood-price-iq.Workspace/lh_flood_price.Lakehouse/Files/logs/nb_ingest_last.txt ./nb_ingest_last.txt -f
try:
    if "flood" in todo:
        current = "flood"
        result["raw_flood"] = ingest_flood(lh, rivers)
    if "boundary" in todo:
        current = "boundary"
        result["raw_boundary"] = ingest_boundary(lh, city_list)
    if "tx" in todo:
        current = "tx"
        # Files/raw/tx_land/・tx_house/ の *.csv / *.zip（サイトの zip のままでよい）を一時フォルダに写してから読む（既定の Lakehouse を付けないため）
        tmp = tempfile.mkdtemp()
        files = {}
        for folder in TX_FOLDERS:
            src = lh.files(folder)
            try:
                names = [f.name for f in notebookutils.fs.ls(src) if f.name.lower().endswith((".csv", ".zip"))]
            except Exception:
                names = []
            for n in names:
                local = os.path.join(tmp, f"{folder.replace('/', '_')}_{n}")
                notebookutils.fs.cp(f"{src}/{n}", f"file:{local}")
                files[f"{folder}/{n}"] = open(local, "rb").read()
        if not files:
            raise FileNotFoundError(f"取引の zip / CSV が無い: {TX_FOLDERS}（bash scripts/upload_tx.sh で置く）")
        result["raw_tx"] = ingest_tx(lh, files, tx_as_of or None)
    if "town" in todo:
        current = "town"
        # raw_boundary・raw_tx から dim_town・fact_tx・qa_town_match を作る（PR 4）
        result.update(run_town(lh))
    if "overlay" in todo:
        current = "overlay"
        # dim_town・fact_tx・raw_flood から浸水影響・隣接・最寄駅を作り、dim_town に浸水の列を足す（PR 5）
        result.update(run_overlay(lh))
    if "people" in todo:
        current = "people"
        # 国勢調査 2020 小地域（e-Stat）を取り、町の人口・世帯・65 歳以上と、浸水深区分ごとの人を作る（specs/004）
        result.update(run_people(lh, fetch_census()))
    if "residential" in todo:
        current = "residential"
        # 住宅用の取引の件数・割合・2 つの比較・年ごと（specs/004）
        result.update(run_residential(lh))
    if "price" in todo:
        current = "price"
        # 住宅用の取引価格（町・境界で接する町・流域全体の中央値と 25〜75%。5 件未満は空）（specs/008）
        result.update(run_price(lh))
    if "map" in todo:
        current = "map"
        # raw_flood から Map 用の浸水想定区域 GeoJSON を Files/map/ に書く（PR 9）
        result.update(run_map(lh))
    if "dbinfo" in todo:
        current = "dbinfo"
        # App_1 の SQL データベースの表と列を Files/logs/dbinfo.txt に書く（PR 10）
        info = run_dbinfo()
        notebookutils.fs.put(lh.files("logs/dbinfo.txt"), info, True)
        result["dbinfo_lines"] = len(info.splitlines())
    if "publish" in todo:
        current = "publish"
        # 結果を App_1 の SQL データベース（Town・TownYear・ResBand・ResYear・PeopleBand・TownRiver・TownBorder・TownStation・TownPrice・BasinPrice）に書く（specs/004・007・008）
        result.update(run_publish(lh))
except Exception:
    import traceback
    msg = f"失敗 step: {current}\\n\\n{traceback.format_exc()}"
    print(msg)
    try:
        notebookutils.fs.put(lh.files("logs/nb_ingest_last.txt"), msg, True)
    except Exception as e:
        print(f"ログを書けなかった: {e}")
    raise
print(result)
try:
    notebookutils.fs.put(lh.files("logs/nb_ingest_last.txt"), f"成功 steps: {steps}\\n\\n{result}", True)
except Exception as e:
    print(f"ログを書けなかった: {e}")
notebookutils.notebook.exit(str(result))
'''


def cell(source: str, cell_id: str, tags: list[str] | None = None) -> dict:
    meta = {"microsoft": {"language": "python", "language_group": "jupyter_python"}}
    if tags:
        meta["tags"] = tags
    lines = source.splitlines(keepends=True)
    return {"cell_type": "code", "source": lines, "outputs": [], "execution_count": None,
            "metadata": meta, "id": cell_id}


_LOCAL_IMPORT = re.compile(r"^[ \t]*from flood_price(\.\w+)? import [^\n(]*\n", re.M)


def module_cell(name: str) -> dict:
    src = (SRC / f"{name}.py").read_text(encoding="utf-8")
    header = f"# このセルは scripts/build_notebook.py が src/flood_price/{name}.py から作る。手で直さない\n"
    return cell(header + _LOCAL_IMPORT.sub("", src), f"{name}-module")


def build() -> str:
    nb = json.loads(NB.read_text(encoding="utf-8"))
    nb["cells"] = [
        cell(PARAMS, "params", ["parameters"]),
        cell(SETUP, "setup"),
        *[module_cell(m) for m in MODULES],
        cell(RUN, "run"),
    ]
    return json.dumps(nb, ensure_ascii=False, indent=4) + "\n"


def main() -> int:
    out = build()
    if "--check" in sys.argv:
        if NB.read_text(encoding="utf-8") != out:
            print("notebook-content.ipynb が古い: python scripts/build_notebook.py を実行する", file=sys.stderr)
            return 1
        return 0
    NB.write_text(out, encoding="utf-8")
    print(f"wrote {NB.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
