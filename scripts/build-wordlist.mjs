#!/usr/bin/env node
// JMdict (jmdict-simplified) から長さ別の語彙ファイル data/words/len-N.json を生成する。
//
// 使い方:
//   node scripts/build-wordlist.mjs [--work <作業ディレクトリ>] [--json <展開済みjson>] [--noncommon-max <N>]
//
// 既定ではシステムの一時領域/環境変数 JMDICT_WORKDIR を作業場所にして、
// `gh release download -R scriptin/jmdict-simplified --pattern 'jmdict-eng-[0-9]*.json.zip'`
// で最新リリースを取得し、unzip で展開する（プロジェクト外）。
//
// 出力: data/words/len-N.json = [[よみ(カタカナ), 表記, common(0|1)], ...]
//       data/words/index.json  = { "version": ..., "counts": { "2": n, ... } }
//
// データ出典: JMdict/EDRDG (CC BY-SA 4.0) — data/ATTRIBUTION.md 参照

import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeChar } from '../js/kana.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};

const workDir = resolve(opt('--work', process.env.JMDICT_WORKDIR || join(tmpdir(), 'jmdict-work')));
const MIN_LEN = 2;
const MAX_LEN = 21;
const MAX_FORMS = 3;
// 常用でない語は非常に多いので、サイズ抑制のため長さごとの上限を設ける（0 = 無制限）
const NONCOMMON_MAX = Number(opt('--noncommon-max', '0'));

function findJson(dir) {
  if (!existsSync(dir)) return null;
  const f = readdirSync(dir).filter((n) => /^jmdict-eng-[\d.]+\.json$/.test(n));
  return f.length ? join(dir, f.sort().pop()) : null;
}

function obtainJson() {
  const given = opt('--json', null);
  if (given) return resolve(given);
  let p = findJson(workDir);
  if (p) {
    console.log('既存の展開済み JSON を使用:', p);
    return p;
  }
  mkdirSync(workDir, { recursive: true });
  console.log('最新リリースをダウンロード中 →', workDir);
  execFileSync('gh', ['release', 'download', '-R', 'scriptin/jmdict-simplified',
    '--pattern', 'jmdict-eng-[0-9]*.json.zip', '--dir', workDir, '--clobber'], { stdio: 'inherit' });
  const zip = readdirSync(workDir).filter((n) => /^jmdict-eng-.*\.json\.zip$/.test(n)).sort().pop();
  if (!zip) throw new Error('zip が見つかりません');
  execFileSync('unzip', ['-o', '-q', join(workDir, zip), '-d', workDir], { stdio: 'inherit' });
  p = findJson(workDir);
  if (!p) throw new Error('展開後の JSON が見つかりません');
  return p;
}

// 読みを盤面用の文字列にする。変換できない文字を含む場合は null
function normalizeReading(text) {
  let out = '';
  for (const ch of text.normalize('NFKC')) {
    const n = normalizeChar(ch);
    if (!n) return null;
    out += n;
  }
  return out;
}

// 除外したい語（卑語など）
const SKIP_MISC = new Set(['vulg', 'X']);
// 稀な/検索用の書き方のタグ
const BAD_FORM_TAGS = new Set(['sK', 'rK', 'iK', 'ik', 'sk', 'rk']);

const jsonPath = obtainJson();
console.log('読み込み:', jsonPath);
const dict = JSON.parse(readFileSync(jsonPath, 'utf8'));
console.log('版:', dict.version, dict.dictDate, '語数:', dict.words.length);

/** reading -> { forms: Map(form -> score), common } */
const byReading = new Map();

for (const w of dict.words) {
  // 全 sense が卑語などの語は除外
  const allSkipped = w.sense.length > 0 && w.sense.every((s) => (s.misc || []).some((m) => SKIP_MISC.has(m)));
  if (allSkipped) continue;
  // 固有名詞・接頭辞・接尾辞のみの語は除外（クロスワードに向かない）
  const onlyAffix = w.sense.every((s) => (s.partOfSpeech || []).every((p) => p === 'pref' || p === 'suf' || p === 'n-pref' || p === 'n-suf'));
  if (onlyAffix) continue;

  const kanjiForms = w.kanji.filter((k) => !(k.tags || []).some((t) => BAD_FORM_TAGS.has(t)));
  for (const k of w.kana) {
    if ((k.tags || []).some((t) => BAD_FORM_TAGS.has(t))) continue;
    const reading = normalizeReading(k.text);
    if (!reading) continue;
    const len = [...reading].length;
    if (len < MIN_LEN || len > MAX_LEN) continue;
    let rec = byReading.get(reading);
    if (!rec) {
      rec = { forms: new Map(), common: false };
      byReading.set(reading, rec);
    }
    // この読みに対応する表記
    const applies = k.appliesToKanji || ['*'];
    const cands = applies.includes('*') ? kanjiForms : kanjiForms.filter((kj) => applies.includes(kj.text));
    const isCommon = !!k.common;
    if (isCommon) rec.common = true;
    if (cands.length === 0) {
      // 漢字表記なし: 元の仮名表記（ひらがな等）を表記とする
      if (k.text !== reading) {
        const sc = isCommon ? 1 : 0;
        rec.forms.set(k.text, Math.max(rec.forms.get(k.text) ?? -1, sc));
      }
    } else {
      for (const kj of cands) {
        const sc = (kj.common ? 2 : 0) + (isCommon ? 1 : 0) + 1; // 漢字表記は優先
        rec.forms.set(kj.text, Math.max(rec.forms.get(kj.text) ?? -1, sc));
      }
    }
  }
}

// 長さ別に整理
const byLen = new Map();
for (const [reading, rec] of byReading) {
  const forms = [...rec.forms.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_FORMS).map((e) => e[0]);
  const len = [...reading].length;
  if (!byLen.has(len)) byLen.set(len, []);
  byLen.get(len).push([reading, forms.join('/'), rec.common ? 1 : 0]);
}

const outDir = join(root, 'data', 'words');
mkdirSync(outDir, { recursive: true });
for (const n of readdirSync(outDir)) if (/^len-\d+\.json$/.test(n) || n === 'index.json') rmSync(join(outDir, n));

const counts = {};
let total = 0;
let totalBytes = 0;
for (let len = MIN_LEN; len <= MAX_LEN; len++) {
  let arr = byLen.get(len);
  if (!arr || !arr.length) continue;
  arr.sort((a, b) => (b[2] - a[2]) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  if (NONCOMMON_MAX > 0) {
    const common = arr.filter((e) => e[2]);
    const rest = arr.filter((e) => !e[2]).slice(0, NONCOMMON_MAX);
    arr = common.concat(rest);
  }
  const body = '[\n' + arr.map((e) => JSON.stringify(e)).join(',\n') + '\n]\n';
  writeFileSync(join(outDir, `len-${len}.json`), body);
  counts[len] = arr.length;
  total += arr.length;
  totalBytes += Buffer.byteLength(body);
}
writeFileSync(join(outDir, 'index.json'), JSON.stringify({
  source: 'JMdict (EDRDG) via scriptin/jmdict-simplified',
  version: dict.version,
  dictDate: dict.dictDate,
  counts,
}, null, 2) + '\n');

console.log('長さ別件数:', counts);
console.log('合計:', total, '件 /', (totalBytes / 1024 / 1024).toFixed(2), 'MB');
