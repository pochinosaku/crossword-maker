// 作成モード・解答モード共通のアプリ状態（選択・変更通知）
import { computeWords, wordAt, writeToWord, mirrorIndex } from './grid.js';

/** persist: 保存が必要な変更のたびに呼ばれる関数 */
export function createApp({ persist = () => {} } = {}) {
  const $ = (id) => document.getElementById(id);
  return {
    state: null,        // { size, black, letters, title, author, clues, symmetric, density }
    info: null,         // computeWords の結果
    sel: { idx: -1, dir: 'across' },
    tool: 'letter',
    flash: new Set(),   // 一時的に強調するマス（衝突など）
    conflictWords: new Set(),
    listeners: [],
    persist,

    on(fn) { this.listeners.push(fn); },

    /**
     * 変更通知。
     * opts: { structure, letters, selection, meta, persist, source, scroll, focusGrid }
     */
    emit(opts = {}) {
      if (opts.structure) this.info = computeWords(this.state.black, this.state.size);
      if (opts.structure || opts.letters) this.fixSelection();
      for (const fn of this.listeners) fn(opts);
      if (opts.structure || opts.letters || opts.meta || opts.persist) this.persist();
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

    scheduleSave() { this.persist(); },

    setStatus(msg) {
      const el = $('status');
      if (!el) return;
      el.textContent = msg;
      clearTimeout(this._statusTimer);
      if (msg) this._statusTimer = setTimeout(() => { el.textContent = ''; }, 4000);
    },
  };
}
