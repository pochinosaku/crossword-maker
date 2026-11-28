// エントリポイント: 状態管理・保存/読込・ツールバー
import { MIN_SIZE, MAX_SIZE } from './grid.js';
import { generateBlacks } from './generator.js';
import { Dictionary } from './dictionary.js';
import { initGrid } from './ui-grid.js';
import { initClues } from './ui-clues.js';
import { buildPrintSheet } from './print.js';
import { createApp } from './app-core.js';
import {
  STORAGE_KEY, HANDOFF_KEY, newState, isPuzzleEmpty, freshState, serialize, deserialize, encodeShare,
} from './puzzle.js';
import { copyText, shareUrl } from './util.js';
import { bindComposition } from './ime.js';

export { serialize, deserialize };

const DEFAULT_SIZE = 9;

const $ = (id) => document.getElementById(id);

// ---------- 状態 ----------
export const app = createApp({ persist: () => scheduleSave() });
app.dict = new Dictionary();

function isGridEmpty(state) {
  return !state.black.some(Boolean) && !state.letters.some(Boolean);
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

  $('btn-new').addEventListener('click', () => {
    if (!isPuzzleEmpty(app.state)
      && !confirm('現在の盤面・文字・カギをすべて削除して、新しいクロスワードを作成します。よろしいですか？')) return;
    setState(freshState(app.state));
    saveNow();
    app.setStatus('新しいクロスワードを作成しました。');
  });

  bindComposition($('title'), () => { app.state.title = $('title').value; app.emit({ meta: true, persist: true }); });
  bindComposition($('author'), () => { app.state.author = $('author').value; app.emit({ meta: true, persist: true }); });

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

  // 共有・解答モード
  $('btn-share').addEventListener('click', async () => {
    try {
      const url = shareUrl(await encodeShare(serialize(app.state)));
      const ok = await copyText(url);
      if (!ok) { prompt('共有リンク（コピーして使ってください）', url); return; }
      app.setStatus(url.length > 8000
        ? '共有リンクをコピーしました（長いリンクのため、環境によっては開けないことがあります）。'
        : '共有リンクをコピーしました。');
    } catch (err) {
      alert('共有リンクを作れませんでした: ' + err.message);
    }
  });
  $('btn-solve').addEventListener('click', async () => {
    const win = window.open('about:blank', '_blank');
    let ok = false;
    try {
      localStorage.setItem(HANDOFF_KEY, JSON.stringify(serialize(app.state)));
      ok = true;
    } catch { /* 共有リンク方式へ */ }
    let url = new URL('solve.html', location.href).href.replace(/[?#].*$/, '');
    if (ok) url += '?from=editor';
    else url = shareUrl(await encodeShare(serialize(app.state)));
    if (win) win.location.href = url; else location.href = url;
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
