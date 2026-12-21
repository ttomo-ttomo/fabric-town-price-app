import { NO_PRICE, PRICE_RAMP } from './colors';
import { toNum, type Num } from './format';

/** 中央値を出す下限（10 年の件数）。Lakehouse の price.py の MIN_TX と同じ値。research R2 */
export const MIN_TX = 5;
/** 5〜9 件は「件数が少ない」と薄く見せる。price.py の FEW_TX と同じ値 */
export const FEW_TX = 10;
export const FEW_NOTE = '件数が少ない（±2 割ほどぶれる）';

export type PriceLevel = 'none' | 'count' | 'few' | 'ok';

/** 件数で、価格の出し方を決める。0 件 → なし、1〜4 件 → 件数だけ、5〜9 件 → 薄く、10 件〜 → 普通。 */
export function priceLevel(n: number): PriceLevel {
  if (n <= 0) return 'none';
  if (n < MIN_TX) return 'count';
  return n < FEW_TX ? 'few' : 'ok';
}

export type PriceStat = { n: number; median: number | null; p25: number | null; p75: number | null; level: PriceLevel };

/** 公開の表の 1 組（件数・中央値・25%・75%）を読む。5 件未満の価格は、表に入っていても使わない。 */
export function statOf(r: { n_tx?: Num; median?: Num; p25?: Num; p75?: Num } | undefined): PriceStat {
  const n = toNum(r?.n_tx) ?? 0;
  const level = priceLevel(n);
  const priced = level === 'few' || level === 'ok';
  return {
    n,
    median: priced ? toNum(r?.median) : null,
    p25: priced ? toNum(r?.p25) : null,
    p75: priced ? toNum(r?.p75) : null,
    level,
  };
}

const nf1 = new Intl.NumberFormat('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 0 });

/** ㎡単価（円）→「9.0 万円」。 */
export function manPerM2(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : `${nf1.format(v / 10000)} 万円`;
}

/** 総額（円）→「3,100 万円」。 */
export function manTotal(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : `${nf0.format(Math.round(v / 10000))} 万円`;
}

/** 20・40・60・80% の区切り（pandas の quantile と同じ線形補間）。 */
export function quintiles(values: number[]): number[] {
  if (values.length === 0) return [];
  const s = [...values].sort((a, b) => a - b);
  return [0.2, 0.4, 0.6, 0.8].map((q) => {
    const pos = (s.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return s[lo] + (s[hi] - s[lo]) * (pos - lo);
  });
}

/** 段（0〜4）。区切りと同じ値は下の段。 */
export function priceBand(v: number, breaks: number[]): number {
  let b = 0;
  while (b < breaks.length && v > breaks[b]) b++;
  return b;
}

/** 凡例の金額の範囲（0.1 万円に丸める）。段に「安い」「高い」の名前は付けない。 */
export function breakLabels(breaks: number[]): string[] {
  if (breaks.length === 0) return [];
  const m = breaks.map((b) => nf1.format(Math.round(b / 1000) / 10));
  return [`〜${m[0]} 万円`, ...m.slice(1).map((x, i) => `${m[i]}〜${x} 万円`), `${m[m.length - 1]} 万円〜`];
}

/** 点の色（住宅用の土地の ㎡単価の中央値の 5 段。5 件未満は灰色）。地図の点・棒・カードの点で同じ色にする。 */
export function dotColor(s: Pick<PriceStat, 'median'>, breaks: number[]): string {
  return s.median === null || breaks.length === 0 ? NO_PRICE : PRICE_RAMP[priceBand(s.median, breaks)];
}
