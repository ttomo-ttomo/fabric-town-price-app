import { afterEach, describe, expect, it, vi } from 'vitest';

import { KEYS_TTL_MS, cachedPriceKeys, figureKeys, priceKeys, resetPriceKeys } from '../src/price-keys';

// 春日井市 中野町（specs/008・009 で確かめた値）
const NAKANO = [
  { kind: '土地', n_tx: 5, median: 90000, border_n_tx: 44, border_median: 110000 },
  { kind: '土地と建物', n_tx: 13, median: 31000000, border_n_tx: 121, border_median: 28000000 },
];
const FEW = { kind: '土地', n_tx: 2, median: null, border_n_tx: 30, border_median: 97000 };
const BASIN = [{ kind: '土地', n_tx: 10873, median: 120000 }];

describe('figureKeys（回答に出る書き方）', () => {
  it('土地は 万円の小数 1 桁。.0 なら整数の書き方も', () => {
    expect(figureKeys('土地', 90000, 5)).toEqual(['9.0|5', '9|5']);
    expect(figureKeys('土地', 97000, 30)).toEqual(['9.7|30']);
  });
  it('ちょうど半分は、切り捨てと切り上げの両方（本庄 75,500 円 → 7.5 と 7.6。2026-12-20 の実際の回答は 7.6）', () => {
    expect(figureKeys('土地', 75500, 38)).toEqual(['7.5|38', '7.6|38']);
    expect(figureKeys('土地', 75499, 38)).toEqual(['7.5|38']);
    expect(figureKeys('土地', 75501, 38)).toEqual(['7.6|38']);
    expect(figureKeys('土地と建物', 31005000, 13)).toEqual(['3100|13', '3101|13']);
  });
  it('土地と建物は 万円の整数', () => {
    expect(figureKeys('土地と建物', 31000000, 13)).toEqual(['3100|13']);
  });
  it('中央値が空（5 件未満）なら作らない', () => {
    expect(figureKeys('土地', null, 2)).toEqual([]);
  });
});

describe('priceKeys', () => {
  it('町の値・接する町をまとめた値・流域の値を集める', () => {
    const keys = priceKeys([...NAKANO, FEW], BASIN);
    for (const k of ['9.0|5', '11.0|44', '3100|13', '2800|121', '9.7|30', '12.0|10873']) expect(keys.has(k)).toBe(true);
    expect(keys.has('null|2')).toBe(false);
  });
});

describe('cachedPriceKeys（10 分持つ）', () => {
  afterEach(() => resetPriceKeys());
  it('10 分のあいだは読み直さず、過ぎたら読み直す', async () => {
    const load = vi.fn(async () => ({ towns: NAKANO, basins: BASIN }));
    await cachedPriceKeys(load, 0);
    await cachedPriceKeys(load, KEYS_TTL_MS - 1);
    expect(load).toHaveBeenCalledTimes(1);
    await cachedPriceKeys(load, KEYS_TTL_MS);
    expect(load).toHaveBeenCalledTimes(2);
  });
  it('TownPrice が空なら例外（回答を出さないため）', async () => {
    await expect(cachedPriceKeys(async () => ({ towns: [], basins: BASIN }), 0)).rejects.toThrow();
  });
});
