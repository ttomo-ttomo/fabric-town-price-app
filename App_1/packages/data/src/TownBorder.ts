//-----------------------------------------------------------------------
// <copyright company="Microsoft Corporation">
//        Copyright (c) Microsoft Corporation.  All rights reserved.
//        Licensed under the MIT license. See LICENSE file in the project root for full license information.
// </copyright>
//-----------------------------------------------------------------------

import { authenticated, decimal, entity, text, uuid } from '@microsoft/rayfin-core';

/** 町 → 境界で接する町（Ontology の関係。Lakehouse の rel_town_adjacent、両方向）。接する長さ（m）。specs/007 */
@entity()
@authenticated('read')
export class TownBorder {
  @uuid() id!: string;
  @text({ max: 20 }) town_code!: string;
  @text({ max: 20 }) adjacent_town_code!: string;
  @decimal() shared_border_m!: number;
}
