/**
 * Data Agent への質問と回答の決まり（specs/009 data-model.md「関数 askDataAgent」、research R5）。
 * 通信をしない部分だけを置き、試験できるようにする。
 */

/** 質問の字数の上限（前後の空白を除く）。 */
export const MAX_QUESTION = 200;
/** 画面に返す回答の字数の上限。超えたら切って「…」を付ける。 */
export const MAX_ANSWER = 4000;
/** Data Agent の待ち時間（ミリ秒）。関数の呼び出しは 250 秒で打ち切られるので、その前に止める。 */
export const AGENT_DEADLINE_MS = 230_000;

/** 回答に含まれていたら画面に出さない、評価の言葉（憲法 II）。 */
export const BLOCKED_WORDS = ['割安', '割高', 'お得', '損', '安全', '危険', 'おすすめ', 'お勧め', '買い時', '狙い目'] as const;

export type AskReason = 'timeout' | 'failed' | 'blocked' | 'unverified';
export type AskResult = { ok: boolean; answer: string | null; reason: AskReason | null };

export function isTownCode(code: string): boolean {
  return /^\d{9}$/.test(code);
}

/** 質問を整える。字数が範囲の外なら null。 */
export function cleanQuestion(question: string): string | null {
  const q = question.trim();
  return q.length >= 1 && q.length <= MAX_QUESTION ? q : null;
}

/** Data Agent に送る文。町名と町コードを前に付ける。 */
export function buildPrompt(cityName: string, townName: string, townCode: string, question: string, relatedTowns?: string): string {
  const base = `対象の町: ${cityName} ${townName}（町コード ${townCode}）。\n${question}`;
  return relatedTowns ? `${base}\n${relatedTowns}` : base;
}

export function hasBlockedWord(text: string): boolean {
  return BLOCKED_WORDS.some((w) => text.includes(w));
}

export function boundAnswer(text: string): string {
  const t = text.trim();
  return t.length <= MAX_ANSWER ? t : `${t.slice(0, MAX_ANSWER - 1)}…`;
}

/**
 * マークダウンの記号を取り除き、ふつうの文にする（画面は文字をそのまま出すため。指示文でも禁じているが、守られなかったときの備え）。
 * 太字・斜体の記号（** __）、コードの記号（`）、行頭の見出し（#）と引用（>）を外す。中の文字は残す。
 */
export function toPlain(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/[ \t]+$/gm, '');
}

/** 利用者が開けないファイルの名前（拡張子で見分ける）。 */
const FILE_NAME = /[\w.-]+\.(?:csv|tsv|xlsx?|json|parquet|txt)\b/i;

/**
 * 表の形（| a | b |）を「a / b」の行にし、区切りの行（|---|---|）を外す。
 */
export function flattenTables(text: string): string {
  return text
    .split('\n')
    .filter((line) => !/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line))
    .map((line) => (/^\s*\|.*\|\s*$/.test(line) ? line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()).join(' / ') : line))
    .join('\n');
}

/**
 * 利用者が開けないファイルへの案内を外す。
 * Data Agent の仕組みが足す行（File(s) … were generated …）と、ファイル名を含む文（「詳細は x.csv をご覧ください。」など）。
 */
export function dropFileNotes(text: string): string {
  return text
    .split('\n')
    .filter((line) => !/^\s*File\(s\)\s.*\bgenerated\b/i.test(line))
    .map((line) => line.split(/(?<=[。．！？])/).filter((sentence) => !FILE_NAME.test(sentence)).join(''))
    .join('\n');
}

/**
 * 表や列の名前（n_tx・agg_town_price など、小文字と _ の名前）を外す。「n_tx=5件」は「5件」にする。
 * 中身が空になった括弧も外す。
 */
export function dropIdentifiers(text: string): string {
  return text
    .replace(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\s*[=:：]\s*/g, '')
    .replace(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b[ \t]*/g, '')
    .replace(/（[\s、,]*）|\([\s,]*\)/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/^[ \t]+/gm, '')
    .replace(/([（(])[ \t]+/g, '$1')
    .replace(/[ \t]+([。、，．）)])/g, '$1');
}

/**
 * 回答を、画面に出せる文に整える（specs/009 research R9）。
 * Data Agent は指示文を守らないことがあるので、書き方の決まりはここで守らせる。
 */
