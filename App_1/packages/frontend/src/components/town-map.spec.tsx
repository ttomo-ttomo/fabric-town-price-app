import { render } from '@testing-library/react';
import L from 'leaflet';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TownMap, type MapBar } from './town-map';
import { statOf } from '@/lib/price';
import { buildTrace } from '@/lib/trace';
import { NAKANO, NAKANO_AREA, NAKANO_LAND, NAKANO_RELATIONS } from '@/test/nakano';

describe('TownMap', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
  });

  it('puts the zoom buttons at the bottom right, away from the search box laid over the top left', () => {
    const { container } = render(<TownMap towns={[]} selected={null} onSelect={() => undefined} />);
    const zoom = container.querySelector('.leaflet-control-zoom');
    expect(zoom?.closest('.leaflet-bottom.leaflet-right')).not.toBeNull();
  });

  it('draws no flood-zone fill: it does not even load the depth shapes', () => {
    render(<TownMap towns={[]} selected={null} onSelect={() => undefined} />);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('is the main element: most of the screen height', () => {
    const { getByRole } = render(<TownMap towns={[]} selected={null} onSelect={() => undefined} />);
    expect(getByRole('region', { name: '地図' })).toHaveClass('h-[70vh]', 'min-h-[480px]');
  });

  it('凡例: 価格の 5 段の金額の範囲と、5 件未満の灰色、接する町、棒。浸水深・近くの町はない', () => {
    const { getByLabelText } = render(<TownMap towns={[]} selected={null} land={NAKANO_LAND} onSelect={() => undefined} />);
    const legend = getByLabelText('凡例');
    expect([...legend.querySelectorAll('[data-price-band]')].map((li) => li.textContent)).toEqual([
      '〜7.7 万円', '7.7〜11.0 万円', '11.0〜14.1 万円', '14.1〜21.0 万円', '21.0 万円〜', '住宅用の土地の取引が 5 件未満',
    ]);
    expect(legend).toHaveTextContent('境界で接する町');
    expect(legend).toHaveTextContent('住宅用の取引の件数（選んだ年）');
    expect(legend).toHaveTextContent('棒の上の数字: 土地の ㎡単価の中央値（10 年・万円）');
    expect(legend.textContent).not.toMatch(/浸水|区域外|近くの町|同じ駅|割安|割高/);
  });
});

describe('TownMap trace layer（春日井市 中野町）', () => {
  const trace = buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, null, { rows: NAKANO_RELATIONS, error: '' });
  const borders = trace.borders.towns!;
  const bars: MapBar[] = [
    { town: NAKANO, label: '中野町', count: 2, max: 12, price: statOf(NAKANO_LAND.byTown.get(NAKANO.town_code)), self: true },
    ...borders.map((b, i) => ({ town: b.town, label: b.label, count: i, max: 12, price: b.land, self: false })),
  ];

  it('段 1・2 の輪と名前、段 3 の接する町の線。近くの町・同じ駅の線はない', () => {
    const { container, rerender } = render(<TownMap towns={[]} selected={null} land={NAKANO_LAND} trace={trace} borders={null} onSelect={() => undefined} />);
    expect(container.querySelector('path.trace-pulse')).not.toBeNull();
    expect(container.querySelector('.selected-town-label')).toHaveTextContent('中野町');
    expect(container.querySelectorAll('path[data-trace="border"]')).toHaveLength(0); // 読み込み中は引かない
    rerender(<TownMap towns={[]} selected={null} land={NAKANO_LAND} trace={trace} borders={borders} onSelect={() => undefined} />);
    const lines = [...container.querySelectorAll('path.trace-line[data-trace="border"]')] as SVGElement[];
    expect(lines.map((l) => l.getAttribute('data-town'))).toEqual(['231030490', '232060350', '231031410', '231030320', '232060240', '232060300']);
    const delay = parseFloat(lines[0].style.animationDelay);
    expect(delay).toBeGreaterThan(0.9); // 段 3 =（3 − 1）× 0.55 = 1.1 秒（届くまでの時間を引く）
    expect(delay).toBeLessThanOrEqual(1.1);
    expect(container.querySelectorAll('[data-trace="nearby"], [data-trace="station"]')).toHaveLength(0);
  });

  it('段 4 の棒: 7 町に件数の棒 1 本ずつ。価格は棒の上の数字（5 件未満は「—」、5〜9 件は薄く）', () => {
    const { container } = render(<TownMap towns={[]} selected={null} land={NAKANO_LAND} trace={trace} borders={borders} bars={bars} year={2025} onSelect={() => undefined} />);
    expect(container.querySelectorAll('.map-bars')).toHaveLength(7);
    expect(container.querySelectorAll('[data-bar="count"]')).toHaveLength(7);
    expect(container.querySelectorAll('[data-bar="price"]')).toHaveLength(0);
    const price = (code: string) => container.querySelector(`.map-bars[data-town="${code}"] .map-bar-price`) as HTMLElement;
    expect(price('231030320')).toHaveTextContent('—'); // 桐畑町は 2 件
    expect(price('232060350')).toHaveTextContent('11.5万'); // 味美白山町は 10 件
    expect(price('232060350').hasAttribute('data-few')).toBe(false);
    const self = container.querySelector('.map-bars-self')!;
    expect(self.getAttribute('data-town')).toBe(NAKANO.town_code);
    expect(self.querySelector('.map-bar-price')).toHaveTextContent('9.0万');
    expect(self.querySelector('.map-bar-price')!.hasAttribute('data-few')).toBe(true); // 5 件は薄く
    expect(self.querySelector('.map-bar-num')).toHaveTextContent('2');
    // 目盛り: 件数 ÷ 10 年の最大（12）× 34px
    expect(parseFloat((self.querySelector('[data-bar="count"]') as HTMLElement).style.height)).toBeCloseTo((2 / 12) * 34, 1);
  });

  it('年を変えると件数の棒だけが変わり、目盛りと価格の数字は変わらず、伸ばし直さない', () => {
    const { container, rerender } = render(<TownMap towns={[]} selected={null} land={NAKANO_LAND} trace={trace} borders={borders} bars={bars} year={2025} onSelect={() => undefined} />);
    const prices = () => [...container.querySelectorAll('.map-bar-price')].map((b) => b.textContent);
    const before = prices();
    const changed = bars.map((b) => ({ ...b, count: b.count + 3 }));
    rerender(<TownMap towns={[]} selected={null} land={NAKANO_LAND} trace={trace} borders={borders} bars={changed} year={2019} onSelect={() => undefined} />);
    expect(prices()).toEqual(before);
    expect(container.querySelector('.map-bars-self .map-bar-num')).toHaveTextContent('5');
    expect(parseFloat((container.querySelector('.map-bars-self [data-bar="count"]') as HTMLElement).style.height)).toBeCloseTo((5 / 12) * 34, 1);
    expect(container.querySelectorAll('.trace-bar')).toHaveLength(0);
  });

  it('動きを減らす設定では、すぐ最後の状態', () => {
    const { container } = render(<TownMap towns={[]} selected={null} land={NAKANO_LAND} trace={trace} borders={borders} bars={bars} year={2025} animate={false} onSelect={() => undefined} />);
    const lines = [...container.querySelectorAll('path.trace-line')] as SVGElement[];
    expect(lines.every((l) => l.classList.contains('trace-still') && l.style.animationDelay === '0s')).toBe(true);
    expect(container.querySelectorAll('.trace-bar')).toHaveLength(0);
  });
});

