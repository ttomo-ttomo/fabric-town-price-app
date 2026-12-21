import { describe, expect, it } from 'vitest';

import { MAX_ANSWER, buildPrompt, toPlain, cleanAnswer, dropFileNotes, dropIdentifiers, flattenTables, cleanQuestion, extractText, isTownCode, parseJsonRpc, pickTool, toResult, extractPriceFigures, unverifiedFigures } from '../src/agent-core';
import { priceKeys } from '../src/price-keys';

describe('質問の決まり（specs/009 data-model.md）', () => {
  it('町コードは 9 桁の数字', () => {
    expect(isTownCode('232060340')).toBe(true);
    expect(isTownCode('23206034')).toBe(false);
    expect(isTownCode('23206034x')).toBe(false);
  });

  it('質問は前後の空白を除いて 1〜200 字', () => {
    expect(cleanQuestion('  取引件数は？ ')).toBe('取引件数は？');
    expect(cleanQuestion('   ')).toBeNull();
    expect(cleanQuestion('あ'.repeat(200))).toHaveLength(200);
    expect(cleanQuestion('あ'.repeat(201))).toBeNull();
  });

  it('送る文の前に町名と町コードを付ける', () => {
    expect(buildPrompt('春日井市', '中野町', '232060340', '取引件数は？')).toBe('対象の町: 春日井市 中野町（町コード 232060340）。\n取引件数は？');
  });
});

describe('回答の扱い（research R5）', () => {
  it('評価の言葉を含む回答は出さない', () => {
    expect(toResult('中野町は割安です')).toEqual({ ok: false, answer: null, reason: 'blocked' });
    expect(toResult('浸水想定区域の外でも安全とは言えません')).toEqual({ ok: false, answer: null, reason: 'blocked' });
  });

  it('空の回答は失敗', () => {
    expect(toResult(null)).toEqual({ ok: false, answer: null, reason: 'failed' });
    expect(toResult('  ')).toEqual({ ok: false, answer: null, reason: 'failed' });
  });

  it('4,000 字を超える回答は切って「…」', () => {
    const r = toResult('あ'.repeat(MAX_ANSWER + 10));
    expect(r.ok).toBe(true);
    expect(r.answer).toHaveLength(MAX_ANSWER);
    expect(r.answer!.endsWith('…')).toBe(true);
  });

  it('ふつうの回答はそのまま', () => {
    expect(toResult('中央値は 9.0 万円（5 件）です。')).toEqual({ ok: true, answer: '中央値は 9.0 万円（5 件）です。', reason: null });
  });
});

describe('マークダウンを外す（specs/009 research R8）', () => {
  it('実際の回答（2026-12-20、中野町）の太字とコードの記号を外す', () => {
    const raw = '中野町の土地㎡単価の中央値は **9.0万円（5件）** です。  \n参考：土地と建物の総額中央値は **3,100万円（13件）** です。  \n詳細は `nakano.csv` をご覧ください。';
    expect(toPlain(raw)).toBe('中野町の土地㎡単価の中央値は 9.0万円（5件） です。\n参考：土地と建物の総額中央値は 3,100万円（13件） です。\n詳細は nakano.csv をご覧ください。');
  });

  it('見出し・引用・__ を外し、ふつうの文や単独の記号は残す', () => {
    expect(toPlain('## 結果\n> 9.0 万円\n__件数__ は 5 件')).toBe('結果\n9.0 万円\n件数 は 5 件');
    expect(toPlain('5 * 2 と #1')).toBe('5 * 2 と #1');
  });

  it('画面に返す回答は、記号を外したもの', () => {
    expect(toResult('**9.0 万円**（5 件）')).toEqual({ ok: true, answer: '9.0 万円（5 件）', reason: null });
  });
});

