import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const search = vi.hoisted(() => ({
  searchTowns: vi.fn(),
  loadMapTowns: vi.fn(),
  loadLandPrices: vi.fn(),
  loadBasinPrices: vi.fn(),
  loadTownYears: vi.fn(),
  loadTownYearsFor: vi.fn(),
  loadTownRelations: vi.fn(),
}));
const motion = vi.hoisted(() => ({ reduce: false }));
const agent = vi.hoisted(() => ({ askDataAgent: vi.fn() }));

vi.mock('@/lib/agent', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/agent')>()),
  askDataAgent: agent.askDataAgent,
}));
const auth = vi.hoisted(() => ({ status: 'signedIn' as string, error: '', signIn: vi.fn() }));

vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  useAuth: () => auth,
}));

vi.mock('@/lib/search', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/search')>()),
  ...search,
}));

vi.mock('framer-motion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framer-motion')>()),
  useReducedMotion: () => motion.reduce,
}));

type MapProps = {
  towns: { id: string; town_name: string }[];
  onSelect: (t: never) => void;
  run?: number;
  animate?: boolean;
  year?: number | null;
  land?: { breaks: number[] };
  borders?: { town: { town_name: string } }[] | null;
  bars?: { label: string; count: number; price: { median: number | null } }[] | null;
};
vi.mock('@/components/town-map', () => ({
  TownMap: ({ towns, onSelect, borders, bars, run, animate, year, land }: MapProps) => (
    <div role="region" aria-label="地図">
      {towns.map((t) => (
        <button key={t.id} type="button" onClick={() => onSelect(t as never)}>
          点:{t.town_name}
        </button>
      ))}
      <span data-testid="borders">{borders ? borders.map((b) => b.town.town_name).join(',') : 'null'}</span>
      <span data-testid="bars">{bars ? bars.map((b) => `${b.label}:${b.count}:${b.price.median ?? '-'}`).join(',') : 'null'}</span>
      <span data-testid="year">{year}</span>
      <span data-testid="breaks">{land?.breaks.join(',')}</span>
      <span data-testid="run">{run}</span>
      <span data-testid="animate">{String(animate)}</span>
    </div>
  ),
}));

import App from '@/App';
import { BASIN_PRICES } from '@/test/nakano';

const town = {
  id: 't1',
  town_code: 'A',
  city_name: '名古屋市北区',
  town_name: '新川町',
  flood_ratio: 80,
  depth_band: 3,
  exposure_class: '区域にかかる',
  center_lat: 35.2,
  center_lon: 136.9,
  primary_station: '新川駅',
  population: 1234,
  households: 567,
  age65: 300,
  age_hidden: false,
  n_res_land: 12,
  n_res_house: 30,
  n_all_tx: 70,
};
const outside = { ...town, id: 't2', town_code: 'B', town_name: '外町', center_lat: 35.2045 };
const few = { ...town, id: 't3', town_code: 'C', town_name: '少町', center_lat: 35.21 };

const land = (code: string, n: number, median: number | null, bn = 0, bm: number | null = null) => ({
  town_code: code, kind: '土地', n_tx: n, median, p25: median && median - 10000, p75: median && median + 10000,
  border_n_tx: bn, border_n_towns: bn ? 1 : 0, border_median: bm, border_p25: bm && bm - 10000, border_p75: bm && bm + 10000,
});
const LAND = [land('A', 12, 150000, 6, 110000), land('B', 6, 110000, 12, 150000), land('C', 2, null)];

