//-----------------------------------------------------------------------
// <copyright company="Microsoft Corporation">
//        Copyright (c) Microsoft Corporation.  All rights reserved.
//        Licensed under the MIT license. See LICENSE file in the project root for full license information.
// </copyright>
//-----------------------------------------------------------------------

import { authenticated, decimal, entity, int, text, uuid } from '@microsoft/rayfin-core';

/**
 * 浸水深区分ごとの住む人（国勢調査 2020）。method: area（主。浸水深ごとの面積の割合で町の人口を按分）／whole（参考。町の全員を代表浸水深区分に入れる）。
 * 人数は按分の小数のまま（画面で丸める）。share65 は %（年齢が伏せられた町を除いて計算）。
 */
@entity()
@authenticated('read')
export class PeopleBand {
  @uuid() id!: string;
  @int() band!: number;
  @text({ max: 10 }) method!: string;
  @decimal() population!: number;
  @decimal() households!: number;
  @decimal() age65!: number;
  @decimal({ optional: true }) share65?: number;
  @int() n_towns!: number;
  @int() n_age_hidden_towns!: number;
}
