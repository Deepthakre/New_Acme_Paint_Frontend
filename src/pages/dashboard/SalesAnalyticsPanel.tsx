import { useEffect, useId, useState, type PointerEvent } from 'react';
import { Flash } from '../../components/ui/Misc';
import * as api from '../../lib/apiClient';
import type { SalesAnalyticsData, SalesAnalyticsPeriod } from '../../types';
import './salesAnalytics.css';

const PERIODS: SalesAnalyticsPeriod[] = ['today', 'weekly', 'monthly', 'yearly'];
const VIEWS = ['product', 'dealer', 'painter'] as const;
type View = (typeof VIEWS)[number];
type Series = { key: string; label: string; color: string };
type Row = { name: string; values: Record<string, number> };
type Tip = { x: number; y: number; title: string; lines: string[] } | null;
type ShowTip = (event: PointerEvent, title: string, lines: string[]) => void;

const BUCKETS: Series[] = [
  { key: 'purchased', label: 'Purchases', color: '#0d9488' },
  { key: 'sold', label: 'Dealer sales', color: '#6d5ae6' },
  { key: 'painter', label: 'Painter sales', color: '#f26b3a' },
];
const REVENUE: Series[] = [{ key: 'revenue', label: 'Revenue', color: '#d6337a' }];
const DONUT_COLORS = ['#0d9488', '#6d5ae6', '#f26b3a', '#d6337a', '#eaa315', '#2477c9', '#94a3b8'];

const num = (value: number) => value.toLocaleString('en-IN', { maximumFractionDigits: 0 });
const money = (value: number) => `₹${num(value)}`;
const shortNum = (value: number) => new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
const title = (text: string) => text[0].toUpperCase() + text.slice(1);

function slotLabel(key: string) {
  if (key.length === 2) return `${key}:00`;
  const month = key.length === 7;
  return new Date(`${key}${month ? '-01' : ''}T00:00:00`).toLocaleDateString('en-IN', month ? { month: 'short' } : { day: 'numeric', month: 'short' });
}

function sumBy<T>(items: T[], name: (item: T) => string, add: (item: T, values: Record<string, number>) => void) {
  const map = new Map<string, Row>();
  items.forEach((item) => {
    const row = map.get(name(item)) ?? { name: name(item), values: {} };
    add(item, row.values);
    map.set(row.name, row);
  });
  return [...map.values()];
}
const inc = (values: Record<string, number>, key: string, amount: number) => { values[key] = (values[key] ?? 0) + amount; };

function buildRows(data: SalesAnalyticsData, view: View): Row[] {
  if (view === 'painter') {
    return sumBy(data.painterSales, (r) => `${r.painter} (${r.dealer})`, (r, v) => {
      inc(v, 'painter', r.buckets);
      inc(v, 'reward', (r.rewardPaise ?? 0) / 100);
    });
  }
  if (view === 'product') {
    const items = [
      ...data.productBreakdown.map((r) => ({ name: r.product, purchased: r.purchased, sold: r.sold, painter: r.painterSales, revenue: 0 })),
      ...data.revenue.byProduct.map((r) => ({ name: r.product, purchased: 0, sold: 0, painter: 0, revenue: r.amount })),
    ];
    return sumBy(items, (r) => r.name, (r, v) => (['purchased', 'sold', 'painter', 'revenue'] as const).forEach((k) => inc(v, k, r[k])));
  }
  const items = [
    ...data.dealerPerformance.map((r) => ({ name: r.dealer, purchased: r.purchased, sold: r.sold, painter: 0, revenue: 0 })),
    ...data.painterSales.map((r) => ({ name: r.dealer, purchased: 0, sold: 0, painter: r.buckets, revenue: 0 })),
    ...data.revenue.byDealer.map((r) => ({ name: r.dealer, purchased: 0, sold: 0, painter: 0, revenue: r.amount })),
  ];
  return sumBy(items, (r) => r.name, (r, v) => (['purchased', 'sold', 'painter', 'revenue'] as const).forEach((k) => inc(v, k, r[k])));
}

