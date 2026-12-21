import { int, type YearPoint } from './bands';
import { percent, toNum, type Num } from './format';
import { FEW_NOTE, manPerM2, manTotal, priceBand, statOf, type PriceStat } from './price';
import { KIND_HOUSE, type TownBorderRow, type TownHit, type TownPriceRow, type TownStationRow } from './search';

/** 1 段の間隔（秒）。6 段で 約 2.8 秒。地図とカードで同じ値を使う。 */
export const STEP = 0.55;
export const STEPS = 6;

/** 段の番号（specs/008 の画面案）。地図とカードで同じ番号を使う。 */
export const STEP_OF = { town: 1, price: 2, borders: 3, trades: 4, stations: 5, people: 6 } as const;

/** 接する町の名前と価格を出す数（残りは「ほか n 町」）。地図の線と棒はすべて。 */
export const MAX_BORDER_NAMES = 8;

/**
 * 群れの i 番目（n 個中）が入るまでの遅れ（秒）。全体で total 秒以内に収め、間隔は後ろほど詰める（等間隔にしない）。
 * 棒や線が多い町でも、最後の 1 本が待たされない。
 */
export function staggerDelay(i: number, n: number, total = 0.24): number {
  if (n <= 1) return 0;
  const t = i / (n - 1);
  return total * (1 - (1 - t) * (1 - t));
}

/** 段 n（1〜6）が現れるまでの遅れ（秒）。動きを減らす設定では 0。 */
export function delayOf(step: number, animate: boolean): number {
  return animate ? (step - 1) * STEP : 0;
}

/** 町を選んでから読む表（Ontology の町 → 町・町 → 駅と、その町の価格の 2 行）。 */
export type Relations = { borders: TownBorderRow[]; stations: TownStationRow[]; prices: TownPriceRow[] };
/** 読み込みの状態。rows が null なら読み込み中（error があれば失敗）。 */
export type RelationsState = { rows: Relations | null; error: string };

/** 全町の住宅用の土地の価格（地図の点の色・接する町の価格）と、点の色の 5 段の区切り。 */
export type LandPrices = { byTown: Map<string, TownPriceRow>; breaks: number[] };

/** label: カードに出す名前。選んだ町と市区町村が違う町は、区名（名古屋市）か市名を付ける（同じ名前の町を見分けるため）。 */
export type BorderTown = { town: TownHit; m: number | null; label: string; land: PriceStat; text: string };
export type StationLine = { name: string; text: string };
/** 価格の 1 行。few のときは薄く出し、FEW_NOTE を添える。 */
export type PriceLine = { text: string; stat: PriceStat | null; few: boolean };

export type Trace = {
  town: TownHit;
  name: string;
  /** 段 2 この町の価格。band は点の色の段（5 件未満は null） */
  price: { land: PriceLine; house: PriceLine; band: number | null };
  /** 段 3 境界で接する町（町 → 町）の価格。towns は接する長さの長い順。pooled は接する町の取引を合わせたもの */
  borders: { towns: BorderTown[] | null; text: string; pooled: PriceLine };
  /** 段 4。years は読み込み中なら null */
  trades: { land: number; house: number; all: number; total: number; years: YearPoint[] | null };
  /** 段 5 駅（町 → 駅。件数の多い順） */
  stations: { rows: StationLine[] | null; text: string };
  /** 段 6 */
  people: { population: number | null; households: number | null; share65: number | null; hidden: boolean };
};

const LOADING = '読み込み中';
const LOAD_FAILED = '読み込めませんでした';
const NO_PRICE = '5 件未満のため、価格は出しません';

function pending(rel: RelationsState): string | null {
  if (rel.rows) return null;
  return rel.error ? LOAD_FAILED : LOADING;
}

/** 25〜75% の幅（「5.2〜11.0 万円」）。 */
function range(s: PriceStat, fmt: (v: number | null) => string): string {
  return `${fmt(s.p25).replace(' 万円', '')}〜${fmt(s.p75)}`;
}