describe('TownMap の寄せ方（specs/010）', () => {
  const trace = buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, null, { rows: NAKANO_RELATIONS, error: '' });
  const borders = trace.borders.towns!;

  it('関係が届く前は町に縮尺 15、届いたら選んだ町と接する町の全部に寄せる（上限 16、右のカードの余白なし）', () => {
    const setView = vi.spyOn(L.Map.prototype, 'setView');
    const fitBounds = vi.spyOn(L.Map.prototype, 'fitBounds');
    const { rerender } = render(<TownMap towns={[]} selected={null} land={NAKANO_LAND} trace={trace} borders={null} animate={false} onSelect={() => undefined} />);
    expect(setView).toHaveBeenLastCalledWith([Number(NAKANO.center_lat), Number(NAKANO.center_lon)], 15, expect.objectContaining({ animate: false }));
    expect(fitBounds).not.toHaveBeenCalled();
    rerender(<TownMap towns={[]} selected={null} land={NAKANO_LAND} trace={trace} borders={borders} animate={false} onSelect={() => undefined} />);
    expect(fitBounds).toHaveBeenCalledTimes(1);
    const [bounds, opts] = fitBounds.mock.calls[0] as [L.LatLngBounds, L.FitBoundsOptions];
    for (const b of borders) expect(bounds.contains([Number(b.town.center_lat), Number(b.town.center_lon)])).toBe(true);
    expect(opts).toMatchObject({ maxZoom: 16, paddingTopLeft: [16, 128], paddingBottomRight: [64, 16], animate: false });
    setView.mockRestore();
    fitBounds.mockRestore();
  });

  it('地図の大きさが変わったら、同じ点で寄せ直す', () => {
    let notify: () => void = () => undefined;
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: () => void) {
        notify = cb;
      }
      observe() {}
      disconnect() {}
    });
    const fitBounds = vi.spyOn(L.Map.prototype, 'fitBounds');
    const { getByRole } = render(<TownMap towns={[]} selected={null} land={NAKANO_LAND} trace={trace} borders={borders} animate={false} onSelect={() => undefined} />);
    expect(fitBounds).toHaveBeenCalledTimes(1);
    const box = getByRole('region', { name: '地図' });
    notify(); // 大きさが同じなら寄せ直さない
    expect(fitBounds).toHaveBeenCalledTimes(1);
    Object.defineProperty(box, 'clientWidth', { configurable: true, value: 640 });
    notify();
    expect(fitBounds).toHaveBeenCalledTimes(2);
    expect(fitBounds.mock.calls[1][1]).toMatchObject({ animate: false, maxZoom: 16 });
    fitBounds.mockRestore();
    vi.unstubAllGlobals();
  });
});

