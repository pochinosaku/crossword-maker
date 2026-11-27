# クロスワードメーカー

日本語入力（IME）で快適に作れる、ブラウザ完結のクロスワード作成ツールです。
ビルド不要の静的サイト（HTML / CSS / ES Modules）なので、GitHub Pages にそのまま置けます。

## 機能

- 3〜21 の正方形盤面（既定 9×9）
- 黒マスの手動配置（「点対称」トグル：ON で 180° 回転対称に同時配置）
- 黒マス自動配置（点対称・縦横に連続しない・四隅は白・白マスは連結・長さ 1 の白マス列を作らない・密度指定）
- ルール違反（連続・四隅・分断）の警告表示
- 番号の自動付与、タテ/ヨコのカギ一覧（カギは自由記述、答え欄付き）
- 日本語入力対応：答え欄は通常の `input`、IME 変換中は盤面に反映せず確定後に反映。盤面上でも直接入力可能（IME オーバーレイ）
- 文字は自動でカタカナに正規化（ひらがな→カタカナ、小書き→大きい文字、「ー」は 1 マス）
- 単語候補（JMdict 由来の語彙から、盤面の確定文字に合う語を検索。交差チェック付き）
- 自動保存（localStorage）、JSON 書き出し/読み込み、問題用・解答用の印刷

## 使い方

- 「文字」ツール: マスをクリックして日本語で入力。同じマスを再クリックでタテ/ヨコ切替。
  矢印キー移動、Backspace、Tab / Enter で次の単語、Space でタテ/ヨコ切替。
- 「黒マス」ツール: マスをクリックで黒マスの置き外し。
- 答え欄: `ア□□ン` のように、□ は空欄（入力すると消去扱い）。
- 単語候補タブ: 選択中の単語に合う候補を表示し、クリックで盤面に入力。

## ローカルで動かす

ES Modules と `fetch` を使うため、ファイルを直接開かず簡易サーバーで配信してください。

```sh
python3 -m http.server 8000
# http://localhost:8000/ を開く
```

## 語彙データの再生成

Node.js（24 で確認）と GitHub CLI (`gh`) が必要です。作業ファイルはプロジェクト外に置きます。

```sh
JMDICT_WORKDIR=/tmp/jmdict node scripts/build-wordlist.mjs
```

`scriptin/jmdict-simplified` の最新リリース（`jmdict-eng` 全語版）をダウンロードし、
`data/words/len-N.json` を出力します。

## テスト

```sh
node scripts/test-core.mjs
```

## GitHub Pages

リポジトリ設定の Pages でブランチ（main / ルート）を公開してください。
すべて相対パスなので `/crossword-maker/` 配下でも動作します。

## ライセンス・クレジット

- ソースコード: MIT ライセンス（`LICENSE`）
- 語彙データ: [JMdict](https://www.edrdg.org/jmdict/j_jmdict.html) © EDRDG,
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。
  [jmdict-simplified](https://github.com/scriptin/jmdict-simplified) 経由で加工。詳細は `data/ATTRIBUTION.md`。
