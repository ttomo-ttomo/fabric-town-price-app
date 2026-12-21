import { staggerDelay } from '@/lib/trace';
import { useState } from 'react';

import { type YearPoint } from '@/lib/bands';
import { SERIES } from '@/lib/colors';

/**
 * 町の年ごとの住宅用の取引（小さな棒。左から順に伸びる）。未確定の年は薄く。町パネル（改修前）から移した。
 * startAt は伸び始める時刻（ミリ秒）。棒を出した時点で過ぎていれば、すぐ伸びる。
 * highlight は年のスライドで選んだ年（specs/008）。その年を強く塗り、ほかの年は薄くする。
 */
export function YearBars({ years, animate = false, startAt = 0, highlight = null }: { years: YearPoint[]; animate?: boolean; startAt?: number; highlight?: number | null }) {
  const [delay] = useState(() => Math.max(0, (startAt - Date.now()) / 1000));
  // 年ごとの表は取引のない年も 0 件の行を持つ（specs/009 research R10）。すべて 0 件なら、棒は出さない
  if (years.every((y) => y.nRes === 0)) return <p className="text-xs text-muted-foreground">住宅用の取引はありません。</p>;
  const max = Math.max(1, ...years.map((y) => y.nRes));
  return (
    <figure className="mt-1">
      <div className="flex h-10 items-end gap-0.5" role="img" aria-label={`年ごとの住宅用の取引: ${years.map((y) => `${y.year} 年 ${y.nRes} 件`).join('、')}`}>
        {years.map((y, i) => (
          <span
            key={y.year}
            data-year={y.year}
            data-selected={highlight === y.year ? 'true' : undefined}
            className={`flex-1 rounded-t ${animate ? 'trace-bar' : ''} ${highlight === y.year ? 'ring-1 ring-white' : ''}`}
            title={`${y.year} 年 ${y.nRes} 件${y.provisional ? '（未確定）' : ''}`}
            style={{
              height: `${(y.nRes / max) * 100}%`,
              minHeight: y.nRes > 0 ? 2 : 0,
              background: SERIES.blue,
              opacity: (y.provisional ? 0.35 : 1) * (highlight === null || highlight === y.year ? 1 : 0.45),
              animationDelay: animate ? `${delay + staggerDelay(i, years.length)}s` : undefined,
            }}
          />
        ))}
      </div>
      <figcaption className="flex justify-between text-[10px] text-muted-foreground">
        <span>{years[0].year}</span>
        <span>{years.some((y) => y.provisional) ? '薄い棒は未確定' : ''}</span>
        <span>{years[years.length - 1].year}</span>
      </figcaption>
    </figure>
  );
}
