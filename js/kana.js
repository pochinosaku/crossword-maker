// カナ正規化ユーティリティ
// ひらがな→カタカナ、小書き文字→大きい文字、長音「ー」は保持、ヴ は 1 マス。

const SMALL_MAP = {
  'ァ': 'ア', 'ィ': 'イ', 'ゥ': 'ウ', 'ェ': 'エ', 'ォ': 'オ',
  'ッ': 'ツ', 'ャ': 'ヤ', 'ュ': 'ユ', 'ョ': 'ヨ', 'ヮ': 'ワ',
  'ヵ': 'カ', 'ヶ': 'ケ',
  'ㇰ': 'ク', 'ㇱ': 'シ', 'ㇲ': 'ス', 'ㇳ': 'ト', 'ㇴ': 'ヌ', 'ㇵ': 'ハ', 'ㇶ': 'ヒ',
  'ㇷ': 'フ', 'ㇸ': 'ヘ', 'ㇹ': 'ホ', 'ㇺ': 'ム', 'ㇻ': 'ラ', 'ㇼ': 'リ', 'ㇽ': 'ル',
  'ㇾ': 'レ', 'ㇿ': 'ロ',
};

/** ひらがな → カタカナ（U+3041–3096 を +0x60） */
export function hiraToKata(str) {
  let out = '';
  for (const ch of str) {
    const c = ch.codePointAt(0);
    out += (c >= 0x3041 && c <= 0x3096) ? String.fromCodePoint(c + 0x60) : ch;
  }
  return out;
}

/** 1 文字を盤面用の文字に変換。盤面に置けない文字なら空文字を返す。 */
export function normalizeChar(ch) {
  let c = hiraToKata(ch);
  if (SMALL_MAP[c]) c = SMALL_MAP[c];
  if (c === 'ヷ' || c === 'ヸ' || c === 'ヹ' || c === 'ヺ') return 'ヴ';
  return isLetter(c) ? c : '';
}

/** 盤面に置ける 1 文字か（カタカナ ァ-ヶ の大文字相当, ヴ, ー） */
export function isLetter(c) {
  if (c === 'ー') return true;
  if (c.length !== 1) return false;
  const code = c.charCodeAt(0);
  if (code < 0x30A1 || code > 0x30F4) return false; // ァ … ヴ
  return !SMALL_MAP[c];
}

/**
 * 文字列を正規化し、盤面に置ける文字の配列にする。
 * NFKC で半角カナ・濁点結合なども処理。カナ以外の文字は捨てる。
 */
export function normalizeToLetters(str) {
  const s = String(str ?? '').normalize('NFKC');
  const out = [];
  for (const ch of s) {
    const n = normalizeChar(ch);
    if (n) out.push(n);
  }
  return out;
}

export function normalizeString(str) {
  return normalizeToLetters(str).join('');
}

/** 空欄を表す記号（答え欄入力で「ここは空欄」を意味する） */
export const BLANK_MARKS = '□■＿_?？・＊*';
export const BLANK_DISPLAY = '□';

/** 答え欄の入力文字列 → 各マスへの指定（文字 / ''=空欄）の配列 */
export function parseAnswer(value) {
  const out = [];
  for (const ch of String(value).normalize('NFKC')) {
    if (BLANK_MARKS.includes(ch) || ch === '?' || ch === '_' || ch === '*') { out.push(''); continue; }
    const n = normalizeChar(ch);
    if (n) out.push(n);
  }
  return out;
}

/** パターン（文字配列、空欄は ''）の表示用文字列 */
export function patternText(pattern) {
  return pattern.map((c) => c || BLANK_DISPLAY).join('');
}
