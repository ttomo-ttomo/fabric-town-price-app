import type {
  BasinPriceRecord,
  TownBorderRecord,
  TownPriceRecord,
  TownRecord,
  TownStationRecord,
  TownYearRecord,
} from '@rayfin-app/shared';

import { getRayfinClient } from './rayfin-client';

export const MIN_QUERY = 2;
export const MAX_CANDIDATES = 20;

const TOWN_FIELDS = [
  'id',
  'town_code',
  'city_name',
  'town_name',
  'flood_ratio',
  'depth_band',
  'exposure_class',
  'center_lat',
  'center_lon',
  'primary_station',
  'population',
  'households',
  'age65',
  'age_hidden',
  'n_res_land',
  'n_res_house',
  'n_all_tx',
] as const;

export type TownHit = Pick<TownRecord, (typeof TOWN_FIELDS)[number]>;
export type TownYearRow = Omit<TownYearRecord, 'id' | 'town_code'>;
export type TownYearOfRow = Omit<TownYearRecord, 'id'>;
export type TownPriceRow = Omit<TownPriceRecord, 'id'>;
export type BasinPriceRow = Omit<BasinPriceRecord, 'id'>;
export type TownBorderRow = Omit<TownBorderRecord, 'id' | 'town_code'>;
export type TownStationRow = Omit<TownStationRecord, 'id' | 'town_code'>;

const BORDER_FIELDS = ['adjacent_town_code', 'shared_border_m'] as const;
const STATION_FIELDS = ['station_key', 'n_tx', 'share', 'median_minutes', 'rank', 'is_primary'] as const;

const YEAR_FIELDS = ['trade_year', 'kind', 'n_res', 'n_all', 'provisional'] as const;
const TOWN_PRICE_FIELDS = [
  'town_code', 'kind', 'n_tx', 'median', 'p25', 'p75',
  'border_n_tx', 'border_n_towns', 'border_median', 'border_p25', 'border_p75',
] as const;
const BASIN_PRICE_FIELDS = ['kind', 'n_tx', 'n_towns', 'median', 'p25', 'p75'] as const;
/** 価格の種類（公開の表の kind）。 */
export const KIND_LAND = '土地';
export const KIND_HOUSE = '土地と建物';

/** 町名の一部から町を探す（最大 20 件。一覧は出さない）。 */
export async function searchTowns(text: string): Promise<TownHit[]> {
  const q = text.trim();
  if (q.length < MIN_QUERY) return [];
  const client = await getRayfinClient();
  return (await client.data.Town.select([...TOWN_FIELDS])
    .where({ town_name: { contains: q } })
    .orderBy({ town_code: 'asc' })
    .first(MAX_CANDIDATES)
    .execute()) as TownHit[];
}

/** 地図に出す町の中心点（全町。名前は点を押したときだけ見せる）。同じ駅の区域外の町も、ここから引く。 */
export async function loadMapTowns(): Promise<TownHit[]> {
  const client = await getRayfinClient();
  return (await client.data.Town.select([...TOWN_FIELDS])
    .first(5000)
    .execute()) as TownHit[];
}

/**
 * 全町の住宅用の土地の価格（specs/008。地図の点の色と、接する町の 1 町ずつの価格に使う）。
 * 土地だけにする（2 種類を全部読むと 4,500 行を超えるため）。土地と建物は、選んだ町の分だけ読む。
 */
export async function loadLandPrices(): Promise<TownPriceRow[]> {
  const client = await getRayfinClient();
  return (await client.data.TownPrice.select([...TOWN_PRICE_FIELDS])
    .where({ kind: { eq: KIND_LAND } })
    .first(5000)
    .execute()) as TownPriceRow[];
}

/** 選んだ町の価格（土地・土地と建物の 2 行まで）。 */
export async function loadTownPrice(townCode: string): Promise<TownPriceRow[]> {
  const client = await getRayfinClient();
  return (await client.data.TownPrice.select([...TOWN_PRICE_FIELDS])
    .where({ town_code: { eq: townCode } })
    .first(10)
    .execute()) as TownPriceRow[];
}

/** 流域全体の価格（種類ごとの 2 行）。 */
export async function loadBasinPrices(): Promise<BasinPriceRow[]> {
  const client = await getRayfinClient();
  return (await client.data.BasinPrice.select([...BASIN_PRICE_FIELDS]).first(10).execute()) as BasinPriceRow[];
}

/** 選んだ町と接する町の、年 × 種類の住宅用の取引（地図の件数の棒。町は 31 まで、行は 700 ほどまで）。 */
export async function loadTownYearsFor(townCodes: string[]): Promise<TownYearOfRow[]> {
  if (townCodes.length === 0) return [];
  const client = await getRayfinClient();
  return (await client.data.TownYear.select(['town_code', ...YEAR_FIELDS])
    .where({ town_code: { in: townCodes } })
    .first(2000)
    .execute()) as TownYearOfRow[];
}

/** その町の、年 × 種類の住宅用の取引（最大 22 行）。 */
export async function loadTownYears(townCode: string): Promise<TownYearRow[]> {
  const client = await getRayfinClient();
  return (await client.data.TownYear.select([...YEAR_FIELDS])
    .where({ town_code: { eq: townCode } })
    .first(100)
    .execute()) as TownYearRow[];
}

/**
 * その町の、Ontology の 2 つの関係（町 → 境界で接する町・町 → 駅）と、その町の価格。並べて読む（specs/007・008）。
 * 接する町は 1〜30、駅は 1〜7 行。川（TownRiver）は specs/008 で画面から外した。
 */
export async function loadTownRelations(townCode: string): Promise<{ borders: TownBorderRow[]; stations: TownStationRow[]; prices: TownPriceRow[] }> {
  const client = await getRayfinClient();
  const where = { town_code: { eq: townCode } };
  const [borders, stations, prices] = await Promise.all([
    client.data.TownBorder.select([...BORDER_FIELDS]).where(where).first(100).execute(),
    client.data.TownStation.select([...STATION_FIELDS]).where(where).first(20).execute(),
    loadTownPrice(townCode),
  ]);
  return { borders: borders as TownBorderRow[], stations: stations as TownStationRow[], prices };
}
