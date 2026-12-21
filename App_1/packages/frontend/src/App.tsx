import { useReducedMotion } from "framer-motion";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { AskAgent } from "@/components/ask-agent";
import { BasinCard } from "@/components/basin-card";
import { MapPanel } from "@/components/dashboard";
import { Help } from "@/components/help";
import { SignIn } from "@/components/sign-in";
import type { MapBar } from "@/components/town-map";
import { SidePanel, type AgentMark, type PanelTab } from "@/components/side-panel";
import { TraceCard } from "@/components/trace-card";
import { YEAR_DEFAULT } from "@/components/year-slider";
import { useAuth } from "@/lib/auth";
import { yearPoints, type YearPoint } from "@/lib/bands";
import { toNum } from "@/lib/format";
import { MIN_TX, quintiles, statOf } from "@/lib/price";
import {
  MIN_QUERY,
  loadBasinPrices,
  loadLandPrices,
  loadMapTowns,
  loadTownRelations,
  loadTownYears,
  loadTownYearsFor,
  searchTowns,
  type BasinPriceRow,
  type TownHit,
} from "@/lib/search";
import { buildTrace, type LandPrices, type RelationsState } from "@/lib/trace";

const TITLE = "町と、接する町の、住宅の取引価格";
const PROCESSOR = "fabric-town-price-app（GitHub: ttomo-ttomo）";
const LOAD_ERROR = "読み込めませんでした。時間をおいて、もう一度お試しください。";
const EMPTY_LAND: LandPrices = { byTown: new Map(), breaks: [] };

/** 全町の住宅用の土地の価格（点の色）と、流域全体の価格（町を選ぶ前から出す）。 */
function usePrices() {
  const [land, setLand] = useState<LandPrices>(EMPTY_LAND);
  const [basin, setBasin] = useState<BasinPriceRow[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    const fail = () => live && setError(LOAD_ERROR);
    loadLandPrices()
      .then((rows) => {
        if (!live) return;
        // 点の色の 5 段の区切り: 5 件以上の町の中央値の分位（画面で計算する。表が変わっても、凡例と色が食い違わない）
        const medians = rows.flatMap((r) => ((toNum(r.n_tx) ?? 0) >= MIN_TX && toNum(r.median) !== null ? [toNum(r.median)!] : []));
        setLand({ byTown: new Map(rows.map((r) => [r.town_code, r])), breaks: quintiles(medians) });
      })
      .catch(fail);
    loadBasinPrices().then((r) => live && setBasin(r)).catch(fail);
    return () => {
      live = false;
    };
  }, []);
  return { land, basin, error };
}

/** 選んだ町の年ごとの住宅用の取引。町が変わったら、前の町の結果は使わない。 */
function useTownYears(code: string) {
  const [state, setState] = useState<{ code: string; years: YearPoint[] | null; error: string }>({ code: "", years: null, error: "" });
  useEffect(() => {
    if (!code) return;
    let live = true;
    loadTownYears(code)
      .then((rows) => live && setState({ code, years: yearPoints(rows), error: "" }))
      .catch(() => live && setState({ code, years: null, error: LOAD_ERROR }));
    return () => {
      live = false;
    };
  }, [code]);
  return state.code === code ? state : { code, years: null, error: "" };
}

/** 選んだ町の Ontology の関係（接する町・駅）と、その町の価格。町が変わったら、前の町の結果は使わない。 */
function useTownRelations(code: string): RelationsState {
  const [state, setState] = useState<{ code: string } & RelationsState>({ code: "", rows: null, error: "" });
  useEffect(() => {
    if (!code) return;
    let live = true;
    loadTownRelations(code)
      .then((rows) => live && setState({ code, rows, error: "" }))
      .catch(() => live && setState({ code, rows: null, error: LOAD_ERROR }));
    return () => {
      live = false;
    };
  }, [code]);
  return state.code === code ? state : { rows: null, error: "" };
}