export function cleanAnswer(text: string): string {
  const cleaned = dropIdentifiers(dropFileNotes(flattenTables(toPlain(text))));
  return cleaned
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 万円の数字。後ろに「/㎡」と、括弧の中の件数（「n_tx 5件」「n_tx=5件」も）が付けば拾う。 */
const PRICE_FIGURE = /(\d[\d,]*(?:\.\d+)?)万円(?:[/／]㎡)?(?:[（(](?:n_tx[=:＝]?)?(\d[\d,]*)件)?/g;

/**
 * 回答の価格の数字を拾う（specs/011 data-model PriceKey）。件数が付けば「値|件数」、付かなければ「値」。
 * 値と件数の 3 桁ごとの , と、数字・単位・括弧のあいだの空白は外す。万円の付かない数字（年ごとの件数など）は拾わない。
 * 書き方が崩れて件数を拾えなくても、値だけは照らし合わせる（すり抜けを防ぐ）。
 */
export function extractPriceFigures(text: string): string[] {
  const t = text.replace(/[ \u3000]+(?=[\d万円件（()/／㎡])/g, '').replace(/([\d（(=:＝/／]|万円|n_tx)[ \u3000]+/g, '$1');
  return [...t.matchAll(PRICE_FIGURE)].map((m) => {
    const v = m[1].replace(/,/g, '');
    return m[2] === undefined ? v : `${v}|${m[2].replace(/,/g, '')}`;
  });
}

/** 照らし合わせの組（keys）にない価格の数字。「値」だけのものは、値が表にあるかを見る（keys の「値」）。 */
export function unverifiedFigures(text: string, keys: ReadonlySet<string>): string[] {
  return extractPriceFigures(text).filter((f) => !keys.has(f));
}

/**
 * 回答を画面に返す形にする。整えたあと、空・評価の言葉を含む回答は出さない。
 * keys を渡したときは、価格の数字が TownPrice・BasinPrice の値にない回答も出さない（specs/011 research R4 案 A）。
 */
export function toResult(text: string | null, keys?: ReadonlySet<string>): AskResult {
  if (!text || !text.trim()) return { ok: false, answer: null, reason: 'failed' };
  const answer = cleanAnswer(text);
  if (!answer) return { ok: false, answer: null, reason: 'failed' };
  if (hasBlockedWord(answer)) return { ok: false, answer: null, reason: 'blocked' };
  if (keys && unverifiedFigures(answer, keys).length > 0) return { ok: false, answer: null, reason: 'unverified' };
  return { ok: true, answer: boundAnswer(answer), reason: null };
}

/** tools/call の結果から、文字の部分だけを取り出す。 */
export function extractText(result: unknown): string | null {
  if (!result || typeof result !== 'object') return null;
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) return null;
  const parts = content
    .filter((c): c is { type: string; text: string } => !!c && typeof c === 'object' && (c as { type?: unknown }).type === 'text' && typeof (c as { text?: unknown }).text === 'string')
    .map((c) => c.text);
  return parts.length ? parts.join('\n') : null;
}

type Tool = { name?: unknown; inputSchema?: { properties?: Record<string, { type?: unknown }>; required?: unknown } };

/** tools/list の結果から、使う道具の名前と、質問を入れる引数の名前を選ぶ。 */
export function pickTool(result: unknown): { name: string; arg: string } | null {
  const tools = (result as { tools?: unknown } | null)?.tools;
  if (!Array.isArray(tools)) return null;
  for (const t of tools as Tool[]) {
    if (typeof t?.name !== 'string') continue;
    const props = t.inputSchema?.properties ?? {};
    const strings = Object.entries(props)
      .filter(([, v]) => v?.type === 'string')
      .map(([k]) => k);
    const named = strings.find((k) => /question|query|prompt|input|message/i.test(k));
    const required = Array.isArray(t.inputSchema?.required) ? (t.inputSchema.required as unknown[]).filter((k): k is string => typeof k === 'string' && strings.includes(k)) : [];
    const arg = named ?? required[0] ?? strings[0];
    if (arg) return { name: t.name, arg };
  }
  return null;
}

/** JSON-RPC の応答の本文（JSON か、server-sent events）を読む。 */
export function parseJsonRpc(text: string): { id?: number; result?: unknown; error?: { code?: number; message?: string } } | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const data = trimmed
    .split(/\r?\n/)
    .filter((l) => l.startsWith('data:'))
    .map((l) => l.slice('data:'.length).trim());
  const payload = data.at(-1) ?? trimmed;
  try {
    const parsed: unknown = JSON.parse(payload);
    return parsed && typeof parsed === 'object' ? (parsed as { id?: number; result?: unknown }) : null;
  } catch {
    return null;
  }
}
