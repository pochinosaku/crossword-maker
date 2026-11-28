// 解答モード
import { computeWords } from './grid.js';
import { parseAnswer, patternText, BLANK_DISPLAY } from './kana.js';
import { createApp } from './app-core.js';
import { initGrid } from './ui-grid.js';
import { bindComposition } from './ime.js';
import { copyText, shareUrl } from './util.js';
import {
  HANDOFF_KEY, SOLVE_LAST_KEY, SOLVE_PROGRESS_PREFIX,
  serialize, deserialize, encodeShare, decodeShare, shareFromHash,
  hasSolution, checkAnswers, puzzleHash,
} from './puzzle.js';

const $ = (id) => document.getElementById(id);
const DIR_LABEL = { across: 'ヨコ', down: 'タテ' };

// 正解は JS のメモリ上にだけ置く（DOM には出さない）
let solution = [];
let canCheck = false;
let puzzleKey = '';
let puzzleObj = null;                 // 共有リンク用（正解入りの JSON）
const revealed = new Set();
const wrong = new Set();
let prevLetters = [];

const app = createApp({ persist: () => scheduleSave() });
let listenersReady = false;

// ---------- 保存（すべて try/catch） ----------
function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch { /* 無視 */ } }
function lsRemove(k) { try { localStorage.removeItem(k); } catch { /* 無視 */ } }

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveProgress, 300);
}
function saveProgress() {
  if (!puzzleKey) return;
  lsSet(SOLVE_PROGRESS_PREFIX + puzzleKey, JSON.stringify({
    letters: app.state.letters, revealed: [...revealed],
  }));
}
function restoreProgress() {
  try {
    const raw = lsGet(SOLVE_PROGRESS_PREFIX + puzzleKey);
    if (!raw) return;
    const o = JSON.parse(raw);
    const n = app.state.letters.length;
    if (!Array.isArray(o.letters) || o.letters.length !== n) return;
    o.letters.forEach((ch, i) => {
      app.state.letters[i] = (!app.state.black[i] && typeof ch === 'string' && [...ch].length <= 1) ? ch : '';
    });
    for (const i of o.revealed || []) {
      if (Number.isInteger(i) && i >= 0 && i < n && !app.state.black[i] && canCheck) {
        revealed.add(i);
        app.state.letters[i] = solution[i];
      }
    }
  } catch { /* 破損データは無視 */ }
}

// ---------- 読み込み ----------
function showError(msg) {
  $('load-error').textContent = msg || '';
}

function startPuzzle(st) {
  const N = st.size;
  puzzleObj = serialize(st);
  solution = st.letters.slice();
  canCheck = hasSolution(st.black, solution);
  puzzleKey = puzzleHash(st);
  revealed.clear();
  wrong.clear();
  clearTimeout(saveTimer);
  app.state = {
    ...st,
    letters: new Array(N * N).fill(''),
  };
  app.sel = { idx: -1, dir: 'across' };
  app.flash.clear();
  app.info = computeWords(app.state.black, N);
  restoreProgress();
  prevLetters = app.state.letters.slice();

  $('loader').hidden = true;
  $('puzzle').hidden = false;
  showError('');
  $('puzzle-title').textContent = st.title || 'クロスワード';
  $('puzzle-author').textContent = st.author ? `作: ${st.author}` : '';
  document.title = `${st.title || 'クロスワード'} - 解答モード - クロスワードメーカー`;
  $('result').textContent = '';
  $('result').className = 'result';
  for (const id of ['btn-check', 'btn-reveal-all']) $(id).disabled = !canCheck;
  $('no-solution').hidden = canCheck;

  setupUi();
  app.emit({ structure: true, letters: true, selection: true, meta: true, reset: true });
  lsSet(SOLVE_LAST_KEY, JSON.stringify(puzzleObj));
}

function loadFromObject(obj) {
  const st = deserialize(obj);
  startPuzzle(st);
}

async function loadFromFile(file) {
  try {
    loadFromObject(JSON.parse(await file.text()));
    history.replaceState(null, '', location.pathname);
  } catch (err) {
    const msg = err instanceof SyntaxError ? 'JSON として読めませんでした。' : err.message;
    reportLoadError('読み込めませんでした: ' + msg);
  }
}

function reportLoadError(msg) {
  if ($('puzzle').hidden) showError(msg);
  else alert(msg);
}

// ---------- 盤面・カギ UI ----------
const rows = new Map(); // key -> { el, word, input, btn }
let signature = '';