/** 選んだ町と接する町の、年ごとの住宅用の取引の件数（地図の件数の棒）。町 → 年 → 件数。 */
function useAreaYears(key: string, codes: string[] | null) {
  const [state, setState] = useState<{ key: string; byTown: Map<string, Map<number, number>> | null }>({ key: "", byTown: null });
  useEffect(() => {
    if (!codes) return;
    let live = true;
    loadTownYearsFor(codes)
      .then((rows) => {
        if (!live) return;
        const byTown = new Map<string, Map<number, number>>();
        for (const r of rows) {
          const y = toNum(r.trade_year);
          if (y === null) continue;
          const m = byTown.get(r.town_code) ?? new Map<number, number>();
          m.set(y, (m.get(y) ?? 0) + (toNum(r.n_res) ?? 0));
          byTown.set(r.town_code, m);
        }
        setState({ key, byTown });
      })
      .catch(() => live && setState({ key, byTown: new Map() }));
    return () => {
      live = false;
    };
    // codes は key から決まる（key が同じなら同じ町の組）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state.key === key ? state.byTown : null;
}

/** サインインしていない間は、見出し・注意書き・出典とサインインの欄だけ。データは読まない（specs/009）。 */
export default function App() {
  const auth = useAuth();
  if (auth.status === "signedIn") return <Main />;
  return (
    <main className="mx-auto max-w-7xl p-4 text-foreground">
      <h1 className="text-xl font-semibold">{TITLE}</h1>
      <Notice />
      <SignIn status={auth.status} error={auth.error} onSignIn={auth.signIn} />
      <Sources />
    </main>
  );
}

function Main() {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<TownHit[]>([]);
  const [closed, setClosed] = useState(false);
  const [active, setActive] = useState(-1);
  const [town, setTown] = useState<TownHit | null>(null);
  const [error, setError] = useState("");
  const [mapTowns, setMapTowns] = useState<TownHit[]>([]);
  const listId = useId();
  const typed = query.trim().length >= MIN_QUERY;
  const prices = usePrices();
  const land = prices.land;
  const code = town?.town_code ?? "";
  const townYears = useTownYears(code);
  const relations = useTownRelations(code);
  const animate = !(useReducedMotion() ?? false);
  const [run, setRun] = useState(0);
  const [year, setYear] = useState(YEAR_DEFAULT);
  // 右の黒い欄のタブと、Data Agent のタブの印（specs/010 data-model.md 画面の状態.panelTab・画面の状態.agentMark）
  const [tab, setTab] = useState<PanelTab>("town");
  const [mark, setMark] = useState<AgentMark>(null);
  const tabNow = useRef<PanelTab>("town");
  const selectTab = (t: PanelTab) => {
    tabNow.current = t;
    setTab(t);
    if (t === "agent") setMark((m) => (m === "busy" ? m : null));
  };
  // 地図の輪は、関係の表の読み込みを待たずに流す（届いても描き直さない。接する町の線と棒は、届いたときに足す）
  const trace = useMemo(() => (town ? buildTrace(town, mapTowns, land, null) : null), [town, mapTowns, land]);
  const cardTrace = useMemo(
    () => (town ? buildTrace(town, mapTowns, land, townYears.years, relations) : null),
    [town, mapTowns, land, townYears.years, relations],
  );
  // 地図の接する町は、関係の表が届いたときだけ作り直す（年ごとの件数が後から届いても、線を引き直さない）
  const borders = useMemo(
    () => (town && relations.rows ? buildTrace(town, mapTowns, land, null, relations).borders.towns : null),
    [town, mapTowns, land, relations],
  );
  const areaCodes = useMemo(() => (town && borders ? [town.town_code, ...borders.map((b) => b.town.town_code)] : null), [town, borders]);
  const areaYears = useAreaYears(areaCodes ? `${areaCodes.join(",")}` : "", areaCodes);
  // 段 4 の棒: 選んだ町と接する町。件数はスライドの年、価格は 10 年（年で変わらない）
  const bars = useMemo<MapBar[] | null>(() => {
    if (!town || !borders || !areaYears) return null;
    const count = (c: string) => areaYears.get(c)?.get(year) ?? 0;
    // 目盛り: 表示中の町の 2016〜2026 年の最大件数（年を動かしても変えない。specs/009）
    const max = Math.max(1, ...[...areaYears.values()].flatMap((m) => [...m.values()]));
    return [
      { town, label: town.town_name, count: count(town.town_code), max, price: statOf(land.byTown.get(town.town_code)), self: true },
      ...borders.map((b) => ({ town: b.town, label: b.label, count: count(b.town.town_code), max, price: b.land, self: false })),
    ];
  }, [town, borders, areaYears, year, land]);

  useEffect(() => {
    let live = true;
    loadMapTowns()
      .then((t) => live && setMapTowns(t))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (query.trim().length < MIN_QUERY) return;
    let live = true;
    const t = setTimeout(() => {
      searchTowns(query)
        .then((r) => live && (setHits(r), setActive(-1), setError("")))
        .catch(
          () =>
            live &&
            setError(
              "検索できませんでした。時間をおいて、もう一度お試しください。",
            ),
        );
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query]);

  const showList = !town && typed && !closed && hits.length > 0;
  const choose = (h: TownHit) => {
    setTown(h);
    setActive(-1);
    selectTab("town");
    setMark(null);
  };
  // 「閉じる」: 町の選択と検索欄を空にして、町を選ぶ前の並びに戻る（specs/010）
  const close = () => {
    setTown(null);
    setQuery("");
    setHits([]);
    setActive(-1);
    selectTab("town");
    setMark(null);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setClosed(true);
      setActive(-1);
      return;
    }
    if (!showList) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % hits.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i <= 0 ? hits.length - 1 : i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(hits[active >= 0 ? active : 0]);
    }
  };

  const search = (
    <div>
      <label htmlFor="q" className="sr-only">
        町名で探す
      </label>
      <input
        id="q"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          showList && active >= 0 ? `${listId}-${active}` : undefined
        }
        className="block w-full rounded border border-border bg-background p-2 text-sm shadow"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setTown(null);
          setClosed(false);
        }}
        onKeyDown={onKeyDown}
        placeholder="町名で探す（例: 新川、2 文字以上）"
        autoComplete="off"
      />
      {error && (
        <p
          role="alert"
          className="mt-1 rounded bg-card p-1 text-sm text-red-700"
        >
          {error}
        </p>
      )}
      {showList && (
        <ul
          id={listId}
          className="mt-1 max-h-56 divide-y overflow-auto rounded border border-border bg-card shadow"
          aria-label="候補"
        >
          {hits.map((h, i) => (
            <li key={h.id}>
              <button
                type="button"
                id={`${listId}-${i}`}
                tabIndex={-1}
                aria-current={i === active ? "true" : undefined}
                className={`w-full p-2 text-left text-sm hover:bg-hover ${i === active ? "bg-hover" : ""}`}
                onClick={() => choose(h)}
              >
                {h.city_name} {h.town_name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {!town && typed && !closed && hits.length === 0 && !error && (
        <p className="mt-1 rounded bg-card p-1 text-sm text-muted-foreground">
          見つかりませんでした。
        </p>
      )}
    </div>
  );

  // 町を選ぶ前は、流域全体のカードを地図に重ねる。町を選んだら、地図の右に黒い欄（specs/010）
  const card = !cardTrace && prices.basin ? <BasinCard rows={prices.basin} /> : null;
  const side = cardTrace ? (
    <SidePanel
      tab={tab}
      onTab={selectTab}
      mark={mark}
      onClose={close}
      town={<TraceCard key={`${cardTrace.town.town_code}-${run}`} trace={cardTrace} animate={animate} error={townYears.error} year={year} onYearChange={setYear} breaks={land.breaks} onReplay={() => setRun((n) => n + 1)} onAsk={() => selectTab("agent")} />}
      agent={
        <AskAgent
          key={cardTrace.town.town_code}
          town={cardTrace.town}
          onStart={() => {
            selectTab("agent");
            setMark("busy");
          }}
          onSettle={() => setMark(tabNow.current === "agent" ? null : "new")}
        />
      }
    />
  ) : null;

  return (
    <main className="mx-auto max-w-7xl p-4 text-foreground">
      <h1 className="text-xl font-semibold">{TITLE}</h1>
      <Notice />

      {prices.error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {prices.error}
        </p>
      )}
      <div className="mt-3">
        <MapPanel towns={mapTowns} town={town} land={land} trace={trace} borders={borders} bars={bars} year={year} run={run} animate={animate} onSelect={choose} overlay={search} card={card} side={side} />
      </div>

      <Sources />
    </main>
  );
}

/** 注意書き（必須）。ハザードマップへのリンクも、ここに置く。 */
function Notice() {
  return (
    <section aria-label="注意書き" className="mt-2 text-sm">
      <span>
        浸水想定区域の外は、安全を意味しません。避難は、市町村の避難情報に従ってください。
      </span>
      <Help label="注意書きの続き">
        <ul className="list-disc pl-4">
          <li>
            町ごとの数字を見るもので、特定の物件や人の安全を示すものではありません。住宅用の取引があることや、人が住んでいることは、浸水しないことを意味しません。
          </li>
          <li>
            取引の多さは、浸水以外の理由（駅からの距離、開発の時期など）でも変わります。
          </li>
          <li>
            市町村のハザードマップと避難情報も、あわせて確認してください。
          </li>
        </ul>
      </Help>{" "}
      <a
        className="text-xs underline"
        href="https://disaportal.gsi.go.jp/"
        target="_blank"
        rel="noopener noreferrer"
      >
        ハザードマップポータルサイト（国土交通省）
      </a>
    </section>
  );
}

function Sources() {
  return (
    <footer className="mx-auto mt-10 max-w-3xl border-t border-border pt-3 text-xs text-muted-foreground">
      <p>出典</p>
      <ul className="list-disc pl-5">
        <li>
          国土交通省
          国土数値情報「洪水浸水想定区域データ（A31a）」（想定最大規模）
        </li>
        <li>国土交通省 不動産情報ライブラリ「不動産取引価格情報」（土地、土地と建物。2016 年〜2026 年）</li>
        <li>総務省統計局 e-Stat「境界データ（小地域）」</li>
        <li>総務省統計局 e-Stat「国勢調査 2020 年 小地域集計」</li>
      </ul>
      <p className="mt-1">
        上の公開データを {PROCESSOR}{" "}
        が加工して作成しました。
      </p>
    </footer>
  );
}
