import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Panel, Table, Flash, StatCard } from '../../components/ui/Misc';
import { Field, TextInput, Select } from '../../components/ui/Field';
import Button, { LinkButton } from '../../components/ui/Button';
import Pagination from '../../components/ui/Pagination';
import StatusPill from '../../components/ui/StatusPill';
import QrScanner from '../../components/ui/QrScanner';
import * as api from '../../lib/apiClient';
import { barcodesCsv, DEFAULT_STICKER_PAPER, downloadText, isLocalUrl, isStickerPaperValid, MAX_ROLL_WIDTH_MM, minRollWidth, pageSizeMm, printRewardStickers, publicBaseUrl, STICKER_CSS, stickerRowPreview, type StickerPaper } from '../../lib/printRewardStickers';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { SIZE_OPTIONS } from '../../lib/constants';
import { formatPaise, type ActiveRewardBarcode, type BarcodeRun, type Batch, type GenerateBarcodesResult, type PainterAdminRow, type RewardBarcodeAdminRow, type RewardClaimRow, type RewardRate, type RewardStats } from '../../types';

type Tab = 'claims' | 'rates' | 'generate' | 'activate' | 'stickers' | 'painters';
const TABS: [Tab, string][] = [['claims', 'Claims & payouts'], ['rates', 'Reward rates'], ['generate', 'Generate & print'], ['activate', 'Activate stickers'], ['stickers', 'Printed stickers'], ['painters', 'Painters']];
const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

