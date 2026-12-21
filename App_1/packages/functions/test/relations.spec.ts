import { describe, expect, it } from 'vitest';

import { buildPrompt } from '../src/agent-core';
import { MAX_SHOWN, classifyQuestion, emptyAnswer, findRelatedTowns, rankAndCap, relatedTownsText, type RelationLoader, type TownName } from '../src/relations';

const name = (code: string): TownName => ({ town_code: code, city_name: '名古屋市', town_name: `町${code}` });

describe('質問の種類の判別（research R2）', () => {
  it('「同じ駅」を含む質問は same-station', () => {
    expect(classifyQuestion('同じ駅を使う町の土地の㎡単価は？')).toBe('same-station');
  });
  it('「さらに接する」を含む質問は second-border', () => {
    expect(classifyQuestion('接する町の、さらに接する町の土地の㎡単価は？')).toBe('second-border');
    expect(classifyQuestion('接する町の接する町は？')).toBe('second-border');
  });
  it('今の 2 つの候補と自由入力は null（町の一覧なし）', () => {
    expect(classifyQuestion('接する町と比べて、土地の㎡単価はどう違う？')).toBeNull();
    expect(classifyQuestion('取引件数は、年ごとにどう変わった？')).toBeNull();
    expect(classifyQuestion('この町の人口は？')).toBeNull();
  });
});

describe('並びと上限（research R5）', () => {
  const codes = ['C', 'A', 'B', 'D'];
  const names = new Map(codes.map((c) => [c, name(c)]));
  it('土地の n_tx の降順、同数は町コードの昇順。土地の行がない町は 0 件', () => {
    const rt = rankAndCap('same-station', codes, new Map([['A', 5], ['B', 5], ['C', 9]]), (cs) => cs.map((c) => names.get(c)!));
    expect(rt.shown.map((t) => t.town_code)).toEqual(['C', 'A', 'B', 'D']);
    expect(rt.shown.map((t) => t.land_n_tx)).toEqual([9, 5, 5, 0]);
    expect(rt.rest).toBe(0);
    expect(rt.total).toBe(4);
  });
  it('同じ入力なら入力の並びによらず同じ一覧になる', () => {
    const n = new Map([['A', 1], ['B', 1], ['C', 1]]);
    const a = rankAndCap('same-station', ['C', 'B', 'A'], n, (cs) => cs.map((c) => name(c)));
    const b = rankAndCap('same-station', ['A', 'C', 'B'], n, (cs) => cs.map((c) => name(c)));
    expect(a).toEqual(b);
  });
  it('10 町までを書き、残りは数だけ', () => {
    const many = Array.from({ length: 13 }, (_, i) => `T${String(i).padStart(2, '0')}`);
    const rt = rankAndCap('second-border', many, new Map(), (cs) => cs.map((c) => name(c)));
    expect(MAX_SHOWN).toBe(10);
    expect(rt.shown).toHaveLength(10);
    expect(rt.rest).toBe(3);
    expect(rt.total).toBe(13);
  });
});

function loader(over: Partial<RelationLoader> = {}): RelationLoader {
  return {
    borders: async (codes) => codes.flatMap((c) => (graph[c] ?? []).map((a) => ({ town_code: c, adjacent_town_code: a }))),
    stations: async (code) => stationRows.filter((r) => r.town_code === code),
    stationTowns: async (key) => stationRows.filter((r) => r.station_key === key),
    landCounts: async () => new Map(),
    names: async (codes) => codes.map((c) => name(c)),
    ...over,
  };
}
const graph: Record<string, string[]> = { S: ['1', '2'], '1': ['S', '2', '3'], '2': ['S', '1', '3', '4'], '3': ['1', '2'], '4': ['2'] };
const stationRows = [
  { town_code: 'S', station_key: 'x', is_primary: true },
  { town_code: 'S', station_key: 'y', is_primary: false },
  { town_code: 'P', station_key: 'x', is_primary: true },
  { town_code: 'Q', station_key: 'x', is_primary: false },
  { town_code: 'R', station_key: 'x', is_primary: true },
  { town_code: 'N', station_key: 'z', is_primary: true },
];

describe('町を引く（research R3・R4）', () => {
  it('同じ駅: 選んだ町の主な駅を is_primary とする町だけ。選んだ町は除く', async () => {
    const rt = await findRelatedTowns('same-station', 'S', loader());
    expect(rt.shown.map((t) => t.town_code).sort()).toEqual(['P', 'R']);
    expect(rt.total).toBe(2);
  });
  it('同じ駅: 主な駅がない町は空', async () => {
    const rt = await findRelatedTowns('same-station', 'Z', loader());
    expect(rt.total).toBe(0);
  });
  it('2 段目: 選んだ町と 1 段目の町を除き、重なりは 1 つ', async () => {
    const rt = await findRelatedTowns('second-border', 'S', loader());
    expect(rt.shown.map((t) => t.town_code).sort()).toEqual(['3', '4']);
  });
  it('引くのに失敗したら例外（呼ぶ側が今の動きに戻す）', async () => {
    await expect(findRelatedTowns('same-station', 'S', loader({ stations: async () => { throw new Error('x'); } }))).rejects.toThrow();
  });
});

describe('質問に添える文（contracts）', () => {
  it('町の一覧と「ほか n 町」を添える', () => {
    const text = relatedTownsText({ kind: 'same-station', shown: [{ ...name('P'), land_n_tx: 3 }, { ...name('R'), land_n_tx: 1 }], rest: 2, total: 4 });
    expect(text).toContain('関数が決めた町');
    expect(text).toContain('名古屋市 町P（町コード P）');
    expect(text).toContain('名古屋市 町R（町コード R）');
    expect(text).toContain('ほか 2 町');
  });
  it('rest が 0 なら「ほか」を書かない', () => {
    expect(relatedTownsText({ kind: 'second-border', shown: [{ ...name('P'), land_n_tx: 3 }], rest: 0, total: 1 })).not.toContain('ほか');
  });
  it('一覧がないときの buildPrompt は今と同じ', () => {
    expect(buildPrompt('春日井市', '中野町', '232060340', '取引件数は？')).toBe('対象の町: 春日井市 中野町（町コード 232060340）。\n取引件数は？');
    expect(buildPrompt('春日井市', '中野町', '232060340', '取引件数は？', undefined)).toBe('対象の町: 春日井市 中野町（町コード 232060340）。\n取引件数は？');
  });
  it('一覧があるときは質問のあとに添える', () => {
    expect(buildPrompt('春日井市', '中野町', '232060340', '質問', '一覧')).toBe('対象の町: 春日井市 中野町（町コード 232060340）。\n質問\n一覧');
  });
  it('一覧が空のときの返事', () => {
    expect(emptyAnswer('same-station')).toContain('同じ駅を使う町はありません');
    expect(emptyAnswer('second-border')).toContain('さらに接する町はありません');
  });
});