describe('回答を画面に出せる文に整える（specs/009 research R9）', () => {
  it('実際の回答（2026-12-20、中野町・公開し直したあと）から、ファイルの案内を外す', () => {
    const raw = '中野町の中央値は9.0万円（5件）です。接する6町をまとめた中央値は11.0万円（44件）です。\n\n中野町は件数が少ない点に注意が必要です。参考として、総額中央値は3,100万円（13件）です。\n\nFile(s) nakano_adjacent_land_price.csv were generated as a result of the query.';
    expect(cleanAnswer(raw)).toBe('中野町の中央値は9.0万円（5件）です。接する6町をまとめた中央値は11.0万円（44件）です。\n\n中野町は件数が少ない点に注意が必要です。参考として、総額中央値は3,100万円（13件）です。');
  });

  it('ファイル名を含む文だけを外し、同じ行のほかの文は残す', () => {
    const raw = '2024年は5件でした。2026年は1件ですが未確定です。\n\n詳細は nakano_yearly_res_total.csv を参照してください。\n\nFile(s) nakano_yearly_res_tx.csv were generated as a result of the query.';
    expect(cleanAnswer(raw)).toBe('2024年は5件でした。2026年は1件ですが未確定です。');
    expect(dropFileNotes('9.0万円です。表は a.xlsx にあります。件数は5件です。')).toBe('9.0万円です。件数は5件です。');
  });

  it('実際の回答（関数を通した画面）の「n_tx=5件」を「5件」にする', () => {
    expect(cleanAnswer('中央値は 9.0万円（n_tx=5件）です。')).toBe('中央値は 9.0万円（5件）です。');
  });

  it('表や列の名前を外し、空になった括弧も外す', () => {
    expect(dropIdentifiers('agg_town_price によると 9.0万円（median）です。')).toBe('によると 9.0万円（median）です。');
    expect(dropIdentifiers('件数（n_tx）は 5 件、町コード town_code 232060340')).toBe('件数は 5 件、町コード 232060340');
  });

  it('表の形は「/」で区切った行にする', () => {
    expect(flattenTables('| 年 | 件数 |\n|---|---|\n| 2024 | 5 |')).toBe('年 / 件数\n2024 / 5');
  });

  it('整えたら空になる回答は失敗にする', () => {
    expect(toResult('File(s) a.csv were generated as a result of the query.')).toEqual({ ok: false, answer: null, reason: 'failed' });
  });
});

describe('MCP の応答の読み取り', () => {
  it('JSON と server-sent events を読む。読めなければ null', () => {
    expect(parseJsonRpc('{"jsonrpc":"2.0","id":1,"result":{"a":1}}')?.result).toEqual({ a: 1 });
    expect(parseJsonRpc('event: message\ndata: {"jsonrpc":"2.0","id":3,"result":{"b":2}}\n\n')?.result).toEqual({ b: 2 });
    expect(parseJsonRpc('Accepted')).toBeNull();
    expect(parseJsonRpc('')).toBeNull();
  });

  it('道具と、質問を入れる引数を選ぶ', () => {
    expect(pickTool({ tools: [{ name: 'DataAgent_da', inputSchema: { properties: { userQuestion: { type: 'string' } }, required: ['userQuestion'] } }] })).toEqual({ name: 'DataAgent_da', arg: 'userQuestion' });
    expect(pickTool({ tools: [{ name: 'x', inputSchema: { properties: { text: { type: 'string' } }, required: ['text'] } }] })).toEqual({ name: 'x', arg: 'text' });
    expect(pickTool({ tools: [] })).toBeNull();
    expect(pickTool(null)).toBeNull();
  });

  it('tools/call の結果から文字だけを取り出す', () => {
    expect(extractText({ content: [{ type: 'text', text: '一行目' }, { type: 'image', data: 'x' }, { type: 'text', text: '二行目' }] })).toBe('一行目\n二行目');
    expect(extractText({ content: [] })).toBeNull();
    expect(extractText(undefined)).toBeNull();
  });
});

