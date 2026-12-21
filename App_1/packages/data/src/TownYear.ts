//-----------------------------------------------------------------------
// <copyright company="Microsoft Corporation">
//        Copyright (c) Microsoft Corporation.  All rights reserved.
//        Licensed under the MIT license. See LICENSE file in the project root for full license information.
// </copyright>
//-----------------------------------------------------------------------

import { authenticated, boolean, entity, int, text, uuid } from '@microsoft/rayfin-core';

/** 町 × 年 × 種類（土地／土地と建物）の住宅用の取引と全取引。未確定の四半期を含む年は provisional（その四半期は数えない）。 */
@entity()
@authenticated('read')
export class TownYear {
  @uuid() id!: string;
  @text({ max: 20 }) town_code!: string;
  @int() trade_year!: number;
  @text({ max: 10 }) kind!: string;
  @int() n_res!: number;
  @int() n_all!: number;
  @boolean() provisional!: boolean;
}
