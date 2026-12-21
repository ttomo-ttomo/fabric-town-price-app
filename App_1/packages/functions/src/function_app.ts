import { AudienceType, UserDataFunctions, type RayfinContext } from '@microsoft/fabric-user-data-functions';
import type { UniversalAppSchema } from '@rayfin-app/shared';

import { AGENT_DEADLINE_MS, buildPrompt, cleanQuestion, isTownCode, toResult, type AskResult } from './agent-core.js';
import { askAgent } from './mcp.js';
import { emptyAnswer, classifyQuestion, findRelatedTowns, relatedTownsText, type RelationLoader } from './relations.js';
import { cachedPriceKeys, KIND_LAND, type BasinPriceKeyRow, type TownPriceKeyRow } from './price-keys.js';

const udf = new UserDataFunctions();

type DataClient = ReturnType<RayfinContext<UniversalAppSchema, AudienceType.Fabric>['getDataClient']>;

/** 関係の読み込み（呼んだ人の権限。specs/012）。複数の条件は where に重ねず、1 つの条件で読んで関数の中で絞る。 */
function relationLoader(data: DataClient): RelationLoader {
  return {
    borders: async (codes) => (await data.TownBorder.select(['town_code', 'adjacent_town_code']).where({ town_code: { in: codes } }).first(2000).execute()) as { town_code: string; adjacent_town_code: string }[],
    stations: async (code) => (await data.TownStation.select(['town_code', 'station_key', 'is_primary']).where({ town_code: { eq: code } }).first(20).execute()) as { town_code: string; station_key: string; is_primary: boolean }[],
    stationTowns: async (key) => (await data.TownStation.select(['town_code', 'station_key', 'is_primary']).where({ station_key: { eq: key } }).first(500).execute()) as { town_code: string; station_key: string; is_primary: boolean }[],
    landCounts: async (codes) => {
      const rows = (await data.TownPrice.select(['town_code', 'kind', 'n_tx']).where({ town_code: { in: codes } }).first(2000).execute()) as { town_code: string; kind: string; n_tx: number }[];
      return new Map(rows.filter((r) => r.kind === KIND_LAND).map((r) => [r.town_code, r.n_tx]));
    },
    names: async (codes) => (await data.Town.select(['town_code', 'city_name', 'town_name']).where({ town_code: { in: codes } }).first(100).execute()) as { town_code: string; city_name: string; town_name: string }[],
  };
}

/**
 * 選んだ町について、Fabric の Data Agent に質問する（specs/009）。
 * 町名は Town から読み（呼んだ人の権限）、Data Agent はアプリの持ち主の権限（ctx.Tokens.Fabric）で呼ぶ。
 * 回答は 4,000 字まで。評価の言葉を含む回答・失敗・時間切れ（230 秒）は、回答を返さない。質問・回答・トークンはログに書かない。
 * 回答の価格の数字は、TownPrice・BasinPrice（呼んだ人の権限で読む）の値と照らし合わせ、表にない数字を含む回答は返さない（specs/011 R4 案 A）。
 */
udf.func(
  'askDataAgent',
  async (ctx: RayfinContext<UniversalAppSchema, AudienceType.Fabric>, townCode: string, question: string): Promise<AskResult> => {
    const q = cleanQuestion(question);
    if (!isTownCode(townCode) || q === null) return { ok: false, answer: null, reason: 'failed' };
    const rows = (await ctx.getDataClient().Town.select(['city_name', 'town_name']).where({ town_code: { eq: townCode } }).first(1).execute()) as { city_name: string; town_name: string }[];
    const town = rows[0];
    if (!town) return { ok: false, answer: null, reason: 'failed' };
    const data = ctx.getDataClient();
    // 照らし合わせの組は、Data Agent を待つあいだに読む
    const keys = cachedPriceKeys(async () => ({
      towns: (await data.TownPrice.select(['kind', 'n_tx', 'median', 'p25', 'p75', 'border_n_tx', 'border_median', 'border_p25', 'border_p75']).first(5000).execute()) as TownPriceKeyRow[],
      basins: (await data.BasinPrice.select(['kind', 'n_tx', 'median', 'p25', 'p75']).first(10).execute()) as BasinPriceKeyRow[],
    }));
    keys.catch(() => undefined);
    // 2 段の関係の質問は、関数が先に町を引いて Data Agent に渡す（specs/012）。引けなければ今の動き（一覧なし）
    const kind = classifyQuestion(q);
    let related: string | undefined;
    if (kind) {
      try {
        const rt = await findRelatedTowns(kind, townCode, relationLoader(data));
        console.log(`askDataAgent: related towns kind=${kind} total=${rt.total}`);
        if (rt.total === 0) return { ok: true, answer: emptyAnswer(kind), reason: null };
        if (rt.shown.length > 0) related = relatedTownsText(rt);
      } catch {
        console.log(`askDataAgent: related towns unavailable kind=${kind}`);
      }
    }
    const signal = AbortSignal.timeout(AGENT_DEADLINE_MS);
    try {
      const text = await askAgent(ctx.Secrets.DATA_AGENT_MCP_URL, ctx.Tokens.Fabric, buildPrompt(town.city_name, town.town_name, townCode, q, related), signal);
      const result = toResult(text, await keys);
      if (result.reason === 'unverified') console.log('askDataAgent: answer withheld (price figures not in tables)');
      return result;
    } catch {
      return { ok: false, answer: null, reason: signal.aborted ? 'timeout' : 'failed' };
    }
  },
  []
);
