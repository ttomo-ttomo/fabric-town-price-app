import { useEffect, useRef, useState } from 'react';

import { AgentLoading } from '@/components/agent-loading';
import { Help } from '@/components/help';
import { AI_NOTE, ASK_ERROR, MAX_QUESTION, SUGGESTIONS, askDataAgent, suggestionText, type AskResult } from '@/lib/agent';
import type { TownHit } from '@/lib/search';

/** その町の質問と回答の 1 件（specs/010 data-model.md 画面の状態.agentLog）。 */
type Entry = { id: number; question: string; state: 'waiting' | 'done' | 'failed'; answer: string; startedAt: number };

/**
 * Data Agent に聞く（右の欄の「Data Agent」のタブ。specs/010）。
 * 質問と回答を新しい順に並べ、待つ間は読み込み中の画面を出す。待つのは 1 件まで。
 * タブを替えても消えない（タブは隠すだけ）。町を選び直すと作り直されるので、前の町の質問と回答は残らない。消えたあとに届いた回答は捨てる。
 * onStart・onSettle は、タブの印（回答中・新しい回答）のために親へ知らせる。
 */
export function AskAgent({
  town,
  ask = askDataAgent,
  onStart,
  onSettle,
}: {
  town: TownHit;
  ask?: (townCode: string, question: string) => Promise<AskResult>;
  onStart?: () => void;
  onSettle?: () => void;
}) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [text, setText] = useState('');
  const live = useRef(true);
  const next = useRef(1);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  // 新しい質問を出したら、並びの先頭まで送る（欄の中が長いとき）
  const count = entries.length;
  useEffect(() => {
    if (count) top.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [count]);

  const busy = entries.some((e) => e.state === 'waiting');
  const send = (question: string) => {
    const q = question.trim();
    if (!q || q.length > MAX_QUESTION || busy) return;
    const id = next.current++;
    setEntries((list) => [{ id, question: q, state: 'waiting', answer: '', startedAt: Date.now() }, ...list]);
    onStart?.();
    const settle = (ok: boolean, answer: string) => {
      if (!live.current) return;
      setEntries((list) => list.map((e) => (e.id === id ? { ...e, state: ok ? 'done' : 'failed', answer } : e)));
      onSettle?.();
    };
    ask(town.town_code, q)
      .then((r) => settle(Boolean(r.ok && r.answer), r.ok && r.answer ? r.answer : ''))
      .catch(() => settle(false, ''));
  };

  return (
    <section aria-label="Data Agent に聞く" className="text-sm">
      <h3 className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
        Data Agent に聞く（{town.city_name} {town.town_name}）
        <Help label="Data Agent について">
          Fabric の Data Agent が、このアプリと同じ集計表（町の価格・接する町・駅・年ごとの件数）から答えます。個々の取引は見ていません。
        </Help>
      </h3>
      <div className="mt-2 flex flex-col items-start gap-1">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            disabled={busy}
            className="press rounded border border-white/25 px-2 py-0.5 text-left text-xs hover:bg-white/10 disabled:opacity-50"
            onClick={() => send(suggestionText(town.city_name, town.town_name, s))}
          >
            {s}
          </button>
        ))}
      </div>
      <form
        className="mt-2 flex gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <input
          aria-label="質問"
          maxLength={MAX_QUESTION}
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          placeholder={`質問を書く（${MAX_QUESTION} 字まで）`}
          className="min-w-0 flex-1 rounded border border-white/25 bg-transparent px-2 py-0.5 text-xs placeholder:text-muted-foreground"
        />
        <button type="submit" disabled={busy || !text.trim()} className="press rounded border border-white/25 px-2 py-0.5 text-xs hover:bg-white/10 disabled:opacity-50">
          送る
        </button>
      </form>
      <div ref={top} />
      <ol aria-label="質問と回答" className="mt-3 flex flex-col gap-3 border-t border-border pt-3">
        {entries.map((e) => (
          <li key={e.id} className="flex flex-col gap-1.5" data-state={e.state}>
            {e.state === 'waiting' ? (
              <AgentLoading question={e.question} startedAt={e.startedAt} />
            ) : (
              <div className="agent-answer flex flex-col gap-1.5">
                <p className="text-xs text-muted-foreground">質問: {e.question}</p>
                {e.state === 'done' ? (
                  <div className="rounded bg-white/5 p-2 text-xs">
                    <p className="text-amber-300">{AI_NOTE}</p>
                    <p className="mt-1 whitespace-pre-wrap text-foreground">{e.answer}</p>
                  </div>
                ) : (
                  <p role="alert" className="text-xs text-red-300">
                    {ASK_ERROR}
                  </p>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