const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('App（specs/008: 取引価格を主役に）', () => {
  beforeEach(() => {
    search.searchTowns.mockReset().mockResolvedValue([town]);
    search.loadMapTowns.mockReset().mockResolvedValue([town, outside, few]);
    search.loadLandPrices.mockReset().mockResolvedValue(LAND);
    search.loadBasinPrices.mockReset().mockResolvedValue(BASIN_PRICES);
    search.loadTownYears.mockReset().mockResolvedValue([
      { trade_year: 2016, kind: '土地', n_res: 2, n_all: 3, provisional: false },
      { trade_year: 2025, kind: '土地と建物', n_res: 3, n_all: 4, provisional: false },
      { trade_year: 2026, kind: '土地', n_res: 1, n_all: 1, provisional: true },
    ]);
    search.loadTownYearsFor.mockReset().mockResolvedValue([
      { town_code: 'A', trade_year: 2025, kind: '土地', n_res: 1, n_all: 1, provisional: false },
      { town_code: 'A', trade_year: 2025, kind: '土地と建物', n_res: 3, n_all: 4, provisional: false },
      { town_code: 'A', trade_year: 2019, kind: '土地', n_res: 7, n_all: 8, provisional: false },
      { town_code: 'B', trade_year: 2025, kind: '土地', n_res: 2, n_all: 2, provisional: false },
    ]);
    search.loadTownRelations.mockReset().mockResolvedValue({
      borders: [{ adjacent_town_code: 'B', shared_border_m: 120 }, { adjacent_town_code: 'C', shared_border_m: 80 }],
      stations: [{ station_key: '新川駅', n_tx: 7, share: 70, median_minutes: 9, rank: 1, is_primary: true }],
      prices: [land('A', 12, 150000, 6, 110000), { ...land('A', 30, 30000000), kind: '土地と建物', p25: 25000000, p75: 35000000 }],
    });
  });

  it('見出し・注意文（今のまま）・出典・加工者名', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('町と、接する町の、住宅の取引価格');
    expect(screen.getByText('浸水想定区域の外は、安全を意味しません。避難は、市町村の避難情報に従ってください。')).toBeInTheDocument();
    expect(screen.getByText(/洪水浸水想定区域データ（A31a）/)).toBeInTheDocument();
    expect(screen.getByText(/土地、土地と建物。2016 年〜2026 年/)).toBeInTheDocument();
    expect(screen.getByText(/fabric-town-price-app（GitHub: ttomo-ttomo）/)).toBeInTheDocument();
    const link = within(screen.getByLabelText('注意書き')).getByRole('link', { name: /ハザードマップポータルサイト/ });
    expect(link).toHaveAttribute('href', 'https://disaportal.gsi.go.jp/');
  });

  it('町を選ぶ前: 注意文 → 地図（検索欄・流域全体の価格のカード）→ 出典。スライドはまだ出さない', async () => {
    render(<App />);
    const frame = screen.getByRole('region', { name: '地図と関係をたどる' });
    const card = await screen.findByRole('region', { name: '流域全体' });
    expect(before(screen.getByLabelText('注意書き'), frame)).toBe(true);
    expect(before(frame, screen.getByText('出典'))).toBe(true);
    expect(frame).toContainElement(screen.getByLabelText(/町名/));
    expect(frame).toContainElement(card);
    expect(card).toHaveTextContent('住宅用の土地 ㎡単価の中央値 12.0 万円（10,873 件・25〜75%: 7.5〜18.0 万円）');
    expect(screen.queryByRole('region', { name: '年のスライド' })).toBeNull();
    expect(screen.queryByRole('region', { name: '流域の同じ区分' })).toBeNull();
  });

  it('点の色の区切りは、5 件以上の町の中央値の分位（5 件未満は入れない）', async () => {
    render(<App />);
    await screen.findByRole('region', { name: '流域全体' });
    expect(screen.getByTestId('breaks')).toHaveTextContent('118000,126000,134000,142000');
  });

  it('町を選ぶ: カードに 6 段、地図に接する町の線と棒、4 段目に年のスライド', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '点:新川町' }));
    const card = await screen.findByRole('region', { name: '関係をたどる' });
    expect(screen.queryByRole('region', { name: '流域全体' })).toBeNull();
    const step = (n: number) => card.querySelector(`[data-step="${n}"]`) as HTMLElement;
    expect(card.querySelectorAll('[data-step]')).toHaveLength(6);
    expect(step(1)).toHaveTextContent('名古屋市北区 新川町');
    expect(step(2)).toHaveTextContent('住宅用の土地 ㎡単価の中央値 15.0 万円（12 件・25〜75%: 14.0〜16.0 万円）');
    expect(await within(step(2)).findByText(/参考: 土地と建物 総額の中央値 3,000 万円/)).toBeInTheDocument();
    expect(step(3)).toHaveTextContent('境界で接する町 2 町（名古屋市北区 2）');
    expect(step(3)).toHaveTextContent('外町 11.0 万円（6 件）');
    expect(step(3)).toHaveTextContent('少町 2 件');
    expect(step(3)).toHaveTextContent('接する町をまとめて 11.0 万円（6 件・25〜75%: 10.0〜12.0 万円）');
    expect(step(4)).toHaveTextContent('42 件');
    expect(step(5)).toHaveTextContent('新川駅 7 件（70.0%）・駅まで 中央値 9.0 分');
    expect(step(6)).toHaveTextContent('人口 1,234 人・567 世帯');
    expect(screen.getByTestId('borders')).toHaveTextContent('外町,少町');
    expect(await screen.findByText('新川町:4:150000,外町:2:110000,少町:0:-')).toBeInTheDocument();
    expect(search.loadTownYearsFor).toHaveBeenCalledWith(['A', 'B', 'C']);
    // 年のスライド: 画面に 1 つだけで、4 段目の中（specs/013）
    const sliders = screen.getAllByRole('region', { name: '年のスライド' });
    expect(sliders).toHaveLength(1);
    expect(step(4)).toContainElement(sliders[0]);
    expect(screen.getByTestId('year')).toHaveTextContent('2025');
  });

  it('年を動かすと、件数の棒とカードの強調だけが変わる（価格は変わらない）', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '点:新川町' }));
    const card = await screen.findByRole('region', { name: '関係をたどる' });
    await screen.findByText('新川町:4:150000,外町:2:110000,少町:0:-');
    const priceBefore = card.querySelector('[data-step="2"]')!.textContent;
    fireEvent.change(screen.getByRole('slider', { name: '年' }), { target: { value: '2019' } });
    expect(screen.getByTestId('bars')).toHaveTextContent('新川町:7:150000,外町:0:110000,少町:0:-');
    expect(card.querySelector('[data-step="2"]')!.textContent).toBe(priceBefore);
    expect(await within(card).findByRole('img', { name: /2016 年 2 件/ })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('slider', { name: '年' }), { target: { value: '2026' } });
    expect(screen.getByRole('region', { name: '年のスライド' })).toHaveTextContent('2026 年は未確定');
  });

  it('選んだ年は、「もう一度」とタブの往復のあとも残る（specs/013）', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '点:新川町' }));
    await screen.findByRole('region', { name: '関係をたどる' });
    fireEvent.change(screen.getByRole('slider', { name: '年' }), { target: { value: '2019' } });
    fireEvent.click(screen.getByRole('button', { name: 'もう一度' }));
    expect(screen.getByRole('slider', { name: '年' })).toHaveValue('2019');
    fireEvent.click(screen.getByRole('tab', { name: 'Data Agent' }));
    fireEvent.click(screen.getByRole('tab', { name: 'この町' }));
    expect(screen.getByRole('slider', { name: '年' })).toHaveValue('2019');
    expect(screen.getByTestId('year')).toHaveTextContent('2019');
  });

  it('関係の表が読めなくても、ほかの段は出す', async () => {
    search.loadTownRelations.mockRejectedValue(new Error('x'));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '点:新川町' }));
    const card = await screen.findByRole('region', { name: '関係をたどる' });
    expect(await within(card.querySelector('[data-step="3"]') as HTMLElement).findByText('読み込めませんでした')).toBeInTheDocument();
    expect(card.querySelector('[data-step="2"]')).toHaveTextContent('15.0 万円');
    expect(card.querySelector('[data-step="6"]')).toHaveTextContent('人口 1,234 人');
    expect(screen.getByTestId('borders')).toHaveTextContent('null');
    expect(screen.getByTestId('bars')).toHaveTextContent('null');
  });

  it('もう一度で、地図とカードを最初から流す', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '点:新川町' }));
    await screen.findByRole('region', { name: '関係をたどる' });
    expect(screen.getByTestId('run')).toHaveTextContent('0');
    fireEvent.click(screen.getByRole('button', { name: 'もう一度' }));
    expect(screen.getByTestId('run')).toHaveTextContent('1');
  });

  it('町を選ぶと、地図と右の黒い欄（この町のタブ）が並び、カードは地図に重ならない。閉じるで戻る（specs/010）', async () => {
    render(<App />);
    expect(await screen.findByTestId('map-card')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: '点:新川町' }));
    const side = await screen.findByRole('complementary', { name: '町の欄' });
    expect(screen.queryByTestId('map-card')).toBeNull();
    expect(screen.getByRole('tab', { name: 'この町' })).toHaveAttribute('aria-selected', 'true');
    expect(within(side).getByRole('region', { name: '関係をたどる' })).toBeInTheDocument();
    fireEvent.click(within(side).getByRole('button', { name: '閉じる' }));
    expect(screen.queryByRole('complementary', { name: '町の欄' })).toBeNull();
    expect(await screen.findByRole('region', { name: '流域全体' })).toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveValue('');
  });

  it('Data Agent のタブ: 質問すると切り替わり、読み込み中の画面。この町に戻ると「回答中」→「新しい回答」。町を変えると消える（specs/010）', async () => {
    motion.reduce = true;
    let answer!: (r: { ok: boolean; answer: string | null; reason: null }) => void;
    agent.askDataAgent.mockReset().mockImplementation(() => new Promise((r) => (answer = r)));
    try {
      render(<App />);
      fireEvent.click(await screen.findByRole('button', { name: '点:新川町' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Data Agent に聞く →' }));
      expect(screen.getByRole('tab', { name: 'Data Agent' })).toHaveAttribute('aria-selected', 'true');
      fireEvent.click(screen.getByRole('tab', { name: 'この町' }));
      fireEvent.click(screen.getByRole('button', { name: '取引件数は、年ごとにどう変わった？', hidden: true }));
      expect(screen.getByRole('tab', { name: 'Data Agent（回答中）' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('region', { name: '回答を待っています' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('tab', { name: 'Data Agent（回答中）' }));
      fireEvent.click(screen.getByRole('tab', { name: 'この町' }));
      await act(async () => answer({ ok: true, answer: '2016 年は 2 件でした。', reason: null }));
      expect(screen.getByRole('tab', { name: 'Data Agent（新しい回答）' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('tab', { name: 'Data Agent（新しい回答）' }));
      expect(screen.getByRole('tab', { name: 'Data Agent' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByText('2016 年は 2 件でした。')).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: '点:外町' }));
      expect(await screen.findByRole('tab', { name: 'この町' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.queryByText('2016 年は 2 件でした。')).toBeNull();
    } finally {
      motion.reduce = false;
    }
  });

  it('動きを減らす設定を地図に渡す', () => {
    motion.reduce = true;
    render(<App />);
    expect(screen.getByTestId('animate')).toHaveTextContent('false');
    motion.reduce = false;
  });

  it('キーボードで候補を選べる（矢印・Enter・Esc）', async () => {
    const other = { ...town, id: 't4', town_code: 'D', town_name: '新川東' };
    search.searchTowns.mockResolvedValue([town, other]);
    render(<App />);
    const input = screen.getByLabelText(/町名/);
    fireEvent.change(input, { target: { value: '新川' } });
    await screen.findByRole('list', { name: '候補' });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('list', { name: '候補' })).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: '新川東' } });
    await screen.findByRole('list', { name: '候補' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getByRole('button', { name: /新川東/ })).toHaveAttribute('aria-current', 'true');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect((await screen.findByRole('region', { name: '関係をたどる' })).querySelector('[data-step="1"]')).toHaveTextContent('名古屋市北区 新川東');
    expect(search.loadTownYears).toHaveBeenCalledWith('D');
  });

  it('入力するまで町の一覧を出さない', () => {
    render(<App />);
    expect(screen.queryByRole('list', { name: '候補' })).toBeNull();
    expect(search.searchTowns).not.toHaveBeenCalled();
  });

  it('評価の言葉・ランキング・浸水深の数字がない（「安全」は注意文の 2 か所だけ）', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '点:新川町' }));
    await screen.findByRole('region', { name: '関係をたどる' });
    const text = document.body.textContent ?? '';
    for (const w of ['割安', '割高', '危険', 'ランキング', '価格差', '3m以上', '0.5〜3m', '浸水深', '近くの町', '同じ駅の区域外']) {
      expect(text).not.toContain(w);
    }
    expect(text.match(/安全/g)?.length).toBe(2);
  });

  it('価格の表が読めないときは知らせる', async () => {
    search.loadLandPrices.mockRejectedValue(new Error('x'));
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('読み込めませんでした');
  });
});

describe('サインイン（specs/009）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('サインインしていないと、見出し・注意書き・出典とサインインの欄だけで、データを読まない', () => {
    auth.status = 'signedOut';
    try {
      render(<App />);
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('町と、接する町の、住宅の取引価格');
      expect(screen.getByText('浸水想定区域の外は、安全を意味しません。避難は、市町村の避難情報に従ってください。')).toBeInTheDocument();
      expect(screen.getByText('出典')).toBeInTheDocument();
      expect(screen.getByText('このアプリは、サインインした人だけが使えます。')).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: '地図' })).toBeNull();
      for (const f of Object.values(search)) expect(f).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'サインイン' }));
      expect(auth.signIn).toHaveBeenCalledTimes(1);
    } finally {
      auth.status = 'signedIn';
    }
  });

  it('サインインに失敗したら、その文を出す', () => {
    auth.status = 'signedOut';
    auth.error = 'サインインできませんでした。もう一度お試しください。';
    try {
      render(<App />);
      expect(screen.getByRole('alert')).toHaveTextContent('サインインできませんでした。もう一度お試しください。');
    } finally {
      auth.status = 'signedIn';
      auth.error = '';
    }
  });
});
