import { useEffect, useState } from 'react';

import { WAITING, WAIT_HINT } from '@/lib/agent';

/**
 * Data Agent の読み込み中の画面（specs/010 research R3）。選んだ町の点を中心に回る 3 つの点と、広がる波。
 * 送った質問と経過秒数を出す。進み具合は関数から届かないので、段階の名前や割合は出さない。
 * 動きを減らす設定では、CSS で動きを止める（global.css）。
 */
export function AgentLoading({ question, startedAt }: { question: string; startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  return (
    <section aria-label="回答を待っています" className="agent-loading flex flex-col items-center gap-2 py-5 text-center">
      <div className="agent-loader" aria-hidden data-testid="agent-loader">
        <span className="agent-wave" />
        <span className="agent-wave agent-wave-2" />
        <span className="agent-orbit">
          <i />
          <i />
          <i />
        </span>
        <span className="agent-core" />
      </div>
      <p role="status" className="text-sm text-foreground">
        {WAITING}
      </p>
      <p className="max-w-full break-words text-xs text-muted-foreground">「{question}」</p>
      <p className="text-xs tabular-nums text-muted-foreground" data-testid="agent-elapsed">
        経過 {seconds} 秒（{WAIT_HINT}）
      </p>
    </section>
  );
}