function setupUi() {
  if (!listenersReady) {
    listenersReady = true;
    // 先に登録: 編集されたマスの「誤り」表示を消してから描画させる
    app.on((opts) => {
      if (!opts.letters) return;
      const cur = app.state.letters;
      for (let i = 0; i < cur.length; i++) {
        if (cur[i] !== prevLetters[i]) wrong.delete(i);
      }
      prevLetters = cur.slice();
    });
    initGrid(app, {
      solve: true,
      cellClass: (i) => (wrong.has(i) ? 'wrong' : '') + (revealed.has(i) ? ' revealed' : ''),
      isLocked: (i) => revealed.has(i),
    });
    app.on((opts) => {
      if (opts.structure || opts.reset) buildRows();
      if (opts.structure || opts.letters || opts.reset) updateValues();
      if (opts.structure || opts.letters || opts.selection || opts.reset) updateHighlights(!!opts.scroll);
    });
  }
}

function buildRows() {
  const { info } = app;
  const sig = puzzleKey + '|' + info.words.map((w) => `${w.key}:${w.len}:${w.num}`).join('|');
  if (sig === signature) return;
  signature = sig;
  rows.clear();
  const listDown = $('list-down');
  const listAcross = $('list-across');
  listDown.textContent = '';
  listAcross.textContent = '';
  const make = (w, host) => {
    const el = document.createElement('div');
    el.className = 'clue-row';
    el.dataset.key = w.key;

    const head = document.createElement('div');
    head.className = 'clue-head';
    const num = document.createElement('span');
    num.className = 'clue-num';
    num.textContent = w.num;
    const len = document.createElement('span');
    len.className = 'clue-len';
    len.textContent = `${w.len}文字`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mini';
    btn.textContent = '答えを見る';
    btn.title = 'この単語の答えを盤面に表示する';
    btn.disabled = !canCheck;
    btn.addEventListener('click', () => revealWord(rows.get(w.key).word));
    head.append(num, len, btn);

    const text = document.createElement('p');
    text.className = 'clue-text';
    const clue = (app.state.clues[w.key] || '').trim();
    text.textContent = clue || '（カギなし）';
    if (!clue) text.classList.add('none');

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'answer';
    input.autocomplete = 'off';
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('spellcheck', 'false');
    input.lang = 'ja';
    input.setAttribute('aria-label', `${DIR_LABEL[w.dir]}${w.num}の答え`);
    input.placeholder = BLANK_DISPLAY.repeat(w.len);
    bindComposition(input, () => {
      const cur = rows.get(w.key).word;
      const chars = parseAnswer(input.value).slice(0, cur.len);
      writeChars(cur, chars);
    });
    input.addEventListener('focus', () => selectWord(rows.get(w.key).word));
    input.addEventListener('blur', () => updateValues());

    const pick = () => app.select(rows.get(w.key).word.start, w.dir, { focusGrid: true });
    head.addEventListener('click', (e) => { if (e.target !== btn) pick(); });
    text.addEventListener('click', pick);

    el.append(head, text, input);
    host.appendChild(el);
    rows.set(w.key, { el, word: w, input, btn });
  };
  for (const w of info.down) make(w, listDown);
  for (const w of info.across) make(w, listAcross);
  if (!info.down.length) listDown.innerHTML = '<p class="empty">タテの単語はありません</p>';
  if (!info.across.length) listAcross.innerHTML = '<p class="empty">ヨコの単語はありません</p>';
}

function selectWord(word) {
  if (app.sel.idx >= 0 && app.activeWord() === word) return;
  app.select(word.start, word.dir, {});
}

/** 答え欄からの入力。答えを見たマスは変更しない */
function writeChars(word, chars) {
  const L = app.state.letters;
  chars.forEach((ch, i) => {
    const idx = word.cells[i];
    if (!revealed.has(idx)) L[idx] = ch;
  });
  app.emit({ letters: true });
}

function updateValues() {
  const L = app.state.letters;
  for (const r of rows.values()) {
    if (document.activeElement === r.input) continue;
    const pat = r.word.cells.map((i) => L[i] || '');
    r.input.value = pat.some(Boolean) ? patternText(pat) : '';
  }
}

function updateHighlights(scroll) {
  const active = app.activeWord();
  for (const [key, r] of rows) {
    r.el.classList.toggle('active', !!active && active.key === key);
    r.el.classList.toggle('done', r.word.cells.every((c) => revealed.has(c)));
  }
  if (scroll && active) {
    const r = rows.get(active.key);
    if (r) {
      const list = r.el.parentElement;
      const lr = list.getBoundingClientRect();
      const rr = r.el.getBoundingClientRect();
      if (rr.top < lr.top) list.scrollTop -= lr.top - rr.top;
      else if (rr.bottom > lr.bottom) list.scrollTop += rr.bottom - lr.bottom;
    }
  }
}

