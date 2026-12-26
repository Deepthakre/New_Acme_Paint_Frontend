import { useCallback, useEffect, useState } from 'react';
import PageShell from '../../components/layout/PageShell';
import { Panel, Table, StatCard } from '../../components/ui/Misc';
import Button, { LinkButton } from '../../components/ui/Button';
import StatusPill from '../../components/ui/StatusPill';
import * as api from '../../lib/apiClient';
import { downloadAdminReport } from '../../lib/adminExport';
import type { DashboardStats, DealerPaymentStatusRow, Order, Product } from '../../types';
// import RewardsAdminPanel from './RewardsAdminPanel';

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [payments, setPayments] = useState<DealerPaymentStatusRow[]>([]);
  const [shortages, setShortages] = useState<Product[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  const refreshOrders = useCallback(async () => {
    const all = await api.listOrders();
    setOrders(all.filter((o) => o.status === 'PENDING'));
  }, []);

  useEffect(() => {
    api.getDashboardStats().then(setStats);
    api.getAllDealersPaymentStatus().then(setPayments);
    api.getShortages().then(setShortages);
    refreshOrders();
  }, [refreshOrders]);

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
        actions={
          <Button variant="green" onClick={handleFullExport} disabled={exporting}>
            {exporting ? 'Preparing report…' : '⬇ Download Full Admin Report (.xlsx)'}
          </Button>
        }
      >
        {exportError && <div className="text-red text-[13px] font-semibold">{exportError}</div>}
      </Panel>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
        <StatCard n={stats?.totalProduced ?? '—'} label="Total Produced" />
        <StatCard n={stats?.factory ?? '—'} label="In Factory" />
        <StatCard n={stats?.transit ?? '—'} label="In Transit" />
        <StatCard n={stats?.dealerStock ?? '—'} label="Dealer Stock" />
        <StatCard n={stats?.sold ?? '—'} label="Sold" />
      </div>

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

