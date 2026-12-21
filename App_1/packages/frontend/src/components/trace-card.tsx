import { motion } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { YearBars } from '@/components/charts';
import { Help } from '@/components/help';
import { YearSlider } from '@/components/year-slider';
import { HIDDEN_AGE, int } from '@/lib/bands';
import { percent } from '@/lib/format';
import { FEW_NOTE, MIN_TX, dotColor } from '@/lib/price';
import { MAX_BORDER_NAMES, STEP_OF, delayOf, traceSummary, type PriceLine, type Trace } from '@/lib/trace';

/**
 * 関係をたどる（町を選んだときの右の黒い欄の「この町」のタブ。specs/010）。町を選ぶと、その町の 6 段が順に現れる（地図と同じ遅れ）。
 * 価格は数字・件数・25〜75% の幅を並べるだけで、比べる言葉を付けない（憲法 II）。5〜9 件は薄くして、件数が少ないことを添える。
 * year はスライドで選んだ年（段 4 の棒で、その年を強く塗る）。breaks は点の色の 5 段の区切り（接する町の点の色）。
 */
export function TraceCard({
  trace,
  animate,
  error = '',
  year = null,
  onYearChange,
  breaks = [],
  onReplay,
  onAsk,
}: {
  trace: Trace;
  animate: boolean;
  error?: string;
  year?: number | null;
  /** 段 4 の棒の下の年のスライドで、年を選んだとき（specs/013）。ないときはスライドを出さない */
  onYearChange?: (y: number) => void;
  breaks?: number[];
  onReplay: () => void;
  /** 「Data Agent に聞く →」を押したとき（Data Agent のタブへ。specs/010） */
  onAsk?: () => void;
}) {
  const { price, borders, stations, trades, people } = trace;
  const root = useRef<HTMLElement>(null);
  // 段 4 の棒が伸び始める時刻（カードを出した時刻から数える）。年ごとの件数の読み込みが遅れても、遅れを重ねない
  const [barsAt] = useState(() => Date.now() + (delayOf(STEP_OF.trades, animate) + 0.2) * 1000);
  // 段が現れたら、カードの中をその段まで送る（カードが地図の高さを超えるとき、後の段が隠れないように）
  useEffect(() => {
    if (!animate) return;
    const timers = [3, 4, 5, 6].map((n) =>
      setTimeout(() => {
        root.current?.querySelector(`[data-step="${n}"]`)?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      }, (delayOf(n, true) + 0.4) * 1000),
    );
    return () => timers.forEach(clearTimeout);
  }, [animate]);
  const dot = (median: number | null) => dotColor({ median }, breaks);
  return (
    <section ref={root} aria-label="関係をたどる" className="map-card rounded p-3 text-sm shadow-lg" data-animate={animate ? 'true' : 'false'}>
      <div className="flex items-center gap-1">
        <h3 className="text-xs font-semibold text-muted-foreground">
          関係をたどる
          <Help label="関係をたどるの説明">
            <span className="block">価格は、住宅用の取引（2016〜2026 年。調停・競売等と関係者間の取引、届け出が揃っていない四半期を除く）の中央値です。幅（25〜75%）は、価格を小さい順に並べて 25% と 75% に当たる値です。</span>
            <span className="mt-1 block">土地は ㎡単価、土地と建物は総額です。総額は、建物の広さや築年でも変わります。</span>
            <span className="mt-1 block">10 年で {MIN_TX} 件未満の町は、中央値が大きくぶれるので、価格を出さずに件数だけを書いています。5〜9 件は {FEW_NOTE}。</span>
            <span className="mt-1 block">境界で接する町と駅は、Ontology の関係（町 → 町、町 → 駅）の表を読んでいます。「接する町をまとめて」は、接する町の取引を合わせた中央値です。</span>
            <span className="mt-1 block">駅は、その町の取引に書かれた最寄駅です。「駅まで」は、取引に書かれた駅までの時間（分）の中央値です。</span>
          </Help>
        </h3>
        <button type="button" className="press ml-auto rounded border border-border px-2 py-0.5 text-xs hover:bg-hover" onClick={onReplay}>
          もう一度
        </button>
      </div>
      <p aria-live="polite" className="sr-only">
        {traceSummary(trace)}
      </p>

      <Step n={STEP_OF.town} animate={animate} label="町">
        <h4 className="text-base font-semibold text-slate-50">{trace.name}</h4>
      </Step>

      <Step n={STEP_OF.price} animate={animate} label="この町の価格" title="この町の価格">
        <Line line={price.land} dot={dot(price.land.stat?.median ?? null)} strong />
        <Line line={price.house} small />
      </Step>

      <Step n={STEP_OF.borders} animate={animate} label="接する町の価格" title="境界で接する町の価格（町 → 町）">
        <p>{borders.text}</p>
        {borders.towns && borders.towns.length > 0 && (
          <ul className="mt-0.5 text-xs tabular-nums" aria-label="接する町の価格">
            {borders.towns.slice(0, MAX_BORDER_NAMES).map((b) => (
              <li key={b.town.town_code} data-level={b.land.level} className={b.land.level === 'few' ? 'opacity-60' : undefined}>
                <span className="mr-1 inline-block h-2 w-2 rounded-full align-middle ring-1 ring-white/60" style={{ background: dot(b.land.median) }} />
                {b.text}
              </li>
            ))}
            {borders.towns.length > MAX_BORDER_NAMES && <li>ほか {borders.towns.length - MAX_BORDER_NAMES} 町</li>}
          </ul>
        )}
        <div className="mt-1">
          <Line line={borders.pooled} />
        </div>
      </Step>

      <Step n={STEP_OF.trades} animate={animate} label="取引件数" title="住宅用の取引の件数（2016〜2026 年）">
        <p>
          <span className="text-2xl font-semibold tabular-nums text-slate-50">{int(trades.total)}</span> 件
          <span className="ml-1 text-xs text-muted-foreground">
            （土地 {int(trades.land)}・土地と建物 {int(trades.house)}／全取引 {int(trades.all)} 件）
          </span>
        </p>
        {error && <p className="text-xs text-red-300">{error}</p>}
        {!error && trades.years === null && <p className="text-xs text-muted-foreground">年ごとの件数を読み込んでいます</p>}
        {trades.years && <YearBars years={trades.years} animate={animate} startAt={barsAt} highlight={year} />}
        {year !== null && onYearChange && <YearSlider year={year} onChange={onYearChange} />}
      </Step>

      <Step n={STEP_OF.stations} animate={animate} label="駅" title="駅（町 → 駅）">
        <p>{stations.text}</p>
        {stations.rows && stations.rows.length > 0 && (
          <ul className="mt-0.5 text-xs" aria-label="取引に出てくる駅">
            {stations.rows.map((r) => (
              <li key={r.name} className="tabular-nums">
                {r.text}
              </li>
            ))}
          </ul>
        )}
      </Step>

      <Step n={STEP_OF.people} animate={animate} label="住んでいる人" title="住んでいる人（2020 年）">
        <p className="tabular-nums">
          人口 {int(people.population)} 人・{int(people.households)} 世帯
        </p>
        <p className="tabular-nums">65 歳以上 {percent(people.share65)}</p>
        {people.hidden && <p className="text-xs text-muted-foreground">{HIDDEN_AGE}</p>}
      </Step>

      {/* 「Data Agent に聞く →」は町を選んだ時点で出す。段が順に出るのを待たせない（specs/010 research R7） */}
      {onAsk && (
        <button type="button" className="press mt-3 w-full rounded border border-white/25 px-2 py-1.5 text-left text-xs hover:bg-white/10" onClick={onAsk}>
          Data Agent に聞く →
        </button>
      )}
    </section>
  );
}

