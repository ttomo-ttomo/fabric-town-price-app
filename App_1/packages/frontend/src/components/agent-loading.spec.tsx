import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AgentLoading } from './agent-loading';

describe('AgentLoading（specs/010 contracts「読み込み中の画面」）', () => {
  it('動き・質問・経過秒数（1 秒ごと）・目安。段階の名前や割合は出さない', () => {
    vi.useFakeTimers();
    try {
      const startedAt = Date.now();
      render(<AgentLoading question="年ごとの件数は？" startedAt={startedAt} />);
      const region = screen.getByRole('region', { name: '回答を待っています' });
      expect(screen.getByTestId('agent-loader').querySelectorAll('.agent-orbit i')).toHaveLength(3);
      expect(screen.getByTestId('agent-loader').querySelectorAll('.agent-wave')).toHaveLength(2);
      expect(screen.getByRole('status')).toHaveTextContent('Data Agent が Ontology と表を読んでいます');
      expect(region).toHaveTextContent('「年ごとの件数は？」');
      expect(screen.getByTestId('agent-elapsed')).toHaveTextContent('経過 0 秒（ふつう 15〜30 秒）');
      act(() => vi.advanceTimersByTime(12_000));
      expect(screen.getByTestId('agent-elapsed')).toHaveTextContent('経過 12 秒（ふつう 15〜30 秒）');
      expect(region.textContent).not.toMatch(/%|段階|ステップ|完了/);
    } finally {
      vi.useRealTimers();
    }
  });
});
