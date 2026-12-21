//-----------------------------------------------------------------------
// <copyright company="Microsoft Corporation">
//        Copyright (c) Microsoft Corporation.  All rights reserved.
//        Licensed under the MIT license. See LICENSE file in the project root for full license information.
// </copyright>
//-----------------------------------------------------------------------
import { authenticated, entity, int, text, uuid } from '@microsoft/rayfin-core';

/** 種類（土地／土地と建物）ごとの、流域全体の住宅用の取引価格（specs/008）。 */
@entity()
@authenticated('read')
export class BasinPrice {
  @uuid() id!: string;
  @text({ max: 10 }) kind!: string;
  @int() n_tx!: number;
  @int() n_towns!: number;
  @int({ optional: true }) median?: number;
  @int({ optional: true }) p25?: number;
  @int({ optional: true }) p75?: number;
}
