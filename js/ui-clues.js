// カギ（ヒント）・答え入力パネルと単語候補
import { wordAt, wordPattern } from './grid.js';
import { normalizeChar, BLANK_MARKS, BLANK_DISPLAY } from './kana.js';
import { Dictionary } from './dictionary.js';

const DIR_LABEL = { across: 'ヨコ', down: 'タテ' };
const CAND_LIMIT = 200;

/** 答え欄の入力文字列 → 各マスへの指定（文字 / ''=空欄 ）の配列 */
export function parseAnswer(value) {
  const out = [];
  for (const ch of String(value).normalize('NFKC')) {
    if (BLANK_MARKS.includes(ch) || ch === '?' || ch === '_' || ch === '*') { out.push(''); continue; }
    const n = normalizeChar(ch);
    if (n) out.push(n);
  }
  return out;
}

function patternText(pattern) {
  return pattern.map((c) => c || BLANK_DISPLAY).join('');
}

export function initClues(app) {
  const $ = (id) => document.getElementById(id);
  const listDown = $('list-down');
  const listAcross = $('list-across');
  let signature = '';
  const rows = new Map(); // key -> { el, word, input, area }

  // ---------- カギ一覧 ----------
  function buildRows() {
    const { info } = app;
    const sig = info.words.map((w) => `${w.key}:${w.len}:${w.num}`).join('|');
    if (sig === signature) return false;
    signature = sig;
    rows.clear();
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
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'mini';
      clear.textContent = '消す';
      clear.title = 'この単語の文字を消す';
      clear.addEventListener('click', () => {
        const cur = rows.get(w.key).word;
        app.writeWord(cur, new Array(cur.len).fill(''));
      });
      head.append(num, len, clear);

      const area = document.createElement('textarea');
      area.rows = 2;
      area.placeholder = 'カギ（ヒント）を入力';
      area.value = app.state.clues[w.key] || '';
      area.setAttribute('aria-label', `${DIR_LABEL[w.dir]}${w.num}のカギ`);
      bindComposition(area, () => {
        app.state.clues[w.key] = area.value;
        app.scheduleSave();
      });
      area.addEventListener('focus', () => selectWord(rows.get(w.key).word));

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
        app.writeWord(cur, chars);
      });
      input.addEventListener('focus', () => selectWord(rows.get(w.key).word));
      input.addEventListener('blur', () => updateValues());

      el.append(head, area, input);
      host.appendChild(el);
      rows.set(w.key, { el, word: w, input, area });
    };
    for (const w of info.down) make(w, listDown);
    for (const w of info.across) make(w, listAcross);
    if (!info.down.length) listDown.innerHTML = '<p class="empty">タテの単語はありません</p>';
    if (!info.across.length) listAcross.innerHTML = '<p class="empty">ヨコの単語はありません</p>';
    return true;
  }

  /** IME 合成中は反映せず、compositionend 後 / 合成中でない input で反映する */
  function bindComposition(el, onCommit) {
    let composing = false;
    el.addEventListener('compositionstart', () => { composing = true; });
    el.addEventListener('compositionend', () => { composing = false; onCommit(); });
    el.addEventListener('input', (e) => {
      if (composing || e.isComposing) return;
      onCommit();
    });
  }

  function selectWord(word) {
    if (app.sel.idx >= 0 && app.activeWord() === word) return;
    app.select(word.start, word.dir, {});
  }

  function updateValues() {
    const { state } = app;
    for (const [key, r] of rows) {
      // 入力中の欄は上書きしない（キャレット位置・IME を壊さないため）
      if (document.activeElement !== r.input) {
        const pat = wordPattern(state.letters, r.word);
        r.input.value = pat.some(Boolean) ? patternText(pat) : '';
      }
      if (document.activeElement !== r.area) {
        const v = state.clues[key] || '';
        if (r.area.value !== v) r.area.value = v;
      }
    }
  }

  function updateHighlights(scroll) {
    const active = app.activeWord();
    const flashed = app.flash;
    for (const [key, r] of rows) {
      r.el.classList.toggle('active', !!active && active.key === key);
      r.el.classList.toggle('conflict', flashed.size > 0 && r.word.cells.some((c) => flashed.has(c)));
    }
    if (scroll && active) {
      const r = rows.get(active.key);
      if (r) scrollIntoList(r.el);
    }
  }

  function scrollIntoList(row) {
    const list = row.parentElement;
    const lr = list.getBoundingClientRect();
    const rr = row.getBoundingClientRect();
    if (rr.top < lr.top) list.scrollTop -= lr.top - rr.top;
    else if (rr.bottom > lr.bottom) list.scrollTop += rr.bottom - lr.bottom;
  }

  // ---------- 単語候補 ----------
  const candHead = $('cand-head');
  const candCount = $('cand-count');
  const candList = $('cand-list');
  const crossCheck = $('cross-check');
  let candToken = 0;
  let candTimer = null;
  let lock = null; // 候補クリックで入れた文字（候補一覧を維持するため空欄として扱う）

  function candPattern(word) {
    const letters = app.state.letters;
    return word.cells.map((c) => {
      const ch = letters[c] || '';
      if (lock && lock.key === word.key && lock.cells.get(c) === ch && ch) return '';
      return ch;
    });
  }

  function scheduleCands() {
    if (app.tab !== 'cands') return;
    clearTimeout(candTimer);
    candTimer = setTimeout(refreshCands, 30);
  }

  async function refreshCands() {
    const token = ++candToken;
    const word = app.activeWord();
    if (!word) {
      candHead.textContent = '盤面のマスまたはカギを選ぶと候補を表示します。';
      candCount.textContent = '';
      candList.textContent = '';
      return;
    }
    if (lock && lock.key !== word.key) lock = null;
    const pattern = candPattern(word);
    candHead.innerHTML = '';
    const b = document.createElement('strong');
    b.textContent = `${DIR_LABEL[word.dir]}${word.num}`;
    const t = document.createElement('span');
    t.textContent = `（${word.len}文字）`;
    const p = document.createElement('span');
    p.className = 'pattern';
    p.textContent = patternText(pattern);
    candHead.append(b, t, p);

    let filter = null;
    if (crossCheck.checked) {
      const other = word.dir === 'across' ? 'down' : 'across';
      const crosses = word.cells.map((c, k) => {
        const w = wordAt(app.info, c, other);
        return w ? { k, w } : null;
      }).filter(Boolean);
      const datas = await Promise.all(crosses.map((x) => app.dict.load(x.w.len)));
      if (token !== candToken) return;
      const letters = app.state.letters;
      filter = (e) => {
        for (let i = 0; i < crosses.length; i++) {
          const { k, w } = crosses[i];
          const patt = w.cells.map((c) => (c === word.cells[k] ? e[0][k] : (letters[c] || '')));
          // 交差する単語の、いま入れた文字以外が全部空欄でも 1 語は必要
          if (!Dictionary.hasMatchIn(datas[i], patt)) return false;
        }
        return true;
      };
    }

    candCount.textContent = '検索中…';
    const { total, items } = await app.dict.search(pattern, { limit: CAND_LIMIT, filter });
    if (token !== candToken) return;

    const cur = word.cells.map((c) => app.state.letters[c] || '').join('');
    candCount.textContent = total === 0 ? '該当する語はありません。'
      : `${total.toLocaleString('ja-JP')} 件` + (total > items.length ? `（先頭 ${items.length} 件を表示）` : '');
    candList.textContent = '';
    const frag = document.createDocumentFragment();
    for (const [yomi, hyoki, common] of items) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cand' + (common ? ' common' : '') + (yomi === cur ? ' current' : '');
      const y = document.createElement('span');
      y.className = 'yomi';
      y.textContent = yomi;
      const h = document.createElement('span');
      h.className = 'hyoki';
      h.textContent = hyoki;
      btn.append(y, h);
      btn.addEventListener('click', () => applyCandidate(word, yomi));
      li.appendChild(btn);
      frag.appendChild(li);
    }
    candList.appendChild(frag);
  }

  function applyCandidate(word, yomi) {
    const letters = app.state.letters;
    const added = new Map();
    const chars = [...yomi];
    word.cells.forEach((c, i) => { if (!letters[c]) added.set(c, chars[i]); });
    // 以前の lock で空欄扱いだったマスも引き続き空欄扱い
    if (lock && lock.key === word.key) {
      for (const [c, ch] of lock.cells) if (letters[c] === ch) added.set(c, chars[word.cells.indexOf(c)]);
    }
    lock = { key: word.key, cells: added };
    app.writeWord(word, chars);
  }

  crossCheck.addEventListener('change', refreshCands);

  // ---------- 購読 ----------
  app.on((opts) => {
    let rebuilt = false;
    if (opts.structure || opts.reset) rebuilt = buildRows();
    if (rebuilt || opts.letters || opts.reset || opts.meta) updateValues();
    if (rebuilt || opts.selection || opts.letters || opts.structure) updateHighlights(!!opts.scroll);
    if (opts.structure || opts.letters || opts.selection || opts.tab) scheduleCands();
  });
}
