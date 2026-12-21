import { describe, expect, it } from 'vitest';

import { breakLabels, manPerM2, manTotal, priceBand, priceLevel, quintiles, statOf } from './price';

describe('priceLevel', () => {
  it('件数で、価格の出し方を決める（5 件未満は件数だけ、5〜9 件は薄く）', () => {
    expect(priceLevel(0)).toBe('none');
    expect(priceLevel(4)).toBe('count');
    expect(priceLevel(5)).toBe('few');
    expect(priceLevel(9)).toBe('few');
    expect(priceLevel(10)).toBe('ok');
  });
});

describe('金額の書き方', () => {
  it('㎡単価は 0.1 万円、総額は万円の整数', () => {
    expect(manPerM2(90000)).toBe('9.0 万円');
    expect(manPerM2(99250)).toBe('9.9 万円');
    expect(manPerM2(940000)).toBe('94.0 万円');
    expect(manTotal(31000000)).toBe('3,100 万円');
    expect(manTotal(1500000)).toBe('150 万円');
    expect(manPerM2(null)).toBe('—');
  });
});

describe('5 段', () => {
  it('分位は pandas と同じ線形補間', () => {
    expect(quintiles([1, 2, 3, 4, 5, 6])).toEqual([2, 3, 4, 5]);
    expect(quintiles([])).toEqual([]);
  });
  it('区切りで段を決める（区切りと同じ値は下の段）', () => {
    const b = [77400, 110000, 141000, 210000];
    expect(priceBand(50000, b)).toBe(0);
    expect(priceBand(110000, b)).toBe(1);
    expect(priceBand(110001, b)).toBe(2);
    expect(priceBand(940000, b)).toBe(4);
  });
  it('凡例の金額の範囲', () => {
    expect(breakLabels([77400, 110000, 141000, 210000])).toEqual(['〜7.7 万円', '7.7〜11.0 万円', '11.0〜14.1 万円', '14.1〜21.0 万円', '21.0 万円〜']);
  });
});

describe('statOf', () => {
  it('文字列の数も読み、5 件未満は価格を持たない', () => {
    expect(statOf({ n_tx: '5', median: '90000', p25: 52000, p75: 110000 })).toEqual({ n: 5, median: 90000, p25: 52000, p75: 110000, level: 'few' });
    expect(statOf({ n_tx: 2, median: null, p25: null, p75: null })).toEqual({ n: 2, median: null, p25: null, p75: null, level: 'count' });
    expect(statOf(undefined)).toEqual({ n: 0, median: null, p25: null, p75: null, level: 'none' });
  });
});
