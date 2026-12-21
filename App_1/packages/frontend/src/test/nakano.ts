import type { LandPrices, Relations } from '@/lib/trace';
import type { BasinPriceRow, TownHit, TownPriceRow } from '@/lib/search';

import { town } from './odai';

/**
 * 春日井市 中野町と、境界で接する 6 町（公開の Town 表と、Lakehouse の rel_town_adjacent・rel_town_station と、
 * fact_tx から price.py で計算した価格。2026-12-20 に読んだ値。割合は %）。試験用。
 */
const ROWS: [string, string, string, number, number, number, string, number][] = [
  ['232060340', '春日井市', '中野町', 35.231347, 136.928471, 2, '味美(名鉄)', 99.97],
  ['231030490', '名古屋市北区', '三軒町', 35.231793, 136.924446, 2, '味美(名鉄)', 100],
  ['232060350', '春日井市', '味美白山町', 35.231299, 136.934132, 2, '味美(名鉄)', 100],
  ['231031410', '名古屋市北区', '楠', 35.226616, 136.921754, 3, '味鋺', 97.74],
  ['231030320', '名古屋市北区', '桐畑町', 35.234845, 136.92789, 2, '味美(名鉄)', 100],
  ['232060240', '春日井市', '西本町', 35.235895, 136.932757, 2, '味美(名鉄)', 98.79],
  ['232060300', '春日井市', '中新町', 35.226671, 136.930779, 3, '味鋺', 99.64],
];

export const NAKANO_AREA: TownHit[] = ROWS.map(([code, city, name, lat, lon, band, station, ratio]) =>
  town({ id: code, town_code: code, city_name: city, town_name: name, center_lat: lat, center_lon: lon, exposure_class: '区域にかかる', depth_band: band, flood_ratio: ratio, primary_station: station }),
);
export const NAKANO = { ...NAKANO_AREA[0], population: 1476, households: 654, age65: 400, n_res_land: 5, n_res_house: 13, n_all_tx: 24 } as TownHit;
NAKANO_AREA[0] = NAKANO;

const C = '232060340';
export const NAKANO_RELATIONS: Relations = {
  borders: [
    ['231030320', 311.1],
    ['231030490', 652.9],
    ['231031410', 412.4],
    ['232060240', 214.6],
    ['232060300', 152.7],
    ['232060350', 432.4],
  ].map(([code, m]) => ({ adjacent_town_code: code as string, shared_border_m: m as number })),
  stations: [
    { station_key: '味鋺', n_tx: 2, share: 8.33, median_minutes: 17, rank: 3, is_primary: false },
    { station_key: '味美(名鉄)', n_tx: 20, share: 83.33, median_minutes: 14.5, rank: 1, is_primary: true },
    { station_key: '味美(東海交通)', n_tx: 2, share: 8.33, median_minutes: 8, rank: 2, is_primary: false },
  ],
  prices: [] as TownPriceRow[],
};
export const NAKANO_CODE = C;

type P = [string, number, number | null, number | null, number | null, number, number, number | null, number | null, number | null];
const price = (kind: string, [code, n, median, p25, p75, bn, bt, bm, b25, b75]: P): TownPriceRow => ({
  town_code: code, kind, n_tx: n, median, p25, p75, border_n_tx: bn, border_n_towns: bt, border_median: bm, border_p25: b25, border_p75: b75,
});
/** 住宅用の土地（price.py の結果）。桐畑町は 2 件で価格なし */
export const NAKANO_LAND_ROWS: TownPriceRow[] = ([
  ['232060340', 5, 90000, 52000, 110000, 44, 6, 110000, 99250, 130000],
  ['231030490', 5, 97000, 97000, 100000, 27, 5, 120000, 98500, 130000],
  ['232060350', 10, 115000, 102500, 127500, 36, 5, 110000, 95250, 130000],
  ['231031410', 13, 120000, 100000, 130000, 51, 8, 100000, 85000, 130000],
  ['231030320', 2, null, null, null, 31, 5, 110000, 98500, 120000],
  ['232060240', 9, 110000, 110000, 120000, 40, 7, 110000, 97000, 130000],
  ['232060300', 5, 110000, 82000, 120000, 55, 5, 110000, 97000, 130000],
] as P[]).map((r) => price('土地', r));
export const NAKANO_HOUSE_ROW: TownPriceRow = price('土地と建物', ['232060340', 13, 31000000, 25000000, 35000000, 121, 6, 28000000, 21000000, 35000000]);
NAKANO_RELATIONS.prices.push(NAKANO_LAND_ROWS[0], NAKANO_HOUSE_ROW);
/** 5 件以上の 773 町の分位（2026-12-20）。 */
export const BREAKS = [77400, 110000, 141000, 210000];
export const NAKANO_LAND: LandPrices = { byTown: new Map(NAKANO_LAND_ROWS.map((r) => [r.town_code, r])), breaks: BREAKS };
export const BASIN_PRICES: BasinPriceRow[] = [
  { kind: '土地', n_tx: 10873, n_towns: 1605, median: 120000, p25: 75000, p75: 180000 },
  { kind: '土地と建物', n_tx: 19766, n_towns: 1750, median: 32000000, p25: 24000000, p75: 39000000 },
];
