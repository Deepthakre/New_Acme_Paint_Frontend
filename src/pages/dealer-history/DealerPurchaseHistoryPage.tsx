import { useEffect, useState } from 'react';
import PageShell from '../../components/layout/PageShell';
import { Modal, Panel, Table } from '../../components/ui/Misc';
import { Field, Select } from '../../components/ui/Field';
import { LinkButton } from '../../components/ui/Button';
import InvoiceCard from '../../components/ui/InvoiceCard';
import Pagination from '../../components/ui/Pagination';
import StatusPill from '../../components/ui/StatusPill';
import * as api from '../../lib/apiClient';
import type { DealerProfile, DealerPurchaseHistory, LedgerEntry } from '../../types';

const HISTORY_PAGE_SIZE = 10;

function pageRows<T>(rows: T[], page: number): T[] {
  return rows.slice((page - 1) * HISTORY_PAGE_SIZE, page * HISTORY_PAGE_SIZE);
}

function hasNextPage<T>(rows: T[], page: number): boolean {
  return page * HISTORY_PAGE_SIZE < rows.length;
}

export default function DealerPurchaseHistoryPage() {
  const [dealerNames, setDealerNames] = useState<string[]>([]);
  const [dealer, setDealer] = useState('');
  const [history, setHistory] = useState<DealerPurchaseHistory | null>(null);
  const [dealerProfile, setDealerProfile] = useState<DealerProfile | null>(null);
  const [openInvoice, setOpenInvoice] = useState<LedgerEntry | null>(null);
  const [invoicePage, setInvoicePage] = useState(1);
  const [ratePage, setRatePage] = useState(1);
  const [orderPage, setOrderPage] = useState(1);

  useEffect(() => {
    api.getAllDealersPaymentStatus().then((rows) => {
      setDealerNames(rows.map((row) => row.dealer));
    });
  }, []);

  useEffect(() => {
    if (dealerNames.length && !dealer) setDealer(dealerNames[0]);
  }, [dealerNames, dealer]);

  useEffect(() => {
    if (!dealer) return;
    setHistory(null);
    setInvoicePage(1);
    setRatePage(1);
    setOrderPage(1);
    setOpenInvoice(null);
    api.getDealerPurchaseHistory(dealer).then(setHistory);
    api.getDealerProfile(dealer).then(setDealerProfile);
  }, [dealer]);

  const invoices = history?.invoices || [];
  const rateHistory = history?.rateHistory || [];
  const orders = history?.orders || [];

  return (
    <PageShell>
      <Panel title="Dealer Purchase History Lookup" subtitle="Every order, invoice and rate this dealer has ever been billed at — same view a sales rep sees for them.">
        <br />
        <Field label="Dealer" className="mb-4 max-w-xs">
          <Select value={dealer} onChange={(event) => setDealer(event.target.value)}>
            {dealerNames.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </Select>
        </Field>

        {history && (
          <>
            <div className="grid grid-cols-3 gap-3 mb-3">
              <div className="bg-white border border-line rounded-2xl p-4 shadow-sm">
                <div className="font-display text-lg font-extrabold">₹{history.balance.billed}</div>
                <div className="text-xs text-ink-soft font-semibold uppercase">Total Billed</div>
              </div>
              <div className="bg-white border border-line rounded-2xl p-4 shadow-sm">
                <div className="font-display text-lg font-extrabold">₹{history.balance.paid}</div>
                <div className="text-xs text-ink-soft font-semibold uppercase">Total Paid</div>
              </div>
              <div className="bg-white border border-line rounded-2xl p-4 shadow-sm">
                <div className="font-display text-lg font-extrabold text-red">₹{history.balance.outstanding}</div>
                <div className="text-xs text-ink-soft font-semibold uppercase">Outstanding</div>
              </div>
            </div>
            {history.duration && (
              <div className="text-[12px] text-ink-soft mb-4">
                Dealer since <strong>{history.duration.firstInvoiceDate}</strong> — last billed{' '}
                <strong>{history.duration.lastInvoiceDate}</strong> — {history.duration.invoiceCount} invoice(s) total.
              </div>
            )}

            <div className="text-sm font-semibold mb-2">Invoices</div>
            <Table columns={['Invoice', 'Source', 'Items', 'Total (incl. GST)', 'Date', '']} isEmpty={invoices.length === 0} emptyLabel="No invoices for this dealer yet.">
              {pageRows(invoices, invoicePage).map((invoice) => (
                <tr key={invoice.invoiceId} className="border-b border-line align-top">
                  <td className="py-2 px-2.5 mono">{invoice.invoiceId}</td>
                  <td className="py-2 px-2.5">{invoice.orderId ? `Order ${invoice.orderId}` : 'Stock Receipt'}</td>
                  <td className="py-2 px-2.5">
                    {(invoice.items || []).map((item, index) => (
                      <div key={index} className="text-[12px]">{item.product} ({item.size}) × {item.qty} @ ₹{item.mrp}</div>
                    ))}
                  </td>
                  <td className="py-2 px-2.5">₹{invoice.amount.toFixed(2)}</td>
                  <td className="py-2 px-2.5 text-ink-soft">{invoice.date}</td>
                  <td className="py-2 px-2.5"><LinkButton onClick={() => setOpenInvoice(invoice)}>View Bill</LinkButton></td>
                </tr>
              ))}
            </Table>
            {(invoicePage > 1 || hasNextPage(invoices, invoicePage)) && (
              <Pagination page={invoicePage} hasNext={hasNextPage(invoices, invoicePage)} onPage={setInvoicePage} />
            )}

            <div className="text-sm font-semibold mb-2 mt-5">Rate History — every product/size this dealer has been billed at</div>
            <Table columns={['Product', 'Size', 'Qty', 'Rate (₹)', 'Invoice', 'Date']} isEmpty={rateHistory.length === 0} emptyLabel="No rate history yet.">
              {pageRows(rateHistory, ratePage).map((rate, index) => (
                <tr key={`${rate.invoiceId || 'rate'}-${rate.product}-${rate.size}-${index}`} className="border-b border-line">
                  <td className="py-2 px-2.5">{rate.product}</td>
                  <td className="py-2 px-2.5">{rate.size}</td>
                  <td className="py-2 px-2.5">{rate.qty}</td>
                  <td className="py-2 px-2.5">₹{rate.mrp}</td>
                  <td className="py-2 px-2.5 mono text-[11px]">{rate.invoiceId}</td>
                  <td className="py-2 px-2.5 text-ink-soft">{rate.date}</td>
                </tr>
              ))}
            </Table>
            {(ratePage > 1 || hasNextPage(rateHistory, ratePage)) && (
              <Pagination page={ratePage} hasNext={hasNextPage(rateHistory, ratePage)} onPage={setRatePage} />
            )}

            <div className="text-sm font-semibold mb-2 mt-5">Orders</div>
            <Table columns={['Order', 'Booked By', 'Items', 'Total (incl. GST)', 'Status', 'Invoice', 'Date']} isEmpty={orders.length === 0}>
              {pageRows(orders, orderPage).map((order) => (
                <tr key={order.id} className="border-b border-line align-top">
                  <td className="py-2 px-2.5 mono">{order.id}</td>
                  <td className="py-2 px-2.5">{order.bookedBy || 'Self'}</td>
                  <td className="py-2 px-2.5">
                    {order.items.map((item, index) => (
                      <div key={index} className="text-[12px]">{item.product} ({item.size}) × {item.qty}{item.mrp ? ` @ ₹${item.mrp}` : ''}</div>
                    ))}
                  </td>
                  <td className="py-2 px-2.5">{order.total ? `₹${order.total}` : '—'}</td>
                  <td className="py-2 px-2.5"><StatusPill status={order.status} /></td>
                  <td className="py-2 px-2.5 mono text-[11px]">{order.invoiceId || '—'}</td>
                  <td className="py-2 px-2.5 text-ink-soft">{order.date}</td>
                </tr>
              ))}
            </Table>
            {(orderPage > 1 || hasNextPage(orders, orderPage)) && (
              <Pagination page={orderPage} hasNext={hasNextPage(orders, orderPage)} onPage={setOrderPage} />
            )}
          </>
        )}
      </Panel>

      {openInvoice && (
        <Modal title={`Bill ${openInvoice.invoiceId}`} onClose={() => setOpenInvoice(null)}>
          <InvoiceCard invoice={openInvoice} dealer={dealer} dealerProfile={dealerProfile} />
        </Modal>
      )}
    </PageShell>
  );
}
