import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';

import { BORDER_COLOR, COUNT_COLOR, NO_PRICE, PRICE_RAMP } from '@/lib/colors';
import { toNum } from '@/lib/format';
import { fitPlan, type LatLon } from '@/lib/map-fit';
import { breakLabels, dotColor, manPerM2, statOf, type PriceStat } from '@/lib/price';
import type { TownHit } from '@/lib/search';
import { STEP_OF, delayOf, staggerDelay, type BorderTown, type LandPrices, type Trace } from '@/lib/trace';

/** 棒の高さの上限（px）。 */
const BAR_PX = 34;

/**
 * 地図の棒の 1 町分。count はスライドで選んだ年の住宅用の取引の件数、max は表示中の町の 2016〜2026 年の最大件数（目盛り。年を動かしても変えない）、
 * price は住宅用の土地の価格（10 年。棒にはせず、棒の上の数字だけ。specs/009）。
 */
export type MapBar = { town: TownHit; label: string; count: number; max: number; price: PriceStat; self: boolean };

function at(t: Pick<TownHit, 'center_lat' | 'center_lon'> | null | undefined): LatLon | null {
  const lat = toNum(t?.center_lat);
  const lon = toNum(t?.center_lon);
  return lat === null || lon === null ? null : [lat, lon];
}

/** 線・輪の SVG に、段の遅れを付ける（CSS のアニメーションの開始を遅らせる）。 */
function delay(layer: L.Path, seconds: number) {
  const el = layer.getElement() as SVGElement | undefined;
  if (!el) return;
  el.setAttribute('pathLength', '1');
  el.style.animationDelay = `${seconds}s`;
}

/**
 * 地図（主役）。町は中心の点だけで、点の色は住宅用の土地の ㎡単価の中央値（10 年）の 5 段。5 件未満の町は灰色の小さい点（specs/008）。
 * 町を選ぶと、たどる層（SVG）に、選んだ町の輪（段 1・2）→ 境界で接する町への線（段 3）→ 選んだ町と接する町の棒（段 4: 件数の棒 1 本と、棒の上の価格の数字）が、段の順に現れる。
 * 接する町と年ごとの件数は、町を選んでから読む表なので、届いたときに段の時刻に合わせて足す（ほかの層は描き直さない）。
 * 年のスライドを動かすと、棒だけを描き直す（伸びる動きは付けない）。run が変わると（もう一度）、最初から流す。動きを減らす設定では、すぐ最後の状態を出す。
 */
