import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SidePanel, type AgentMark, type PanelTab } from './side-panel';

function Harness({ mark = null, onClose = () => undefined }: { mark?: AgentMark; onClose?: () => void }) {
  const [tab, setTab] = useState<PanelTab>('town');
  return <SidePanel tab={tab} onTab={setTab} mark={mark} onClose={onClose} town={<p>カード</p>} agent={<p>質問欄</p>} />;
}

describe('SidePanel（specs/010 contracts「並び」「タブ」）', () => {
  it('黒い欄。「この町」と「Data Agent」のタブ。選んでいない方は隠すだけ', () => {
    render(<Harness />);
    const panel = screen.getByRole('complementary', { name: '町の欄' });
    expect(panel).toHaveClass('side-panel');
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['この町', 'Data Agent']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('カード')).toBeVisible();
    expect(screen.getByText('質問欄', { selector: 'p' })).not.toBeVisible();
    fireEvent.click(tabs[1]);
    expect(screen.getByText('質問欄')).toBeVisible();
    expect(screen.getByText('カード')).not.toBeVisible();
  });

  it('左右の矢印キーでタブを移る', () => {
    render(<Harness />);
    const [town, agent] = screen.getAllByRole('tab');
    fireEvent.keyDown(town, { key: 'ArrowRight' });
    expect(agent).toHaveAttribute('aria-selected', 'true');
    expect(agent).toHaveFocus();
    fireEvent.keyDown(agent, { key: 'ArrowLeft' });
    expect(town).toHaveAttribute('aria-selected', 'true');
  });

  it('印: 回答中・新しい回答。閉じる', () => {
    const onClose = vi.fn();
    const { rerender } = render(<Harness mark="busy" onClose={onClose} />);
    expect(screen.getByRole('tab', { name: 'Data Agent（回答中）' })).toBeInTheDocument();
    rerender(<Harness mark="new" onClose={onClose} />);
    expect(screen.getByRole('tab', { name: 'Data Agent（新しい回答）' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
