import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TraceCard } from './trace-card';
import { buildTrace } from '@/lib/trace';
import { town } from '@/test/odai';
import { BREAKS, NAKANO, NAKANO_AREA, NAKANO_LAND, NAKANO_RELATIONS } from '@/test/nakano';

const years = [
  { year: 2024, nRes: 4, nAll: 5, provisional: false },
  { year: 2025, nRes: 2, nAll: 3, provisional: false },
  { year: 2026, nRes: 1, nAll: 1, provisional: true },
];
const loaded = { rows: NAKANO_RELATIONS, error: '' };
const step = (n: number) => document.querySelector(`[data-step="${n}"]`) as HTMLElement;

describe('TraceCard（specs/008: 価格中心の 6 段）', () => {
  it('6 段が順に並び、中野町の価格が画面案のとおり出る', () => {
    render(<TraceCard trace={buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, years, loaded)} animate={false} breaks={BREAKS} year={2025} onReplay={() => undefined} />);
    const card = screen.getByRole('region', { name: '関係をたどる' });
    const steps = [...card.querySelectorAll('[data-step]')];
    expect(steps.map((s) => s.getAttribute('data-step'))).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(steps.map((s) => s.getAttribute('aria-label'))).toEqual(['町', 'この町の価格', '接する町の価格', '取引件数', '駅', '住んでいる人']);
    expect(step(1)).toHaveTextContent('春日井市 中野町');
    expect(step(2)).toHaveTextContent('住宅用の土地 ㎡単価の中央値 9.0 万円（5 件・25〜75%: 5.2〜11.0 万円）件数が少ない（±2 割ほどぶれる）');
    expect(step(2)).toHaveTextContent('参考: 土地と建物 総額の中央値 3,100 万円（13 件・25〜75%: 2,500〜3,500 万円）');
    expect(step(3)).toHaveTextContent('境界で接する町 6 町（名古屋市北区 3・春日井市 3）');
    const list = within(step(3)).getByRole('list', { name: '接する町の価格' });
    expect([...list.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      '北区 三軒町 9.7 万円（5 件）',
      '味美白山町 11.5 万円（10 件）',
      '北区 楠 12.0 万円（13 件）',
      '北区 桐畑町 2 件',
      '西本町 11.0 万円（9 件）',
      '中新町 11.0 万円（5 件）',
    ]);
    expect([...list.querySelectorAll('li')].map((li) => li.getAttribute('data-level'))).toEqual(['few', 'ok', 'ok', 'count', 'few', 'few']);
    expect(step(3)).toHaveTextContent('接する町をまとめて 11.0 万円（44 件・25〜75%: 9.9〜13.0 万円）');
    expect(step(4)).toHaveTextContent('18 件');
    expect(step(4)).toHaveTextContent('土地 5・土地と建物 13／全取引 24 件');
    expect(step(5)).toHaveTextContent('味美(名鉄) 20 件（83.3%）・駅まで 中央値 14.5 分');
    expect(step(6)).toHaveTextContent('人口 1,476 人・654 世帯');
    expect(step(6)).toHaveTextContent('65 歳以上 27.1%');
    const text = card.textContent ?? '';
    for (const w of ['割安', '割高', '浸水深', '0.5〜3m', '近くの町', '同じ駅の区域外', '流域の']) expect(text).not.toContain(w);
  });

  it('年のスライドは 4 段目の棒の下。動かすと年を数で返す（specs/013）', () => {
    const onYearChange = vi.fn();
    render(<TraceCard trace={buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, years, loaded)} animate={false} year={2025} onYearChange={onYearChange} onReplay={() => undefined} />);
    const slider = within(step(4)).getByRole('region', { name: '年のスライド' });
    const bars = within(step(4)).getByRole('img', { name: /年ごとの住宅用の取引/ });
    expect(bars.compareDocumentPosition(slider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.change(within(slider).getByRole('slider', { name: '年' }), { target: { value: '2019' } });
    expect(onYearChange).toHaveBeenCalledWith(2019);
  });

  it('棒が出ないとき（読み込み中・エラー・全年 0 件）も、スライドは出す（specs/013）', () => {
    const card = (ys: typeof years | null, error = '') => (
      <TraceCard trace={buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, ys, loaded)} animate={false} error={error} year={2025} onYearChange={() => undefined} onReplay={() => undefined} />
    );
    const slider = () => within(step(4)).getByRole('region', { name: '年のスライド' });
    const { rerender } = render(card(null));
    expect(slider()).toBeInTheDocument();
    rerender(card(null, '読み込めませんでした。'));
    expect(slider()).toBeInTheDocument();
    rerender(card(years.map((y) => ({ ...y, nRes: 0 }))));
    expect(step(4)).toHaveTextContent('住宅用の取引はありません。');
    expect(slider()).toBeInTheDocument();
  });

  it('year か onYearChange がなければ、スライドは出さない（specs/013）', () => {
    const trace = buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, years, loaded);
    const { rerender } = render(<TraceCard trace={trace} animate={false} year={2025} onReplay={() => undefined} />);
    expect(screen.queryByRole('region', { name: '年のスライド' })).toBeNull();
    rerender(<TraceCard trace={trace} animate={false} onYearChange={() => undefined} onReplay={() => undefined} />);
    expect(screen.queryByRole('region', { name: '年のスライド' })).toBeNull();
  });

  it('スライドで選んだ年の棒を強く塗る', () => {
    render(<TraceCard trace={buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, years, loaded)} animate={false} breaks={BREAKS} year={2025} onReplay={() => undefined} />);
    const bars = [...step(4).querySelectorAll('[data-year]')];
    expect(bars.map((b) => b.getAttribute('data-selected'))).toEqual([null, 'true', null]);
  });

  it('ほか n 町と、読み込めなかったとき', () => {
    const many = Array.from({ length: 10 }, (_, i) => town({ town_code: `T${i}`, city_name: '春日井市', town_name: `町${i}` }));
    const rows = { borders: many.map((m, i) => ({ adjacent_town_code: m.town_code, shared_border_m: 100 - i })), stations: [], prices: [] };
    const { rerender } = render(<TraceCard trace={buildTrace(NAKANO, [...NAKANO_AREA, ...many], NAKANO_LAND, years, { rows, error: '' })} animate={false} onReplay={() => undefined} />);
    const items = [...within(step(3)).getByRole('list', { name: '接する町の価格' }).querySelectorAll('li')].map((li) => li.textContent);
    expect(items).toHaveLength(9);
    expect(items[0]).toBe('町0 0 件');
    expect(items[8]).toBe('ほか 2 町');
    rerender(<TraceCard trace={buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, years, { rows: null, error: 'x' })} animate={false} onReplay={() => undefined} />);
    for (const n of [3, 5]) expect(step(n)).toHaveTextContent('読み込めませんでした');
    expect(step(2)).toHaveTextContent('参考: 土地と建物 読み込めませんでした');
  });

  it('年ごとの件数の読み込み中・失敗と、年齢が伏せられた町', () => {
    const hidden = { ...NAKANO, age_hidden: true, age65: null };
    const { rerender } = render(<TraceCard trace={buildTrace(hidden, NAKANO_AREA, NAKANO_LAND, null)} animate={false} onReplay={() => undefined} />);
    expect(step(4)).toHaveTextContent('年ごとの件数を読み込んでいます');
    expect(step(6)).toHaveTextContent('人数が少ないため、国勢調査で年齢の数字が伏せられています');
    expect(step(6)).toHaveTextContent('65 歳以上 —');
    rerender(<TraceCard trace={buildTrace(hidden, NAKANO_AREA, NAKANO_LAND, null)} animate={false} error="読み込めませんでした。時間をおいて、もう一度お試しください。" onReplay={() => undefined} />);
    expect(step(4)).toHaveTextContent('読み込めませんでした');
  });

  it('最後の状態を 1 回だけ読み上げ、価格の説明があり、もう一度を押せる', () => {
    const onReplay = vi.fn();
    render(<TraceCard trace={buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, years, loaded)} animate={false} onReplay={onReplay} />);
    const live = document.querySelectorAll('[aria-live]');
    expect(live).toHaveLength(1);
    expect(live[0]).toHaveTextContent('春日井市 中野町。住宅用の土地 ㎡単価の中央値 9.0 万円');
    const note = screen.getAllByRole('note', { hidden: true })[0]; // 2 つ目は Data Agent の欄の説明
    expect(note).toHaveTextContent('10 年で 5 件未満の町は、中央値が大きくぶれるので、価格を出さずに件数だけを書いています');
    expect(note).toHaveTextContent('Ontology の関係（町 → 町、町 → 駅）');
    expect(note).toHaveTextContent('総額は、建物の広さや築年でも変わります');
    fireEvent.click(screen.getByRole('button', { name: 'もう一度' }));
    expect(onReplay).toHaveBeenCalledTimes(1);
  });

  it('6 段の下に「Data Agent に聞く →」（動きがあっても、町を選んだ時点で出す）。質問欄はカードの中にない（specs/010 R7）', () => {
    vi.useFakeTimers();
    const onAsk = vi.fn();
    try {
      render(<TraceCard trace={buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, null)} animate onReplay={() => undefined} onAsk={onAsk} />);
      fireEvent.click(screen.getByRole('button', { name: 'Data Agent に聞く →' }));
      expect(onAsk).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('region', { name: 'Data Agent に聞く' })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
