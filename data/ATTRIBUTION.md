# 語彙データの出典 / Attribution

`data/words/` 以下のファイルは、**JMdict** から生成した派生データです。

- JMdict: © 電子辞書研究開発グループ (Electronic Dictionary Research and Development Group, EDRDG)
  <https://www.edrdg.org/jmdict/j_jmdict.html>
- ライセンス: [Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)](https://creativecommons.org/licenses/by-sa/4.0/)
  EDRDG ライセンス: <https://www.edrdg.org/edrdg/licence.html>
- JSON 変換: [scriptin/jmdict-simplified](https://github.com/scriptin/jmdict-simplified)（`jmdict-eng` 全語版）

## 加工内容

`scripts/build-wordlist.mjs` により、各見出し語の読み（かな）をカタカナに正規化
（小書き文字は大きい文字へ、長音「ー」は保持）し、2〜21 文字の語を長さ別 JSON
(`[よみ, 表記, 常用フラグ]`) に変換しています。意味（gloss）などは含みません。
卑語等のみの語、接頭辞・接尾辞のみの語、稀な表記は除外しています。

これらの派生データは CC BY-SA 4.0 の下で配布されます（同じライセンスで共有）。
ソースコード（`js/`, `css/`, `scripts/` など）は MIT ライセンスです（`LICENSE` 参照）。
