import { useCallback, useEffect, useState, type ReactNode } from 'react';
import PageShell from '../../components/layout/PageShell';
import { Panel } from '../../components/ui/Misc';
import Button, { LinkButton } from '../../components/ui/Button';
import StatusPill from '../../components/ui/StatusPill';
import { IconFactory, IconWarehouse, IconTruck, IconStorefront, IconCheck, IconClipboardList, IconAlertTriangle, IconDownload, IconSearch, IconUsers } from '../../components/ui/Icons';
import Pagination from '../../components/ui/Pagination';
import { Field, Select } from '../../components/ui/Field';
import { Flash } from '../../components/ui/Misc';
import * as api from '../../lib/apiClient';
import { downloadAdminReport } from '../../lib/adminExport';
import type { DashboardStats, DealerPaymentStatusRow, ManufacturerTrackingStats, Order, Product } from '../../types';
import SalesAnalyticsPanel from './SalesAnalyticsPanel';
import './dashboard.css';
// import RewardsAdminPanel from './RewardsAdminPanel';

const rupees = (value: number) => `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const count = (value: number | undefined) => value?.toLocaleString('en-IN') ?? '—';
const matches = (query: string, ...values: unknown[]) => values.join(' ').toLowerCase().includes(query.trim().toLowerCase());
const jumpTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
const SECTIONS = [['overview', 'Overview'], ['tracking', 'Tracking'], ['analytics', 'Analytics'], ['orders', 'Orders'], ['payments', 'Payments'], ['shortages', 'Shortages']];

function Kpi({ tone, icon, label, value }: { tone: string; icon: ReactNode; label: string; value: ReactNode }) {
  return (
    <article className={`dash-kpi dash-tone-${tone}`}>
      <span className="dash-kpi-icon" aria-hidden="true">{icon}</span>
      <strong>{value}</strong>
      <span>{label}</span>
    </article>
  );
}

/** Table that turns into stacked cards on phones. */
function DataTable({ columns, rows, empty }: { columns: string[]; rows: Array<{ key: string; cells: ReactNode[] }>; empty: string }) {
  return (
    <div className="ui-table-wrap dash-table">
      <table className="ui-table">
        <thead><tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0
            ? <tr><td colSpan={columns.length} className="ui-table-empty">{empty}</td></tr>
            : rows.map((row) => <tr key={row.key}>{row.cells.map((cell, i) => <td key={columns[i]} data-label={columns[i]}>{cell}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

function Search({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return (
    <label className="dash-search">
      <IconSearch className="w-4 h-4" />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} />
    </label>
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

  const [orderQuery, setOrderQuery] = useState('');
  const [paymentQuery, setPaymentQuery] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'due' | 'settled'>('all');
  const [shortageQuery, setShortageQuery] = useState('');
  const [loaded, setLoaded] = useState({ orders: false, payments: false, shortages: false });
  const [loadError, setLoadError] = useState('');
  const failed = (what: string) => () => setLoadError(`Could not load ${what}. Refresh the page to try again.`);

  const refreshOrders = useCallback(async () => {
    const all = await api.listOrders();
    setOrders(all.filter((o) => o.status === 'PENDING'));
    setLoaded((state) => ({ ...state, orders: true }));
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
    api.getAllDealersPaymentStatus().then((rows) => { setPayments(rows); setLoaded((state) => ({ ...state, payments: true })); }).catch(failed('dealer payments'));
    api.getShortages().then((rows) => { setShortages(rows); setLoaded((state) => ({ ...state, shortages: true })); }).catch(failed('the shortage report'));
    refreshOrders().catch(failed('pending orders'));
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

  const due = payments.filter((p) => p.outstanding > 0);
  const totalDue = due.reduce((sum, p) => sum + p.outstanding, 0);
  const orderValue = orders.reduce((sum, o) => sum + (o.total ?? 0), 0);
  const claims = tracking?.dealerRewardClaims ?? [];
  const pendingClaims = claims.reduce((sum, row) => sum + row.pending, 0);
  const failedClaims = claims.reduce((sum, row) => sum + row.failed, 0);
  const attention = [
    { id: 'orders', tone: 'amber', icon: <IconClipboardList />, label: 'Orders awaiting approval', value: loaded.orders ? count(orders.length) : '—', note: loaded.orders ? `${rupees(orderValue)} in priced orders` : 'Loading' },
    { id: 'payments', tone: 'pink', icon: <IconUsers />, label: 'Outstanding dues', value: loaded.payments ? rupees(totalDue) : '—', note: loaded.payments ? `${due.length} dealers owe money` : 'Loading' },
    { id: 'shortages', tone: 'coral', icon: <IconAlertTriangle />, label: 'Unconfirmed buckets', value: loaded.shortages ? count(shortages.length) : '—', note: 'Dispatched, never received' },
    { id: 'claims', tone: 'violet', icon: <IconCheck />, label: 'Reward payouts pending', value: tracking ? count(pendingClaims) : '—', note: tracking ? `${failedClaims} failed` : 'Loading' },
  ];
  const stages = [
    { label: 'Factory', value: stats?.factory ?? 0, color: '#2477c9' },
    { label: 'Transit', value: stats?.transit ?? 0, color: '#eaa315' },
    { label: 'Dealer stock', value: stats?.dealerStock ?? 0, color: '#0d9488' },
    { label: 'Sold', value: stats?.sold ?? 0, color: '#d6337a' },
  ];
  const stageTotal = stages.reduce((sum, stage) => sum + stage.value, 0);
  const shownOrders = orders.filter((o) => matches(orderQuery, o.id, o.dealer, o.bookedBy, ...o.items.map((it) => it.product)));
  const shownPayments = payments.filter((p) => matches(paymentQuery, p.dealer) && (paymentFilter === 'all' || (paymentFilter === 'due') === (p.outstanding > 0)));
  const shownShortages = shortages.filter((p) => matches(shortageQuery, p.qr, p.product, p.size, p.holder));

  return (
    <PageShell>
      <div className="dash">
        <nav className="dash-nav no-print" aria-label="Dashboard sections">
          {SECTIONS.map(([id, label]) => <button key={id} type="button" onClick={() => jumpTo(id)}>{label}</button>)}
          <Button variant="green" onClick={handleFullExport} disabled={exporting} title="One Excel file covering catalog, batches, QR log, dispatch, shortages, payments, orders and invoices">
            <IconDownload className="w-4 h-4" /> {exporting ? 'Preparing report…' : 'Download Full Admin Report (.xlsx)'}
          </Button>
        </nav>
        {exportError && <Flash kind="err">{exportError}</Flash>}
        {statsError && <Flash kind="err">{statsError}</Flash>}
        {loadError && <Flash kind="err">{loadError}</Flash>}

        <section id="overview" className="dash-anchor">
          <div className="dash-kpis">
            <Kpi tone="violet" icon={<IconFactory />} label="Total produced" value={count(stats?.totalProduced)} />
            <Kpi tone="blue" icon={<IconWarehouse />} label="In factory" value={count(stats?.factory)} />
            <Kpi tone="amber" icon={<IconTruck />} label="In transit" value={count(stats?.transit)} />
            <Kpi tone="teal" icon={<IconStorefront />} label="Dealer stock" value={count(stats?.dealerStock)} />
            <Kpi tone="pink" icon={<IconCheck />} label="Sold" value={count(stats?.sold)} />
          </div>
          <div className="dash-pipeline">
            <h3>Where the buckets are now</h3>
            <div className="dash-bar">
              {stages.map((s) => s.value > 0 && <i key={s.label} style={{ flexGrow: s.value, background: s.color }} title={`${s.label}: ${count(s.value)}`} />)}
            </div>
            <ul>
              {stages.map((s) => <li key={s.label}><i style={{ background: s.color }} />{s.label} <b>{stageTotal ? Math.round((s.value / stageTotal) * 100) : 0}%</b></li>)}
            </ul>
          </div>
          <div className="dash-attention">
            {attention.map((a) => (
              <button key={a.id} type="button" className={`dash-alert dash-tone-${a.tone}`} onClick={() => jumpTo(a.id)}>
                <span className="dash-kpi-icon" aria-hidden="true">{a.icon}</span>
                <span><small>{a.label}</small><strong>{a.value}</strong><small>{a.note}</small></span>
              </button>
            ))}
          </div>
        </section>

        <div id="tracking" className="dash-anchor">
          <Panel title="Manufacturer Tracking" subtitle="Bucket-level production, dealer stock, reward-coupon claims and Razorpay payouts." actions={<LinkButton type="button" onClick={refreshTracking}>Refresh tracking</LinkButton>}>
            <Flash kind="err">{trackingError}</Flash>
            <dl className="dash-facts">
              {[
                ['Manufactured buckets', count(tracking?.totalManufactured)],
                ['Dispatched buckets', count(tracking?.totalDispatched)],
                ['Coupons generated', count(tracking?.coupons.generated)],
                ['Coupons claimed', count(tracking?.coupons.claimed)],
                ['Coupons pending', count(tracking?.coupons.pending)],
                ['Rewards paid', tracking ? rupees(tracking.totalRewardsPaidPaise / 100) : '—'],
              ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
            <Field label="Dealer Name" className="max-w-sm mb-4">
              <Select value={selectedDealer} onChange={(e) => { setSelectedDealer(e.target.value); setStockPage(1); }}>
                <option value="">All Dealers</option>
                {dealerOptions.map((dealer) => <option key={dealer} value={dealer}>{dealer}</option>)}
              </Select>
            </Field>
            <h3 className="dash-h">Dealer stock by product</h3>
            <DataTable columns={['Dealer', 'Product', 'Size', 'Available', 'In transit']} empty="No buckets are currently assigned to dealers."
              rows={filteredDealerStock.map((row) => ({ key: `${row.dealer}|${row.product}|${row.size}`, cells: [row.dealer, row.product, row.size, <span className="dash-badge is-ok">{row.buckets}</span>, <span className={`dash-badge ${row.inTransit ? 'is-warn' : ''}`}>{row.inTransit}</span>] }))} />
            {selectedDealer && (
              <div className="mt-5">
                <h3 className="dash-h">Exact buckets held by {selectedDealer}</h3>
                <Flash kind="err">{stockError}</Flash>
                <DataTable columns={['Bucket ID / QR', 'Product', 'Size', 'Holder']} empty="No available buckets for this dealer."
                  rows={stockBuckets.map((b) => ({ key: b.qr, cells: [<span className="mono">{b.qr}</span>, b.product, b.size, b.holder] }))} />
                {(stockPage > 1 || stockHasNext) && <Pagination page={stockPage} hasNext={stockHasNext} onPage={setStockPage} />}
              </div>
            )}
            <h3 id="claims" className="dash-h dash-anchor mt-6">Painter reward claims by dealer</h3>
            <DataTable columns={['Dealer', 'Claims', 'Pending payments', 'Failed payments', 'Paid claims', 'Rewards paid']} empty="No bucket-linked painter claims yet."
              rows={filteredDealerRewardClaims.map((row) => ({ key: row.dealer, cells: [row.dealer, row.claims, <span className={`dash-badge ${row.pending ? 'is-warn' : ''}`}>{row.pending}</span>, <span className={`dash-badge ${row.failed ? 'is-bad' : ''}`}>{row.failed}</span>, <span className="dash-badge is-ok">{row.paid}</span>, rupees(row.paidPaise / 100)] }))} />
          </Panel>
        </div>

        <div id="analytics" className="dash-anchor"><SalesAnalyticsPanel /></div>

        <div id="orders" className="dash-anchor">
          <Panel title="Pending Dealer Orders: Approve / Reject" subtitle="Dealer and sales-rep-booked orders waiting on your decision. Approving an order with MRP on every line auto-generates its GST invoice." actions={<Search value={orderQuery} onChange={setOrderQuery} label="Search orders" />}>
            <DataTable columns={['Order', 'Dealer', 'Booked By', 'Items', 'Total (incl. GST)', 'Status', 'Action']} empty={orderQuery ? 'No orders match your search.' : 'No pending orders.'}
              rows={shownOrders.map((o) => ({ key: o.id, cells: [
                <span className="mono">{o.id}</span>, o.dealer, o.bookedBy || 'Self',
                <div>{o.items.map((it, i) => <div key={i}>{it.product} ({it.size}) × {it.qty}</div>)}</div>,
                o.total ? rupees(o.total) : '—', <StatusPill status={o.status} />,
                <div className="flex gap-2"><button type="button" className="dash-action is-ok" onClick={() => decide(o.id, 'approve')}>Approve</button><button type="button" className="dash-action is-bad" onClick={() => decide(o.id, 'reject')}>Reject</button></div>,
              ] }))} />
          </Panel>
        </div>

        <div id="payments" className="dash-anchor">
          <Panel title="All Dealers: Payment Status" actions={
            <div className="dash-filters">
              <Search value={paymentQuery} onChange={setPaymentQuery} label="Search dealers" />
              <select aria-label="Payment status" value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value as typeof paymentFilter)}>
                <option value="all">All</option><option value="due">Outstanding</option><option value="settled">Settled</option>
              </select>
            </div>
          }>
            <DataTable columns={['Dealer', 'Billed', 'Paid', 'Outstanding', 'Status']} empty={payments.length ? 'No dealers match these filters.' : 'Nothing here yet.'}
              rows={shownPayments.map((p) => ({ key: p.dealer, cells: [p.dealer, rupees(p.billed), rupees(p.paid), <b>{rupees(p.outstanding)}</b>, <span className={`dash-badge ${p.outstanding > 0 ? 'is-bad' : 'is-ok'}`}>{p.outstanding > 0 ? 'Due' : 'Settled'}</span>] }))} />
          </Panel>
        </div>

        {/* <RewardsAdminPanel /> */}

        <div id="shortages" className="dash-anchor">
          <Panel title="Shortage Report" subtitle="Dispatched but never confirmed received." actions={<Search value={shortageQuery} onChange={setShortageQuery} label="Search shortages" />}>
            <DataTable columns={['QR', 'Product', 'Size', 'Expected Holder', 'Status']} empty={shortages.length ? 'No shortages match your search.' : 'No shortages. Everything dispatched has been accounted for.'}
              rows={shownShortages.map((p) => ({ key: p.qr, cells: [<span className="mono">{p.qr}</span>, p.product, p.size, p.holder, <StatusPill status={p.status} />] }))} />
          </Panel>
        </div>
      </div>
    </PageShell>
  );
}