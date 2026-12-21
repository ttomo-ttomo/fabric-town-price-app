import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

export type PanelTab = 'town' | 'agent';
/** Data Agent のタブの印（specs/010 data-model.md 画面の状態.agentMark）。 */
export type AgentMark = null | 'busy' | 'new';

const TABS: { id: PanelTab; label: string }[] = [
  { id: 'town', label: 'この町' },
  { id: 'agent', label: 'Data Agent' },
];

/**
 * 町を選んだときの右の黒い欄（specs/010 screen-plan）。上に「この町」「Data Agent」のタブと「閉じる」。
 * タブの中身は 2 つとも残し、選んでいない方は隠すだけ（待っている質問を続けるため）。中が長いときは、欄の中だけを縦に動かす。
 */
export function SidePanel({
  tab,
  onTab,
  mark,
  onClose,
  town,
  agent,
}: {
  tab: PanelTab;
  onTab: (t: PanelTab) => void;
  mark: AgentMark;
  onClose: () => void;
  town: ReactNode;
  agent: ReactNode;
}) {
  const base = useId();
  const refs = useRef<Record<PanelTab, HTMLButtonElement | null>>({ town: null, agent: null });
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const to = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i + TABS.length - 1) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    onTab(TABS[to].id);
    refs.current[TABS[to].id]?.focus();
  };
  return (
    <aside aria-label="町の欄" className="side-panel flex h-full min-h-0 flex-col rounded" data-testid="side-panel">
      <div className="flex items-center gap-1 border-b border-border px-2">
        <div role="tablist" aria-label="町の欄のタブ" className="flex gap-1" onKeyDown={move}>
          {TABS.map((t) => (
            <button
              key={t.id}
              ref={(b) => {
                refs.current[t.id] = b;
              }}
              type="button"
              role="tab"
              id={`${base}-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`${base}-${t.id}-panel`}
              tabIndex={tab === t.id ? 0 : -1}
              className={`flex items-center gap-1.5 border-b-2 px-2 py-2 text-xs ${tab === t.id ? 'border-white font-semibold text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
              onClick={() => onTab(t.id)}
            >
              {t.label}
              {t.id === 'agent' && mark === 'busy' && (
                <span className="inline-flex items-center" data-mark="busy">
                  <span aria-hidden className="inline-block h-2.5 w-2.5 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent motion-reduce:animate-pulse" />
                  <span className="sr-only">（回答中）</span>
                </span>
              )}
              {t.id === 'agent' && mark === 'new' && (
                <span className="mark-new inline-flex items-center" data-mark="new">
                  <span aria-hidden className="inline-block h-2 w-2 rounded-full bg-amber-300" />
                  <span className="sr-only">（新しい回答）</span>
                </span>
              )}
            </button>
          ))}
        </div>
        <button type="button" className="press ml-auto rounded px-2 py-1 text-xs text-muted-foreground hover:bg-white/10 hover:text-foreground" onClick={onClose}>
          <span aria-hidden>× </span>閉じる
        </button>
      </div>
      {TABS.map((t) => (
        <div
          key={t.id}
          role="tabpanel"
          id={`${base}-${t.id}-panel`}
          aria-labelledby={`${base}-${t.id}`}
          hidden={tab !== t.id}
          className="min-h-0 flex-1 overflow-y-auto p-3"
        >
          {t.id === 'town' ? town : agent}
        </div>
      ))}
    </aside>
  );
}
