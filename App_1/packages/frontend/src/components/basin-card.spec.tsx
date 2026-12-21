import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { BasinCard } from './basin-card';
import { BASIN_PRICES } from '@/test/nakano';

describe('BasinCard（町を選ぶ前、specs/008）', () => {
  it('流域全体の土地の ㎡単価の中央値と、参考の土地と建物の総額、案内', () => {
    render(<BasinCard rows={BASIN_PRICES} />);
    const card = screen.getByRole('region', { name: '流域全体' });
    expect(card).toHaveTextContent('住宅用の土地 ㎡単価の中央値 12.0 万円（10,873 件・25〜75%: 7.5〜18.0 万円）');
    expect(card).toHaveTextContent('参考: 住宅用の土地と建物 総額の中央値 3,200 万円（19,766 件・25〜75%: 2,400〜3,900 万円）');
    expect(card).toHaveTextContent('地図で町を押すと、その町と接する町の価格が出ます');
    expect(screen.getByRole('note', { hidden: true })).toHaveTextContent('土地の取引がある町は 1,605 町です');
    expect(card.textContent).not.toMatch(/浸水|区域外|0\.5〜3m|割安|割高/);
  });
});
