//-----------------------------------------------------------------------
// <copyright company="Microsoft Corporation">
//        Copyright (c) Microsoft Corporation.  All rights reserved.
//        Licensed under the MIT license. See LICENSE file in the project root for full license information.
// </copyright>
//-----------------------------------------------------------------------

import { authenticated, boolean, decimal, entity, int, text, uuid } from '@microsoft/rayfin-core';

/** 町。公開データ由来の事実だけ（浸水割合・浸水深区分・人・住宅用の取引件数・中心点）。評価の列は持たない。割合は % で入っている（0.5 = 0.5%）。 */
@entity()
@authenticated('read')
export class Town {
  @uuid() id!: string;
  @text({ max: 20 }) town_code!: string;
  @text({ max: 10 }) city_code!: string;
  @text({ max: 100 }) city_name!: string;
  @text({ max: 100 }) town_name!: string;
  @decimal({ optional: true }) flood_ratio?: number;
  @int({ optional: true }) depth_band?: number;
  /** Ontology の関係「町 → 最寄駅」（最寄駅の第 1 位）。同じ駅の区域外の町を引く */
  @text({ max: 60, optional: true }) primary_station?: string;
  @decimal({ optional: true }) ratio_band1?: number;
  @decimal({ optional: true }) ratio_band2?: number;
  @decimal({ optional: true }) ratio_band3?: number;
  @decimal({ optional: true, precision: 9, scale: 6 }) center_lat?: number;
  @decimal({ optional: true, precision: 9, scale: 6 }) center_lon?: number;
  @text({ max: 20 }) exposure_class!: string;
  /** 国勢調査 2020（小地域を町に足したもの）。age65 は、年齢が伏せられた小地域を含む町では空 */
  @int() population!: number;
  @int() households!: number;
  @int({ optional: true }) age65?: number;
  @boolean() age_hidden!: boolean;
  /** 2016〜2026 年の住宅用の取引（競売・関係者間・未確定の四半期を除く）と、全取引 */
  @int() n_res_land!: number;
  @int() n_res_house!: number;
  @int() n_all_tx!: number;
}