function priced(s: PriceStat): boolean {
  return s.level === 'few' || s.level === 'ok';
}

/** 段 2 の土地の行。 */
export function landLine(s: PriceStat): PriceLine {
  if (priced(s)) return { text: `住宅用の土地 ㎡単価の中央値 ${manPerM2(s.median)}（${int(s.n)} 件・25〜75%: ${range(s, manPerM2)}）`, stat: s, few: s.level === 'few' };
  if (s.level === 'count') return { text: `住宅用の土地 ${int(s.n)} 件（${NO_PRICE}）`, stat: s, few: false };
  return { text: '住宅用の土地の取引はありません', stat: s, few: false };
}

/** 段 2 の土地と建物の行（参考）。 */
export function houseLine(s: PriceStat | null, wait: string | null): PriceLine {
  if (!s) return { text: `参考: 土地と建物 ${wait ?? LOADING}`, stat: null, few: false };
  if (priced(s)) return { text: `参考: 土地と建物 総額の中央値 ${manTotal(s.median)}（${int(s.n)} 件・25〜75%: ${range(s, manTotal)}）`, stat: s, few: s.level === 'few' };
  if (s.level === 'count') return { text: `参考: 土地と建物 ${int(s.n)} 件（${NO_PRICE}）`, stat: s, few: false };
  return { text: '参考: 土地と建物の取引はありません', stat: s, few: false };
}

/** 段 3 の「接する町をまとめて」の行。 */
export function pooledLine(s: PriceStat): PriceLine {
  if (priced(s)) return { text: `接する町をまとめて ${manPerM2(s.median)}（${int(s.n)} 件・25〜75%: ${range(s, manPerM2)}）`, stat: s, few: s.level === 'few' };
  if (s.level === 'count') return { text: `接する町をまとめて ${int(s.n)} 件（${NO_PRICE}）`, stat: s, few: false };
  return { text: '接する町に、住宅用の土地の取引はありません', stat: s, few: false };
}

/** 段 3 の 1 町ずつの文。5 件未満は件数だけ。 */
function borderTownText(label: string, s: PriceStat): string {
  return priced(s) ? `${label} ${manPerM2(s.median)}（${int(s.n)} 件）` : `${label} ${int(s.n)} 件`;
}

/** 段 3: 接する町（接する長さの長い順）。公開の町の表にない町は出さない。 */
function borderTowns(rows: TownBorderRow[], towns: TownHit[], self: TownHit, land: LandPrices): BorderTown[] {
  const byCode = new Map(towns.map((t) => [t.town_code, t]));
  return rows
    .map((r) => ({ town: byCode.get(r.adjacent_town_code), m: toNum(r.shared_border_m as Num) }))
    .filter((x): x is { town: TownHit; m: number | null } => x.town !== undefined)
    .map((x) => {
      const label = borderLabel(x.town, self);
      const s = statOf(land.byTown.get(x.town.town_code));
      return { ...x, label, land: s, text: borderTownText(label, s) };
    })
    .sort((a, b) => (b.m ?? 0) - (a.m ?? 0) || a.town.town_code.localeCompare(b.town.town_code));
}

/** 選んだ町と市区町村が違う町は「西区 那古野」「春日井市 西本町」のように書く（名古屋市は区名だけ）。 */
export function borderLabel(t: TownHit, self: TownHit): string {
  if (t.city_name === self.city_name) return t.town_name;
  return `${t.city_name.replace(/^名古屋市(?=.+区$)/, '')} ${t.town_name}`;
}

function borderText(list: BorderTown[]): string {
  if (list.length === 0) return '境界で接する町の記録がありません';
  const cities = new Map<string, { n: number; first: string }>();
  for (const b of list) {
    const c = cities.get(b.town.city_name);
    cities.set(b.town.city_name, { n: (c?.n ?? 0) + 1, first: c && c.first < b.town.town_code ? c.first : b.town.town_code });
  }
  const parts = [...cities.entries()].sort((a, b) => b[1].n - a[1].n || a[1].first.localeCompare(b[1].first)).map(([city, c]) => `${city} ${c.n}`);
  return `境界で接する町 ${list.length} 町（${parts.join('・')}）`;
}

