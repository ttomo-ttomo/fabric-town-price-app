/**
 * 地図の寄せ方（specs/010 research R2）。選んだ町と境界で接する町（中心点）が、点の右上に出る棒・数字と、左上の検索欄に
 * 隠れずに入る、いちばん大きい縮尺に寄せる。地図（Leaflet）から外して、試験できるようにする。
 */
export type LatLon = [number, number];

/** 左上の検索欄の高さの目安（px）。 */
export const SEARCH_PX = 56;
/** 点の右上に出る棒と数字の、高さと幅の目安（px）。 */
export const BAR_UP_PX = 56;
export const BAR_RIGHT_PX = 48;
/** 地図の縁からの余白（px）。 */
export const EDGE_PX = 16;
/** 点が町だけのときの縮尺と、寄せるときの上限。 */
export const TOWN_ZOOM = 15;
export const MAX_ZOOM = 16;

export type FitPlan =
  | { kind: 'view'; center: LatLon; zoom: number }
  | { kind: 'bounds'; points: LatLon[]; paddingTopLeft: [number, number]; paddingBottomRight: [number, number]; maxZoom: number };

/** 寄せ方を決める。others は接する町の中心点（関係の表が届く前は空）。 */
export function fitPlan(center: LatLon, others: LatLon[]): FitPlan {
  if (others.length === 0) return { kind: 'view', center, zoom: TOWN_ZOOM };
  return {
    kind: 'bounds',
    points: [center, ...others],
    paddingTopLeft: [EDGE_PX, SEARCH_PX + EDGE_PX + BAR_UP_PX],
    paddingBottomRight: [EDGE_PX + BAR_RIGHT_PX, EDGE_PX],
    maxZoom: MAX_ZOOM,
  };
}
