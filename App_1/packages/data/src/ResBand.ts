//-----------------------------------------------------------------------
// <copyright company="Microsoft Corporation">
//        Copyright (c) Microsoft Corporation.  All rights reserved.
//        Licensed under the MIT license. See LICENSE file in the project root for full license information.
// </copyright>
//-----------------------------------------------------------------------

import { authenticated, decimal, entity, int, text, uuid } from '@microsoft/rayfin-core';

/**
 * 浸水深区分ごとの住宅用の取引（2016〜2026 年）。区分 0 = 区域外（浸水割合 10% 未満の町を含む）、1 = 0.5m 未満、2 = 0.5〜3m、3 = 3m 以上。
 * 区分 1〜3 は比べ方ごとに 1 行: all（流域の区域外すべて）／station（同じ最寄駅の区域外の町。Ontology の関係でたどる）。区分 0 は comparison が空。
 * 割合は %、差と範囲は % ポイント（90% の範囲。町を単位にしたブートストラップ）。
 */
@entity()
@authenticated('read')
export class ResBand {
  @uuid() id!: string;
  @int() band!: number;
  @text({ max: 10 }) comparison!: string;
  @int() n_res_land!: number;
  @int() n_res_house!: number;
  @int() n_all!: number;
  @decimal({ optional: true }) share?: number;
  @decimal({ optional: true }) ref_share?: number;
  @decimal({ optional: true }) diff?: number;
  @decimal({ optional: true }) diff_low?: number;
  @decimal({ optional: true }) diff_high?: number;
  @int({ optional: true }) n_towns?: number;
  @int({ optional: true }) n_ref_towns?: number;
}
