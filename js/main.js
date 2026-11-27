// エントリポイント: 状態管理・保存/読込・ツールバー
import { createGrid, computeWords, wordAt, writeToWord, mirrorIndex, MIN_SIZE, MAX_SIZE } from './grid.js';
import { generateBlacks } from './generator.js';
import { Dictionary } from './dictionary.js';
import { normalizeChar } from './kana.js';
import { initGrid } from './ui-grid.js';
import { initClues } from './ui-clues.js';
import { buildPrintSheet } from './print.js';

const STORAGE_KEY = 'crossword-maker:v1';
const DEFAULT_SIZE = 9;

const $ = (id) => document.getElementById(id);

// ---------- 状態 ----------
export const app = {
  state: null,        // { size, black, letters, title, author, clues, symmetric, density }
  info: null,         // computeWords の結果
  sel: { idx: -1, dir: 'across' },
  tool: 'letter',
  dict: new Dictionary(),
  flash: new Set(),   // 一時的に強調するマス（衝突など）
  conflictWords: new Set(),
  listeners: [],

  on(fn) { this.listeners.push(fn); },

  /**
   * 変更通知。
   * opts: { structure, letters, selection, meta, persist, source, scroll, focusGrid }
   */
  emit(opts = {}) {
    if (opts.structure) this.info = computeWords(this.state.black, this.state.size);
    if (opts.structure || opts.letters) this.fixSelection();
    for (const fn of this.listeners) fn(opts);
    if (opts.structure || opts.letters || opts.meta || opts.persist) scheduleSave();
  },

  /** 選択が有効な単語を指すよう補正 */
  fixSelection() {
    const { sel, state } = this;
    if (sel.idx < 0) return;
    if (sel.idx >= state.size * state.size || state.black[sel.idx]) { sel.idx = -1; return; }
    if (!wordAt(this.info, sel.idx, sel.dir)) {
      const other = sel.dir === 'across' ? 'down' : 'across';
      if (wordAt(this.info, sel.idx, other)) sel.dir = other;
    }
  },

  activeWord() {
    if (this.sel.idx < 0) return null;
    return wordAt(this.info, this.sel.idx, this.sel.dir);
  },

  select(idx, dir, opts = {}) {
    this.sel.idx = idx;
    if (dir) this.sel.dir = dir;
    this.fixSelection();
    this.emit({ selection: true, ...opts });
  },

  /** 単語へ文字を流し込む。chars は文字配列（undefined=触らない, ''=クリア） */
  writeWord(word, chars, opts = {}) {
    const conflicts = writeToWord(this.state.letters, word, chars);
    if (conflicts.length) this.flashCells(conflicts);
    this.emit({ letters: true, ...opts });
  },

  setCell(idx, ch, opts = {}) {
    this.state.letters[idx] = ch;
    this.emit({ letters: true, ...opts });
  },

  flashCells(cells) {
    for (const c of cells) this.flash.add(c);
    clearTimeout(this._flashTimer);
    this._flashTimer = setTimeout(() => { this.flash.clear(); this.emit({ selection: true }); }, 1600);
  },

  toggleBlack(idx) {
    const { state } = this;
    const next = !state.black[idx];
    const targets = [idx];
    if (state.symmetric) {
      const m = mirrorIndex(state.size, idx);
      if (m !== idx) targets.push(m);
    }
    for (const t of targets) {
      state.black[t] = next;
      if (next) state.letters[t] = '';
    }
    this.emit({ structure: true, letters: true });
  },

  scheduleSave() { scheduleSave(); },

  setStatus(msg) {
    const el = $('status');
    el.textContent = msg;
    clearTimeout(this._statusTimer);
    if (msg) this._statusTimer = setTimeout(() => { el.textContent = ''; }, 4000);
  },
};

function newState(size) {
  const g = createGrid(size);
  return {
    size, black: g.black, letters: g.letters,
    title: '', author: '', clues: {}, symmetric: true, density: 16,
  };
}

function isGridEmpty(state) {
  return !state.black.some(Boolean) && !state.letters.some(Boolean);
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

// ---------- 自動保存 ----------
let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
}
function saveNow() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serialize(app.state)));
  } catch { /* 保存できない環境では無視 */ }
}
function loadSaved() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return deserialize(JSON.parse(raw));
  } catch { return null; }
}

function setState(st) {
  app.state = st;
  app.sel = { idx: -1, dir: 'across' };
  app.flash.clear();
  syncControls();
  app.emit({ structure: true, letters: true, selection: true, meta: true, reset: true });
}

// ---------- ツールバー ----------
function syncControls() {
  const st = app.state;
  $('title').value = st.title;
  $('author').value = st.author;
  $('size').value = String(st.size);
  $('symmetric').checked = st.symmetric;
  $('density').value = String(st.density);
  $('density-out').textContent = st.density + '%';
}

