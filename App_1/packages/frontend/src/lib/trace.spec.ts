import { describe, expect, it } from 'vitest';

import { MAX_BORDER_NAMES, STEP, STEPS, STEP_OF, buildTrace, delayOf, staggerDelay, traceSummary, type LandPrices } from './trace';
import { town } from '@/test/odai';
import { BREAKS, NAKANO, NAKANO_AREA, NAKANO_LAND, NAKANO_RELATIONS } from '@/test/nakano';

const loaded = { rows: NAKANO_RELATIONS, error: '' };

describe('buildTrace（春日井市 中野町、specs/008 の画面案の例）', () => {
  it('段 2: この町の価格（5〜9 件は few）と、参考の土地と建物', () => {
    const t = buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, null, loaded);
    expect(t.name).toBe('春日井市 中野町');
    expect(t.price.land.text).toBe('住宅用の土地 ㎡単価の中央値 9.0 万円（5 件・25〜75%: 5.2〜11.0 万円）');
    expect(t.price.land.few).toBe(true);
    expect(t.price.house.text).toBe('参考: 土地と建物 総額の中央値 3,100 万円（13 件・25〜75%: 2,500〜3,500 万円）');
    expect(t.price.house.few).toBe(false);
    expect(t.price.band).toBe(1); // 9.0 万円は 7.74〜11.0 万円の段
  });

  it('段 3: 接する町を 1 町ずつ（5 件未満は件数だけ）と、まとめた中央値', () => {
    const t = buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, null, loaded);
    expect(t.borders.text).toBe('境界で接する町 6 町（名古屋市北区 3・春日井市 3）');
    expect(t.borders.towns!.map((b) => b.text)).toEqual([
      '北区 三軒町 9.7 万円（5 件）',
      '味美白山町 11.5 万円（10 件）',
      '北区 楠 12.0 万円（13 件）',
      '北区 桐畑町 2 件',
      '西本町 11.0 万円（9 件）',
      '中新町 11.0 万円（5 件）',
    ]);
    expect(t.borders.towns!.find((b) => b.town.town_name === '桐畑町')!.land.median).toBeNull();
    expect(t.borders.pooled.text).toBe('接する町をまとめて 11.0 万円（44 件・25〜75%: 9.9〜13.0 万円）');
    expect(t.borders.pooled.few).toBe(false);
  });

  it('段 4〜6: 取引件数・駅・住んでいる人', () => {
    const t = buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, [{ year: 2025, nRes: 2, nAll: 3, provisional: false }], loaded);
    expect(t.trades).toMatchObject({ land: 5, house: 13, all: 24, total: 18 });
    expect(t.stations.text).toBe('取引に出てくる駅 3 つ');
    expect(t.stations.rows!.map((r) => r.text)).toEqual([
      '味美(名鉄) 20 件（83.3%）・駅まで 中央値 14.5 分',
      '味美(東海交通) 2 件（8.3%）・8.0 分',
      '味鋺 2 件（8.3%）・17.0 分',
    ]);
    expect(t.people).toMatchObject({ population: 1476, households: 654, hidden: false });
    expect(t.people.share65).toBeCloseTo(27.1, 1);
  });

  it('関係の表の読み込み中は、土地の価格とまとめた中央値だけ先に出す', () => {
    const t = buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, null);
    expect(t.price.land.text).toContain('9.0 万円');
    expect(t.borders.pooled.text).toContain('11.0 万円');
    expect(t.borders.towns).toBeNull();
    expect(t.borders.text).toBe('読み込み中');
    expect(t.price.house.text).toBe('参考: 土地と建物 読み込み中');
    const failed = buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, null, { rows: null, error: 'x' });
    expect(failed.borders.text).toBe('読み込めませんでした');
  });

  it('5 件未満の町・取引のない町は、価格を出さない', () => {
    const few = { ...NAKANO, town_code: '231030320', town_name: '桐畑町' };
    const t = buildTrace(few, NAKANO_AREA, NAKANO_LAND, null, { rows: { borders: [], stations: [], prices: [] }, error: '' });
    expect(t.price.land.text).toBe('住宅用の土地 2 件（5 件未満のため、価格は出しません）');
    expect(t.price.band).toBeNull();
    expect(t.price.house.text).toBe('参考: 土地と建物の取引はありません');
    expect(t.borders.text).toBe('境界で接する町の記録がありません');
    const none = town({ town_code: 'Z', town_name: '空町' });
    const empty: LandPrices = { byTown: new Map(), breaks: BREAKS };
    const z = buildTrace(none, [none], empty, null, { rows: { borders: [], stations: [], prices: [] }, error: '' });
    expect(z.price.land.text).toBe('住宅用の土地の取引はありません');
    expect(z.borders.pooled.text).toBe('接する町に、住宅用の土地の取引はありません');
    expect(z.stations.text).toBe('取引に出てくる駅の記録がありません');
  });

  it('接する町の名前は 8 町まで（残りは「ほか n 町」はカードで出す）。並びは接する長さの順', () => {
    const many = Array.from({ length: 10 }, (_, i) => town({ town_code: `T${i}`, city_name: '春日井市', town_name: `町${i}` }));
    const rows = many.map((t, i) => ({ adjacent_town_code: t.town_code, shared_border_m: 100 - i }));
    const t = buildTrace(NAKANO, [NAKANO, ...many], NAKANO_LAND, null, { rows: { borders: rows, stations: [], prices: [] }, error: '' });
    expect(t.borders.towns).toHaveLength(10);
    expect(t.borders.towns![0].label).toBe('町0');
    expect(MAX_BORDER_NAMES).toBe(8);
  });

  it('評価の言葉を使わない', () => {
    const t = buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, null, loaded);
    const all = traceSummary(t) + JSON.stringify(t.borders.towns!.map((b) => b.text));
    for (const w of ['割安', '割高', '安い', '高い', '安全', '危険']) expect(all).not.toContain(w);
  });
});

