// 盤面モデル: 黒マス・文字・番号付け・単語抽出・ルール検査
// 盤面状態: { size, black: boolean[], letters: string[] }  (index = row*size + col)

export const MIN_SIZE = 3;
export const MAX_SIZE = 21;

export function createGrid(size) {
  return {
    size,
    black: new Array(size * size).fill(false),
    letters: new Array(size * size).fill(''),
  };
}

export const rowOf = (size, idx) => Math.floor(idx / size);
export const colOf = (size, idx) => idx % size;
/** 180° 回転した位置のマス */
export const mirrorIndex = (size, idx) => size * size - 1 - idx;

/**
 * 単語（長さ 2 以上の連続白マス）を抽出し番号を振る。
 * 戻り値: { words, numbers(Map idx->num), across: [], down: [] }
 * word: { dir: 'across'|'down', start, len, cells, num, key }
 */
export function computeWords(black, size) {
  const words = [];
  const startsAcross = new Set();
  const startsDown = new Set();
  const N = size;
  for (let r = 0; r < N; r++) {
    let c = 0;
    while (c < N) {
      if (black[r * N + c]) { c++; continue; }
      let e = c;
      while (e < N && !black[r * N + e]) e++;
      if (e - c >= 2) {
        const cells = [];
        for (let k = c; k < e; k++) cells.push(r * N + k);
        words.push({ dir: 'across', start: r * N + c, len: e - c, cells });
        startsAcross.add(r * N + c);
      }
      c = e;
    }
  }
  for (let c = 0; c < N; c++) {
    let r = 0;
    while (r < N) {
      if (black[r * N + c]) { r++; continue; }
      let e = r;
      while (e < N && !black[e * N + c]) e++;
      if (e - r >= 2) {
        const cells = [];
        for (let k = r; k < e; k++) cells.push(k * N + c);
        words.push({ dir: 'down', start: r * N + c, len: e - r, cells });
        startsDown.add(r * N + c);
      }
      r = e;
    }
  }
  // 番号: 左上から行優先
  const numbers = new Map();
  let n = 0;
  for (let i = 0; i < N * N; i++) {
    if (startsAcross.has(i) || startsDown.has(i)) numbers.set(i, ++n);
  }
  for (const w of words) {
    w.num = numbers.get(w.start);
    w.key = (w.dir === 'across' ? 'y' : 't') + w.start; // ヨコ=y, タテ=t
  }
  const byNum = (a, b) => a.num - b.num;
  const across = words.filter((w) => w.dir === 'across').sort(byNum);
  const down = words.filter((w) => w.dir === 'down').sort(byNum);
  return { words: [...across, ...down], numbers, across, down };
}

/** マスが属する単語（方向指定）を探す。なければ null */
export function wordAt(info, idx, dir) {
  for (const w of info.words) {
    if (w.dir === dir && w.cells.includes(idx)) return w;
  }
  return null;
}

/** 単語の現在パターン（文字配列。空欄は ''） */
export function wordPattern(letters, word) {
  return word.cells.map((i) => letters[i] || '');
}

/** 単語に文字列(配列)を流し込む。blankMarks: 空欄指定は null。戻り値: 上書き衝突したマスの配列 */
export function writeToWord(letters, word, chars) {
  const conflicts = [];
  const n = Math.min(chars.length, word.len);
  for (let i = 0; i < n; i++) {
    const ch = chars[i];
    if (ch === undefined) continue; // 触らない
    const idx = word.cells[i];
    const old = letters[idx];
    if (ch !== '' && old && old !== ch) conflicts.push(idx);
    letters[idx] = ch;
  }
  return conflicts;
}

/**
 * 黒マスのルール検査（警告用）
 * 戻り値: { adjacent: idx[], corners: idx[], disconnected: idx[], singles: idx[], ok }
 */
export function checkRules(black, size) {
  const N = size;
  const adjacent = [];
  for (let i = 0; i < N * N; i++) {
    if (!black[i]) continue;
    const r = rowOf(N, i), c = colOf(N, i);
    if ((c + 1 < N && black[i + 1]) || (r + 1 < N && black[i + N])
      || (c > 0 && black[i - 1]) || (r > 0 && black[i - N])) adjacent.push(i);
  }
  const corners = [0, N - 1, N * (N - 1), N * N - 1].filter((i) => black[i]);
  const disconnected = [];
  let whites = 0, start = -1;
  for (let i = 0; i < N * N; i++) if (!black[i]) { whites++; if (start < 0) start = i; }
  if (whites > 0) {
    const seen = new Uint8Array(N * N);
    const stack = [start];
    seen[start] = 1;
    let cnt = 1;
    while (stack.length) {
      const i = stack.pop();
      const r = rowOf(N, i), c = colOf(N, i);
      const nb = [];
      if (c > 0) nb.push(i - 1);
      if (c + 1 < N) nb.push(i + 1);
      if (r > 0) nb.push(i - N);
      if (r + 1 < N) nb.push(i + N);
      for (const j of nb) if (!black[j] && !seen[j]) { seen[j] = 1; cnt++; stack.push(j); }
    }
    if (cnt !== whites) {
      for (let i = 0; i < N * N; i++) if (!black[i] && !seen[i]) disconnected.push(i);
    }
  }
  const singles = singleRunCells(black, N);
  return {
    adjacent, corners, disconnected, singles,
    ok: !adjacent.length && !corners.length && !disconnected.length,
  };
}

/** ヨコまたはタテの連続長が 1 の白マス */
export function singleRunCells(black, N) {
  const res = [];
  for (let i = 0; i < N * N; i++) {
    if (black[i]) continue;
    const r = rowOf(N, i), c = colOf(N, i);
    const left = c > 0 && !black[i - 1];
    const right = c + 1 < N && !black[i + 1];
    const up = r > 0 && !black[i - N];
    const down = r + 1 < N && !black[i + N];
    if (!left && !right) res.push(i);
    else if (!up && !down) res.push(i);
  }
  return res;
}
