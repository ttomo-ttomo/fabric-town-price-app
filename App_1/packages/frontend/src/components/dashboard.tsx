import type { ReactNode } from 'react';

import { TownMap, type MapBar } from '@/components/town-map';
import type { TownHit } from '@/lib/search';
import type { BorderTown, LandPrices, Trace } from '@/lib/trace';

/**
 * 地図（主役・全幅）。左上に検索欄（overlay）、右にカード（card: 流域全体 or 関係をたどる）を重ねる。
 * カードは、右下の拡大・縮小ボタンにかからない高さまで（それより長いときは、カードの中だけ縦に動かせる）。町の点を押すと、その町が選ばれる。
 */
export function MapPanel({
  towns,
  town,
  land,
  trace,
  borders = null,
  bars = null,
  year = null,
  run,
  animate,
  onSelect,
  overlay,
  card,
  side,
}: {
  towns: TownHit[];
  town: TownHit | null;
  land?: LandPrices;
  trace: Trace | null;
  borders?: BorderTown[] | null;
  bars?: MapBar[] | null;
  year?: number | null;
  run: number;
  animate: boolean;
  onSelect: (t: TownHit) => void;
  overlay?: ReactNode;
  card?: ReactNode;
  /** 町を選んだときの右の黒い欄（specs/010）。あれば、地図と左右に並べ、card は重ねない */
  side?: ReactNode;
}) {
  const map = (
    <div className="relative min-w-0">
      {overlay && <div className="absolute left-2 top-2 z-[1100] w-[calc(100%-1rem)] max-w-xs">{overlay}</div>}
      {card && !side && (
        <div className="absolute right-2 top-2 z-[1050] max-h-[calc(max(70vh,480px)-6rem)] w-[22rem] max-w-[calc(100%-1rem)] overflow-y-auto rounded" data-testid="map-card">
          {card}
        </div>
      )}
      <TownMap towns={towns} selected={town} land={land} trace={trace} borders={borders} bars={bars} year={year} run={run} animate={animate} onSelect={onSelect} />
    </div>
  );
  return (
    <section aria-label="地図と関係をたどる" className={side ? 'grid gap-3 lg:grid-cols-[minmax(0,1fr)_clamp(24rem,38vw,34rem)]' : 'relative'} data-split={side ? 'true' : 'false'}>
      {map}
      {side && <div className="min-h-0 lg:h-[max(70vh,480px)]">{side}</div>}
    </section>
  );
}
