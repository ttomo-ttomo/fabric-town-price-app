//-----------------------------------------------------------------------
// <copyright company="Microsoft Corporation">
//        Copyright (c) Microsoft Corporation.  All rights reserved.
//        Licensed under the MIT license. See LICENSE file in the project root for full license information.
// </copyright>
//-----------------------------------------------------------------------
import { authenticated, entity, int, text, uuid } from '@microsoft/rayfin-core';

/**
 * 町 × 種類（土地／土地と建物）の住宅用の取引価格（specs/008）。土地は ㎡単価、土地と建物は総額（円）。
 * 中央値・25%・75% は 10 年で 5 件以上のときだけ入る。border_* は、境界で接する町（Ontology の町 → 町）の取引を合わせたもの。比べる言葉の列は持たない。
 */
@entity()
@authenticated('read')
export class TownPrice {
  @uuid() id!: string;
  @text({ max: 20 }) town_code!: string;
  @text({ max: 10 }) kind!: string;
  @int() n_tx!: number;
  @int({ optional: true }) median?: number;
  @int({ optional: true }) p25?: number;
  @int({ optional: true }) p75?: number;
  @int() border_n_tx!: number;
  @int() border_n_towns!: number;
  @int({ optional: true }) border_median?: number;
  @int({ optional: true }) border_p25?: number;
  @int({ optional: true }) border_p75?: number;
}
