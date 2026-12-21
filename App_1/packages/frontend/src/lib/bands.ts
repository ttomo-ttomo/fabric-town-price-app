import { toNum, type Num } from './format';
import type { TownYearRow } from './search';

/**
 * 町の年ごとの件数と、数の書き方。specs/008 で、浸水深区分の集計（区分・比較・住む人の按分）は画面から外した。
 */
export type YearPoint = { year: number; nRes: number; nAll: number; provisional: boolean };

/** 年ごとの件数（種類を足す）。年の順。 */
export function yearPoints(rows: TownYearRow[]): YearPoint[] {
  const by = new Map<number, YearPoint>();
  for (const r of rows) {
    const year = toNum(r.trade_year as Num);
    if (year === null) continue;
    const p = by.get(year) ?? { year, nRes: 0, nAll: 0, provisional: false };
    p.nRes += toNum(r.n_res as Num) ?? 0;
    p.nAll += toNum(r.n_all as Num) ?? 0;
    p.provisional = p.provisional || r.provisional === true || (r.provisional as unknown) === 'true';
    by.set(year, p);
  }
  return [...by.values()].sort((a, b) => a.year - b.year);
}

export function int(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : new Intl.NumberFormat('ja-JP').format(Math.round(v));
}

export const HIDDEN_AGE = '人数が少ないため、国勢調査で年齢の数字が伏せられています';
