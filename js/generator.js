// 点対称の黒マス自動配置
// ルール: 黒マスは縦横に隣接しない / 四隅は白 / 白マスは連結 / 長さ1の白マス列を作らない

import { checkRules, mirrorIndex, singleRunCells } from './grid.js';

/** 乱数生成器 (mulberry32)。seed 指定で再現可能 */
export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function valid(black, N) {
  const r = checkRules(black, N);
  return r.ok && singleRunCells(black, N).length === 0;
}

/**
 * @param {number} size 盤面サイズ
 * @param {number} density 黒マス割合の目安 (0.10〜0.25)
 * @param {() => number} rng 乱数
 * @returns {boolean[]} black 配列（必ずルールを満たす。小さい盤面では黒マス 0 になることもある）
 */
export function generateBlacks(size, density = 0.16, rng = Math.random) {
  const N = size;
  const total = N * N;
  const target = Math.round(total * density);
  const half = [];
  for (let i = 0; i <= (total - 1) / 2; i++) half.push(i); // 中央(奇数)含む
  const corners = new Set([0, N - 1, N * (N - 1), N * N - 1]);
  let best = new Array(total).fill(false);
  let bestCount = 0;

  const attempts = N <= 7 ? 60 : 120;
  for (let t = 0; t < attempts; t++) {
    const black = new Array(total).fill(false);
    let count = 0;
    for (const i of shuffle(half.slice(), rng)) {
      if (count >= target) break;
      const m = mirrorIndex(N, i);
      if (corners.has(i) || corners.has(m)) continue;
      const add = i === m ? 1 : 2;
      if (count + add > target + 1) continue;
      black[i] = true; black[m] = true;
      if (valid(black, N)) count += add;
      else { black[i] = false; black[m] = false; }
    }
    if (count > bestCount) { best = black; bestCount = count; }
    if (bestCount >= target) break;
  }
  return best;
}
