import type { AppFunctionsSchema } from '@rayfin-app/functions/types';

import { getRayfinClient } from './rayfin-client';

export type AskResult = AppFunctionsSchema['askDataAgent']['output'];

/** 質問の候補（specs/009 screen-plan §3、4 つ目は specs/011）。送るときは町名を前に付ける。 */
export const SUGGESTIONS = ['接する町と比べて、土地の㎡単価はどう違う？', '取引件数は、年ごとにどう変わった？', '同じ駅を使う町の土地の㎡単価は？', '接する町の、さらに接する町の土地の㎡単価は？'] as const;
export const MAX_QUESTION = 200;
/** 関数の呼び出しの上限（Fabric の関数のホストは 250 秒で打ち切る）。 */
export const ASK_TIMEOUT_MS = 250_000;

/** 読み込み中の画面の文（specs/010 screen-plan「Data Agent のタブ」、specs/011 で Ontology を足す）。進み具合は分からないので、段階の名前や割合は出さない。 */
export const WAITING = 'Data Agent が Ontology と表を読んでいます';
export const WAIT_HINT = 'ふつう 15〜30 秒';
export const AI_NOTE = 'AI の回答です。間違うことがあります。数字はカードの段で確かめてください。';
export const ASK_ERROR = '回答を受け取れませんでした。時間をおいて、もう一度お試しください。';

export function suggestionText(cityName: string, townName: string, s: string): string {
  return `${cityName} ${townName}の、${s}`;
}

/** 関数 askDataAgent を呼ぶ。呼び出しが失敗したら、失敗の結果にする。 */
export async function askDataAgent(townCode: string, question: string): Promise<AskResult> {
  try {
    const client = await getRayfinClient();
    return await client.functions.askDataAgent.invoke({ townCode, question }, { timeoutMs: ASK_TIMEOUT_MS });
  } catch {
    return { ok: false, answer: null, reason: 'failed' };
  }
}
