//-----------------------------------------------------------------------
// <copyright company="Microsoft Corporation">
//        Copyright (c) Microsoft Corporation.  All rights reserved.
//        Licensed under the MIT license. See LICENSE file in the project root for full license information.
// </copyright>
//-----------------------------------------------------------------------

import { authenticated, boolean, decimal, entity, int, text, uuid } from '@microsoft/rayfin-core';

/** 町 → 取引に出てくる駅（Ontology の関係。Lakehouse の rel_town_station）。件数・割合（%）・駅までの時間（分）の中央値。rank 1 が Town.primary_station。specs/007 */
@entity()
@authenticated('read')
export class TownStation {
  @uuid() id!: string;
  @text({ max: 20 }) town_code!: string;
  @text({ max: 60 }) station_key!: string;
  @int() n_tx!: number;
  @decimal() share!: number;
  @decimal({ optional: true }) median_minutes?: number;
  @int() rank!: number;
  @boolean() is_primary!: boolean;
}
