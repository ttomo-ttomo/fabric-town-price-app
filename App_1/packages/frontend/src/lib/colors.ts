/** 図の色。dataviz の検証済みパレット（明るい面）から。カテゴリは先頭の 3 色（全組み合わせで検証済み）、順序のあるもの（価格の 5 段）は青の 1 色相。 */
export const SERIES = {
  blue: '#257de0',
  orange: '#f47230',
  aqua: '#00b894',
} as const;

/** 境界で接する町（Ontology の町 → 町）の線。価格の青と分かれる橙（検証済みパレットの 2 色目）。specs/007 */
export const BORDER_COLOR = SERIES.orange;

/**
 * 地図の町の点（住宅用の土地の ㎡単価の中央値の 5 段）。青の 1 色相の濃淡（dataviz の青の 250・350・500・600・700。--ordinal で検証済み）。
 * 段に「安い」「高い」の名前は付けず、凡例に金額の範囲だけを書く（specs/008）。
 */
export const PRICE_RAMP = ['#84b9f3', '#519ced', '#2370cd', '#1757ac', '#0e3d7e'] as const;
/** 住宅用の土地の取引が 5 件未満で、価格を出さない町の点。 */
export const NO_PRICE = '#a3a3a3';
/** 地図の件数の棒（価格の青と分ける、文字に近い灰色）。棒の数字は棒の上に書く。 */
export const COUNT_COLOR = '#525252';
