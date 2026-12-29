import { useCallback, useEffect, useId, useState } from 'react';
import PageShell from '../../components/layout/PageShell';
import { Panel, Table, StatCard } from '../../components/ui/Misc';
import Button, { LinkButton } from '../../components/ui/Button';
import StatusPill from '../../components/ui/StatusPill';
import Pagination from '../../components/ui/Pagination';
import { Field, Select } from '../../components/ui/Field';
import { Flash } from '../../components/ui/Misc';
import * as api from '../../lib/apiClient';
import { downloadAdminReport } from '../../lib/adminExport';
import type { DashboardStats, DealerPaymentStatusRow, ManufacturerTrackingStats, Order, Product, SalesAnalyticsData, SalesAnalyticsPeriod } from '../../types';
// import RewardsAdminPanel from './RewardsAdminPanel';

const ANALYTICS_PERIODS: Array<{ key: SalesAnalyticsPeriod; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'yearly', label: 'Yearly' },
];

type AnalyticsChartRow = { label: string; values: number[] };
type AnalyticsChartSeries = { label: string; color: string; endColor: string };

function InteractiveBarChart({
  rows,
  series,
  emptyLabel,
}: {
  rows: AnalyticsChartRow[];
  series: AnalyticsChartSeries[];
  emptyLabel: string;
}) {
  const [activeBar, setActiveBar] = useState<{ row: string; series: number } | null>(null);
  const [pinned, setPinned] = useState(false);
  const gradientPrefix = useId().replace(/:/g, '');
  if (!rows.length) return <p className="py-3 text-sm text-ink-soft">{emptyLabel}</p>;

  const plotLeft = 72;
  const plotRight = 26;
  const plotTop = 30;
  const chartHeight = 390;
  const plotBottom = 296;
  const plotHeight = plotBottom - plotTop;
  const chartWidth = Math.max(760, plotLeft + rows.length * 104 + plotRight);
  const plotWidth = chartWidth - plotLeft - plotRight;
  const categoryStep = plotWidth / rows.length;
  const maxValue = Math.max(1, ...rows.flatMap((row) => row.values));
  const axisMax = Math.max(4, Math.ceil(maxValue / 4) * 4);
  const ticks = Array.from({ length: 5 }, (_, index) => (axisMax / 4) * index);
  const activeRow = activeBar && rows.find((row) => row.label === activeBar.row);
  const activeValue = activeRow && activeBar ? activeRow.values[activeBar.series] : undefined;
  const activeSeries = activeBar ? series[activeBar.series] : undefined;
  const formatBuckets = (value: number) => new Intl.NumberFormat('en-IN').format(value);
  const truncateLabel = (label: string, limit: number) => label.length > limit ? `${label.slice(0, limit - 1)}…` : label;

  return (
    <div className="analytics-chart">
      <div className="analytics-chart-surface max-h-[460px] overflow-auto" role="region" aria-label="Interactive vertical bucket bar chart" tabIndex={0}>
        <svg
          className="block h-auto max-w-none"
          style={{ width: `${chartWidth}px`, minWidth: '100%' }}
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          role="group"
          aria-label={`Vertical bar chart with ${rows.length} categories`}
        >
          <defs>
            {series.map((item, index) => (
              <linearGradient key={item.label} id={`${gradientPrefix}-series-${index}`} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor={item.color} />
                <stop offset="100%" stopColor={item.endColor} />
              </linearGradient>
            ))}
          </defs>
          {ticks.map((tick) => {
            const y = plotBottom - (tick / axisMax) * plotHeight;
            return (
              <g key={tick}>
                <line className="analytics-chart-gridline" x1={plotLeft} y1={y} x2={chartWidth - plotRight} y2={y} />
                <text x={plotLeft - 12} y={y + 4} textAnchor="end" className="analytics-chart-axis-label">{formatBuckets(tick)}</text>
              </g>
            );
          })}
          <line className="analytics-chart-axis-line" x1={plotLeft} y1={plotTop} x2={plotLeft} y2={plotBottom} />
          <line className="analytics-chart-axis-line" x1={plotLeft} y1={plotBottom} x2={chartWidth - plotRight} y2={plotBottom} />
          <text
            x="18"
            y={plotTop + plotHeight / 2}
            textAnchor="middle"
            transform={`rotate(-90 18 ${plotTop + plotHeight / 2})`}
            className="analytics-chart-axis-title"
          >
            Buckets
          </text>
          {rows.map((row, rowIndex) => {
            const center = plotLeft + categoryStep * (rowIndex + 0.5);
            const barGap = series.length > 1 ? 8 : 0;
            const barWidth = Math.max(8, Math.min(30, (categoryStep - 24 - barGap * (series.length - 1)) / series.length));
            const groupWidth = series.length * barWidth + (series.length - 1) * barGap;
            const labelLimit = Math.max(12, Math.min(30, Math.floor(categoryStep / 6)));
            const categoryParts = row.label.split(' · ');
            const categoryLines = categoryParts.length > 1
              ? [truncateLabel(categoryParts[0], labelLimit), truncateLabel(categoryParts.slice(1).join(' · '), Math.min(18, labelLimit))]
              : [truncateLabel(row.label, labelLimit)];
            const isActiveRow = activeBar?.row === row.label;
            return (
              <g key={row.label}>
                <text x={center} y={plotBottom + 20} textAnchor="middle" className="analytics-chart-label">
                  <title>{row.label}</title>
                  {categoryLines.map((line, index) => (
                    <tspan key={line} x={center} dy={index === 0 ? 0 : 14}>{line}</tspan>
                  ))}
                </text>
                {series.map((item, seriesIndex) => {
                  const value = row.values[seriesIndex] || 0;
                  const barHeight = (value / axisMax) * plotHeight;
                  const x = center - groupWidth / 2 + seriesIndex * (barWidth + barGap);
                  const y = plotBottom - barHeight;
                  const isActive = activeBar?.row === row.label && activeBar.series === seriesIndex;
                  const isDimmed = activeBar !== null && !isActive && !isActiveRow;
                  const activate = () => setActiveBar({ row: row.label, series: seriesIndex });
                  const togglePinned = () => {
                    if (isActive && pinned) {
                      setPinned(false);
                      setActiveBar(null);
                    } else {
                      setActiveBar({ row: row.label, series: seriesIndex });
                      setPinned(true);
                    }
                  };
                  return (
                    <g
                      key={item.label}
                      role="button"
                      tabIndex={0}
                      aria-label={`${row.label}, ${item.label}: ${value} buckets`}
                      aria-pressed={isActive && pinned}
                      className="cursor-pointer focus:outline-none"
                      onMouseEnter={() => { if (!pinned) activate(); }}
                      onMouseLeave={() => { if (!pinned) setActiveBar(null); }}
                      onFocus={activate}
                      onBlur={() => { if (!pinned) setActiveBar(null); }}
                      onClick={togglePinned}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          togglePinned();
                        }
                      }}
                    >
                      <title>{`${row.label} · ${item.label}: ${formatBuckets(value)} buckets. Click to ${isActive && pinned ? 'unpin' : 'pin'} this value.`}</title>
                      <rect x={x} y={plotTop} width={barWidth} height={plotHeight} rx={barWidth / 2} className="analytics-chart-track" />
                      <rect
                        x={x}
                        y={y}
                        width={barWidth}
                        height={Math.max(value ? 2 : 0, barHeight)}
                        rx={barWidth / 2}
                        fill={`url(#${gradientPrefix}-series-${seriesIndex})`}
                        opacity={isDimmed ? 0.28 : 1}
                        stroke={isActive ? '#ffffff' : 'none'}
                        strokeWidth={isActive ? 2 : 0}
                        className="analytics-chart-bar-fill"
                        style={{ animationDelay: `${Math.min(rowIndex * 24, 288)}ms` }}
                      />
                      <text
                        x={x + barWidth / 2}
                        y={Math.max(plotTop - 7, y - 8)}
                        textAnchor="middle"
                        className={`analytics-chart-value${isActive ? ' is-active' : ''}`}
                        opacity={isDimmed ? 0.38 : 1}
                      >
                        {formatBuckets(value)}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="analytics-chart-footer">
        <div className="analytics-chart-legend">
          {series.map((item) => (
            <span key={item.label} className="analytics-chart-legend-item">
              <i className="analytics-chart-legend-swatch" style={{ background: `linear-gradient(135deg, ${item.color}, ${item.endColor})` }} />
              {item.label}
            </span>
          ))}
        </div>
        <div className={`analytics-chart-tooltip${activeRow ? ' is-active' : ''}`} aria-live="polite">
          <span
            className="analytics-chart-tooltip-dot"
            style={{ background: activeSeries ? `linear-gradient(135deg, ${activeSeries.color}, ${activeSeries.endColor})` : undefined }}
          />
          <div className="min-w-0 flex-1">
            <strong className="block truncate">{activeRow?.label || 'Chart details'}</strong>
            <span className="block truncate">
              {activeSeries ? activeSeries.label : 'Hover or focus a bar to inspect a value'}
            </span>
          </div>
          {activeValue !== undefined && (
            <strong className="analytics-chart-tooltip-value">{formatBuckets(activeValue)} <small>buckets</small></strong>
          )}
          {pinned && activeRow && <span className="analytics-chart-pinned">Pinned</span>}
        </div>
      </div>
    </div>
  );
}

function SalesAnalyticsPanel() {
  const [period, setPeriod] = useState<SalesAnalyticsPeriod>('monthly');
  const [product, setProduct] = useState('');
  const [analytics, setAnalytics] = useState<SalesAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api.getSalesAnalytics({ period, product })
      .then((data) => { if (active) setAnalytics(data); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Could not load sales analytics.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [period, product]);

  const dealerChartRows = analytics?.dealerPerformance.map((row) => ({
    label: row.dealer,
    values: [row.purchased, row.sold],
  })) || [];
  const painterChartRows = analytics?.topPainters.map((row) => ({
    label: `${row.painter} · ${row.dealer}`,
    values: [row.buckets],
  })) || [];
  const productChartRows = analytics?.productBreakdown.map((row) => ({
    label: `${row.product} · ${row.size}`,
    values: [row.purchased, row.sold, row.painterSales],
  })).sort((a, b) => b.values.reduce((sum, value) => sum + value, 0) - a.values.reduce((sum, value) => sum + value, 0)) || [];
  const receivedBuckets = dealerChartRows.reduce((sum, row) => sum + row.values[0], 0);
  const soldBuckets = dealerChartRows.reduce((sum, row) => sum + row.values[1], 0);
  const painterBuckets = painterChartRows.reduce((sum, row) => sum + row.values[0], 0);
  const totalActivity = receivedBuckets + soldBuckets + painterBuckets;
  const share = (value: number) => totalActivity ? Math.round((value / totalActivity) * 100) : 0;
  const rangeLabel = analytics
    ? `${new Date(analytics.from).toLocaleDateString('en-IN')} – ${new Date(analytics.to).toLocaleDateString('en-IN')}`
    : '';

  return (
    <Panel
      title="Dealer & Painter Sales Analytics"
      subtitle="Bucket counts from recorded dealer receipt, sale, and successful painter reward transactions."
      actions={<span className="text-xs text-ink-soft">{rangeLabel}</span>}
      className="sales-analytics-panel"
    >
      <div className="sales-analytics-toolbar">
        <div className="mfg-tabs flex flex-wrap gap-2" role="group" aria-label="Analytics date range">
          {ANALYTICS_PERIODS.map((option) => (
            <button
              key={option.key}
              type="button"
              aria-pressed={period === option.key}
              onClick={() => setPeriod(option.key)}
              className={`mfg-tab ${period === option.key ? 'is-active' : ''}`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <Field label="Product breakdown" className="min-w-[220px]">
          <Select value={product} onChange={(event) => setProduct(event.target.value)}>
            <option value="">All paint products</option>
            {analytics?.availableProducts.map((name) => <option key={name} value={name}>{name}</option>)}
          </Select>
        </Field>
      </div>
      {error && <Flash kind="err">{error}</Flash>}
      {loading && <p className="mb-4 text-sm text-ink-soft">Loading analytics from recorded bucket activity…</p>}

      {analytics && (
        <div className="sales-analytics-dashboard">
        <div className="analytics-kpi-grid">
          <article className="analytics-kpi-card analytics-kpi-card--teal">
            <div className="analytics-kpi-topline">
              <span className="analytics-kpi-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24"><path d="M4 7h16M7 7V4h10v3M6 7l1 13h10l1-13M9 11v5M15 11v5" /></svg>
              </span>
              <span className="analytics-kpi-share">{share(receivedBuckets)}% of activity</span>
            </div>
            <span className="analytics-kpi-eyebrow">DEALER RECEIPTS</span>
            <strong>{new Intl.NumberFormat('en-IN').format(receivedBuckets)}</strong>
            <span>Paint buckets purchased</span>
          </article>
          <article className="analytics-kpi-card analytics-kpi-card--blue">
            <div className="analytics-kpi-topline">
              <span className="analytics-kpi-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24"><path d="M4 20V10l8-6 8 6v10M9 20v-6h6v6M8 10h8" /></svg>
              </span>
              <span className="analytics-kpi-share">{share(soldBuckets)}% of activity</span>
            </div>
            <span className="analytics-kpi-eyebrow">DEALER SALES</span>
            <strong>{new Intl.NumberFormat('en-IN').format(soldBuckets)}</strong>
            <span>Paint buckets sold</span>
          </article>
          <article className="analytics-kpi-card analytics-kpi-card--violet">
            <div className="analytics-kpi-topline">
              <span className="analytics-kpi-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24"><path d="m12 3 2.2 4.5 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L4.8 8.2l5-.7L12 3Z" /></svg>
              </span>
              <span className="analytics-kpi-share">{share(painterBuckets)}% of activity</span>
            </div>
            <span className="analytics-kpi-eyebrow">PAINTER REWARDS</span>
            <strong>{new Intl.NumberFormat('en-IN').format(painterBuckets)}</strong>
            <span>Successful bucket-linked claims</span>
          </article>
        </div>

        <section className="analytics-chart-card sales-analytics-dealer-chart">
          <div className="analytics-chart-heading">
            <div>
              <span className="analytics-chart-eyebrow">DEALER NETWORK</span>
              <h3>Purchases vs. sales</h3>
              <p>Compare received buckets with recorded dealer sales for every dealer.</p>
            </div>
            <span className="analytics-chart-count">{dealerChartRows.length} dealers</span>
          </div>
          <InteractiveBarChart
            key={`dealer-${period}-${product}`}
            rows={dealerChartRows}
            series={[
              { label: 'Purchases', color: '#14b8a6', endColor: '#5eead4' },
              { label: 'Sales', color: '#7c3aed', endColor: '#c4b5fd' },
            ]}
            emptyLabel="No dealer activity in this date range."
          />
        </section>
          <section className="analytics-chart-card sales-analytics-painter-chart">
            <div className="analytics-chart-heading">
              <div>
                <span className="analytics-chart-eyebrow">PAINTER REWARDS</span>
                <h3>Top painters</h3>
                <p>Ranked from successful bucket-linked reward claims.</p>
              </div>
              <span className="analytics-chart-count">Top {painterChartRows.length}</span>
            </div>
            <InteractiveBarChart
              key={`painter-${period}-${product}`}
              rows={painterChartRows}
              series={[{ label: 'Painter purchases', color: '#f97316', endColor: '#fdba74' }]}
              emptyLabel="No successful painter purchases in this date range."
            />
          </section>
          <section className="analytics-chart-card sales-analytics-product-chart">
            <div className="analytics-chart-heading">
              <div>
                <span className="analytics-chart-eyebrow">PRODUCT MIX</span>
                <h3>Bucket activity by product</h3>
                <p>Compare dealer receipts, sales, and paid painter purchases.</p>
              </div>
              <span className="analytics-chart-count">{productChartRows.length} sizes</span>
            </div>
            <InteractiveBarChart
              key={`product-${period}-${product}`}
              rows={productChartRows}
              series={[
                { label: 'Purchased', color: '#14b8a6', endColor: '#5eead4' },
                { label: 'Sold', color: '#7c3aed', endColor: '#c4b5fd' },
                { label: 'Painter purchases', color: '#f97316', endColor: '#fdba74' },
              ]}
              emptyLabel="No product activity in this date range."
            />
          </section>
        </div>
      )}
      {analytics?.productBreakdown.length ? (
        <details className="mt-5 rounded-xl border border-line bg-white p-4">
          <summary className="cursor-pointer text-sm font-semibold text-ink">View exact product totals</summary>
          <Table
            columns={['Product', 'Size', 'Buckets purchased', 'Buckets sold', 'Painter purchases']}
            isEmpty={false}
            emptyLabel="No product activity in this date range."
          >
            {analytics.productBreakdown.map((row) => (
              <tr key={`${row.product}|${row.size}`} className="border-b border-line">
                <td className="py-2 px-2.5">{row.product}</td>
                <td className="py-2 px-2.5">{row.size}</td>
                <td className="py-2 px-2.5">{row.purchased}</td>
                <td className="py-2 px-2.5">{row.sold}</td>
                <td className="py-2 px-2.5">{row.painterSales}</td>
              </tr>
            ))}
          </Table>
        </details>
      ) : null}
    </Panel>
  );
}

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [payments, setPayments] = useState<DealerPaymentStatusRow[]>([]);
  const [shortages, setShortages] = useState<Product[]>([]);
  const [tracking, setTracking] = useState<ManufacturerTrackingStats | null>(null);
  const [trackingError, setTrackingError] = useState('');
  const [statsError, setStatsError] = useState('');
  const [selectedDealer, setSelectedDealer] = useState('');
  const [stockBuckets, setStockBuckets] = useState<Product[]>([]);
  const [stockPage, setStockPage] = useState(1);
  const [stockHasNext, setStockHasNext] = useState(false);
  const [stockError, setStockError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  const refreshOrders = useCallback(async () => {
    const all = await api.listOrders();
    setOrders(all.filter((o) => o.status === 'PENDING'));
  }, []);
  const refreshStats = useCallback(async () => {
    try {
      setStats(await api.getDashboardStats());
      setStatsError('');
    } catch (err) {
      setStatsError(err instanceof Error ? err.message : 'Could not refresh dashboard counts.');
    }
  }, []);
  const refreshTracking = useCallback(() => {
    setTrackingError('');
    api.getManufacturerTracking().then(setTracking).catch((err) => setTrackingError(err instanceof Error ? err.message : 'Could not load manufacturer tracking.'));
  }, []);

  useEffect(() => {
    void refreshStats();
    api.getAllDealersPaymentStatus().then(setPayments);
    api.getShortages().then(setShortages);
    refreshOrders();
    refreshTracking();
    const timer = window.setInterval(() => void refreshStats(), 30_000);
    window.addEventListener('focus', refreshStats);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshStats);
    };
  }, [refreshOrders, refreshStats, refreshTracking]);

  useEffect(() => {
    if (!selectedDealer) {
      setStockBuckets([]);
      setStockHasNext(false);
      return;
    }
    setStockError('');
    api.paged.dealerStock(selectedDealer, { page: stockPage, limit: 20 })
      .then((result) => {
        setStockBuckets(result.data);
        setStockHasNext(result.pagination.hasNextPage);
      })
      .catch((err) => setStockError(err instanceof Error ? err.message : 'Could not load dealer stock.'));
  }, [selectedDealer, stockPage]);

  const dealerOptions = tracking
    ? [...new Set([
      ...tracking.dealerStockByProduct.map((row) => row.dealer),
      ...tracking.dealerRewardClaims.map((row) => row.dealer),
    ])].sort((a, b) => a.localeCompare(b))
    : [];
  const filteredDealerStock = tracking?.dealerStockByProduct.filter((row) => !selectedDealer || row.dealer === selectedDealer) ?? [];
  const filteredDealerRewardClaims = tracking?.dealerRewardClaims.filter((row) => !selectedDealer || row.dealer === selectedDealer) ?? [];

  async function decide(orderId: string, decision: 'approve' | 'reject') {
    await api.decideOrder({ orderId, decision });
    refreshOrders();
    api.getAllDealersPaymentStatus().then(setPayments); // invoice may have just posted to the ledger
  }

  async function handleFullExport() {
    setExporting(true);
    setExportError('');
    try {
      await downloadAdminReport();
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Could not generate the report.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <PageShell>
      <Panel
        title="📊 Full Admin Report"
        subtitle="One Excel file, styled and colour-coded, covering every module you manage — catalog, accessories, batches, the full QR product log, warehouse dispatch, shortages, dealer payments, orders, and every invoice/payment."
        className="full-admin-report-panel"
        actions={
          <Button variant="green" onClick={handleFullExport} disabled={exporting}>
            {exporting ? 'Preparing report…' : '⬇ Download Full Admin Report (.xlsx)'}
          </Button>
        }
      >
        {exportError && <div className="text-red text-[13px] font-semibold">{exportError}</div>}
      </Panel>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
        {statsError && <div className="col-span-full"><Flash kind="err">{statsError}</Flash></div>}
        <StatCard n={stats?.totalProduced ?? '—'} label="Total Produced" />
        <StatCard n={stats?.factory ?? '—'} label="In Factory" />
        <StatCard n={stats?.transit ?? '—'} label="In Transit" />
        <StatCard n={stats?.dealerStock ?? '—'} label="Dealer Stock" />
        <StatCard n={stats?.sold ?? '—'} label="Sold" />
      </div>

      <Panel
        title="Manufacturer Tracking"
        subtitle="Bucket-level production, dealer stock, reward-coupon claims and Razorpay payouts."
        actions={<LinkButton type="button" onClick={refreshTracking}>Refresh tracking</LinkButton>}
      >
        <Flash kind="err">{trackingError}</Flash>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-5">
          <StatCard n={tracking?.totalManufactured ?? '—'} label="Manufactured buckets" />
          <StatCard n={tracking?.totalDispatched ?? '—'} label="Dispatched buckets" />
          <StatCard n={tracking?.coupons.generated ?? '—'} label="Coupons generated" />
          <StatCard n={tracking?.coupons.claimed ?? '—'} label="Coupons claimed" />
          <StatCard n={tracking?.coupons.pending ?? '—'} label="Coupons pending" />
          <StatCard n={tracking ? `₹${(tracking.totalRewardsPaidPaise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—'} label="Rewards paid" />
        </div>

        <Field label="Dealer Name" className="max-w-sm mb-5">
          <Select value={selectedDealer} onChange={(e) => { setSelectedDealer(e.target.value); setStockPage(1); }}>
            <option value="">All Dealers</option>
            {dealerOptions.map((dealer) => <option key={dealer} value={dealer}>{dealer}</option>)}
          </Select>
        </Field>

        <h3 className="text-[15px] font-bold text-ink mb-3">Dealer stock by product</h3>
        <Table columns={['Dealer', 'Product', 'Size', 'Available', 'In transit']} isEmpty={!filteredDealerStock.length} emptyLabel="No buckets are currently assigned to dealers.">
          {filteredDealerStock.map((row) => (
            <tr key={`${row.dealer}|${row.product}|${row.size}`} className="border-b border-line">
              <td className="py-2 px-2.5">{row.dealer}</td>
              <td className="py-2 px-2.5">{row.product}</td>
              <td className="py-2 px-2.5">{row.size}</td>
              <td className="py-2 px-2.5">{row.buckets}</td>
              <td className="py-2 px-2.5">{row.inTransit}</td>
            </tr>
          ))}
        </Table>
        {selectedDealer ? (
          <div className="mt-5">
            <h4 className="text-sm font-semibold text-ink mb-3">Inspect exact buckets held by {selectedDealer}</h4>
            <Flash kind="err">{stockError}</Flash>
            <Table columns={['Bucket ID / QR', 'Product', 'Size', 'Holder']} isEmpty={stockBuckets.length === 0} emptyLabel="No available buckets for this dealer.">
              {stockBuckets.map((bucket) => (
                <tr key={bucket.qr} className="border-b border-line">
                  <td className="py-2 px-2.5 mono">{bucket.qr}</td>
                  <td className="py-2 px-2.5">{bucket.product}</td>
                  <td className="py-2 px-2.5">{bucket.size}</td>
                  <td className="py-2 px-2.5">{bucket.holder}</td>
                </tr>
              ))}
            </Table>
            {(stockPage > 1 || stockHasNext) && <Pagination page={stockPage} hasNext={stockHasNext} onPage={setStockPage} />}
          </div>
        ) : null}

        <h3 className="text-[15px] font-bold text-ink mt-6 mb-3">Painter reward claims by dealer</h3>
        <Table columns={['Dealer', 'Claims', 'Pending payments', 'Failed payments', 'Paid claims', 'Rewards paid']} isEmpty={!filteredDealerRewardClaims.length} emptyLabel="No bucket-linked painter claims yet.">
          {filteredDealerRewardClaims.map((row) => (
            <tr key={row.dealer} className="border-b border-line">
              <td className="py-2 px-2.5">{row.dealer}</td>
              <td className="py-2 px-2.5">{row.claims}</td>
              <td className="py-2 px-2.5">{row.pending}</td>
              <td className="py-2 px-2.5">{row.failed}</td>
              <td className="py-2 px-2.5">{row.paid}</td>
              <td className="py-2 px-2.5">₹{(row.paidPaise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</td>
            </tr>
          ))}
        </Table>
      </Panel>

      <SalesAnalyticsPanel />

      <Panel title="📥 Pending Dealer Orders — Approve / Reject" subtitle="Dealer and sales-rep-booked orders waiting on your decision. Approving an order with MRP on every line auto-generates its GST invoice.">
        <br />
        <Table
          columns={['Order', 'Dealer', 'Booked By', 'Items', 'Total (incl. GST)', '']}
          isEmpty={orders.length === 0}
          emptyLabel="No pending orders."
        >
          {orders.map((o) => (
            <tr key={o.id} className="border-b border-line align-top">
              <td className="py-2 px-2.5 mono">{o.id}</td>
              <td className="py-2 px-2.5">{o.dealer}</td>
              <td className="py-2 px-2.5">{o.bookedBy || 'Self'}</td>
              <td className="py-2 px-2.5">
                {o.items.map((it, i) => (
                  <div key={i} className="text-[12px]">{it.product} ({it.size}) × {it.qty}</div>
                ))}
              </td>
              <td className="py-2 px-2.5">{o.total ? `₹${o.total}` : '—'}</td>
              <td className="py-2 px-2.5 flex gap-2">
                <LinkButton onClick={() => decide(o.id, 'approve')}>Approve</LinkButton>
                <LinkButton onClick={() => decide(o.id, 'reject')} className="text-red">Reject</LinkButton>
              </td>
            </tr>
          ))}
        </Table>
      </Panel>

      <Panel title="All Dealers — Payment Status">
        <br />
        <Table columns={['Dealer', 'Billed', 'Paid', 'Outstanding']} isEmpty={payments.length === 0}>
          {payments.map((p) => (
            <tr key={p.dealer} className="border-b border-line">
              <td className="py-2 px-2.5">{p.dealer}</td>
              <td className="py-2 px-2.5">₹{p.billed}</td>
              <td className="py-2 px-2.5">₹{p.paid}</td>
              <td className="py-2 px-2.5">
                <span className={p.outstanding > 0 ? 'text-red font-semibold' : 'text-green font-semibold'}>₹{p.outstanding}</span>
              </td>
            </tr>
          ))}
        </Table>
      </Panel>

    {/* <RewardsAdminPanel /> */}

      <Panel title="⚠ Shortage Report" subtitle="Dispatched but never confirmed received.">
        <br />
        <Table columns={['QR', 'Product', 'Size', 'Expected Holder', 'Status']} isEmpty={shortages.length === 0} emptyLabel="No shortages — everything dispatched has been accounted for.">
          {shortages.map((p) => (
            <tr key={p.qr} className="border-b border-line">
              <td className="py-2 px-2.5 mono">{p.qr}</td>
              <td className="py-2 px-2.5">{p.product}</td>
              <td className="py-2 px-2.5">{p.size}</td>
              <td className="py-2 px-2.5">{p.holder}</td>
              <td className="py-2 px-2.5"><StatusPill status={p.status} /></td>
            </tr>
          ))}
        </Table>
      </Panel>

    </PageShell>
  );
}

