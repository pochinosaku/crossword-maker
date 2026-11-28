// パズルデータ: 状態の生成・JSON 化・共有リンク・解答チェック（DOM 非依存）
import { createGrid, MIN_SIZE, MAX_SIZE } from './grid.js';
import { normalizeChar } from './kana.js';

/** 作成モードの自動保存キー */
export const STORAGE_KEY = 'crossword-maker:v1';
/** 作成モード → 解答モードの受け渡し用キー */
export const HANDOFF_KEY = 'crossword-maker:solve-handoff:v1';
/** 解答モードで最後に開いた問題 */
export const SOLVE_LAST_KEY = 'crossword-maker:solve-last:v1';
/** 解答の進捗（末尾にパズルのハッシュ） */
export const SOLVE_PROGRESS_PREFIX = 'crossword-maker:solve:v1:';

export function newState(size) {
  const g = createGrid(size);
  return {
    size, black: g.black, letters: g.letters,
    title: '', author: '', clues: {}, symmetric: true, density: 16,
  };
}

// 盤面・文字・カギ・タイトル・作者がすべて空か
export function isPuzzleEmpty(state) {
  return !state.black.some(Boolean) && !state.letters.some(Boolean)
    && !Object.values(state.clues).some((v) => v)
    && !String(state.title).trim() && !String(state.author).trim();
}

// 現在の盤面サイズ・点対称・黒マス密度を引き継いだ空の状態
export function freshState(state) {
  const st = newState(state.size);
  st.symmetric = state.symmetric; st.density = state.density;
  return st;
}

// ---------- シリアライズ ----------
export function serialize(state) {
  const N = state.size;
  const rowsB = [];
  const rowsL = [];
  for (let r = 0; r < N; r++) {
    let b = '', l = [];
    for (let c = 0; c < N; c++) {
      const i = r * N + c;
      b += state.black[i] ? '#' : '.';
      l.push(state.letters[i] || '.');
    }
    rowsB.push(b);
    rowsL.push(l.join(''));
  }
  const clues = {};
  for (const [k, v] of Object.entries(state.clues)) if (v) clues[k] = v;
  return {
    format: 'crossword-maker', version: 1,
    title: state.title, author: state.author, size: N,
    black: rowsB, letters: rowsL, clues,
    symmetric: state.symmetric, density: state.density,
  };
}

/** JSON オブジェクトから状態を復元。不正なら例外 */
export function deserialize(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('形式が正しくありません');
  const N = Number(obj.size);
  if (!Number.isInteger(N) || N < MIN_SIZE || N > MAX_SIZE) throw new Error('盤面サイズが範囲外です');
  if (!Array.isArray(obj.black) || obj.black.length !== N) throw new Error('黒マスのデータが不正です');
  const st = newState(N);
  for (let r = 0; r < N; r++) {
    const brow = String(obj.black[r] ?? '');
    const lrow = Array.from(String((obj.letters || [])[r] ?? ''));
    if (brow.length !== N) throw new Error('黒マスのデータが不正です');
    for (let c = 0; c < N; c++) {
      const i = r * N + c;
      st.black[i] = brow[c] === '#';
      st.letters[i] = st.black[i] ? '' : (lrow[c] ? normalizeChar(lrow[c]) : '');
    }
  }
  st.title = String(obj.title ?? '').slice(0, 200);
  st.author = String(obj.author ?? '').slice(0, 100);
  if (obj.clues && typeof obj.clues === 'object') {
    for (const [k, v] of Object.entries(obj.clues)) {
      if (/^[yt]\d+$/.test(k) && typeof v === 'string') st.clues[k] = v;
    }
  }
  st.symmetric = obj.symmetric !== false;
  const d = Number(obj.density);
  st.density = d >= 10 && d <= 25 ? Math.round(d) : 16;
  return st;
}

// ---------- 共有リンク ----------
// 形式: "z.<base64url(deflate-raw(UTF-8 JSON))>" または "r.<base64url(UTF-8 JSON)>"
const MAX_DECODED_BYTES = 1024 * 1024;

export function bytesToB64url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlToBytes(s) {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('リンクの形式が正しくありません');
  let b = s.replace(/-/g, '+').replace(/_/g, '/');
  while (b.length % 4) b += '=';
  const bin = atob(b);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipeBytes(bytes, stream) {
  const writer = stream.writable.getWriter();
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  const reader = stream.readable.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_DECODED_BYTES) { reader.cancel().catch(() => {}); throw new Error('データが大きすぎます'); }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/** パズル JSON オブジェクト → 共有用文字列（URL ハッシュの p= の値） */
export async function encodeShare(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  const plain = 'r.' + bytesToB64url(raw);
  if (typeof CompressionStream === 'function') {
    try {
      const z = await pipeBytes(raw, new CompressionStream('deflate-raw'));
      const packed = 'z.' + bytesToB64url(z);
      if (packed.length < plain.length) return packed;
    } catch { /* 圧縮できなければ無圧縮 */ }
  }
  return plain;
}

/** 共有用文字列 → パズル JSON オブジェクト（検証は deserialize で行う） */
export async function decodeShare(str) {
  const m = /^([zr])\.(.*)$/.exec(String(str));
  if (!m) throw new Error('リンクの形式が正しくありません');
  let bytes = b64urlToBytes(m[2]);
  if (m[1] === 'z') {
    if (typeof DecompressionStream !== 'function') throw new Error('このブラウザは圧縮リンクに対応していません');
    bytes = await pipeBytes(bytes, new DecompressionStream('deflate-raw'));
  } else if (bytes.length > MAX_DECODED_BYTES) {
    throw new Error('データが大きすぎます');
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

/** location.hash（"#p=..."）から共有文字列を取り出す。なければ null */
export function shareFromHash(hash) {
  const m = /^#?(?:.*&)?p=([^&]*)/.exec(hash || '');
  return m ? m[1] : null;
}

// ---------- 解答チェック ----------
/** 正解データ（全白マスに文字がある）か */
export function hasSolution(black, solution) {
  let whites = 0;
  for (let i = 0; i < black.length; i++) {
    if (black[i]) continue;
    whites++;
    if (!solution[i]) return false;
  }
  return whites > 0;
}

/** 入力と正解の照合。wrong は誤って入力されているマスの index 配列 */
export function checkAnswers(black, solution, answers) {
  let total = 0, correct = 0, empty = 0;
  const wrong = [];
  for (let i = 0; i < black.length; i++) {
    if (black[i]) continue;
    total++;
    const a = answers[i];
    if (!a) empty++;
    else if (a === solution[i]) correct++;
    else wrong.push(i);
  }
  return { total, correct, empty, wrong, complete: total > 0 && correct === total };
}

/** パズルの識別用ハッシュ（盤面・正解・カギ）。FNV-1a 32bit を 2 系統で連結 */
export function puzzleHash(state) {
  const s = JSON.stringify(serialize(state));
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0;
    h2 ^= h2 >>> 13;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}
