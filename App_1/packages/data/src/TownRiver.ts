//-----------------------------------------------------------------------
// <copyright company="Microsoft Corporation">
//        Copyright (c) Microsoft Corporation.  All rights reserved.
//        Licensed under the MIT license. See LICENSE file in the project root for full license information.
// </copyright>
//-----------------------------------------------------------------------

import { authenticated, decimal, entity, int, text, uuid } from '@microsoft/rayfin-core';

/** 町 → 川（Ontology の関係。Lakehouse の exposure）。その川の浸水想定区域が町にかかる割合と、浸水深区分ごとの割合（%）。specs/007 */
@entity()
@authenticated('read')
export class TownRiver {
  @uuid() id!: string;
  @text({ max: 20 }) town_code!: string;
  @text({ max: 20 }) river_code!: string;
  @text({ max: 50 }) river_name!: string;
  @decimal() flood_ratio!: number;
  @int() depth_band!: number;
  @decimal() ratio_band1!: number;
  @decimal() ratio_band2!: number;
  @decimal() ratio_band3!: number;
}
