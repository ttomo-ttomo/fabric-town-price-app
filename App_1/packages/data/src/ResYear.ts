//-----------------------------------------------------------------------
// <copyright company="Microsoft Corporation">
//        Copyright (c) Microsoft Corporation.  All rights reserved.
//        Licensed under the MIT license. See LICENSE file in the project root for full license information.
// </copyright>
//-----------------------------------------------------------------------

import { authenticated, boolean, entity, int, text, uuid } from '@microsoft/rayfin-core';

/** 浸水深区分 × 年 × 種類の住宅用の取引と全取引。未確定の四半期を含む年は provisional。 */
@entity()
@authenticated('read')
export class ResYear {
  @uuid() id!: string;
  @int() band!: number;
  @int() trade_year!: number;
  @text({ max: 10 }) kind!: string;
  @int() n_res!: number;
  @int() n_all!: number;
  @boolean() provisional!: boolean;
}
