// コアモジュールのテスト: node scripts/test-core.mjs
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { normalizeString, normalizeToLetters, normalizeChar } from '../js/kana.js';
import { createGrid, computeWords, checkRules, singleRunCells, writeToWord, wordPattern, mirrorIndex } from '../js/grid.js';
import { generateBlacks, makeRng } from '../js/generator.js';
import { Dictionary } from '../js/dictionary.js';
import {
  newState, isPuzzleEmpty, freshState, serialize, deserialize, encodeShare, decodeShare, shareFromHash,
  hasSolution, checkAnswers, puzzleHash, bytesToB64url, b64urlToBytes,
} from '../js/puzzle.js';
import { parseAnswer, patternText } from '../js/kana.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0;
const t = async (name, fn) => {
  try { await fn(); passed++; console.log('ok  -', name); }
  catch (e) { console.error('FAIL -', name); console.error(e); process.exitCode = 1; }
};

await t('kana: ひらがな→カタカナ', () => {
  assert.equal(normalizeString('あいうえお'), 'アイウエオ');
});
await t('kana: 小書き文字→大きい文字', () => {
  assert.equal(normalizeString('ぁぃぅぇぉっゃゅょゎ'), 'アイウエオツヤユヨワ');
  assert.equal(normalizeString('ァィゥェォッャュョヮヵヶ'), 'アイウエオツヤユヨワカケ');
  assert.equal(normalizeString('キャッチ'), 'キヤツチ');
});
await t('kana: 長音・ヴ・半角・非カナ', () => {
  assert.equal(normalizeString('コーヒー'), 'コーヒー');
  assert.equal(normalizeString('ゔ'), 'ヴ');
  assert.deepEqual(normalizeToLetters('ヴァ'), ['ヴ', 'ア']);
  assert.equal(normalizeString('ｱｲｳ ｶﾞ'), 'アイウガ');
  assert.equal(normalizeString('abc 123 漢字 ア！'), 'ア');
  assert.equal(normalizeChar('が'), 'ガ');
});

await t('numbering: 5x5 黒マスなし', () => {
  const g = createGrid(5);
  const info = computeWords(g.black, 5);
  assert.equal(info.across.length, 5);
  assert.equal(info.down.length, 5);
  assert.equal(info.numbers.size, 9); // 1行目5 + 左列の2〜5行目4
  assert.equal(info.numbers.get(0), 1);
  assert.equal(info.numbers.get(4), 5);
  assert.equal(info.numbers.get(5), 6);
});
await t('numbering: 黒マスあり・長さ1は単語にしない', () => {
  // 3x3 の中央黒: ヨコ 1行目/3行目, タテ 1列目/3列目 (中段の端は長さ1)
  const g = createGrid(3);
  g.black[4] = true;
  const info = computeWords(g.black, 3);
  assert.equal(info.across.length, 2);
  assert.equal(info.down.length, 2);
  assert.equal(info.numbers.get(0), 1);
  assert.equal(info.numbers.get(2), 2); // タテ開始
  assert.equal(info.numbers.get(6), 3); // ヨコ開始(3行目)
  // 行優先: 0:1, 2:2, 6:3
  assert.deepEqual([...info.numbers.entries()], [[0, 1], [2, 2], [6, 3]]);
  const w = info.across[1];
  assert.equal(w.key, 'y6');
});
await t('grid: writeToWord と衝突検出', () => {
  const g = createGrid(4);
  const info = computeWords(g.black, 4);
  const a0 = info.across[0];
  writeToWord(g.letters, a0, ['ア', 'イ', 'ウ', 'エ', 'オ']); // 超過切り捨て
  assert.deepEqual(wordPattern(g.letters, a0), ['ア', 'イ', 'ウ', 'エ']);
  const d0 = info.down[0];
  const conflicts = writeToWord(g.letters, d0, ['カ', 'キ']);
  assert.deepEqual(conflicts, [0]);
  assert.equal(g.letters[0], 'カ');
});