/** 段 5: 取引に出てくる駅（rank の順）。1 行目だけ「駅まで 中央値」と書き、2 行目からは分だけ。 */
function stationLines(rows: TownStationRow[]): StationLine[] {
  return [...rows]
    .sort((a, b) => (toNum(a.rank as Num) ?? 99) - (toNum(b.rank as Num) ?? 99))
    .map((r, i) => {
      const min = toNum(r.median_minutes as Num);
      const minutes = i === 0 ? (min === null ? '駅まで —' : `駅まで 中央値 ${min.toFixed(1)} 分`) : min === null ? '—' : `${min.toFixed(1)} 分`;
      return { name: r.station_key, text: `${r.station_key} ${int(toNum(r.n_tx as Num))} 件（${percent(toNum(r.share as Num))}）・${minutes}` };
    });
}

/**
 * 選んだ町から、関係をたどる 6 段を作る。地図（点・線・棒）とカードは、この結果だけを読む（数字を 1 か所で決める）。
 * 価格は Lakehouse で計算した表（TownPrice）をそのまま書く（画面で中央値を計算しない）。
 */
export function buildTrace(
  town: TownHit,
  towns: TownHit[],
  land: LandPrices,
  townYears: YearPoint[] | null,
  relations: RelationsState = { rows: null, error: '' },
): Trace {
  const own = land.byTown.get(town.town_code);
  const landStat = statOf(own);
  const pooled = statOf(own ? { n_tx: own.border_n_tx, median: own.border_median, p25: own.border_p25, p75: own.border_p75 } : undefined);
  const wait = pending(relations);
  const houseRow = relations.rows?.prices.find((r) => r.kind === KIND_HOUSE);
  const house = relations.rows ? statOf(houseRow) : null;
  const borders = relations.rows ? borderTowns(relations.rows.borders, towns, town, land) : null;
  const stations = relations.rows ? stationLines(relations.rows.stations) : null;
  const landN = toNum(town.n_res_land as Num) ?? 0;
  const houseN = toNum(town.n_res_house as Num) ?? 0;
  const pop = toNum(town.population as Num);
  const a65 = toNum(town.age65 as Num);
  const hidden = town.age_hidden === true || (town.age_hidden as unknown) === 'true';
  return {
    town,
    name: `${town.city_name} ${town.town_name}`,
    price: {
      land: landLine(landStat),
      house: houseLine(house, wait),
      band: landStat.median !== null && land.breaks.length ? priceBand(landStat.median, land.breaks) : null,
    },
    borders: { towns: borders, text: wait ?? borderText(borders!), pooled: pooledLine(pooled) },
    trades: { land: landN, house: houseN, all: toNum(town.n_all_tx as Num) ?? 0, total: landN + houseN, years: townYears },
    stations: { rows: stations, text: wait ?? (stations!.length === 0 ? '取引に出てくる駅の記録がありません' : `取引に出てくる駅 ${stations!.length} つ`) },
    people: {
      population: pop,
      households: toNum(town.households as Num),
      share65: hidden || a65 === null || !pop ? null : (a65 / pop) * 100,
      hidden,
    },
  };
}

/** 最後の状態を 1 文で（読み上げ用）。 */
export function traceSummary(t: Trace): string {
  return [
    t.name,
    t.price.land.text + (t.price.land.few ? `（${FEW_NOTE}）` : ''),
    // 関係の表は、届いてから読み上げる（読み込み中の文は入れない）
    ...(t.borders.towns ? [t.borders.text] : []),
    t.borders.pooled.text,
    `住宅用の取引 ${int(t.trades.total)} 件`,
    ...(t.stations.rows ? [t.stations.text] : []),
    `人口 ${int(t.people.population)} 人`,
  ].join('。');
}