/** 価格の 1 行。5〜9 件は薄くして、件数が少ないことを添える。 */
function Line({ line, dot, strong = false, small = false }: { line: PriceLine; dot?: string; strong?: boolean; small?: boolean }) {
  return (
    <p data-level={line.stat?.level ?? 'loading'} className={`tabular-nums ${small ? 'mt-0.5 text-xs' : ''} ${strong ? 'text-slate-50' : ''}`}>
      <span className={line.few ? 'opacity-60' : undefined}>
        {dot && <span className="mr-1 inline-block h-2.5 w-2.5 rounded-full align-middle ring-1 ring-white/60" style={{ background: dot }} />}
        {line.text}
      </span>
      {line.few && <span className="ml-1 text-xs text-amber-200">{FEW_NOTE}</span>}
    </p>
  );
}

/** 段が入るときの曲線（強い ease-out。global.css の --ease-out と同じ） */
const EASE_OUT = [0.23, 1, 0.32, 1] as const;

function Step({ n, animate, label, title, children }: { n: number; animate: boolean; label: string; title?: string; children: ReactNode }) {
  return (
    <motion.section
      aria-label={label}
      data-step={n}
      className="mt-1.5 border-t border-border pt-1.5"
      initial={animate ? { opacity: 0, transform: 'translateY(6px)' } : { opacity: 0 }}
      animate={animate ? { opacity: 1, transform: 'translateY(0px)' } : { opacity: 1 }}
      transition={animate ? { delay: delayOf(n, true), duration: 0.3, ease: EASE_OUT } : { duration: 0.2, ease: 'easeOut' }}
    >
      {title && <h4 className="text-xs font-semibold text-muted-foreground">{title}</h4>}
      {children}
    </motion.section>
  );
}