// ---------- 操作 ----------
function setResult(msg, kind = '') {
  const el = $('result');
  el.textContent = msg;
  el.className = 'result' + (kind ? ' ' + kind : '');
}

function revealCells(cells) {
  for (const i of cells) {
    if (app.state.black[i]) continue;
    app.state.letters[i] = solution[i];
    revealed.add(i);
  }
  app.emit({ letters: true, selection: true });
}

function revealWord(word) {
  if (!canCheck) return;
  revealCells(word.cells);
  setResult('');
}

function check() {
  if (!canCheck) return;
  const r = checkAnswers(app.state.black, solution, app.state.letters);
  wrong.clear();
  for (const i of r.wrong) wrong.add(i);
  app.emit({ selection: true });
  if (r.complete) {
    setResult('完成です。すべて正解しました。おめでとうございます。' + (revealed.size ? '（答えを見たマスを含みます）' : ''), 'ok');
  } else {
    let msg = `${r.total} マス中 ${r.correct} マス正解（未入力 ${r.empty}）`;
    if (r.wrong.length) msg += `。誤り ${r.wrong.length} マスを赤で示しています。`;
    setResult(msg, r.wrong.length ? 'ng' : '');
  }
}

function revealAll() {
  if (!canCheck) return;
  if (!confirm('すべての答えを盤面に表示します。よろしいですか？')) return;
  wrong.clear();
  revealCells(app.state.letters.map((_, i) => i));
  setResult('すべての答えを表示しました。');
}

function resetAll() {
  if (!confirm('入力した内容と「答えを見る」の表示をすべて消します。よろしいですか？')) return;
  app.state.letters.fill('');
  revealed.clear();
  wrong.clear();
  setResult('');
  app.emit({ letters: true, selection: true });
}

function setStatus(msg) {
  const el = $('status');
  el.textContent = msg;
  clearTimeout(setStatus.t);
  if (msg) setStatus.t = setTimeout(() => { el.textContent = ''; }, 4000);
}

async function share() {
  try {
    const url = shareUrl(await encodeShare(puzzleObj));
    if (await copyText(url)) {
      setStatus(url.length > 8000
        ? '共有リンクをコピーしました（長いリンクのため、環境によっては開けないことがあります）。'
        : '共有リンクをコピーしました。');
    } else {
      prompt('共有リンク（コピーして使ってください）', url);
    }
  } catch (err) {
    alert('共有リンクを作れませんでした: ' + err.message);
  }
}

// ---------- 起動 ----------
function bindStatic() {
  const input = $('file-input');
  const pick = () => input.click();
  $('btn-pick').addEventListener('click', pick);
  $('btn-open').addEventListener('click', pick);
  input.addEventListener('change', () => {
    const f = input.files[0];
    input.value = '';
    if (f) loadFromFile(f);
  });

  // ドラッグ＆ドロップ（ページのどこでも）
  let depth = 0;
  const ov = $('drop-overlay');
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; ov.hidden = false; e.preventDefault(); } });
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; ov.hidden = true; } });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    ov.hidden = true;
    const f = e.dataTransfer.files[0];
    if (f) loadFromFile(f);
  });

  $('btn-check').addEventListener('click', check);
  $('btn-reveal-all').addEventListener('click', revealAll);
  $('btn-reset').addEventListener('click', resetAll);
  $('btn-share').addEventListener('click', share);
  window.addEventListener('pagehide', saveProgress);
}

async function boot() {
  bindStatic();
  const code = shareFromHash(location.hash);
  if (code !== null) {
    try {
      loadFromObject(await decodeShare(code));
      return;
    } catch (err) {
      showError('共有リンクから問題を開けませんでした: ' + err.message);
      return;
    }
  }
  const params = new URLSearchParams(location.search);
  const raw = params.get('from') === 'editor' ? lsGet(HANDOFF_KEY) : null;
  const last = raw || lsGet(SOLVE_LAST_KEY);
  if (last) {
    try {
      loadFromObject(JSON.parse(last));
      if (raw) { lsRemove(HANDOFF_KEY); history.replaceState(null, '', location.pathname); }
    } catch {
      if (raw) showError('作成モードから受け取った問題を読み込めませんでした。');
    }
  }
}

boot();
