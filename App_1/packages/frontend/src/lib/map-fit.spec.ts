import { describe, expect, it } from 'vitest';

import { BAR_RIGHT_PX, BAR_UP_PX, EDGE_PX, MAX_ZOOM, SEARCH_PX, TOWN_ZOOM, fitPlan } from './map-fit';

describe('fitPlan（specs/010 research R2）', () => {
  it('接する町がまだないときは、選んだ町に縮尺 15 で寄せる', () => {
    expect(fitPlan([35.2, 136.9], [])).toEqual({ kind: 'view', center: [35.2, 136.9], zoom: TOWN_ZOOM });
  });

  it('接する町があれば、選んだ町と接する町の全部が入るように寄せる（上限は縮尺 16）', () => {
    const p = fitPlan([35.2, 136.9], [[35.21, 136.91], [35.19, 136.88]]);
    expect(p.kind).toBe('bounds');
    if (p.kind !== 'bounds') return;
    expect(p.points).toEqual([[35.2, 136.9], [35.21, 136.91], [35.19, 136.88]]);
    expect(p.maxZoom).toBe(MAX_ZOOM);
  });

  it('余白: 上は検索欄と棒の高さ、右は棒の幅。右のカードの分はとらない', () => {
    const p = fitPlan([35.2, 136.9], [[35.21, 136.91]]);
    if (p.kind !== 'bounds') throw new Error('bounds');
    expect(p.paddingTopLeft).toEqual([EDGE_PX, SEARCH_PX + EDGE_PX + BAR_UP_PX]);
    expect(p.paddingBottomRight).toEqual([EDGE_PX + BAR_RIGHT_PX, EDGE_PX]);
    expect(p.paddingBottomRight[0]).toBeLessThan(100);
  });
});
