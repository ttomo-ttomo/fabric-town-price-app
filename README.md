# fabric-town-price-app

町ごとの住宅の取引価格を地図で見て、Data Agent に質問できるアプリです。データの取り込みからアプリまで Microsoft Fabric で作っています。対象は愛知県の、庄内川水系の洪水浸水想定区域がかかる市区町村です。

開発用リポジトリから、コードと定義だけを取り出したものです。

## 構成

| 場所 | 内容 |
|---|---|
| `src/flood_price/` | 取り込み、町の名寄せ、重ね合わせ、集計 |
| `scripts/` | Notebook とセマンティックモデルの生成、取引データのアップロード |
| `fabric/` | Fabric のアイテム定義（Notebook、Lakehouse、セマンティックモデル、Ontology、Map） |
| `fabric/data-agent/instructions.md` | Data Agent の指示文 |
| `App_1/` | Fabric Apps（画面、データ、関数） |
| `App_1/packages/functions/src/` | Data Agent の呼び出し、町の一覧の取得、回答の価格の照合 |
| `tests/` | 集計処理のテスト |

## 前提

- Fabric の有償容量（開発では F2・日本リージョン）。Data Agent は試用版では使えません
- テナント設定で、Data Agent、Ontology（preview）、Fabric Apps（preview）が使えること
- Fabric CLI（`pip install ms-fabric-cli`）、Python 3.11 以上、Node.js

## 手順

1. ワークスペースを作り、有償容量に割り当てます。
2. `fabric/` と `App_1/` の `00000000-...` の ID と `YOUR-APP` の URL を、自分の環境の値に置き換えます。
3. `fab auth login` のあと、`fab deploy --config deploy/config.yml --target_env prod` を実行します。
4. 取引データを [不動産情報ライブラリ](https://www.reinfolib.mlit.go.jp/) からダウンロードします（データは同梱していません）。
   - 愛知県、不動産取引価格情報、2016年第1四半期以降
   - 「土地」の zip を `data/raw/tx_land/`、「土地と建物」の zip を `data/raw/tx_house/` に置き、`bash scripts/upload_tx.sh` を実行します。
5. Notebook `nb_ingest` を実行します。ほかの公開データは Notebook が取得します。
6. Ontology と Data Agent を作り、指示文を貼って公開します。
7. `App_1/` で `npm install` のあと、秘密の値 `DATA_AGENT_MCP_URL` を設定し、`npx rayfin up` で公開します。
8. できた SQL データベースの接続先と名前を、`src/flood_price/publish.py` の `SQL_SERVER`・`SQL_DATABASE` に書きます。`python scripts/build_notebook.py` で Notebook を作り直して反映し、次の処理でアプリ用のデータを書き込みます。

```bash
fab job run fabric-flood-price-iq.Workspace/nb_ingest.Notebook -P "steps:string=publish"
```

## テスト

```bash
pip install -e '.[dev]' && pytest
```

## ライセンス

`App_1/` のひな形は Microsoft の MIT ライセンスです（`App_1/LICENSE`）。それ以外のコードには、ライセンスを付けていません。
