/**
 * 2 段の関係の質問（「同じ駅を使う町」「接する町の、さらに接する町」）で、関数が先に町を引く（specs/012）。
 * 純粋な処理と、読み込みを差し込める `findRelatedTowns` だけを置く（読み込みは function_app.ts）。町名・質問はログに残さない。
 */
export type RelationKind = 'same-station' | 'second-border';

/** 添える町の上限（specs/011 の指示文と同じ 10 町）。 */
export const MAX_SHOWN = 10;

export type TownName = { town_code: string; city_name: string; town_name: string };
export type ShownTown = TownName & { land_n_tx: number };
/** data-model.md の RelatedTowns。shown は land_n_tx の降順・同数は town_code の昇順で最大 MAX_SHOWN。total = shown + rest。 */
export type RelatedTowns = { kind: RelationKind; shown: ShownTown[]; rest: number; total: number };

export type BorderRow = { town_code: string; adjacent_town_code: string };
export type StationRow = { town_code: string; station_key: string; is_primary: boolean };

/** 町の引き方。function_app.ts が、呼んだ人の権限のデータクライアントで作る。 */
export interface RelationLoader {
  borders(townCodes: string[]): Promise<BorderRow[]>;
  stations(townCode: string): Promise<StationRow[]>;
  stationTowns(stationKey: string): Promise<StationRow[]>;
  landCounts(townCodes: string[]): Promise<Map<string, number>>;
  names(townCodes: string[]): Promise<TownName[]>;
}

/** research R2: 質問の語で種類を判別する。どちらでもなければ null（今のまま、町の一覧なし）。 */
export function classifyQuestion(question: string): RelationKind | null {
  if (question.includes('同じ駅')) return 'same-station';
  if (question.includes('さらに接する') || question.includes('接する町の接する町') || question.includes('接する町の、接する町')) return 'second-border';
  return null;
}

/** research R5: 土地の n_tx の降順（土地の行がない町は 0）・同数は町コードの昇順。重ならない町コードを返す。 */
export function rankCodes(codes: readonly string[], landN: ReadonlyMap<string, number>): string[] {
  return [...new Set(codes)]
    .map((c) => ({ c, n: landN.get(c) ?? 0 }))
    .sort((a, b) => b.n - a.n || (a.c < b.c ? -1 : a.c > b.c ? 1 : 0))
    .map((t) => t.c);
}

/** 並べた町の先頭 MAX_SHOWN 町を書き、残りは数だけにする。 */
export function rankAndCap(kind: RelationKind, codes: readonly string[], landN: ReadonlyMap<string, number>, namesOf: (codes: string[]) => TownName[]): RelatedTowns {
  const ranked = rankCodes(codes, landN);
  const top = ranked.slice(0, MAX_SHOWN);
  const byCode = new Map(namesOf(top).map((t) => [t.town_code, t]));
  const shown = top.flatMap((c) => {
    const n = byCode.get(c);
    return n ? [{ ...n, land_n_tx: landN.get(c) ?? 0 }] : [];
  });
  return { kind, shown, rest: ranked.length - shown.length, total: ranked.length };
}

/** 引けた町の集まり（選んだ町は除く）。読み込みの失敗は例外のまま返す（research R6）。 */
export async function findRelatedTowns(kind: RelationKind, townCode: string, loader: RelationLoader): Promise<RelatedTowns> {
  let codes: string[];
  if (kind === 'same-station') {
    const own = (await loader.stations(townCode)).find((r) => r.is_primary);
    codes = own ? (await loader.stationTowns(own.station_key)).filter((r) => r.is_primary).map((r) => r.town_code) : [];
  } else {
    const first = [...new Set((await loader.borders([townCode])).map((r) => r.adjacent_town_code))];
    const second = first.length > 0 ? (await loader.borders(first)).map((r) => r.adjacent_town_code) : [];
    const exclude = new Set([townCode, ...first]);
    codes = second.filter((c) => !exclude.has(c));
  }
  codes = [...new Set(codes)].filter((c) => c !== townCode);
  if (codes.length === 0) return { kind, shown: [], rest: 0, total: 0 };
  const landN = await loader.landCounts(codes);
  // 名前は、書く町の分だけ読む
  const names = await loader.names(rankCodes(codes, landN).slice(0, MAX_SHOWN));
  return rankAndCap(kind, codes, landN, () => names);
}

/** contracts の質問の形（町の一覧の部分）。 */
export function relatedTownsText(rt: RelatedTowns): string {
  const list = rt.shown.map((t) => `${t.city_name} ${t.town_name}（町コード ${t.town_code}）`).join('、');
  const rest = rt.rest > 0 ? `\nほか ${rt.rest} 町（町ごとの価格は書かない）。` : '';
  return `関数が決めた町（この町だけについて、価格と件数を集計表から読んで答える。関係はたどらない）:\n${list}${rest}`;
}

/** 一覧が空のときの返事（Data Agent を呼ばない。FR-006）。 */
export function emptyAnswer(kind: RelationKind): string {
  return kind === 'same-station' ? '同じ駅を使う町はありません。' : '接する町の、さらに接する町はありません。';
}