function Legend({ series, hidden, onToggle }: { series: Series[]; hidden: string[]; onToggle: (key: string) => void }) {
  return (
    <div className="sa-legend">
      {series.map((s) => (
        <button key={s.key} type="button" aria-pressed={!hidden.includes(s.key)} onClick={() => onToggle(s.key)}>
          <i style={{ background: s.color }} />{s.label}
        </button>
      ))}
    </div>
  );
}

function TrendChart({ data, series, area, format, show, hide }: {
  data: SalesAnalyticsData['trend']; series: Series[]; area?: boolean; format: (n: number) => string; show: ShowTip; hide: () => void;
}) {
  const id = useId().replace(/:/g, '');
  const [active, setActive] = useState<number | null>(null);
  const value = (i: number, key: string) => data[i][key as 'sold'];
  const max = Math.max(4, ...data.flatMap((_, i) => series.map((s) => value(i, s.key)))) * 1.1;
  const x = (i: number) => (data.length < 2 ? 320 : 46 + (i * 582) / (data.length - 1));
  const y = (v: number) => 200 - (v / max) * 185;
  const every = Math.max(1, Math.ceil(data.length / 6));

  function move(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * 640;
    const i = Math.max(0, Math.min(data.length - 1, Math.round(((px - 46) / 582) * (data.length - 1))));
    setActive(i);
    show(event, slotLabel(data[i].key), series.map((s) => `${s.label}: ${format(value(i, s.key))}`));
  }

  return (
    <svg className="sa-trend" viewBox="0 0 640 225" role="img" aria-label={`${series.map((s) => s.label).join(', ')} over time`}
      onPointerMove={move} onPointerDown={move} onPointerLeave={() => { setActive(null); hide(); }}>
      {[0, 0.25, 0.5, 0.75, 1].map((f) => (
        <g key={f}>
          <line x1="46" x2="628" y1={y(max * f)} y2={y(max * f)} className="sa-grid" />
          <text x="40" y={y(max * f) + 4} textAnchor="end">{shortNum(max * f)}</text>
        </g>
      ))}
      {data.map((d, i) => i % every === 0 && <text key={d.key} x={x(i)} y="218" textAnchor="middle">{slotLabel(d.key)}</text>)}
      {active !== null && active < data.length && <line x1={x(active)} x2={x(active)} y1="10" y2="200" className="sa-cursor" />}
      {series.map((s) => {
        const points = data.map((_, i) => `${x(i)},${y(value(i, s.key))}`).join(' ');
        return (
          <g key={s.key}>
            {area && (
              <>
                <linearGradient id={`${id}${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor={s.color} stopOpacity=".5" />
                  <stop offset="1" stopColor={s.color} stopOpacity=".03" />
                </linearGradient>
                <polygon className="sa-fade" points={`${x(0)},200 ${points} ${x(data.length - 1)},200`} fill={`url(#${id}${s.key})`} />
              </>
            )}
            <polyline className="sa-line" pathLength={1} points={points} stroke={s.color} />
            {data.map((d, i) => (data.length === 1 || active === i) && <circle key={d.key} cx={x(i)} cy={y(value(i, s.key))} r="4.5" fill={s.color} />)}
          </g>
        );
      })}
    </svg>
  );
}

function Bars({ rows, series, format, show, hide }: { rows: Row[]; series: Series[]; format: (n: number) => string; show: ShowTip; hide: () => void }) {
  const max = Math.max(1, ...rows.flatMap((r) => series.map((s) => r.values[s.key] ?? 0)));
  if (!rows.length || !series.length) return <p className="sa-empty">Nothing to show. Pick a longer period or switch a legend item on.</p>;
  return (
    <div className="sa-bars">
      {rows.map((row) => {
        const lines = series.map((s) => `${s.label}: ${format(row.values[s.key] ?? 0)}`);
        return (
          <div key={row.name} className="sa-bar-row" tabIndex={0} aria-label={`${row.name}. ${lines.join(', ')}`}
            onPointerMove={(e) => show(e, row.name, lines)} onPointerDown={(e) => show(e, row.name, lines)} onPointerLeave={hide}>
            <span title={row.name}>{row.name}</span>
            <div>
              {series.map((s) => (
                <div key={s.key} className="sa-bar">
                  <i style={{ width: `${((row.values[s.key] ?? 0) / max) * 82}%`, background: s.color }} />
                  <b>{format(row.values[s.key] ?? 0)}</b>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Donut({ rows, metric, format, show, hide }: { rows: Row[]; metric: string; format: (n: number) => string; show: ShowTip; hide: () => void }) {
  const sorted = rows.map((r) => ({ name: r.name, value: r.values[metric] ?? 0 })).filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const slices = sorted.slice(0, 6);
  if (sorted.length > 6) slices.push({ name: 'Others', value: sorted.slice(6).reduce((sum, r) => sum + r.value, 0) });
  const total = slices.reduce((sum, r) => sum + r.value, 0);
  if (!total) return <p className="sa-empty">No activity in this period.</p>;
  let offset = 0;
  return (
    <div className="sa-donut">
      <svg viewBox="0 0 120 120" role="img" aria-label="Share of total">
        {slices.map((slice, i) => {
          const pct = (slice.value / total) * 100;
          const start = offset;
          offset += pct;
          const lines = [format(slice.value), `${pct.toFixed(1)}% of total`];
          return (
            <circle key={slice.name} cx="60" cy="60" r="46" pathLength={100} stroke={DONUT_COLORS[i]}
              strokeDasharray={`${pct} ${100 - pct}`} strokeDashoffset={25 - start}
              onPointerMove={(e) => show(e, slice.name, lines)} onPointerDown={(e) => show(e, slice.name, lines)} onPointerLeave={hide} />
          );
        })}
        <text x="60" y="65" textAnchor="middle">{shortNum(total)}</text>
      </svg>
      <ul>
        {slices.map((slice, i) => (
          <li key={slice.name}><i style={{ background: DONUT_COLORS[i] }} /><span title={slice.name}>{slice.name}</span><b>{Math.round((slice.value / total) * 100)}%</b></li>
        ))}
      </ul>
    </div>
  );
}

export default function SalesAnalyticsPanel() {
  const [period, setPeriod] = useState<SalesAnalyticsPeriod>('monthly');
  const [product, setProduct] = useState('');
  const [view, setView] = useState<View>('product');
  const [metric, setMetric] = useState<'buckets' | 'revenue'>('buckets');
  const [hidden, setHidden] = useState<string[]>([]);
  const [data, setData] = useState<SalesAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tip, setTip] = useState<Tip>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setTip(null);
    api.getSalesAnalytics({ period, product })
      .then((result) => { if (active) setData(result); })
      .catch((err) => { if (active) { setData(null); setError(err instanceof Error ? err.message : 'Could not load sales analytics.'); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [period, product]);

  const show: ShowTip = (e, heading, lines) =>
    setTip({ x: Math.min(e.clientX + 14, window.innerWidth - 210), y: e.clientY + 14, title: heading, lines });
  const hide = () => setTip(null);
  const toggle = (key: string) => setHidden((list) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]));

  const total = (key: 'purchased' | 'sold' | 'painter') => data?.trend.reduce((sum, t) => sum + t[key], 0) ?? 0;
  // Painters have no invoices, so their view is always counted in buckets.
  const byRevenue = metric === 'revenue' && view !== 'painter';
  const format = byRevenue ? money : num;
  const series = byRevenue ? REVENUE : (view === 'painter' ? [BUCKETS[2]] : BUCKETS).filter((s) => !hidden.includes(s.key));
  const rankKey = byRevenue ? 'revenue' : view === 'painter' ? 'painter' : series[0]?.key ?? 'purchased';
  const rows = data
    ? buildRows(data, view)
      .filter((r) => (byRevenue ? ['revenue'] : ['purchased', 'sold', 'painter']).some((k) => r.values[k]))
      .sort((a, b) => (b.values[rankKey] ?? 0) - (a.values[rankKey] ?? 0))
    : [];
  const trendSeries = BUCKETS.filter((s) => !hidden.includes(s.key));

  const cards = data ? [
    { tone: 'violet', label: 'Dealer sales', value: num(total('sold')), note: 'buckets sold by dealers' },
    { tone: 'coral', label: 'Painter sales', value: num(total('painter')), note: 'buckets with paid painter rewards' },
    { tone: 'pink', label: 'Revenue', value: money(data.revenue.billed), note: data.revenue.collected === null ? 'invoiced for this product, incl. GST' : `invoiced incl. GST, ${money(data.revenue.collected)} collected` },
    { tone: 'teal', label: 'Total purchases', value: num(total('purchased')), note: 'buckets received by dealers' },
  ] : [];

  return (
    <section className="sa" aria-busy={loading}>
      <header className="sa-head">
        <div>
          <h2>Dealer &amp; Painter Sales Analytics</h2>
          <p>ACME Paints{data && ` · ${new Date(data.from).toLocaleDateString('en-IN')} to ${new Date(data.to).toLocaleDateString('en-IN')}`}{loading && ' · Updating…'}</p>
        </div>
        <div className="sa-filters">
          <div className="sa-seg" role="group" aria-label="Date range">
            {PERIODS.map((p) => <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}>{title(p)}</button>)}
          </div>
          <select aria-label="Product" value={product} onChange={(e) => setProduct(e.target.value)}>
            <option value="">All paint products</option>
            {data?.availableProducts.map((name) => <option key={name}>{name}</option>)}
          </select>
        </div>
      </header>

      {error && <Flash kind="err">{error}</Flash>}
      {!data && loading && <p className="sa-empty">Loading sales analytics…</p>}

      {data && (
        <div key={`${data.period}-${data.from}`} className={loading ? 'sa-body is-loading' : 'sa-body'}>
          <div className="sa-cards">
            {cards.map((c) => (
              <article key={c.label} className={`sa-card sa-card--${c.tone}`}>
                <h3>{c.label}</h3><strong>{c.value}</strong><p>{c.note}</p>
              </article>
            ))}
          </div>

          <div className="sa-grid2">
            <article className="sa-box">
              <h3>Bucket movement</h3>
              <Legend series={BUCKETS} hidden={hidden} onToggle={toggle} />
              <TrendChart data={data.trend} series={trendSeries} format={num} show={show} hide={hide} />
            </article>
            <article className="sa-box">
              <h3>Revenue trend</h3>
              <p className="sa-sub">Invoice value, incl. GST</p>
              <TrendChart data={data.trend} series={REVENUE} area format={money} show={show} hide={hide} />
            </article>
          </div>

          <div className="sa-tools">
            <div className="sa-seg" role="group" aria-label="Analysis type">
              {VIEWS.map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => { setView(v); hide(); }}>{title(v)}-wise</button>)}
            </div>
            {view !== 'painter' && (
              <div className="sa-seg" role="group" aria-label="Measure">
                {(['buckets', 'revenue'] as const).map((m) => <button key={m} type="button" aria-pressed={metric === m} onClick={() => setMetric(m)}>{title(m)}</button>)}
              </div>
            )}
          </div>

          <div className="sa-grid2">
            <article className="sa-box">
              <h3>{title(view)} comparison</h3>
              {!byRevenue && view !== 'painter' && <Legend series={BUCKETS} hidden={hidden} onToggle={toggle} />}
              <Bars rows={rows} series={series} format={format} show={show} hide={hide} />
            </article>
            <article className="sa-box">
              <h3>Share by {view}</h3>
              <p className="sa-sub">{byRevenue ? 'Revenue' : BUCKETS.find((s) => s.key === rankKey)?.label}</p>
              <Donut rows={rows} metric={rankKey} format={format} show={show} hide={hide} />
            </article>
          </div>

          {rows.length > 0 && (
            <details className="sa-box">
              <summary>View exact {view} totals</summary>
              <div className="sa-table">
                <table>
                  <thead>
                    <tr><th>{title(view)}</th>{view === 'painter' ? <><th>Buckets</th><th>Rewards paid</th></> : <><th>Purchases</th><th>Dealer sales</th><th>Painter sales</th><th>Revenue</th></>}</tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.name}>
                        <td>{r.name}</td>
                        {view === 'painter'
                          ? <><td>{num(r.values.painter ?? 0)}</td><td>{money(r.values.reward ?? 0)}</td></>
                          : <>{['purchased', 'sold', 'painter'].map((k) => <td key={k}>{num(r.values[k] ?? 0)}</td>)}<td>{money(r.values.revenue ?? 0)}</td></>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </div>
      )}
      {tip && <div className="sa-tip" style={{ left: tip.x, top: tip.y }} role="status"><strong>{tip.title}</strong>{tip.lines.map((l) => <span key={l}>{l}</span>)}</div>}
    </section>
  );
}