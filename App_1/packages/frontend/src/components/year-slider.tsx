/** 年のスライドで選べる範囲と、既定の年（specs/008）。2026 年は届け出が揃っていない四半期を除いた件数（未確定）。 */
export const YEAR_MIN = 2016;
export const YEAR_MAX = 2026;
export const YEAR_DEFAULT = 2025;
export const PROVISIONAL_YEAR = 2026;

/**
 * 年のスライド（「この町」の 4 段目の棒の下。町を選んだときだけ出す。specs/013）。変わるのは、地図の件数の棒と、カードの年ごとの件数の棒の強調だけ。価格は 10 年まとめた値で、変わらない。
 */
export function YearSlider({ year, onChange }: { year: number; onChange: (y: number) => void }) {
  return (
    <section aria-label="年のスライド" className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <label htmlFor="year" className="text-xs text-muted-foreground">
        件数の年
      </label>
      <input
        id="year"
        type="range"
        aria-label="年"
        min={YEAR_MIN}
        max={YEAR_MAX}
        step={1}
        value={year}
        onChange={(e) => onChange(Number(e.target.value))}
        className="min-w-32 flex-1"
      />
      <output htmlFor="year" className="font-semibold tabular-nums">
        {year} 年
      </output>
      {year === PROVISIONAL_YEAR && <span className="text-xs text-muted-foreground">2026 年は未確定（届け出が揃っていない四半期を除いた件数）</span>}
      <span className="w-full text-xs text-muted-foreground">地図の件数の棒と、カードの年ごとの件数の棒が変わります。価格は 2016〜2026 年をまとめた値で、変わりません。</span>
    </section>
  );
}
