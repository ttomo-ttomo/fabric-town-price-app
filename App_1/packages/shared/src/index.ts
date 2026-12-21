/**
 * Browser-safe contracts shared by the data registration package and frontend.
 *
 * Keep each record shape aligned with its decorated runtime entity in
 * `@rayfin-app/data`. This package must stay isomorphic, so do not import the
 * decorated classes here.
 */
export interface TownRecord {
  id: string;
  town_code: string;
  city_code: string;
  city_name: string;
  town_name: string;
  flood_ratio?: number;
  depth_band?: number;
  ratio_band1?: number;
  ratio_band2?: number;
  ratio_band3?: number;
  center_lat?: number;
  center_lon?: number;
  exposure_class: string;
  primary_station?: string | null;
  population: number;
  households: number;
  age65?: number | null;
  age_hidden: boolean;
  n_res_land: number;
  n_res_house: number;
  n_all_tx: number;
}

export interface TownYearRecord {
  id: string;
  town_code: string;
  trade_year: number;
  kind: string;
  n_res: number;
  n_all: number;
  provisional: boolean;
}

export interface ResBandRecord {
  id: string;
  band: number;
  comparison: string;
  n_res_land: number;
  n_res_house: number;
  n_all: number;
  share?: number | null;
  ref_share?: number | null;
  diff?: number | null;
  diff_low?: number | null;
  diff_high?: number | null;
  n_towns?: number | null;
  n_ref_towns?: number | null;
}

export interface ResYearRecord {
  id: string;
  band: number;
  trade_year: number;
  kind: string;
  n_res: number;
  n_all: number;
  provisional: boolean;
}

export interface PeopleBandRecord {
  id: string;
  band: number;
  method: string;
  population: number;
  households: number;
  age65: number;
  share65?: number | null;
  n_towns: number;
  n_age_hidden_towns: number;
}

/** 町 → 川（specs/007）。割合は %。 */
export interface TownRiverRecord {
  id: string;
  town_code: string;
  river_code: string;
  river_name: string;
  flood_ratio: number;
  depth_band: number;
  ratio_band1: number;
  ratio_band2: number;
  ratio_band3: number;
}

/** 町 → 境界で接する町（specs/007）。 */
export interface TownBorderRecord {
  id: string;
  town_code: string;
  adjacent_town_code: string;
  shared_border_m: number;
}

/** 町 × 種類の住宅用の取引価格（specs/008）。円。中央値などは 5 件以上のときだけ。border_* は接する町を合わせたもの。 */
export interface TownPriceRecord {
  id: string;
  town_code: string;
  kind: string;
  n_tx: number;
  median?: number | null;
  p25?: number | null;
  p75?: number | null;
  border_n_tx: number;
  border_n_towns: number;
  border_median?: number | null;
  border_p25?: number | null;
  border_p75?: number | null;
}

/** 種類ごとの流域全体の住宅用の取引価格（specs/008）。 */
export interface BasinPriceRecord {
  id: string;
  kind: string;
  n_tx: number;
  n_towns: number;
  median?: number | null;
  p25?: number | null;
  p75?: number | null;
}

/** 町 → 取引に出てくる駅（specs/007）。share は %。 */
export interface TownStationRecord {
  id: string;
  town_code: string;
  station_key: string;
  n_tx: number;
  share: number;
  median_minutes?: number | null;
  rank: number;
  is_primary: boolean;
}

export type UniversalAppSchema = {
  Town: TownRecord;
  TownYear: TownYearRecord;
  ResBand: ResBandRecord;
  ResYear: ResYearRecord;
  PeopleBand: PeopleBandRecord;
  TownRiver: TownRiverRecord;
  TownBorder: TownBorderRecord;
  TownStation: TownStationRecord;
  TownPrice: TownPriceRecord;
  BasinPrice: BasinPriceRecord;
};
