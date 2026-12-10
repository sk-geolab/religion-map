# 世界の宗教分布と歴史的伝播

高校地理の授業用のインタラクティブ教材です。世界地図上で、キリスト教・イスラーム・仏教・ヒンドゥー教・ユダヤ教の発祥と伝播（紀元前1500年〜現代）をアニメーションで再生し、Pew Research Center の統計による現代の宗教分布（宗派別を含む）を表示します。

## 公開方法（GitHub Pages）

1. GitHub で新しいリポジトリを作ります（例：`religion-map`、Public）。
2. このフォルダの中身（`index.html` と `js/`・`data/`・`lib/` フォルダ）を、リポジトリの一番上の階層にアップロードします。
   - ブラウザの場合：リポジトリの「Add file」→「Upload files」に、フォルダごとドラッグ＆ドロップ。
3. リポジトリの「Settings」→「Pages」で、Source を「Deploy from a branch」、Branch を `main`・`/(root)` にして保存します。
4. 数分後、`https://<ユーザー名>.github.io/<リポジトリ名>/` で公開されます。

ビルド作業は不要です。`index.html` をブラウザで直接開いても動きます（フォントのみインターネット接続が必要）。

## ファイル構成

| ファイル | 内容 |
|---|---|
| `index.html` | 画面とスタイル |
| `js/app.js` | 地図描画・アニメーション・操作 |
| `data/history.js` | 宗教ごとの拠点・伝播経路・年代・地図上の注記・解説・出典（編集可） |
| `data/sects.js` | 宗派の区分と、拠点ごとの宗派の移り変わり（編集可） |
| `data/pew2020.js` | 国別の宗教人口割合（Pew Research Center, 2020年推計） |
| `data/sects-modern.js` | キリスト教の教派別（2010年）、シーア派の割合（2009年）、仏教の系統 |
| `data/world-50m.js` | 世界地図（Natural Earth / world-atlas） |
| `lib/` | D3.js 7.9.0、topojson-client 3.1.0 |

データの書き方は各ファイルの冒頭に説明があります。

## 出典

- Pew Research Center (2025) How the Global Religious Landscape Changed From 2010 to 2020
- Pew Research Center (2026) Religious Diversity Around the World, Appendix B
- Pew Research Center (2011) Global Christianity
- Pew Research Center (2009) Mapping the Global Muslim Population
- 世界史の窓（年代・出来事の照合）、Encyclopaedia Britannica
- 地図：Natural Earth（パブリックドメイン）／ world-atlas（ISC License）
- ライブラリ：D3.js（ISC License）、topojson-client（ISC License）

伝播の表現は史料に基づく模式図であり、当時の人口割合や支配領域を示すものではありません。