describe('価格の数字の照らし合わせ（specs/011 research R4 案 A）', () => {
  // 中野町の値（TownPrice）と流域の値（BasinPrice）
  const keys = priceKeys(
    [
      { kind: '土地', n_tx: 5, median: 90000, border_n_tx: 44, border_median: 110000 },
      { kind: '土地と建物', n_tx: 13, median: 31000000, border_n_tx: 121, border_median: 28000000 },
    ],
    [{ kind: '土地', n_tx: 10873, median: 120000 }],
  );
  // 2026-12-20 に公開した関数から受け取った実際の回答
  const REAL =
    '中野町の土地の㎡単価の中央値は9.0万円（5件）です。接する6町をまとめた中央値は11.0万円（44件）で、中野町のほうが低い水準です。中野町は件数が少ないため、±2割ほどぶれる可能性があります。\n参考として、土地と建物の総額の中央値は中野町が3,100万円（13件）、接する町が2,800万円（121件）です。';

  it('価格の数字を「値|件数」で拾う。, と空白と半角の括弧は揃える', () => {
    expect(extractPriceFigures(REAL)).toEqual(['9.0|5', '11.0|44', '3100|13', '2800|121']);
    expect(extractPriceFigures('9.0 万円（5 件）と 3,100万円 (13件)')).toEqual(['9.0|5', '3100|13']);
  });
  it('年ごとの件数のような、万円の付かない数字は拾わない', () => {
    expect(extractPriceFigures('2016年は1件、2024年は5件でした。')).toEqual([]);
  });
  it('実際の回答は、すべて表にあるのでそのまま出る', () => {
    expect(unverifiedFigures(REAL, keys)).toEqual([]);
    expect(toResult(REAL, keys)).toMatchObject({ ok: true, reason: null });
  });
  it('表にない数字（Data Agent が取引から計算した値など）を含む回答は出さない', () => {
    const made = REAL.replace('11.0万円（44件）', '10.6万円（44件）');
    expect(unverifiedFigures(made, keys)).toEqual(['10.6|44']);
    expect(toResult(made, keys)).toEqual({ ok: false, answer: null, reason: 'unverified' });
    // 件数だけが違っても止める
    expect(toResult('中野町は9.0万円（6件）です。', keys)).toMatchObject({ ok: false, reason: 'unverified' });
  });
  it('2 段の町をまとめた値など、表にない値は止まる。町ごとの値だけなら出る', () => {
    expect(toResult('2 段目の町をまとめると 10.4万円（120件）です。', keys).reason).toBe('unverified');
    expect(toResult('流域全体は 12.0万円（10,873件）です。', keys).ok).toBe(true);
  });
  it('価格の数字がない回答は、照らし合わせずに出る', () => {
    expect(toResult('2016年は1件、2017年は0件でした。', keys).ok).toBe(true);
  });
  it('keys を渡さなければ、今までどおり照らし合わせない', () => {
    expect(toResult('中野町は8.7万円（6件）です。').ok).toBe(true);
  });
});

describe('実際の回答の書き方で照らし合わせる（2026-12-20、今の Data Agent に 2 段の質問をした回答の一部）', () => {
  const RAW =
    '名古屋市北区の池花町はn_tx 1件、桐畑町はn_tx 2件で、いずれも5件未満のため中央値は出せません。\n三軒町は9.7万円/㎡（n_tx 5件、件数が少ないため±2割ほどぶれる）、楠は12.0万円/㎡（n_tx 13件）です。\nFile(s) nakano_twohop_land_price.csv were generated as a result of the query.';
  const keys = priceKeys(
    [
      { kind: '土地', n_tx: 5, median: 97000 },
      { kind: '土地', n_tx: 13, median: 120000 },
    ],
    [],
  );
  it('列の名前と「/㎡」を挟んだ数字も拾い、整えた文に空白を残さない', () => {
    const c = cleanAnswer(RAW);
    expect(c).toContain('池花町は1件');
    expect(c).toContain('三軒町は9.7万円/㎡（5件、');
    expect(extractPriceFigures(c)).toEqual(['9.7|5', '12.0|13']);
    expect(toResult(RAW, keys)).toMatchObject({ ok: true });
  });
  it('「/㎡」が付いていても、表にない値なら止める', () => {
    expect(toResult(RAW.replace('9.7万円/㎡', '9.9万円/㎡'), keys).reason).toBe('unverified');
  });
  it('件数が付かない価格も、値が表にないなら止める（書き方が崩れてもすり抜けない）', () => {
    expect(extractPriceFigures('楠は12.0万円/㎡、三軒町は約9.8万円です。')).toEqual(['12.0', '9.8']);
    const k = priceKeys([{ kind: '土地', n_tx: 13, median: 120000, p25: 98000, p75: 140000 }], []);
    expect(toResult('楠は12.0万円/㎡です。', k).ok).toBe(true);
    expect(toResult('楠の 25〜75% は 9.8〜14.0万円です。', k).ok).toBe(true);
    expect(toResult('三軒町は約9.6万円です。', k).reason).toBe('unverified');
  });
});