function bindImeSafeInput(el, onValue) {
  let composing = false;
  el.addEventListener('compositionstart', () => { composing = true; });
  el.addEventListener('compositionend', () => { composing = false; onValue(el.value); });
  el.addEventListener('input', (e) => { if (!composing && !e.isComposing) onValue(el.value); });
}

function initToolbar() {
  const sizeSel = $('size');
  for (let n = MIN_SIZE; n <= MAX_SIZE; n++) {
    const o = document.createElement('option');
    o.value = String(n);
    o.textContent = `${n} × ${n}`;
    sizeSel.appendChild(o);
  }
  sizeSel.addEventListener('change', () => {
    const n = Number(sizeSel.value);
    if (n === app.state.size) return;
    if (!isGridEmpty(app.state) && !confirm(`${n}×${n} の新しい盤面を作成します。現在の盤面の内容は失われます。よろしいですか？`)) {
      sizeSel.value = String(app.state.size);
      return;
    }
    const st = newState(n);
    st.title = app.state.title; st.author = app.state.author;
    st.symmetric = app.state.symmetric; st.density = app.state.density;
    setState(st);
  });

  bindImeSafeInput($('title'), (v) => { app.state.title = v; app.emit({ meta: true, persist: true }); });
  bindImeSafeInput($('author'), (v) => { app.state.author = v; app.emit({ meta: true, persist: true }); });

  document.querySelectorAll('input[name="tool"]').forEach((r) => {
    r.addEventListener('change', () => {
      if (r.checked) { app.tool = r.value; app.emit({ tool: true }); }
    });
  });
  $('symmetric').addEventListener('change', (e) => {
    app.state.symmetric = e.target.checked;
    app.emit({ persist: true });
  });
  $('density').addEventListener('input', (e) => {
    app.state.density = Number(e.target.value);
    $('density-out').textContent = app.state.density + '%';
    scheduleSave();
  });

  $('btn-auto').addEventListener('click', () => {
    const st = app.state;
    const black = generateBlacks(st.size, st.density / 100);
    const lost = st.letters.some((ch, i) => ch && black[i]);
    if (lost && !confirm('新しい黒マスの位置にある文字は消えます。よろしいですか？')) return;
    st.black = black;
    for (let i = 0; i < black.length; i++) if (black[i]) st.letters[i] = '';
    if (st.size <= 4 && !black.some(Boolean)) {
      app.setStatus('このサイズではルールを満たす黒マスを置けませんでした。');
    }
    app.emit({ structure: true, letters: true });
  });
  $('btn-clear-black').addEventListener('click', () => {
    if (!app.state.black.some(Boolean)) return;
    if (!confirm('黒マスをすべて消去します。よろしいですか？')) return;
    app.state.black.fill(false);
    app.emit({ structure: true, letters: true });
  });
  $('btn-clear-letters').addEventListener('click', () => {
    if (!app.state.letters.some(Boolean)) return;
    if (!confirm('文字をすべて消去します。よろしいですか？')) return;
    app.state.letters.fill('');
    app.emit({ letters: true });
  });

  // 入出力
  $('btn-export').addEventListener('click', () => {
    const data = JSON.stringify(serialize(app.state), null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const a = document.createElement('a');
    const name = (app.state.title || 'crossword').replace(/[\\/:*?"<>|\s]+/g, '_');
    a.href = URL.createObjectURL(blob);
    a.download = `${name}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    app.setStatus('JSON を書き出しました。');
  });
  $('btn-import').addEventListener('click', () => $('file-import').click());
  $('file-import').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const st = deserialize(JSON.parse(await f.text()));
      if (!isGridEmpty(app.state) && !confirm('現在の内容は上書きされます。読み込みますか？')) return;
      setState(st);
      app.setStatus('読み込みました。');
    } catch (err) {
      alert('読み込めませんでした: ' + err.message);
    }
  });

  // 印刷
  const doPrint = (mode) => {
    buildPrintSheet(app, mode);
    document.body.dataset.print = mode;
    window.print();
  };
  $('btn-print-problem').addEventListener('click', () => doPrint('problem'));
  $('btn-print-answer').addEventListener('click', () => doPrint('answer'));
  window.addEventListener('afterprint', () => { delete document.body.dataset.print; });

  // タブ
  const tabs = { clues: ['tab-clues', 'panel-clues'], cands: ['tab-cands', 'panel-cands'] };
  app.showTab = (name) => {
    for (const [k, [t, p]] of Object.entries(tabs)) {
      const on = k === name;
      $(t).classList.toggle('active', on);
      $(t).setAttribute('aria-selected', String(on));
      $(p).hidden = !on;
    }
    app.tab = name;
    app.emit({ tab: true });
  };
  $('tab-clues').addEventListener('click', () => app.showTab('clues'));
  $('tab-cands').addEventListener('click', () => app.showTab('cands'));
  app.tab = 'clues';
}

// ---------- 起動 ----------
initToolbar();
initGrid(app);
initClues(app);
setState(loadSaved() || newState(DEFAULT_SIZE));
