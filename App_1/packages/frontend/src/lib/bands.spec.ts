import { describe, expect, it } from 'vitest';

import { int, yearPoints } from './bands';

describe('years', () => {
  it('adds the kinds per year and keeps the provisional mark', () => {
    const pts = yearPoints([
      { trade_year: 2026, kind: '土地', n_res: 1, n_all: 2, provisional: true },
      { trade_year: 2016, kind: '土地', n_res: 2, n_all: 3, provisional: false },
      { trade_year: 2016, kind: '土地と建物', n_res: 3, n_all: 4, provisional: false },
    ]);
    expect(pts).toEqual([
      { year: 2016, nRes: 5, nAll: 7, provisional: false },
      { year: 2026, nRes: 1, nAll: 2, provisional: true },
    ]);
  });
});

describe('int', () => {
  it('writes whole numbers with separators, and a dash for nothing', () => {
    expect(int(10873)).toBe('10,873');
    expect(int(null)).toBe('—');
  });
});