await t('generator: 複数サイズでルール充足（隣接なし/四隅/連結/長さ1なし/点対称）', () => {
  for (let size = 3; size <= 21; size++) {
    for (const density of [0.1, 0.16, 0.25]) {
      for (let seed = 1; seed <= 6; seed++) {
        const black = generateBlacks(size, density, makeRng(seed * 977 + size));
        const r = checkRules(black, size);
        const tag = `size=${size} d=${density} seed=${seed}`;
        assert.deepEqual(r.adjacent, [], 'adjacent ' + tag);
        assert.deepEqual(r.corners, [], 'corners ' + tag);
        assert.deepEqual(r.disconnected, [], 'disconnected ' + tag);
        assert.deepEqual(singleRunCells(black, size), [], 'single ' + tag);
        for (let i = 0; i < size * size; i++) assert.equal(black[i], black[mirrorIndex(size, i)], 'symmetry ' + tag);
      }
    }
  }
});
await t('generator: 標準サイズで目安付近の黒マス数を生成', () => {
  for (const size of [9, 13, 15]) {
    const black = generateBlacks(size, 0.16, makeRng(42));
    const frac = black.filter(Boolean).length / (size * size);
    assert.ok(frac > 0.08 && frac < 0.26, `size ${size} frac ${frac}`);
  }
});

// 辞書
const loader = async (len) => {
  const f = join(root, 'data/words', `len-${len}.json`);
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : [];
};
const dict = new Dictionary(loader);

await t('dictionary: 生成ファイルの整合性', async () => {
  for (const len of [2, 3, 5, 8]) {
    const entries = await dict.load(len);
    assert.ok(entries.length > 100, `len-${len} entries`);
    for (const e of entries.slice(0, 500)) {
      assert.equal(e[0].length, len);
      assert.match(e[0], /^[ア-ヴー]+$/);
      assert.ok(e[2] === 0 || e[2] === 1);
    }
  }
});
await t('dictionary: パターン検索', async () => {
  const r = await dict.search(['サ', 'ク', 'ラ']);
  assert.ok(r.items.some((e) => e[0] === 'サクラ' && e[1].includes('桜')));
  const r2 = await dict.search(['ア', '', '', 'ン'], { limit: 50 });
  assert.ok(r2.total > 0);
  assert.ok(r2.items.every((e) => e[0][0] === 'ア' && e[0][3] === 'ン' && e[0].length === 4));
  const r3 = await dict.search(['コ', 'ー', '', 'ー']);
  assert.ok(r3.items.some((e) => e[0] === 'コーヒー'));
  const r4 = await dict.search(['コ', 'ー', 'ヒ', 'ー']);
  assert.ok(r4.items.some((e) => e[0] === 'コーヒー'));
});
await t('dictionary: common が先に並ぶ / hasMatch', async () => {
  const r = await dict.search(['', '', '', '', ''], { limit: 5000 });
  const firstNon = r.items.findIndex((e) => e[2] === 0);
  assert.ok(firstNon > 0);
  assert.ok(r.items.slice(firstNon).every((e) => e[2] === 0));
  assert.equal(await dict.hasMatch(['サ', 'ク', 'ラ']), true);
  assert.equal(await dict.hasMatch(['ン', 'ン', 'ン', 'ン']), false);
  assert.deepEqual((await dict.search(['ア', 'イ'], { limit: 3 })).items.length > 0, true);
});

// ---- パズル JSON / 共有リンク / 解答チェック ----
function samplePuzzle() {
  const st = newState(5);
  st.black[12] = true;
  const fill = 'アイウエオカキクケコサシスセソタチツテトナニヌネノ'.split('');
  for (let i = 0; i < 25; i++) st.letters[i] = st.black[i] ? '' : fill[i];
  st.title = 'テスト🎉 クロスワード 😀';
  st.author = '山田★太郎';
  st.clues = { y0: '日本の首都は？🗼', t0: '"引用" と <tag> & 改行\nあり' };
  return st;
}