describe('段の時刻', () => {
  it('6 段を 0.55 秒ごと。動きを減らす設定では 0', () => {
    expect(STEPS).toBe(6);
    expect(STEP_OF).toEqual({ town: 1, price: 2, borders: 3, trades: 4, stations: 5, people: 6 });
    expect(delayOf(STEP_OF.people, true)).toBeCloseTo(5 * STEP);
    expect(delayOf(STEP_OF.people, false)).toBe(0);
  });
});

describe('traceSummary', () => {
  it('読み上げの 1 文に、件数の少なさも入れる', () => {
    const s = traceSummary(buildTrace(NAKANO, NAKANO_AREA, NAKANO_LAND, null, loaded));
    expect(s).toContain('春日井市 中野町');
    expect(s).toContain('件数が少ない（±2 割ほどぶれる）');
    expect(s).toContain('接する町をまとめて 11.0 万円');
  });
});

describe('staggerDelay（群れの入り方。等間隔にせず、全体を 0.24 秒以内に）', () => {
  it('1 個なら遅れはない', () => {
    expect(staggerDelay(0, 1)).toBe(0);
  });
  it('最初は 0、最後は 0.24 秒で、11 本でも 0.24 秒を超えない', () => {
    const d = Array.from({ length: 11 }, (_, i) => staggerDelay(i, 11));
    expect(d[0]).toBe(0);
    expect(d[10]).toBeCloseTo(0.24);
    expect(Math.max(...d)).toBeLessThanOrEqual(0.24 + 1e-9);
  });
  it('間隔は後ろほど詰まる（等間隔ではない）', () => {
    const d = Array.from({ length: 6 }, (_, i) => staggerDelay(i, 6));
    const gaps = d.slice(1).map((v, i) => v - d[i]);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeLessThan(gaps[i - 1]);
  });
});
