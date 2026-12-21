import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AskAgent } from '@/components/ask-agent';
import { AI_NOTE, ASK_ERROR, WAITING, type AskResult } from '@/lib/agent';
import { NAKANO } from '@/test/nakano';

function deferred() {
  let resolve!: (r: AskResult) => void;
  const promise = new Promise<AskResult>((r) => (resolve = r));
  return { promise, resolve };
}

describe('AskAgent（specs/009・010 contracts「Data Agent の欄」「読み込み中の画面」「回答」）', () => {
  it('候補 4 つ・質問欄・送るボタン。候補を押すと町名を付けて送り、待っている間は押せない', async () => {
    const d = deferred();
    const ask = vi.fn(() => d.promise);
    render(<AskAgent town={NAKANO} ask={ask} />);
    expect(screen.getByRole('region', { name: 'Data Agent に聞く' })).toHaveTextContent('Data Agent に聞く（春日井市 中野町）');
    expect(screen.getByRole('button', { name: '接する町の、さらに接する町の土地の㎡単価は？' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '接する町と比べて、土地の㎡単価はどう違う？' }));
    expect(ask).toHaveBeenCalledWith('232060340', '春日井市 中野町の、接する町と比べて、土地の㎡単価はどう違う？');
    expect(screen.getByRole('status')).toHaveTextContent(WAITING);
    const loading = screen.getByRole('region', { name: '回答を待っています' });
    expect(loading).toHaveTextContent('「春日井市 中野町の、接する町と比べて、土地の㎡単価はどう違う？」');
    expect(loading).toHaveTextContent(/経過 0 秒（ふつう 15〜30 秒）/);
    expect(loading.textContent).not.toMatch(/%|段階|ステップ/);
    expect(screen.getByRole('button', { name: '取引件数は、年ごとにどう変わった？' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: '質問' })).toBeDisabled();
    await act(async () => d.resolve({ ok: true, answer: '中央値は 9.0 万円（5 件）です。', reason: null }));
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('region', { name: '回答を待っています' })).toBeNull();
    expect(screen.getByText(AI_NOTE)).toBeInTheDocument();
    expect(screen.getByText('中央値は 9.0 万円（5 件）です。')).toBeInTheDocument();
  });

  it('質問と回答は新しい順に並べて残し、始まりと終わりを親に知らせる', async () => {
    const answers = ['一つ目の回答', '二つ目の回答'];
    const ask = vi.fn(async (): Promise<AskResult> => ({ ok: true, answer: answers.shift()!, reason: null }));
    const onStart = vi.fn();
    const onSettle = vi.fn();
    render(<AskAgent town={NAKANO} ask={ask} onStart={onStart} onSettle={onSettle} />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '取引件数は、年ごとにどう変わった？' })));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '同じ駅を使う町の土地の㎡単価は？' })));
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('質問: 春日井市 中野町の、同じ駅を使う町の土地の㎡単価は？');
    expect(items[0]).toHaveTextContent('二つ目の回答');
    expect(items[1]).toHaveTextContent('一つ目の回答');
    expect(onStart).toHaveBeenCalledTimes(2);
    expect(onSettle).toHaveBeenCalledTimes(2);
  });

  it('書いた質問はそのまま送る。200 字まで', async () => {
    const ask = vi.fn(async (): Promise<AskResult> => ({ ok: true, answer: 'x', reason: null }));
    render(<AskAgent town={NAKANO} ask={ask} />);
    const box = screen.getByRole('textbox', { name: '質問' });
    expect(box).toHaveAttribute('maxLength', '200');
    expect(screen.getByRole('button', { name: '送る' })).toBeDisabled();
    fireEvent.change(box, { target: { value: '  楠と比べると？ ' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '送る' })));
    expect(ask).toHaveBeenCalledWith('232060340', '楠と比べると？');
  });

  it.each([
    ['失敗', { ok: false, answer: null, reason: 'failed' }],
    ['時間切れ', { ok: false, answer: null, reason: 'timeout' }],
    ['評価の言葉を含む', { ok: false, answer: null, reason: 'blocked' }],
    ['表にない価格の数字を含む（specs/011）', { ok: false, answer: null, reason: 'unverified' }],
  ] as const)('%s回答は出さず、失敗の文', async (_name, result) => {
    render(<AskAgent town={NAKANO} ask={async () => result} />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '同じ駅を使う町の土地の㎡単価は？' })));
    expect(screen.getByRole('alert')).toHaveTextContent(ASK_ERROR);
    expect(screen.queryByText(AI_NOTE)).toBeNull();
  });

  it('消えたあとに届いた回答は捨てる', async () => {
    const d = deferred();
    const { unmount } = render(<AskAgent town={NAKANO} ask={() => d.promise} />);
    fireEvent.click(screen.getByRole('button', { name: '同じ駅を使う町の土地の㎡単価は？' }));
    unmount();
    await act(async () => d.resolve({ ok: true, answer: '遅れた回答', reason: null }));
    expect(screen.queryByText('遅れた回答')).toBeNull();
  });
});