await t('share: 往復（絵文字・記号・改行を含む）', async () => {
  const obj = serialize(samplePuzzle());
  const code = await encodeShare(obj);
  assert.match(code, /^[zr]\.[A-Za-z0-9_-]+$/);
  const back = await decodeShare(code);
  assert.deepEqual(back, obj);
  const st = deserialize(back);
  assert.equal(st.title, 'テスト🎉 クロスワード 😀');
  assert.equal(st.clues.y0, '日本の首都は？🗼');
  assert.deepEqual(serialize(st), obj);
});
await t('share: 無圧縮形式・URL ハッシュ抽出・不正入力', async () => {
  const obj = serialize(samplePuzzle());
  const raw = 'r.' + bytesToB64url(new TextEncoder().encode(JSON.stringify(obj)));
  assert.deepEqual(await decodeShare(raw), obj);
  assert.equal(shareFromHash('#p=' + raw), raw);
  assert.equal(shareFromHash('#a=1&p=' + raw), raw);
  assert.equal(shareFromHash(''), null);
  assert.equal(shareFromHash('#x=1'), null);
  await assert.rejects(() => decodeShare('xyz'));
  await assert.rejects(() => decodeShare('z.@@@'));
  await assert.rejects(() => decodeShare('z.AAAA'));
  await assert.rejects(() => decodeShare('r.' + bytesToB64url(new TextEncoder().encode('{bad'))));
  assert.deepEqual([...b64urlToBytes(bytesToB64url(Uint8Array.from([251, 255, 0, 1, 2])))], [251, 255, 0, 1, 2]);
});
await t('share: 大きい盤面（21x21）の往復', async () => {
  const st = newState(21);
  for (let i = 0; i < 441; i++) st.letters[i] = 'アイウエオ'[i % 5];
  st.title = 'x'.repeat(200);
  const obj = serialize(st);
  assert.deepEqual(await decodeShare(await encodeShare(obj)), obj);
});
await t('deserialize: 不正データを拒否', () => {
  assert.throws(() => deserialize(null));
  assert.throws(() => deserialize({ size: 2, black: [] }));
  assert.throws(() => deserialize({ size: 3, black: ['...', '...'] }));
  assert.throws(() => deserialize({ size: 3, black: ['...', '..', '...'] }));
});
await t('check: hasSolution / checkAnswers', () => {
  const st = samplePuzzle();
  const sol = st.letters.slice();
  assert.equal(hasSolution(st.black, sol), true);
  const noSol = sol.slice(); noSol[0] = '';
  assert.equal(hasSolution(st.black, noSol), false);
  const ans = new Array(25).fill('');
  let r = checkAnswers(st.black, sol, ans);
  assert.deepEqual([r.total, r.correct, r.empty, r.wrong.length, r.complete], [24, 0, 24, 0, false]);
  ans[0] = sol[0]; ans[1] = 'ン'; ans[2] = sol[2];
  r = checkAnswers(st.black, sol, ans);
  assert.deepEqual([r.correct, r.empty, r.wrong], [2, 21, [1]]);
  for (let i = 0; i < 25; i++) ans[i] = st.black[i] ? '' : sol[i];
  r = checkAnswers(st.black, sol, ans);
  assert.equal(r.complete, true);
  assert.equal(r.wrong.length, 0);
  assert.equal(hasSolution(st.black, new Array(25).fill('')), false);
});
await t('puzzleHash: 同一内容で一致・変更で不一致', () => {
  const a = samplePuzzle(), b = samplePuzzle();
  assert.equal(puzzleHash(a), puzzleHash(b));
  b.letters[0] = 'ン';
  assert.notEqual(puzzleHash(a), puzzleHash(b));
});
await t('answer: parseAnswer の正規化（小書き→大、空欄記号）', () => {
  assert.deepEqual(parseAnswer('きゃっち'), ['キ', 'ヤ', 'ツ', 'チ']);
  assert.deepEqual(parseAnswer('ア□ウ'), ['ア', '', 'ウ']);
  assert.equal(patternText(['ア', '', 'ウ']), 'ア□ウ');
});
const sample = '/Users/yoichiroyamashita/Downloads/crossword1.json';
if (existsSync(sample)) {
  await t('sample: crossword1.json を読み込み・共有往復・正解が完全', async () => {
    const st = deserialize(JSON.parse(readFileSync(sample, 'utf8')));
    assert.equal(hasSolution(st.black, st.letters), true);
    assert.equal(checkAnswers(st.black, st.letters, st.letters).complete, true);
    const back = deserialize(await decodeShare(await encodeShare(serialize(st))));
    assert.deepEqual(back, st);
  });
}

console.log(`\n${passed} tests passed` + (process.exitCode ? ' (with failures)' : ''));

await t('isPuzzleEmpty / freshState', () => {
  const st = newState(7);
  assert.equal(isPuzzleEmpty(st), true);
  st.clues.y1 = 'a'; assert.equal(isPuzzleEmpty(st), false);
  st.symmetric = false; st.density = 20; st.title = 'x'; st.black[0] = true;
  const f = freshState(st);
  assert.equal(f.size, 7); assert.equal(f.symmetric, false); assert.equal(f.density, 20);
  assert.equal(isPuzzleEmpty(f), true);
});
