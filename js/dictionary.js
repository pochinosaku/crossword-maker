// 語彙の遅延読込とパターン検索
// データ: data/words/len-N.json = [[よみ, 表記, common(0|1)], ...]
// パターン: 文字配列。空欄は '' （または null / '?'）

const defaultLoader = async (len) => {
  const url = new URL(`../data/words/len-${len}.json`, import.meta.url);
  const res = await fetch(url);
  if (!res.ok) return [];
  return res.json();
};

export class Dictionary {
  /** @param {(len:number)=>Promise<Array>} loader */
  constructor(loader = defaultLoader) {
    this.loader = loader;
    this.cache = new Map(); // len -> Promise<{entries, chars}>
  }

  async load(len) {
    if (!this.cache.has(len)) {
      this.cache.set(len, (async () => {
        let entries = [];
        try { entries = await this.loader(len); } catch { entries = []; }
        // 線形走査を速くするため、よみを文字列のまま保持
        return entries;
      })());
    }
    return this.cache.get(len);
  }

  static isBlank(ch) { return ch === '' || ch == null || ch === '?'; }

  static matches(yomi, pattern) {
    for (let i = 0; i < pattern.length; i++) {
      const p = pattern[i];
      if (p !== '' && p != null && p !== '?' && yomi[i] !== p) return false;
    }
    return true;
  }

  /** 語彙のよみは 1 文字 = 1 UTF-16 コードユニット（BMP のカナのみ）なので添字で比較できる */
  async search(pattern, { limit = 200, filter = null } = {}) {
    const len = pattern.length;
    const entries = await this.load(len);
    const items = [];
    let total = 0;
    for (const e of entries) {
      if (!Dictionary.matches(e[0], pattern)) continue;
      if (filter && !filter(e)) continue;
      total++;
      if (items.length < limit) items.push(e);
    }
    return { total, items };
  }

  /** 1 件でも一致する語があるか */
  async hasMatch(pattern) {
    const entries = await this.load(pattern.length);
    for (const e of entries) if (Dictionary.matches(e[0], pattern)) return true;
    return false;
  }

  /** 読込済みの entries に対して同期的に判定 */
  static hasMatchIn(entries, pattern) {
    for (const e of entries) if (Dictionary.matches(e[0], pattern)) return true;
    return false;
  }
}
