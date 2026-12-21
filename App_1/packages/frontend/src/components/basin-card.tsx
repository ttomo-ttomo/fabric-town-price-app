import { Help } from '@/components/help';
import { int } from '@/lib/bands';
import { FEW_NOTE, MIN_TX, statOf } from '@/lib/price';
import { KIND_HOUSE, KIND_LAND, type BasinPriceRow } from '@/lib/search';
import { houseLine, landLine } from '@/lib/trace';

/**
 * 町を選ぶ前のカード（流域全体。動かない）。住宅用の土地の ㎡単価の中央値と、参考の土地と建物の総額の中央値（specs/008）。
 * 数字は Lakehouse で計算した表（BasinPrice）をそのまま書く。
 */
export function BasinCard({ rows }: { rows: BasinPriceRow[] }) {
  const landRow = rows.find((r) => r.kind === KIND_LAND);
  const houseRow = rows.find((r) => r.kind === KIND_HOUSE);
  const land = landLine(statOf(landRow));
  const house = houseLine(statOf(houseRow), null);
  return (
    <section aria-label="流域全体" className="map-card rounded p-3 text-sm shadow-lg">
      <h3 className="text-xs font-semibold text-muted-foreground">
        流域全体（2016〜2026 年）
        <Help label="流域全体の説明">
          <span className="block">価格は、住宅用の取引の中央値です。土地は「今後の利用目的」が「住宅」、土地と建物は建物の「用途」が「住宅」だけを数えています（共同住宅・店舗併用・空欄は数えません）。調停・競売等と関係者間の取引、届け出が揃っていない四半期は外しています。</span>
          <span className="mt-1 block">幅（25〜75%）は、価格を小さい順に並べて 25% と 75% に当たる値です。土地と建物の総額は、建物の広さや築年でも変わります。</span>
          <span className="mt-1 block">土地の取引がある町は {int(landRow?.n_towns)} 町です。町ごとの価格は、10 年で {MIN_TX} 件以上の町だけ出します（5〜9 件は {FEW_NOTE}）。</span>
        </Help>
      </h3>
      <p className="mt-1 font-semibold tabular-nums text-slate-50">{land.text}</p>
      <p className="mt-1 text-xs tabular-nums">{house.text.replace('参考: 土地と建物', '参考: 住宅用の土地と建物')}</p>
      <p className="mt-3 text-sm font-semibold text-slate-50">地図で町を押すと、その町と接する町の価格が出ます</p>
    </section>
  );
}
