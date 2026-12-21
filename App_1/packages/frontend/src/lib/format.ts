/** 表示用の書式。数値は API から文字列で返ることがあるので、まず数にする。 */

export type Num = number | string | null | undefined;

export function toNum(v: Num): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

const nf1 = new Intl.NumberFormat('ja-JP', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function percent(v: Num): string {
  const n = toNum(v);
  return n === null ? '—' : `${nf1.format(n)}%`;
}