export function TownMap({
  towns,
  selected,
  land = EMPTY_LAND,
  trace = null,
  borders = null,
  bars = null,
  year = null,
  run = 0,
  animate = true,
  onSelect,
}: {
  towns: TownHit[];
  selected: TownHit | null;
  land?: LandPrices;
  trace?: Trace | null;
  /** 段 3 の接する町（読み込み中は null） */
  borders?: BorderTown[] | null;
  /** 段 4 の棒（読み込み中は null） */
  bars?: MapBar[] | null;
  year?: number | null;
  run?: number;
  animate?: boolean;
  onSelect: (t: TownHit) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const points = useRef<L.LayerGroup | null>(null);
  const traceLayer = useRef<L.LayerGroup | null>(null);
  const borderLayer = useRef<L.LayerGroup | null>(null);
  const barLayer = useRef<L.LayerGroup | null>(null);
  /** たどる層を描き始めた時刻（後から届く層の遅れを、ここから数える） */
  const startedAt = useRef(0);
  /** 棒を伸ばした町と回（スライドで描き直すときは伸ばさない） */
  const grown = useRef('');
  const svg = useRef<L.Renderer | null>(null);
  const pick = useRef(onSelect);
  /** 最後に寄せた点（選んだ町と、接する町）。地図の大きさが変わったら、これで寄せ直す（specs/010） */
  const lastFit = useRef<{ center: LatLon; others: LatLon[] } | null>(null);

  useEffect(() => {
    pick.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    if (!el.current || map.current) return;
    // 拡大・縮小の「＋」「−」は、左上の検索欄に隠れて押せなくなるので、右下へ置く
    const m = L.map(el.current, { preferCanvas: true, zoomControl: false }).setView([35.2, 136.9], 11);
    L.control.zoom({ position: 'bottomright' }).addTo(m);
    L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', {
      attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html">国土地理院</a>',
      maxZoom: 18,
    }).addTo(m);
    points.current = L.layerGroup().addTo(m);
    // たどる線と輪は、点の上の専用の pane に SVG で描く（CSS で線を伸ばすため。2,000 を超える点は canvas のまま）。棒はその上
    m.createPane('trace').style.zIndex = '450';
    m.createPane('bars').style.zIndex = '460';
    svg.current = L.svg({ pane: 'trace' });
    traceLayer.current = L.layerGroup().addTo(m);
    borderLayer.current = L.layerGroup().addTo(m);
    barLayer.current = L.layerGroup().addTo(m);
    map.current = m;
    // 地図の大きさが変わったら（左右に分かれたとき・窓の大きさを変えたとき）、同じ点で寄せ直す（specs/010 research R2）
    let size = `${el.current.clientWidth}x${el.current.clientHeight}`;
    const box = el.current;
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      const now = `${box.clientWidth}x${box.clientHeight}`;
      if (now === size) return;
      size = now;
      m.invalidateSize({ animate: false });
      if (lastFit.current) fit(m, lastFit.current.center, lastFit.current.others, false);
    });
    ro?.observe(box);
    return () => {
      ro?.disconnect();
      m.remove();
      map.current = null;
    };
  }, []);

  // 町の中心の点（色は価格の 5 段。5 件未満は灰色の小さい点。5〜9 件は少し薄く）
  useEffect(() => {
    const g = points.current;
    if (!g) return;
    g.clearLayers();
    for (const t of towns) {
      const p = at(t);
      if (!p) continue;
      const on = selected?.town_code === t.town_code;
      const s = statOf(land.byTown.get(t.town_code));
      const priced = s.median !== null;
      L.circleMarker(p, {
        radius: on ? 9 : priced ? 4.5 : 2.5,
        weight: on ? 3 : 0.8,
        color: on ? '#000' : '#fff',
        fillColor: dotColor(s, land.breaks),
        fillOpacity: priced ? (s.level === 'few' ? 0.65 : 0.95) : 0.55,
      })
        .bindTooltip(`${t.city_name} ${t.town_name}・${priced ? `${manPerM2(s.median)}（${s.n} 件）` : `住宅用の土地 ${s.n} 件`}`)
        .on('click', () => pick.current(t))
        .addTo(g);
    }
  }, [towns, selected, land]);

  // たどる層: 選んだ町の輪（段 1）と、価格の段の色の輪（段 2）と名前。町に寄る
  useEffect(() => {
    const g = traceLayer.current;
    const m = map.current;
    const renderer = svg.current;
    if (!g || !m || !renderer) return;
    g.clearLayers();
    startedAt.current = Date.now();
    const c = at(trace?.town);
    if (!trace || !c) {
      lastFit.current = null;
      return;
    }
    const motion = animate ? 'trace-animate' : 'trace-still';
    const pulse = L.circleMarker(c, { renderer, pane: 'trace', radius: 14, weight: 3, color: '#111', fillOpacity: 0, interactive: false, className: `trace-pulse ${motion}` }).addTo(g);
    delay(pulse, delayOf(STEP_OF.town, animate));
    const color = trace.price.band === null ? NO_PRICE : PRICE_RAMP[trace.price.band];
    const glow = L.circleMarker(c, { renderer, pane: 'trace', radius: 12, weight: 4, color, fillOpacity: 0, interactive: false, className: `trace-glow ${motion}` }).addTo(g);
    delay(glow, delayOf(STEP_OF.price, animate));
    const span = document.createElement('span');
    span.className = 'selected-town-label';
    span.textContent = trace.town.town_name;
    L.marker(c, { icon: L.divIcon({ className: 'selected-town-label-wrap', html: span, iconSize: [0, 0] }), interactive: false, keyboard: false, pane: 'trace' }).addTo(g);
    lastFit.current = { center: c, others: [] };
    fit(m, c, [], animate);
  }, [trace, run, animate]);

  // 段 3: 境界で接する町（橙の実線と輪）。届くのが段 3 より遅いときは、すぐ引く。選んだ町と接する町が全部入るように寄せ直す（拡大も縮小も。specs/010）
  useEffect(() => {
    const g = borderLayer.current;
    const m = map.current;
    const renderer = svg.current;
    if (!g || !m || !renderer) return;
    g.clearLayers();
    const c = at(trace?.town);
    if (!trace || !c || !borders) return;
    const motion = animate ? 'trace-animate' : 'trace-still';
    const left = Math.max(0, delayOf(STEP_OF.borders, animate) - (Date.now() - startedAt.current) / 1000);
    const pts: LatLon[] = [];
    borders.forEach((b, i) => {
      const p = at(b.town);
      if (!p) return;
      pts.push(p);
      const line = L.polyline([c, p], { renderer, pane: 'trace', color: BORDER_COLOR, weight: 3, opacity: 0.9, interactive: false, className: `trace-line ${motion}` }).addTo(g);
      line.getElement()?.setAttribute('data-trace', 'border');
      line.getElement()?.setAttribute('data-town', b.town.town_code);
      delay(line, left + (animate ? staggerDelay(i, borders.length) : 0));
      const ring = L.circleMarker(p, { renderer, pane: 'trace', radius: 8, weight: 3, color: BORDER_COLOR, fillOpacity: 0, className: `trace-glow ${motion}` })
        .bindTooltip(`境界で接する町: ${b.text}`)
        .on('click', () => pick.current(b.town))
        .addTo(g);
      delay(ring, left + (animate ? staggerDelay(i, borders.length) + 0.3 : 0));
    });
    if (pts.length) {
      lastFit.current = { center: c, others: pts };
      fit(m, c, pts, animate);
    }
  }, [trace, borders, run, animate]);

  // 段 4: 選んだ町と接する町の棒（選んだ年の件数）と、棒の上の土地の ㎡単価の中央値。スライドで描き直すときは伸ばさない
  useEffect(() => {
    const g = barLayer.current;
    if (!g) return;
    g.clearLayers();
    if (!trace || !bars) return;
    const key = `${trace.town.town_code}-${run}`;
    const grow = animate && grown.current !== key;
    grown.current = key;
    const left = grow ? Math.max(0, delayOf(STEP_OF.trades, true) - (Date.now() - startedAt.current) / 1000) : 0;
    bars.forEach((b, i) => {
      const p = at(b.town);
      if (!p) return;
      const box = barIcon(b, grow ? left + staggerDelay(i, bars.length) : null, year);
      L.marker(p, { icon: L.divIcon({ className: 'map-bars-wrap', html: box, iconSize: [0, 0] }), pane: 'bars', keyboard: false })
        .bindTooltip(`${b.label}・${year ?? ''} 年の住宅用の取引 ${b.count} 件・${b.price.median === null ? `住宅用の土地 ${b.price.n} 件（価格なし）` : `土地 ${manPerM2(b.price.median)}（${b.price.n} 件）`}`)
        .on('click', () => pick.current(b.town))
        .addTo(g);
    });
  }, [trace, bars, year, run, animate]);

  const labels = breakLabels(land.breaks);
  return (
    <div>
      <div ref={el} role="region" aria-label="地図" className="h-[70vh] min-h-[480px] w-full rounded border border-border" />
      <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground" aria-label="凡例">
        <li>町の点（住宅用の土地 ㎡単価の中央値・2016〜2026 年）:</li>
        {labels.map((l, i) => (
          <li key={l} data-price-band={i}>
            <span className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: PRICE_RAMP[i] }} />
            {l}
          </li>
        ))}
        <li data-price-band="none">
          <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: NO_PRICE }} />
          住宅用の土地の取引が 5 件未満
        </li>
        <li className="ml-1">
          <span className="mr-1 inline-block h-1 w-4 align-middle" style={{ background: BORDER_COLOR }} />
          境界で接する町
        </li>
        <li>
          棒（選んだ町と接する町）:
          <span className="mx-1 inline-block h-2.5 w-1.5 align-middle" style={{ background: COUNT_COLOR }} />
          住宅用の取引の件数（選んだ年）<span className="ml-2">棒の上の数字: 土地の ㎡単価の中央値（10 年・万円）</span>
        </li>
      </ul>
    </div>
  );
}

