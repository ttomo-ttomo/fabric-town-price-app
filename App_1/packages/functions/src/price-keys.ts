/**
 * 回答の価格の数字を照らし合わせる組（specs/011 data-model PriceKey）。
 * TownPrice（町の値と、境界で接する町をまとめた値）と BasinPrice（流域）から作る。中央値が空（5 件未満）の行は作らない。
 */
export const KIND_LAND = '土地';

export type TownPriceKeyRow = {
  kind: string;
  n_tx: number;
  median?: number | null;
  p25?: number | null;
  p75?: number | null;
  border_n_tx?: number | null;
  border_median?: number | null;
  border_p25?: number | null;
  border_p75?: number | null;
};
export type BasinPriceKeyRow = { kind: string; n_tx: number; median?: number | null; p25?: number | null; p75?: number | null };

/**
 * unit 円ごとに丸めた数（整数で計算する）。ちょうど半分のときは、切り捨てと切り上げの両方を返す
 * （画面のカードは 75,500 円を 7.5 万円と出し、Data Agent は 7.6 万円と書くことがある。どちらも同じ表の値）。
 */
function rounded(yen: number, unit: number): number[] {
  const y = Math.round(yen);
  const q = Math.floor(y / unit);
  const r = y - q * unit;
  if (r * 2 === unit) return [q, q + 1];
  return [r * 2 > unit ? q + 1 : q];
}

/** 値の書き方。土地（㎡単価）は 万円の小数 1 桁（.0 なら整数も）、土地と建物（総額）は 万円の整数。 */
export function valueTexts(kind: string, yen: number | null | undefined): string[] {
  if (yen === null || yen === undefined) return [];
  if (kind === KIND_LAND) {
    return rounded(yen, 1000).flatMap((tenths) => {
      const v = (tenths / 10).toFixed(1);
      return v.endsWith('.0') ? [v, v.slice(0, -2)] : [v];
    });
  }
  return rounded(yen, 10000).map((v) => `${v}`);
}

/** 中央値と件数の組（「値|件数」）。 */
export function figureKeys(kind: string, median: number | null | undefined, n: number | null | undefined): string[] {
  if (n === null || n === undefined) return [];
  return valueTexts(kind, median).map((v) => `${v}|${n}`);
}

export function priceKeys(towns: readonly TownPriceKeyRow[], basins: readonly BasinPriceKeyRow[]): Set<string> {
  const keys = new Set<string>();
  // 件数が付いた数字は「中央値|件数」で、件数が付かない数字は値だけ（中央値・25%・75%）で照らし合わせる
  const add = (kind: string, values: (number | null | undefined)[]) => values.forEach((y) => valueTexts(kind, y).forEach((v) => keys.add(v)));
  for (const r of towns) {
    for (const k of figureKeys(r.kind, r.median, r.n_tx)) keys.add(k);
    for (const k of figureKeys(r.kind, r.border_median, r.border_n_tx)) keys.add(k);
    add(r.kind, [r.median, r.p25, r.p75, r.border_median, r.border_p25, r.border_p75]);
  }
  for (const r of basins) {
    for (const k of figureKeys(r.kind, r.median, r.n_tx)) keys.add(k);
    add(r.kind, [r.median, r.p25, r.p75]);
  }
  return keys;
}

/** 関数のインスタンスの中で持つ時間（10 分）。表は公開のときにしか変わらない。 */
export const KEYS_TTL_MS = 10 * 60 * 1000;

let cache: { at: number; keys: Set<string> } | null = null;

/** 照らし合わせの組を、10 分のあいだは読み直さずに返す。読めなければ例外（呼ぶ側で、回答を出さない）。 */
export async function cachedPriceKeys(
  load: () => Promise<{ towns: TownPriceKeyRow[]; basins: BasinPriceKeyRow[] }>,
  now: number = Date.now(),
): Promise<Set<string>> {
  if (cache && now - cache.at < KEYS_TTL_MS) return cache.keys;
  const { towns, basins } = await load();
  if (towns.length === 0) throw new Error('TownPrice is empty');
  cache = { at: now, keys: priceKeys(towns, basins) };
  return cache.keys;
}

/** 試験のため: 持っている組を捨てる。 */
export function resetPriceKeys(): void {
  cache = null;
}
