// 印刷用シートの生成（問題用 / 解答用）

export function buildPrintSheet(app, mode) {
  const { state, info } = app;
  const N = state.size;
  const sheet = document.getElementById('print-sheet');
  sheet.textContent = '';

  const h = document.createElement('h1');
  h.className = 'ps-title';
  h.textContent = (state.title || 'クロスワード') + (mode === 'answer' ? '（解答）' : '');
  sheet.appendChild(h);
  if (state.author) {
    const a = document.createElement('p');
    a.className = 'ps-author';
    a.textContent = `作: ${state.author}`;
    sheet.appendChild(a);
  }

  const grid = document.createElement('div');
  grid.className = 'ps-grid';
  grid.style.setProperty('--n', N);
  for (let i = 0; i < N * N; i++) {
    const d = document.createElement('div');
    d.className = 'ps-cell' + (state.black[i] ? ' black' : '');
    if (!state.black[i]) {
      const num = info.numbers.get(i);
      if (num) {
        const s = document.createElement('span');
        s.className = 'ps-num';
        s.textContent = num;
        d.appendChild(s);
      }
      if (mode === 'answer' && state.letters[i]) {
        const c = document.createElement('span');
        c.className = 'ps-ch';
        c.textContent = state.letters[i];
        d.appendChild(c);
      }
    }
    grid.appendChild(d);
  }
  sheet.appendChild(grid);

  const cols = document.createElement('div');
  cols.className = 'ps-clues';
  const mk = (title, words) => {
    const box = document.createElement('div');
    const t = document.createElement('h2');
    t.textContent = title;
    box.appendChild(t);
    const ol = document.createElement('ol');
    for (const w of words) {
      const li = document.createElement('li');
      const n = document.createElement('b');
      n.textContent = `${w.num}`;
      li.append(n, ' ', state.clues[w.key] || '', ` （${w.len}）`);
      if (mode === 'answer') {
        const ans = document.createElement('span');
        ans.className = 'ps-ans';
        ans.textContent = ' → ' + w.cells.map((c) => state.letters[c] || '□').join('');
        li.appendChild(ans);
      }
      ol.appendChild(li);
    }
    box.appendChild(ol);
    return box;
  };
  cols.append(mk('タテのカギ', info.down), mk('ヨコのカギ', info.across));
  sheet.appendChild(cols);

  const credit = document.createElement('p');
  credit.className = 'ps-credit';
  credit.textContent = 'クロスワードメーカーで作成';
  sheet.appendChild(credit);
}