const EMPTY_LAND: LandPrices = { byTown: new Map(), breaks: [] };

/**
 * 1 町分の棒（件数の 1 本）。高さは、表示中の町の 10 年の最大件数（b.max）に合わせる。件数は棒の右、価格は棒の上の数字。
 * 価格は 5 件未満なら「—」、5〜9 件は薄く（data-few）。2026 年（未確定）の棒は薄く。
 */
function barIcon(b: MapBar, growAt: number | null, year: number | null): HTMLElement {
  const box = document.createElement('div');
  box.className = `map-bars${b.self ? ' map-bars-self' : ''}`;
  box.setAttribute('data-town', b.town.town_code);
  const price = document.createElement('span');
  price.className = 'map-bar-price';
  price.textContent = b.price.median === null ? '—' : `${(b.price.median / 10000).toFixed(1)}万`;
  if (b.price.level === 'few') price.setAttribute('data-few', '');
  const row = document.createElement('span');
  row.className = 'map-bar-row';
  const fill = document.createElement('span');
  fill.setAttribute('data-bar', 'count');
  fill.className = `map-bar${growAt === null ? '' : ' trace-bar'}`;
  fill.style.height = `${Math.max(2, (b.count / Math.max(1, b.max)) * BAR_PX)}px`;
  fill.style.background = COUNT_COLOR;
  fill.style.opacity = year === 2026 ? '0.45' : '1';
  if (growAt !== null) fill.style.animationDelay = `${growAt}s`;
  const num = document.createElement('span');
  num.className = 'map-bar-num';
  num.textContent = `${b.count}`;
  row.append(fill, num);
  box.append(price, row);
  return box;
}

/** 選んだ町と接する町が、棒と検索欄に隠れずに入るように寄る（lib/map-fit.ts）。接する町がなければ、町に寄る。 */
function fit(m: L.Map, center: LatLon, others: LatLon[], animate: boolean) {
  const plan = fitPlan(center, others);
  if (plan.kind === 'view') m.setView(plan.center, plan.zoom, { animate });
  else m.fitBounds(L.latLngBounds(plan.points), { paddingTopLeft: plan.paddingTopLeft, paddingBottomRight: plan.paddingBottomRight, maxZoom: plan.maxZoom, animate });
}
