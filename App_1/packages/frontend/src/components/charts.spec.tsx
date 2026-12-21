import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { YearBars } from './charts';

const point = (year: number, nRes: number) => ({ year, nRes, nAll: nRes, provisional: year === 2026 });

describe('YearBars（specs/009 research R10: 取引のない年も 0 件の行がある）', () => {
  it('すべての年が 0 件なら、棒を出さずに「住宅用の取引はありません。」', () => {
    render(<YearBars years={[2016, 2017, 2026].map((y) => point(y, 0))} />);
    expect(screen.getByText('住宅用の取引はありません。')).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('0 件の年を含んでも、1 件でもあれば棒を出し、0 件の年も読み上げに入れる', () => {
    render(<YearBars years={[point(2016, 1), point(2017, 0), point(2018, 2)]} />);
    expect(screen.getByRole('img')).toHaveAccessibleName('年ごとの住宅用の取引: 2016 年 1 件、2017 年 0 件、2018 年 2 件');
  });
});
