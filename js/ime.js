// IME 合成中は反映せず、compositionend 後 / 合成中でない input で反映する
export function bindComposition(el, onCommit) {
  let composing = false;
  el.addEventListener('compositionstart', () => { composing = true; });
  el.addEventListener('compositionend', () => { composing = false; onCommit(); });
  el.addEventListener('input', (e) => {
    if (composing || e.isComposing) return;
    onCommit();
  });
}
