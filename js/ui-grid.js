// 盤面の描画・操作・IME 入力オーバーレイ
import { checkRules, wordAt, rowOf, colOf } from './grid.js';
import { normalizeToLetters } from './kana.js';

/**
 * opts.solve: 解答モード（警告なし・黒マス編集なし）
 * opts.cellClass(i): マスへ追加するクラス名
 * opts.isLocked(i): 入力できないマス（答えを見たマス）
 */
export function initGrid(app, opts = {}) {
  const solve = !!opts.solve;
  const $ = (id) => document.getElementById(id);
  const gridEl = $('grid');
  const wrap = $('grid-wrap');
  const overlay = $('overlay');
  const warnEl = $('warnings'); // 解答モードには無い
  let composing = false;
  let lastSize = 0;

  // ---------- 描画 ----------
  function render() {
    const { state, info, sel } = app;
    const N = state.size;
    gridEl.style.setProperty('--n', N);
    if (lastSize !== N) { gridEl.textContent = ''; lastSize = N; }
    const rules = solve ? { adjacent: [], corners: [], disconnected: [], singles: [] } : checkRules(state.black, N);
    const warnSet = new Set([...rules.adjacent, ...rules.corners]);
    const discSet = new Set(rules.disconnected);
    const singleSet = new Set(rules.singles);
    const active = app.tool === 'letter' ? app.activeWord() : null;
    const hl = new Set(active ? active.cells : []);

    // 既存の DOM を再利用して差分更新
    if (gridEl.children.length !== N * N) {
      gridEl.textContent = '';
      const frag = document.createDocumentFragment();
      for (let i = 0; i < N * N; i++) {
        const d = document.createElement('div');
        d.className = 'cell';
        d.dataset.idx = i;
        d.setAttribute('role', 'gridcell');
        const num = document.createElement('span'); num.className = 'num';
        const ch = document.createElement('span'); ch.className = 'ch';
        d.append(num, ch);
        frag.appendChild(d);
      }
      gridEl.appendChild(frag);
    }
    for (let i = 0; i < N * N; i++) {
      const d = gridEl.children[i];
      const black = state.black[i];
      let cls = 'cell';
      if (black) cls += ' black';
      if (warnSet.has(i)) cls += ' warn';
      if (discSet.has(i)) cls += ' warn-white';
      if (!black && singleSet.has(i)) cls += ' single';
      if (hl.has(i)) cls += ' hl';
      if (i === sel.idx && app.tool === 'letter') cls += ' sel';
      if (app.flash.has(i)) cls += ' conflict';
      if (opts.cellClass && !black) { const x = opts.cellClass(i); if (x) cls += ' ' + x; }
      if (d.className !== cls) d.className = cls;
      const num = info.numbers.get(i);
      const numEl = d.children[0], chEl = d.children[1];
      const nt = num ? String(num) : '';
      if (numEl.textContent !== nt) numEl.textContent = nt;
      const ct = black ? '' : state.letters[i];
      if (chEl.textContent !== ct) chEl.textContent = ct;
    }

    // 警告
    const msgs = [];
    if (rules.adjacent.length) msgs.push('黒マスが縦または横に連続しています。');
    if (rules.corners.length) msgs.push('四隅に黒マスがあります。');
    if (rules.disconnected.length) msgs.push('白マスが分断されています。');
    if (rules.singles.length) msgs.push('ヨコまたはタテが 1 マスだけの白マスがあります。');
    if (warnEl) {
      warnEl.textContent = '';
      for (const m of msgs) {
        const li = document.createElement('li');
        li.textContent = m;
        warnEl.appendChild(li);
      }
    }
    positionOverlay();
  }

  function positionOverlay() {
    const { sel, state } = app;
    if (sel.idx < 0 || app.tool !== 'letter') { overlay.style.display = 'none'; return; }
    const N = state.size;
    overlay.style.display = '';
    overlay.style.left = (colOf(N, sel.idx) * 100 / N) + '%';
    overlay.style.top = (rowOf(N, sel.idx) * 100 / N) + '%';
    overlay.style.height = (100 / N) + '%';
    if (!composing) overlay.style.width = (100 / N) + '%';
  }

  // ---------- クリック操作 ----------
  gridEl.addEventListener('mousedown', (e) => {
    // 入力フォーカスを奪わない（IME 変換中のちらつき防止）
    if (e.target.closest('.cell')) e.preventDefault();
  });
  gridEl.addEventListener('click', (e) => {
    const cell = e.target.closest('.cell');
    if (!cell) return;
    const idx = Number(cell.dataset.idx);
    if (!solve && app.tool === 'black') {
      app.toggleBlack(idx);
      return;
    }
    if (app.state.black[idx]) return;
    const { sel } = app;
    if (sel.idx === idx) {
      const other = sel.dir === 'across' ? 'down' : 'across';
      if (wordAt(app.info, idx, other)) sel.dir = other;
    } else if (!wordAt(app.info, idx, sel.dir)) {
      const other = sel.dir === 'across' ? 'down' : 'across';
      if (wordAt(app.info, idx, other)) sel.dir = other;
    }
    sel.idx = idx;
    app.select(idx, sel.dir, { scroll: true, focusGrid: true });
  });

  const locked = (i) => !!(opts.isLocked && opts.isLocked(i));

  function focusOverlay() {
    if (overlay.style.display === 'none') return;
    if (document.activeElement !== overlay) overlay.focus({ preventScroll: true });
  }

  // ---------- IME オーバーレイ ----------
  function step(idx, dir, delta) {
    const N = app.state.size;
    const r = rowOf(N, idx), c = colOf(N, idx);
    const nr = r + (dir === 'down' ? delta : 0);
    const nc = c + (dir === 'across' ? delta : 0);
    if (nr < 0 || nr >= N || nc < 0 || nc >= N) return -1;
    return nr * N + nc;
  }

  function commit(value) {
    const letters = normalizeToLetters(value);
    overlay.value = '';
    composing = false;
    overlay.classList.remove('composing');
    positionOverlay();
    if (!letters.length) return;
    const { state, sel } = app;
    let idx = sel.idx;
    if (idx < 0) return;
    let last = idx;
    for (const ch of letters) {
      if (idx < 0 || state.black[idx]) break;
      if (!(opts.isLocked && opts.isLocked(idx))) state.letters[idx] = ch;
      last = idx;
      idx = step(idx, sel.dir, 1);
    }
    const next = (idx >= 0 && !state.black[idx]) ? idx : last;
    sel.idx = next;
    app.emit({ letters: true, selection: true, focusGrid: true });
  }

  overlay.addEventListener('compositionstart', () => {
    composing = true;
    overlay.classList.add('composing');
  });
  overlay.addEventListener('compositionupdate', fitWidth);
  overlay.addEventListener('compositionend', () => {
    composing = false;
    commit(overlay.value);
  });
  overlay.addEventListener('input', (e) => {
    if (composing || e.isComposing) { fitWidth(); return; }
    commit(overlay.value);
  });
  overlay.addEventListener('blur', () => {
    if (!composing && overlay.value) commit(overlay.value);
  });

  function fitWidth() {
    const N = app.state.size;
    const c = colOf(N, app.sel.idx);
    const n = Math.max(1, Math.min([...overlay.value].length + 1, N - c));
    overlay.style.width = (n * 100 / N) + '%';
  }

  function moveSel(dir, delta) {
    const { state, sel } = app;
    let idx = sel.idx;
    while (true) {
      idx = step(idx, dir, delta);
      if (idx < 0) return false;
      if (!state.black[idx]) break;
    }
    const newDir = wordAt(app.info, idx, dir) ? dir : sel.dir;
    app.select(idx, newDir, { scroll: true, focusGrid: true });
    return true;
  }

  function cycleWord(delta) {
    const words = app.info.words;
    if (!words.length) return;
    const cur = app.activeWord();
    let i = cur ? words.indexOf(cur) : -1;
    i = (i + delta + words.length) % words.length;
    const w = words[i];
    app.select(w.start, w.dir, { scroll: true, focusGrid: true });
  }

  overlay.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return; // 変換中のキーは IME に任せる
    const { sel, state } = app;
    switch (e.key) {
      case 'ArrowLeft': e.preventDefault(); moveSel('across', -1); break;
      case 'ArrowRight': e.preventDefault(); moveSel('across', 1); break;
      case 'ArrowUp': e.preventDefault(); moveSel('down', -1); break;
      case 'ArrowDown': e.preventDefault(); moveSel('down', 1); break;
      case 'Tab':
        e.preventDefault();
        cycleWord(e.shiftKey ? -1 : 1);
        break;
      case 'Enter':
        e.preventDefault();
        cycleWord(e.shiftKey ? -1 : 1);
        break;
      case ' ':
        if (!overlay.value) {
          e.preventDefault();
          const other = sel.dir === 'across' ? 'down' : 'across';
          if (wordAt(app.info, sel.idx, other)) app.select(sel.idx, other, { focusGrid: true });
        }
        break;
      case 'Backspace':
        if (overlay.value) break;
        e.preventDefault();
        if (state.letters[sel.idx] && !locked(sel.idx)) {
          app.setCell(sel.idx, '', { selection: true, focusGrid: true });
        } else {
          const p = step(sel.idx, sel.dir, -1);
          if (p >= 0 && !state.black[p]) {
            if (!locked(p)) state.letters[p] = '';
            sel.idx = p;
            app.emit({ letters: true, selection: true, focusGrid: true });
          }
        }
        break;
      case 'Delete':
        if (overlay.value) break;
        e.preventDefault();
        if (!locked(sel.idx)) app.setCell(sel.idx, '', { focusGrid: true });
        break;
      case 'Escape':
        overlay.blur();
        break;
      default:
    }
  });

  // ---------- 購読 ----------
  app.on((opts) => {
    render();
    if (opts.focusGrid) focusOverlay();
    if (opts.tool && app.tool !== 'letter') overlay.blur();
  });
}
