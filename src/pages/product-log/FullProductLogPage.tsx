import { useCallback, useEffect, useRef, useState } from 'react';
import PageShell from '../../components/layout/PageShell';
import { Flash, Panel, Table } from '../../components/ui/Misc';
import { Field, Select, TextInput } from '../../components/ui/Field';
import Pagination from '../../components/ui/Pagination';
import StatusPill from '../../components/ui/StatusPill';
import * as api from '../../lib/apiClient';
import { STATUS_LABELS } from '../../lib/constants';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import type { Product, ProductStatus } from '../../types';

const LOG_PAGE_SIZE = 10;
const LOG_STATUS_OPTIONS: ProductStatus[] = ['FACTORY', 'TRANSIT', 'DEALER', 'SOLD', 'RETURNED'];

export default function FullProductLogPage() {
  const [rows, setRows] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [statusFilter, setStatusFilter] = useState<ProductStatus | 'all'>('all');

  const reqIdRef = useRef(0);

  const fetchPage = useCallback(
    async (pageNo: number) => {
      const reqId = ++reqIdRef.current;
      setLoading(true);
      setError('');
      try {
        const { data, pagination } = await api.paged.fullProductLog({
          page: pageNo,
          limit: LOG_PAGE_SIZE,
          sort: '-_id',
          search: debouncedSearch.trim() || undefined,
          status: statusFilter === 'all' ? undefined : statusFilter,
        });
        if (reqId !== reqIdRef.current) return;
        setRows(data);
        setPage(pagination.page);
        setTotal(pagination.totalItems);
        setHasNext(pagination.hasNextPage);
      } catch (err) {
        if (reqId !== reqIdRef.current) return;
        setError(err instanceof Error ? err.message : 'Could not load the product log.');
      } finally {
        if (reqId === reqIdRef.current) setLoading(false);
      }
    },
    [debouncedSearch, statusFilter]
  );

  useEffect(() => {
    setPage(1);
    fetchPage(1);
  }, [fetchPage]);

  return (
    <PageShell>
      <Panel
        title="Full Product Log"
        subtitle={`Page ${page} · Showing ${rows.length} of ${total}${
          statusFilter === 'all' ? '' : ` ${STATUS_LABELS[statusFilter]}`
        } units, newest first. Full data is also available in the Product Log sheet of the Full Admin Report on Dashboard.`}
      >
        <br />
        <Flash kind="err">{error}</Flash>
        <div className="flex flex-wrap gap-3 mb-4 items-end">
          <Field label="Search QR / Batch / Product / Holder" className="flex-1 min-w-[220px]">
            <TextInput
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="PRD-2026-004522, BATCH-0046, Royale Blue, dealer name…"
            />
          </Field>
          <Field label="Status">
            <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as ProductStatus | 'all')}>
              <option value="all">All</option>
              {LOG_STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>
                  {STATUS_LABELS[status]}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Table
          columns={['QR', 'Batch', 'Product', 'Size', 'Status', 'Holder']}
          isEmpty={rows.length === 0}
          emptyLabel={loading ? 'Loading…' : 'No units match.'}
        >
          {rows.map((product) => (
            <tr key={product.qr} className="border-b border-line">
              <td className="py-2 px-2.5 mono">{product.qr}</td>
              <td className="py-2 px-2.5 mono">{product.batchId}</td>
              <td className="py-2 px-2.5">{product.product}</td>
              <td className="py-2 px-2.5">{product.size}</td>
              <td className="py-2 px-2.5"><StatusPill status={product.status} /></td>
              <td className="py-2 px-2.5">{product.holder}</td>
            </tr>
          ))}
        </Table>

        {(page > 1 || hasNext) && (
          <Pagination page={page} hasNext={hasNext} onPage={fetchPage} />
        )}
      </Panel>
    </PageShell>
  );
}