export default function RewardsAdminPanel() {
  const [tab, setTab] = useState<Tab>('claims');
  const [stats, setStats] = useState<RewardStats | null>(null);
  const [error, setError] = useState('');

  const loadStats = useCallback(() => { api.getRewardStats().then(setStats).catch((e) => setError(errMsg(e))); }, []);
  useEffect(() => { loadStats(); const t = setInterval(loadStats, 30000); return () => clearInterval(t); }, [loadStats]);

  const money = (n: number | undefined) => (stats ? formatPaise(n) : '—');
  const times = (n: number | undefined, word: string) => (stats ? `${n} ${word}${n === 1 ? '' : 's'}` : 'Loading…');

  return (
    <div className="rw-page">
      <Flash kind="err">{error}</Flash>
      {stats?.provider === 'mock' && <Flash kind="err">Payment mode is MOCK (testing). No real money is sent. Set PAYOUT_PROVIDER=razorpay on the server for live payments.</Flash>}
      {stats?.testMode && <Flash kind="ok">Payment mode is RAZORPAY TEST (sandbox). No real money is sent. Payouts stay “Processing” until you change their status in the RazorpayX test dashboard.</Flash>}
      {stats && stats.needsReview > 0 && <Flash kind="err">{stats.needsReview} payment(s) could not reach the payment gateway after many tries — open “Claims &amp; payouts” and press Retry.</Flash>}

      <Panel title="Sticker barcode to automatic UPI payment" subtitle="Generate and print unique stickers, then activate each one in the Activate stickers tab before putting it inside a bucket. Painters can scan activated stickers and verify by OTP to claim the bucket-size reward to their UPI ID.">
        <h3 className="rw-heading">Payouts</h3>
        <div className="rw-stats">
          <StatCard n={money(stats?.claimedTodayPaise)} label={<>Claimed today<span>{times(stats?.claimsToday, 'claim')}</span></>} />
          <StatCard n={money(stats?.paid.totalPaise)} label={<>Paid to painters<span>{times(stats?.paid.count, 'payment')}</span></>} />
          <StatCard n={money(stats?.inProgress.totalPaise)} label={<>Payment in progress<span>{times(stats?.inProgress.count, 'payment')}</span></>} />
          <div className={stats && stats.failed.count > 0 ? 'rw-alert' : 'contents'}>
            <StatCard n={money(stats?.failed.totalPaise)} label={<>Failed (painter must fix UPI)<span>{times(stats?.failed.count, 'payment')}</span></>} />
          </div>
        </div>
        <h3 className="rw-heading">Stickers and painters</h3>
        <div className="rw-stats is-five">
          <StatCard n={stats?.stickers.INACTIVE ?? '—'} label="Stickers awaiting activation" />
          <StatCard n={stats?.stickers.ACTIVE ?? '—'} label="Stickers active / claimable" />
          <StatCard n={stats?.stickers.CLAIMED ?? '—'} label="Stickers claimed" />
          <StatCard n={stats?.stickers.VOID ?? '—'} label="Stickers cancelled" />
          <StatCard n={stats?.painters ?? '—'} label="Painters" />
        </div>
      </Panel>

      <div className="mfg-tabs rw-tabs no-print" role="tablist" aria-label="Painter reward sections">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={`mfg-tab ${tab === k ? 'is-active' : ''}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {tab === 'claims' && <ClaimsTab onChange={loadStats} />}
      {tab === 'rates' && <RatesTab />}
      {tab === 'generate' && <GenerateTab onChange={loadStats} />}
      {tab === 'activate' && <ActivateStickersTab onChange={loadStats} />}
      {tab === 'stickers' && <StickersTab onChange={loadStats} />}
      {tab === 'painters' && <PaintersTab />}
    </div>
  );
}

// ------------------------------------------------------------------ pack units
// A rate's unit is the ending of its size string ("20L", "50ML", "5KG", "12PCS"), which the server stores as is.
// OTHER holds any size without a recognised ending, so that no existing rate is ever hidden.
type Unit = 'L' | 'ML' | 'KG' | 'PCS' | 'OTHER';
const UNITS: { key: Unit; label: string; suffix: string; example: string }[] = [
  { key: 'L', label: 'Litres', suffix: 'L', example: '20' },
  { key: 'ML', label: 'Millilitres', suffix: 'ML', example: '50' },
  { key: 'KG', label: 'KG', suffix: 'KG', example: '25' },
  { key: 'PCS', label: 'Pieces', suffix: 'PCS', example: '12' },
  { key: 'OTHER', label: 'Other', suffix: '', example: '' },
];
const unitOf = (size: string): Unit => {
  const v = normalizeRewardSize(size);
  if (/\dML$/.test(v)) return 'ML';
  if (/\d(KG|KGS)$/.test(v)) return 'KG';
  if (/\d(PCS|PC|PIECE|PIECES)$/.test(v)) return 'PCS';
  if (/\d(L|LTR|LITRE|LITRES)$/.test(v)) return 'L';
  return 'OTHER';
};
const normalizeRewardSize = (size: string) => size.toUpperCase().replace(/\s+/g, '');
const bySize = (a: RewardRate, b: RewardRate) => a.size.localeCompare(b.size, 'en', { numeric: true });

// ------------------------------------------------------------------ claims & payouts
function ClaimsTab({ onChange }: { onChange: () => void }) {
  const [rows, setRows] = useState<RewardClaimRow[]>([]);
  const [status, setStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search, 300);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(() => {
    api.paged.rewardClaims({ page, limit: 20, status, search: q.trim() || undefined })
      .then((r) => { setRows(r.data); setHasNext(r.pagination.hasNextPage); })
      .catch((e) => setError(errMsg(e)));
  }, [page, status, q]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [status, q]);

  async function act(id: string, fn: (id: string) => Promise<unknown>) {
    setBusyId(id); setError('');
    try { await fn(id); load(); onChange(); } catch (e) { setError(errMsg(e)); } finally { setBusyId(''); }
  }

  return (
    <Panel title="Claims & payouts" subtitle={<>Payments are sent automatically. You only need to act on <b>Failed</b> (wrong UPI ID — the painter can fix it, or press Retry) and on payments stuck in progress for a long time (<b>Check status</b>).</>}>
      <Flash kind="err">{error}</Flash>
      <div className="rw-form rw-form-top">
        <Field label="Status" className="rw-narrow"><Select value={status} onChange={(e) => setStatus(e.target.value)}><option value="ALL">All</option><option value="QUEUED">Sending</option><option value="PROCESSING">Processing</option><option value="PAID">Paid</option><option value="FAILED">Failed</option></Select></Field>
        <Field label="Search name / mobile / UPI / claim / sticker" className="rw-wide"><TextInput value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
        <Button variant="violet" onClick={load}>Refresh</Button>
      </div>
      <Table columns={['Claim', 'Painter', 'UPI ID', 'Bucket ID', 'Dealer', 'Size', 'Reward', 'Status', 'When', '']} isEmpty={rows.length === 0} emptyLabel="No claims yet.">
        {rows.map((c) => (
          <tr key={c.id}>
            <td data-label="Claim"><div><div className="mono text-xs">{c.id}</div><div className="mono text-[11px] text-ink-soft">{c.barcodeSerial}</div></div></td>
            <td data-label="Painter"><div><div className="font-semibold">{c.painterName}</div><div className="mono text-[11px] text-ink-soft">{c.mobile} · {c.city}</div></div></td>
            <td data-label="UPI ID" className="mono">{c.upiId}</td>
            <td data-label="Bucket ID" className="mono">{c.bucketId || '—'}</td>
            <td data-label="Dealer">{c.dealer || '—'}</td>
            <td data-label="Size">{c.size}</td>
            <td data-label="Reward" className="font-semibold whitespace-nowrap">{formatPaise(c.amountPaise)}</td>
            <td data-label="Status"><div>
              <StatusPill status={c.status} />
              {c.status === 'FAILED' && c.failureReason && <div className="text-[11px] text-red max-w-[220px]">{c.failureReason}</div>}
              {c.status === 'PAID' && c.utr && <div className="mono text-[11px] text-ink-soft">UTR {c.utr}</div>}
              {c.needsReview && <div className="text-[11px] text-red">Gateway unreachable — retry</div>}
            </div></td>
            <td data-label="When" className="text-xs">{fmt(c.createdAt)}</td>
            <td className="rw-actions">
              {(c.status === 'FAILED' || (c.status === 'QUEUED' && c.needsReview)) && <LinkButton type="button" disabled={busyId === c.id} onClick={() => act(c.id, api.retryRewardClaim)}>Retry</LinkButton>}
              {c.status === 'PROCESSING' && <LinkButton type="button" disabled={busyId === c.id} onClick={() => act(c.id, api.checkRewardClaim)}>Check status</LinkButton>}
            </td>
          </tr>
        ))}
      </Table>
      <Pagination page={page} hasNext={hasNext} onPage={setPage} />
    </Panel>
  );
}

// ------------------------------------------------------------------ rates
function RatesTab() {
  const [rates, setRates] = useState<RewardRate[]>([]);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [unit, setUnit] = useState<Unit>('L');
  const [quantity, setQuantity] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const load = useCallback(() => { api.listRewardRates().then(setRates).catch((e) => setError(errMsg(e))); }, []);
  useEffect(() => { load(); }, [load]);

  async function save(sz: string, rupees: string, active = true) {
    setError(''); setOk('');
    try { await api.setRewardRate({ size: sz, amountRupees: Number(rupees), active }); setOk(`Saved ${sz}.`); setEdit((e) => { const n = { ...e }; delete n[sz]; return n; }); load(); } catch (e) { setError(errMsg(e)); }
  }
  const current = UNITS.find((u) => u.key === unit)!;
  const shown = rates.filter((r) => unitOf(r.size) === unit).sort(bySize);
  const countFor = (u: Unit) => rates.filter((r) => unitOf(r.size) === u).length;
  const validQuantity = Number(quantity) > 0;

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!validQuantity) return;
    await save(`${Number(quantity)}${current.suffix}`, amount);
    setQuantity(''); setAmount('');
  }
  function pickUnit(u: Unit) {
    setUnit(u); setQuantity(''); setAmount(''); setError(''); setOk('');
  }
  const known = new Set(rates.map((r) => r.size));
    const suggestions = (unit === 'ML' ? ['50ML', '100ML', '250ML', '500ML', '750ML', '1000ML'] : SIZE_OPTIONS)
      .filter((s) => unitOf(s) === unit && !known.has(s.toUpperCase()));

  return (
    <Panel title="Reward rates" subtitle="How much a painter earns for ONE pack of each size, set separately for litres, millilitres, KG and pieces. It is a fixed amount per sticker, not multiplied by the quantity. The rate is read at the moment the painter claims, so a change applies to stickers not yet claimed.">
      <Flash kind="err">{error}</Flash>
      <Flash kind="ok">{ok}</Flash>
      <div className="mfg-tabs rw-switch" role="group" aria-label="Rate unit">
        {UNITS.filter((u) => u.key !== 'OTHER' || countFor('OTHER') > 0).map((u) => (
          <button key={u.key} type="button" aria-pressed={unit === u.key} onClick={() => pickUnit(u.key)} className={`mfg-tab ${unit === u.key ? 'is-active' : ''}`}>{u.label} ({countFor(u.key)})</button>
        ))}
      </div>
      <Table columns={['Pack size', 'Reward (₹)', 'Active', '']} isEmpty={shown.length === 0} emptyLabel={`No ${unit === 'L' ? 'litre' : unit === 'PCS' ? 'piece' : current.label} rates yet. Add one below — stickers can only be made for sizes that have a rate.`}>
        {shown.map((r) => {
          const val = edit[r.size] ?? String(r.amountPaise / 100);
          return (
            <tr key={r.size}>
              <td data-label="Pack size" className="font-semibold">{r.size}</td>
              <td data-label="Reward (₹)" className="w-44"><TextInput aria-label={`Reward in rupees for ${r.size}`} inputMode="decimal" value={val} onChange={(e) => setEdit({ ...edit, [r.size]: e.target.value.replace(/[^\d.]/g, '') })} /></td>
              <td data-label="Active"><div><StatusPill status={r.active ? 'ACTIVE' : 'PAUSED'} /></div></td>
              <td className="rw-actions"><div className="rw-row">
                <LinkButton type="button" disabled={!Number(val)} onClick={() => save(r.size, val, r.active)}>Save</LinkButton><LinkButton type="button" onClick={() => save(r.size, String(r.amountPaise / 100), !r.active)}>{r.active ? 'Pause' : 'Activate'}</LinkButton>
              </div></td>
            </tr>
          );
        })}
      </Table>
      {current.suffix && (
        <>
          <h3 className="rw-heading rw-divided">Add or update a {unit === 'L' ? 'litre' : unit === 'ML' ? 'millilitre' : unit === 'PCS' ? 'piece' : 'KG'} rate</h3>
          <form onSubmit={add} className="rw-form">
            <Field label={`${unit === 'PCS' ? 'Number of pieces' : `Pack size in ${current.label}`} (e.g. ${current.example})`} className="rw-narrow"><TextInput inputMode={unit === 'PCS' || unit === 'ML' ? 'numeric' : 'decimal'} value={quantity} onChange={(e) => setQuantity(e.target.value.replace(unit === 'PCS' || unit === 'ML' ? /\D/g : /[^\d.]/g, ''))} required /></Field>
            <Field label="Reward (₹)" className="rw-narrow"><TextInput inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} required /></Field>
            <Button type="submit" variant="green" disabled={!validQuantity || !Number(amount)}>Add / update rate</Button>
            {suggestions.length > 0 && <div className="rw-row rw-quick text-xs text-ink-soft">Quick add: {suggestions.map((s) => <LinkButton key={s} type="button" onClick={() => setQuantity(String(parseFloat(s)))}>{s}</LinkButton>)}</div>}
          </form>
        </>
      )}
    </Panel>
  );
}

// ------------------------------------------------------------------ generate + print
function GenerateTab({ onChange }: { onChange: () => void }) {
  const [rates, setRates] = useState<RewardRate[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [mode, setMode] = useState<'batch' | 'size'>('batch');
  const [batchId, setBatchId] = useState('');
  const [size, setSize] = useState('');
  const [count, setCount] = useState('100');
  const [label, setLabel] = useState('');
  const [fresh, setFresh] = useState<GenerateBarcodesResult | null>(null);
  const [paper, setPaper] = useState<StickerPaper>(DEFAULT_STICKER_PAPER);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api.listRewardRates(), api.listBatches(), api.listProductCatalog()])
      .then(([allRates, allBatches, catalog]) => {
        const activeRates = allRates.filter((rate) => rate.active);
        const paintNames = new Set(catalog.map((item) => item.name));
        const paintBatches = allBatches.filter((batch) => paintNames.has(batch.product));
        setRates(activeRates);
        setBatches(paintBatches);
        setSize((current) => current || activeRates[0]?.size || '');
        setBatchId((current) => current || paintBatches[0]?.id || '');
      })
      .catch((e) => setError(errMsg(e)));
  }, []);

  async function generate() {
    setBusy(true); setError('');
    try { setFresh(await api.generateBarcodes({ size, count: Number(count), label: label.trim() })); onChange(); } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  }
  async function generateForBatch() {
    setBusy(true); setError('');
    try {
      setFresh(await api.generateBarcodesForBatch({ batchId, count: Number(count), label: label.trim() }));
      onChange();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  const selectedBatch = batches.find((batch) => batch.id === batchId);
  const selectedSize = mode === 'batch' ? selectedBatch?.size || '' : size;
  const rate = rates.find((r) => r.active && normalizeRewardSize(r.size) === normalizeRewardSize(selectedSize));

  return (
    <Panel title="Generate & print reward coupons" subtitle={<>Generate one unique coupon for each bucket in a manufacturing batch, or find unlinked buckets by pack size. Coupons start inactive; activate them before painters can claim. The secret code is shown <b>only once</b>, so print it immediately. Sticker URL: <span className="mono break-all">{publicBaseUrl()}/r/…</span></>}>
      <Flash kind="err">{error}</Flash>
      {isLocalUrl() && <Flash kind="err">Stickers will point to {publicBaseUrl()} — that only works on this computer! Set VITE_PUBLIC_URL to your real website address before printing.</Flash>}
      <div className="mfg-tabs rw-switch" role="group" aria-label="Coupon generation mode">
        <button type="button" aria-pressed={mode === 'batch'} onClick={() => { setMode('batch'); setFresh(null); }} className={`mfg-tab ${mode === 'batch' ? 'is-active' : ''}`}>Link to paint buckets</button>
        <button type="button" aria-pressed={mode === 'size'} onClick={() => { setMode('size'); setFresh(null); }} className={`mfg-tab ${mode === 'size' ? 'is-active' : ''}`}>Find buckets by size</button>
      </div>
      {rates.length === 0 ? (
        <p className="text-sm">First add a reward rate in the <b>Reward rates</b> tab.</p>
      ) : (
        <div className="rw-form">
          {mode === 'batch' ? (
            <>
              <Field label="Manufacturing batch" className="rw-wide">
                <Select value={batchId} onChange={(e) => { setBatchId(e.target.value); setFresh(null); }} required>
                  {batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.id} — {batch.product} {batch.size} ({batch.qty} buckets)</option>)}
                </Select>
              </Field>
              {batches.length === 0 && <p className="text-xs text-ink-soft">Manufacture a paint batch first. Accessory batches are not eligible for painter coupons.</p>}
              <Field label="Coupons to generate (max 1000 per run)" className="rw-narrow"><TextInput inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} /></Field>
            </>
          ) : (
            <>
              <Field label="Pack size" className="rw-narrow"><Select value={size} onChange={(e) => setSize(e.target.value)}>{UNITS.map((u) => {
                const options = rates.filter((r) => unitOf(r.size) === u.key).sort(bySize);
                return options.length > 0 && <optgroup key={u.key} label={u.label}>{options.map((r) => <option key={r.size} value={r.size}>{r.size} — {formatPaise(r.amountPaise)}</option>)}</optgroup>;
              })}</Select></Field>
              <Field label="How many stickers? (max 1000)" className="rw-narrow"><TextInput inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} /></Field>
            </>
          )}
          <Field label="Run name (optional)" className="rw-wide"><TextInput placeholder="e.g. Nov-2026 run 1" value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
          <Button variant="green" disabled={busy || (mode === 'batch' ? !batchId || !rate : !size) || !Number(count) || Number(count) > 1000} onClick={mode === 'batch' ? generateForBatch : generate}>
            {busy ? 'Generating…' : mode === 'batch' ? 'Generate bucket-linked coupons' : 'Generate by bucket size'}
          </Button>
        </div>
      )}
      {rate && <p className="text-xs text-ink-soft mt-3">Painters will receive {formatPaise(rate.amountPaise)} for each {selectedSize} coupon.</p>}
      {mode === 'batch' && selectedBatch && !rate && rates.length > 0 && <p className="text-xs text-red mt-3">Add an active reward rate for {selectedBatch.size} before generating coupons.</p>}
      {fresh && (
        <div className="mt-5 p-4 rounded-lg border border-green bg-white">
          <div className="font-semibold text-green">{fresh.generated} coupons ready — {fresh.size} · {formatPaise(fresh.amountPaise)} each ({fresh.label})</div>
          {fresh.codes[0] && <div className="text-xs text-ink-soft mb-3">
            Serials {fresh.codes[0].serial} → {fresh.codes[fresh.codes.length - 1].serial}.
            {fresh.codes[0].bucketId && <> Bucket IDs {fresh.codes[0].bucketId} → {fresh.codes[fresh.codes.length - 1].bucketId}.</>}
            {' '}These secret codes will not be shown again after you leave this page.
          </div>}
          {fresh.remaining !== undefined && <p className="text-xs text-ink-soft">{fresh.remaining} bucket(s) in this batch still need a linked coupon.</p>}
          {fresh.generated === 0 && fresh.remaining === 0 && <p className="text-sm text-ink-soft">All buckets in this batch already have a unique coupon.</p>}
          {fresh.generated === 0 && (fresh.remaining ?? 0) > 0 && <p className="text-sm text-ink-soft">No coupon was created in this run; {fresh.remaining} bucket(s) still need one. Retry generation.</p>}
          {fresh.generated > 0 && <div className="rw-print">
            <div className="rw-preview">
              <style>{STICKER_CSS}</style>
              <div className="border border-dashed border-line inline-block" style={{ width: `${pageSizeMm(paper)[0]}mm`, height: '50mm', margin: '0mm' }} dangerouslySetInnerHTML={{ __html: stickerRowPreview(fresh.codes, paper) }} />
              <div className="text-[11px] text-ink-soft mt-1">Preview of the first roll row (each sticker 50 × 50 mm, {paper.columns} across)</div>
            </div>
            <div className="grid gap-3 max-w-md min-w-0 content-start">
              <div className="flex flex-col gap-2">
                <span className="text-xs text-ink-soft">Stickers across roll</span>
                <div className="mfg-tabs rw-switch" role="group" aria-label="Stickers across roll">
                  {([1, 2] as const).map((n) => (
                    <button key={n} type="button" aria-pressed={paper.columns === n} onClick={() => setPaper({ ...paper, columns: n })}
                      className={`mfg-tab ${paper.columns === n ? 'is-active' : ''}`}>{n} across</button>
                  ))}
                </div>
                {paper.columns === 2 && (
                  <Field label="Usable roll width (mm)" error={isStickerPaperValid(paper) ? undefined : `Enter a width from ${minRollWidth()} to ${MAX_ROLL_WIDTH_MM} mm.`}>
                    <TextInput inputMode="numeric" value={String(paper.rollWidth || '')} onChange={(e) => setPaper({ ...paper, rollWidth: Number(e.target.value.replace(/\D/g, '')) })} />
                  </Field>
                )}
              </div>
              <Button variant="blue" disabled={!isStickerPaperValid(paper)} onClick={() => printRewardStickers(fresh.codes, paper)}>Print {fresh.generated} stickers (50×50 mm, {paper.columns} across)</Button>
              <Button variant="violet" onClick={() => printRewardStickers(fresh.codes.slice(0, paper.columns), paper)} disabled={!isStickerPaperValid(paper)}>Test print (1 row)</Button>
              <Button variant="violet" onClick={() => downloadText(`reward-stickers-${fresh.label}.csv`, barcodesCsv(fresh.codes))}>Download CSV (for print vendor)</Button>
              <p className="text-xs text-ink-soft">Printer: TSC TTP-244 Pro. In the print window pick the TSC driver, set paper to <b>{paper.columns === 2 ? `${paper.rollWidth} mm wide × 50 mm per row` : '50 × 50 mm'}</b>, margins <b>None</b>, scale <b>100%</b>, and disable auto-rotation. Two 50 × 50 mm stickers are printed side-by-side per row. Test-print one row and scan it with a phone before printing the whole run.</p>
            </div>
          </div>}
        </div>
      )}
    </Panel>
  );
}

// ------------------------------------------------------------------ activate stickers
type StickerScanMode = 'manual' | 'camera';

function ActivateStickersTab({ onChange }: { onChange: () => void }) {
  const [mode, setMode] = useState<StickerScanMode>('manual');
  const [scanValue, setScanValue] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const [activeRows, setActiveRows] = useState<ActiveRewardBarcode[]>([]);
  const [activePage, setActivePage] = useState(1);
  const [activeHasNext, setActiveHasNext] = useState(false);
  const [activeLoading, setActiveLoading] = useState(false);
  const [activeListError, setActiveListError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const scanQueueRef = useRef<string[]>([]);
  const processingScansRef = useRef(false);

  const loadActive = useCallback(async (page = activePage) => {
    setActiveLoading(true);
    setActiveListError('');
    try {
      const result = await api.listActiveRewardBarcodes({ page, limit: 10 });
      setActiveRows(result.data);
      setActiveHasNext(result.pagination.hasNextPage);
    } catch (err) {
      setActiveListError(errMsg(err));
    } finally {
      setActiveLoading(false);
    }
  }, [activePage]);

  useEffect(() => { void loadActive(activePage); }, [activePage, loadActive]);

  const activate = useCallback(async (value: string) => {
    const code = value.trim();
    if (!code) return;
    scanQueueRef.current.push(code);
    if (processingScansRef.current) return;

    processingScansRef.current = true;
    setBusy(true);
    let activatedAny = false;
    while (scanQueueRef.current.length > 0) {
      const nextCode = scanQueueRef.current.shift();
      if (!nextCode) continue;
      setError('');
      setOk('');
      try {
        const result = await api.activateRewardBarcode(nextCode);
        setOk(
          result.alreadyActive
            ? `${result.serial}${result.bucketId ? ` for ${result.bucketId}` : ''} is already active and ready for a painter to claim.`
            : `Activated ${result.serial}${result.bucketId ? ` for ${result.bucketId}` : ''} (${result.size}). It is now ready for a painter to claim.`
        );
        activatedAny = true;
      } catch (err) {
        setError(errMsg(err));
      }
    }
    processingScansRef.current = false;
    setBusy(false);
    if (activatedAny) {
      onChange();
      if (activePage === 1) await loadActive(1);
      else setActivePage(1);
    }
    if (mode === 'manual') inputRef.current?.focus();
  }, [activePage, loadActive, mode, onChange]);

  async function handleManualSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!scanValue.trim()) return;
    const value = scanValue;
    setScanValue('');
    await activate(value);
  }

  const handleCameraScan = useCallback((decodedText: string) => {
    void activate(decodedText);
  }, [activate]);

  return (
    <>
    <Panel title="Activate printed reward stickers" subtitle="New reward stickers cannot be claimed until an admin scans them here. Use a barcode scanner gun or your device camera, then put activated stickers inside paint buckets.">
      <Flash kind="err">{error}</Flash>
      <Flash kind="ok">{ok}</Flash>
      <div className="mfg-tabs rw-switch" role="group" aria-label="How to scan">
        <button type="button" aria-pressed={mode === 'manual'} onClick={() => setMode('manual')} className={`mfg-tab ${mode === 'manual' ? 'is-active' : ''}`}>
          Type / Barcode Scanner Gun
        </button>
        <button type="button" aria-pressed={mode === 'camera'} onClick={() => setMode('camera')} className={`mfg-tab ${mode === 'camera' ? 'is-active' : ''}`}>
          Scan with device camera
        </button>
      </div>
      {mode === 'manual' ? (
        <>
          <p className="text-xs text-ink-soft mb-3">Type the sticker code or scan its QR with a USB/Bluetooth scanner. A full sticker link or the code itself is accepted; press Enter to activate. The field stays focused for the next sticker.</p>
          <form onSubmit={handleManualSubmit} className="rw-form">
            <Field label="Scan or type reward sticker QR" className="rw-wide">
              <TextInput ref={inputRef} value={scanValue} onChange={(e) => setScanValue(e.target.value)} placeholder="Scan sticker QR or enter its code" autoFocus />
            </Field>
            <Button type="submit" variant="green">{busy ? 'Activating…' : 'Activate sticker'}</Button>
          </form>
        </>
      ) : (
        <div>
          <p className="text-xs text-ink-soft mb-2">Point the camera at one printed reward sticker. It activates when recognized; keep scanning the next stickers.</p>
          <QrScanner active={mode === 'camera'} onScan={handleCameraScan} />
        </div>
      )}
    </Panel>
    <Panel title="Activated stickers">
        <Flash kind="err">{activeListError}</Flash>
        <Table columns={['Sticker', 'Bucket ID', 'Bucket size', 'Run', 'Status', 'Activated']} isEmpty={activeRows.length === 0} emptyLabel={activeLoading ? 'Loading activated stickers…' : 'No active stickers yet.'}>
          {activeRows.map((sticker) => (
            <tr key={sticker.serial}>
              <td data-label="Sticker" className="mono">{sticker.serial}</td>
              <td data-label="Bucket ID" className="mono">{sticker.bucketId || '—'}</td>
              <td data-label="Bucket size">{sticker.size}</td>
              <td data-label="Run">{sticker.batchLabel || '—'}</td>
              <td data-label="Status"><div><StatusPill status={sticker.status} /></div></td>
              <td data-label="Activated" className="text-xs">{fmt(sticker.updatedAt)}</td>
            </tr>
          ))}
        </Table>
        <Pagination page={activePage} hasNext={activeHasNext} onPage={setActivePage} />
    </Panel>
    </>
  );
}

// ------------------------------------------------------------------ printed stickers + cancel
function StickersTab({ onChange }: { onChange: () => void }) {
  const [runs, setRuns] = useState<BarcodeRun[]>([]);
  const [coupons, setCoupons] = useState<RewardBarcodeAdminRow[]>([]);
  const [couponStatus, setCouponStatus] = useState('ALL');
  const [couponSearch, setCouponSearch] = useState('');
  const debouncedCouponSearch = useDebouncedValue(couponSearch, 300);
  const [couponPage, setCouponPage] = useState(1);
  const [couponHasNext, setCouponHasNext] = useState(false);
  const [serial, setSerial] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const load = useCallback(() => { api.getBarcodeRuns().then(setRuns).catch((e) => setError(errMsg(e))); }, []);
  const loadCoupons = useCallback(() => {
    api.paged.rewardBarcodes({ page: couponPage, limit: 20, status: couponStatus, search: debouncedCouponSearch.trim() || undefined })
      .then((result) => { setCoupons(result.data); setCouponHasNext(result.pagination.hasNextPage); })
      .catch((e) => setError(errMsg(e)));
  }, [couponPage, couponStatus, debouncedCouponSearch]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadCoupons(); }, [loadCoupons]);
  useEffect(() => { setCouponPage(1); }, [couponStatus, debouncedCouponSearch]);

  async function cancel(e: FormEvent) {
    e.preventDefault(); setError(''); setOk('');
    try {
      await api.voidBarcode(serial.trim().toUpperCase(), reason.trim());
      setOk(`${serial.toUpperCase()} cancelled.`);
      setSerial('');
      setReason('');
      load();
      loadCoupons();
      onChange();
    } catch (err) {
      setError(errMsg(err));
    }
  }
  return (
    <Panel title="Printed stickers" subtitle="Every print run and where its stickers are now.">
      <Flash kind="err">{error}</Flash>
      <Flash kind="ok">{ok}</Flash>
      <Table columns={['Run', 'Size', 'Serials', 'Printed', 'Not activated', 'Ready to claim', 'Claimed', 'Cancelled', 'Created']} isEmpty={runs.length === 0} emptyLabel="No stickers printed yet.">
        {runs.map((r) => (
          <tr key={`${r.batchLabel}|${r.size}`}>
            <td data-label="Run" className="font-semibold">{r.batchLabel || '—'}</td>
            <td data-label="Size">{r.size}</td>
            <td data-label="Serials" className="mono text-xs">{r.firstSerial} → {r.lastSerial}</td>
            <td data-label="Printed">{r.total}</td>
            <td data-label="Not activated">{r.INACTIVE}</td>
            <td data-label="Ready to claim">{r.ACTIVE}</td>
            <td data-label="Claimed">{r.CLAIMED}</td>
            <td data-label="Cancelled">{r.VOID}</td>
            <td data-label="Created" className="text-xs">{fmt(r.createdAt)}</td>
          </tr>
        ))}
      </Table>
      <h3 className="rw-heading rw-divided">Coupon-to-bucket mapping history</h3>
      <div className="rw-form rw-form-top">
        <Field label="Coupon status" className="rw-narrow">
          <Select value={couponStatus} onChange={(e) => setCouponStatus(e.target.value)}>
            <option value="ALL">All</option>
            <option value="INACTIVE">Not activated</option>
            <option value="ACTIVE">Active</option>
            <option value="CLAIMED">Claimed</option>
            <option value="VOID">Cancelled</option>
          </Select>
        </Field>
        <Field label="Search serial / Bucket ID / run" className="rw-wide">
          <TextInput value={couponSearch} onChange={(e) => setCouponSearch(e.target.value)} />
        </Field>
      </div>
      <Table columns={['Coupon', 'Bucket ID', 'Size', 'Run', 'Status', 'Generated', 'Updated']} isEmpty={coupons.length === 0} emptyLabel="No coupons match this filter.">
        {coupons.map((coupon) => (
          <tr key={coupon.serial}>
            <td data-label="Coupon" className="mono">{coupon.serial}</td>
            <td data-label="Bucket ID" className="mono">{coupon.bucketId || '— (legacy)'}</td>
            <td data-label="Size">{coupon.size}</td>
            <td data-label="Run">{coupon.batchLabel || '—'}</td>
            <td data-label="Status"><div><StatusPill status={coupon.status} /></div></td>
            <td data-label="Generated" className="text-xs">{fmt(coupon.createdAt)}</td>
            <td data-label="Updated" className="text-xs">{fmt(coupon.updatedAt)}</td>
          </tr>
        ))}
      </Table>
      <Pagination page={couponPage} hasNext={couponHasNext} onPage={setCouponPage} />
      <h3 className="rw-heading rw-divided">Cancel an unused sticker</h3>
      <form onSubmit={cancel} className="rw-form">
        <Field label="Cancel an unused sticker — serial" className="rw-narrow"><TextInput placeholder="RB-000123" value={serial} onChange={(e) => setSerial(e.target.value)} required /></Field>
        <Field label="Reason" className="rw-wide"><TextInput placeholder="lost / damaged / wrong sheet" value={reason} onChange={(e) => setReason(e.target.value)} required /></Field>
        <Button type="submit" variant="ochre" disabled={!serial.trim() || reason.trim().length < 3}>Cancel sticker</Button>
      </form>
    </Panel>
  );
}

// ------------------------------------------------------------------ painters
function PaintersTab() {
  const [rows, setRows] = useState<PainterAdminRow[]>([]);
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search, 300);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.paged.rewardPainters({ page, limit: 20, search: q.trim() || undefined }).then((r) => { setRows(r.data); setHasNext(r.pagination.hasNextPage); }).catch((e) => setError(errMsg(e)));
  }, [page, q]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [q]);

  async function setStatus(p: PainterAdminRow, status: 'ACTIVE' | 'BLOCKED') {
    try { await api.setPainterStatus(p.id, status); load(); } catch (err) { setError(errMsg(err)); }
  }
  return (
    <Panel title="Painters" subtitle="Everyone who has claimed or verified, with their payout details. Blocked painters cannot claim rewards.">
      <Flash kind="err">{error}</Flash>
      <Field label="Search ID / name / mobile / city / UPI" className="max-w-md mb-4"><TextInput value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
      <Table columns={['Painter', 'Mobile', 'UPI ID', 'Claims', 'Paid', 'Last claim', 'Status', '']} isEmpty={rows.length === 0} emptyLabel="No painters yet.">
        {rows.map((p) => (
          <tr key={p.id}>
            <td data-label="Painter"><div><div className="font-semibold">{p.name}</div><div className="mono text-[11px] text-ink-soft">{p.id} · {p.city}</div></div></td>
            <td data-label="Mobile" className="mono">{p.mobile}</td>
            <td data-label="UPI ID" className="mono">{p.upiId || '—'}</td>
            <td data-label="Claims">{p.claims}</td>
            <td data-label="Paid" className="whitespace-nowrap">{formatPaise(p.paidPaise)}</td>
            <td data-label="Last claim" className="text-xs">{fmt(p.lastClaimAt)}</td>
            <td data-label="Status"><div><StatusPill status={p.status} /></div></td>
            <td className="rw-actions">
              {p.status === 'BLOCKED' ? <LinkButton type="button" onClick={() => setStatus(p, 'ACTIVE')}>Unblock</LinkButton> : <LinkButton type="button" onClick={() => window.confirm(`Block ${p.name}? They will not be able to claim any more rewards.`) && setStatus(p, 'BLOCKED')}>Block</LinkButton>}
            </td>
          </tr>
        ))}
      </Table>
      <Pagination page={page} hasNext={hasNext} onPage={setPage} />
    </Panel>
  );
}