import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Panel, Table, Flash, StatCard } from '../../components/ui/Misc';
import { Field, TextInput, Select } from '../../components/ui/Field';
import Button, { LinkButton } from '../../components/ui/Button';
import StatusPill from '../../components/ui/StatusPill';
import QrScanner from '../../components/ui/QrScanner';
import * as api from '../../lib/apiClient';
import { barcodesCsv, DEFAULT_STICKER_PAPER, downloadText, isLocalUrl, isStickerPaperValid, MAX_ROLL_WIDTH_MM, minRollWidth, pageSizeMm, printRewardStickers, publicBaseUrl, STICKER_CSS, stickerRowPreview, type StickerPaper } from '../../lib/printRewardStickers';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { SIZE_OPTIONS } from '../../lib/constants';
import { formatPaise, type ActiveRewardBarcode, type BarcodeRun, type GenerateBarcodesResult, type PainterAdminRow, type RewardClaimRow, type RewardRate, type RewardStats } from '../../types';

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

  return (
    <Panel title="🎨 Painter Rewards — sticker barcode → automatic UPI payment" subtitle="Generate and print unique stickers, then activate each one in the Activate stickers tab before putting it inside a bucket. Painters can scan activated stickers and verify by OTP to claim the bucket-size reward to their UPI ID.">
      <Flash kind="err">{error}</Flash>
      {stats?.provider === 'mock' && <Flash kind="err">Payment mode is MOCK (testing). No real money is sent. Set PAYOUT_PROVIDER=razorpay on the server for live payments.</Flash>}
      {stats?.testMode && <Flash kind="ok">Payment mode is RAZORPAY TEST (sandbox). No real money is sent. Payouts stay “Processing” until you change their status in the RazorpayX test dashboard.</Flash>}
      {stats && stats.needsReview > 0 && <Flash kind="err">{stats.needsReview} payment(s) could not reach the payment gateway after many tries — open “Claims &amp; payouts” and press Retry.</Flash>}
      {stats && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
          <StatCard n={`${stats.claimsToday} · ${formatPaise(stats.claimedTodayPaise)}`} label="Claimed today" />
          <StatCard n={`${stats.paid.count} · ${formatPaise(stats.paid.totalPaise)}`} label="Paid to painters" />
          <StatCard n={`${stats.inProgress.count} · ${formatPaise(stats.inProgress.totalPaise)}`} label="Payment in progress" />
          <StatCard n={`${stats.failed.count} · ${formatPaise(stats.failed.totalPaise)}`} label="Failed (painter must fix UPI)" />
          <StatCard n={stats.stickers.INACTIVE} label="Stickers awaiting activation" />
          <StatCard n={stats.stickers.ACTIVE} label="Stickers active / claimable" />
          <StatCard n={stats.stickers.CLAIMED} label="Stickers claimed" />
          <StatCard n={stats.stickers.VOID} label="Stickers cancelled" />
          <StatCard n={stats.painters} label="Painters" />
        </div>
      )}
      <div className="flex flex-wrap gap-2 mb-4">
        {TABS.map(([k, label]) => <Button key={k} variant={tab === k ? 'blue' : 'violet'} onClick={() => setTab(k)}>{label}</Button>)}
      </div>
      {tab === 'claims' && <ClaimsTab onChange={loadStats} />}
      {tab === 'rates' && <RatesTab />}
      {tab === 'generate' && <GenerateTab onChange={loadStats} />}
      {tab === 'activate' && <ActivateStickersTab onChange={loadStats} />}
      {tab === 'stickers' && <StickersTab onChange={loadStats} />}
      {tab === 'painters' && <PaintersTab />}
    </Panel>
  );
}

// ------------------------------------------------------------------ pager
function Pager({ page, hasNext, onPage }: { page: number; hasNext: boolean; onPage: (p: number) => void }) {
  return (
    <div className="flex gap-3 items-center mt-3 text-sm">
      <Button variant="violet" disabled={page <= 1} onClick={() => onPage(page - 1)}>← Prev</Button>
      <span className="text-ink-soft">Page {page}</span>
      <Button variant="violet" disabled={!hasNext} onClick={() => onPage(page + 1)}>Next →</Button>
    </div>
  );
}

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
    <>
      <Flash kind="err">{error}</Flash>
      <p className="text-sm text-ink-soft mb-3">Payments are sent automatically. You only need to act on <b>Failed</b> (wrong UPI ID — the painter can fix it, or press Retry) and on payments stuck in progress for a long time (<b>Check status</b>).</p>
      <div className="flex gap-3 flex-wrap mb-3 items-end">
        <Field label="Status" className="w-48"><Select value={status} onChange={(e) => setStatus(e.target.value)}><option value="ALL">All</option><option value="QUEUED">Sending</option><option value="PROCESSING">Processing</option><option value="PAID">Paid</option><option value="FAILED">Failed</option></Select></Field>
        <Field label="Search name / mobile / UPI / claim / sticker" className="min-w-[260px] flex-1 max-w-md"><TextInput value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
        <Button variant="violet" onClick={load}>Refresh</Button>
      </div>
      <Table columns={['Claim', 'Painter', 'UPI ID', 'Bucket', 'Reward', 'Status', 'When', '']} isEmpty={rows.length === 0} emptyLabel="No claims yet.">
        {rows.map((c) => (
          <tr key={c.id} className="border-b border-line align-top">
            <td className="py-2 px-2.5"><div className="mono text-xs">{c.id}</div><div className="mono text-[11px] text-ink-soft">{c.barcodeSerial}</div></td>
            <td className="py-2 px-2.5"><div className="font-semibold">{c.painterName}</div><div className="mono text-[11px] text-ink-soft">{c.mobile} · {c.city}</div></td>
            <td className="py-2 px-2.5 mono">{c.upiId}</td>
            <td className="py-2 px-2.5">{c.size}</td>
            <td className="py-2 px-2.5 font-semibold">{formatPaise(c.amountPaise)}</td>
            <td className="py-2 px-2.5">
              <StatusPill status={c.status} />
              {c.status === 'FAILED' && c.failureReason && <div className="text-[11px] text-red max-w-[220px]">{c.failureReason}</div>}
              {c.status === 'PAID' && c.utr && <div className="mono text-[11px] text-ink-soft">UTR {c.utr}</div>}
              {c.needsReview && <div className="text-[11px] text-red">Gateway unreachable — retry</div>}
            </td>
            <td className="py-2 px-2.5 text-xs">{fmt(c.createdAt)}</td>
            <td className="py-2 px-2.5 whitespace-nowrap">
              {(c.status === 'FAILED' || (c.status === 'QUEUED' && c.needsReview)) && <LinkButton type="button" disabled={busyId === c.id} onClick={() => act(c.id, api.retryRewardClaim)}>Retry</LinkButton>}
              {c.status === 'PROCESSING' && <LinkButton type="button" disabled={busyId === c.id} onClick={() => act(c.id, api.checkRewardClaim)}>Check status</LinkButton>}
            </td>
          </tr>
        ))}
      </Table>
      <Pager page={page} hasNext={hasNext} onPage={setPage} />
    </>
  );
}

// ------------------------------------------------------------------ rates
function RatesTab() {
  const [rates, setRates] = useState<RewardRate[]>([]);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [size, setSize] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const load = useCallback(() => { api.listRewardRates().then(setRates).catch((e) => setError(errMsg(e))); }, []);
  useEffect(() => { load(); }, [load]);

  async function save(sz: string, rupees: string, active = true) {
    setError(''); setOk('');
    try { await api.setRewardRate({ size: sz, amountRupees: Number(rupees), active }); setOk(`Saved ${sz}.`); setEdit((e) => { const n = { ...e }; delete n[sz]; return n; }); load(); } catch (e) { setError(errMsg(e)); }
  }
  async function add(e: FormEvent) {
    e.preventDefault();
    await save(size.trim(), amount);
    setSize(''); setAmount('');
  }
  const known = new Set(rates.map((r) => r.size));
  const suggestions = SIZE_OPTIONS.filter((s) => !known.has(s.toUpperCase()));

  return (
    <>
      <Flash kind="err">{error}</Flash>
      <Flash kind="ok">{ok}</Flash>
      <p className="text-sm text-ink-soft mb-3">How much a painter earns for ONE bucket of each size. The rate is read at the moment the painter claims, so a change applies to stickers not yet claimed.</p>
      <Table columns={['Bucket size', 'Reward (₹)', 'Active', '']} isEmpty={rates.length === 0} emptyLabel="No rates yet. Add one below — stickers can only be made for sizes that have a rate.">
        {rates.map((r) => {
          const val = edit[r.size] ?? String(r.amountPaise / 100);
          return (
            <tr key={r.size} className="border-b border-line">
              <td className="py-2 px-2.5 font-semibold">{r.size}</td>
              <td className="py-2 px-2.5 w-40"><TextInput inputMode="decimal" value={val} onChange={(e) => setEdit({ ...edit, [r.size]: e.target.value.replace(/[^\d.]/g, '') })} /></td>
              <td className="py-2 px-2.5"><StatusPill status={r.active ? 'ACTIVE' : 'PAUSED'} /></td>
              <td className="py-2 px-2.5 whitespace-nowrap">
                <LinkButton type="button" disabled={!Number(val)} onClick={() => save(r.size, val, r.active)}>Save</LinkButton> · <LinkButton type="button" onClick={() => save(r.size, String(r.amountPaise / 100), !r.active)}>{r.active ? 'Pause' : 'Activate'}</LinkButton>
              </td>
            </tr>
          );
        })}
      </Table>
      <form onSubmit={add} className="flex flex-wrap gap-3 items-end mt-5">
        <Field label="Bucket size (e.g. 20L)" className="w-44"><TextInput value={size} onChange={(e) => setSize(e.target.value)} required /></Field>
        <Field label="Reward (₹)" className="w-40"><TextInput inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} required /></Field>
        <Button type="submit" variant="green" disabled={!size.trim() || !Number(amount)}>Add / update rate</Button>
        {suggestions.length > 0 && <div className="text-xs text-ink-soft">Quick add: {suggestions.map((s) => <LinkButton key={s} type="button" onClick={() => setSize(s)}>{s}</LinkButton>).reduce<React.ReactNode[]>((a, el, i) => (i ? [...a, ' · ', el] : [el]), [])}</div>}
      </form>
    </>
  );
}

// ------------------------------------------------------------------ generate + print
function GenerateTab({ onChange }: { onChange: () => void }) {
  const [rates, setRates] = useState<RewardRate[]>([]);
  const [size, setSize] = useState('');
  const [count, setCount] = useState('100');
  const [label, setLabel] = useState('');
  const [fresh, setFresh] = useState<GenerateBarcodesResult | null>(null);
  const [paper, setPaper] = useState<StickerPaper>(DEFAULT_STICKER_PAPER);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { api.listRewardRates().then((r) => { const a = r.filter((x) => x.active); setRates(a); setSize((s) => s || a[0]?.size || ''); }).catch((e) => setError(errMsg(e))); }, []);

  async function generate() {
    setBusy(true); setError('');
    try { setFresh(await api.generateBarcodes({ size, count: Number(count), label: label.trim() })); onChange(); } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  }
  const rate = rates.find((r) => r.size === size);

  return (
    <>
      <Flash kind="err">{error}</Flash>
      {isLocalUrl() && <Flash kind="err">Stickers will point to {publicBaseUrl()} — that only works on this computer! Set VITE_PUBLIC_URL to your real website address before printing.</Flash>}
      <p className="text-sm text-ink-soft mb-3">Each sticker carries a unique secret QR (works once) and starts inactive. The code is shown <b>only once</b> — print immediately, then activate each sticker before putting it inside a bucket. Sticker URL: <span className="mono">{publicBaseUrl()}/r/…</span></p>
      {rates.length === 0 ? (
        <p className="text-sm">First add a reward rate in the <b>Reward rates</b> tab.</p>
      ) : (
        <div className="flex flex-wrap gap-4 items-end mb-4">
          <Field label="Bucket size" className="w-40"><Select value={size} onChange={(e) => setSize(e.target.value)}>{rates.map((r) => <option key={r.size} value={r.size}>{r.size} — {formatPaise(r.amountPaise)}</option>)}</Select></Field>
          <Field label="How many stickers? (max 1000)" className="w-52"><TextInput inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} /></Field>
          <Field label="Run name (optional)" className="min-w-[220px]"><TextInput placeholder="e.g. Nov-2026 run 1" value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
          <Button variant="green" disabled={busy || !size || !Number(count) || Number(count) > 1000} onClick={generate}>{busy ? 'Generating…' : 'Generate stickers'}</Button>
        </div>
      )}
      {rate && <p className="text-xs text-ink-soft mb-3">Painters will receive {formatPaise(rate.amountPaise)} for each {size} sticker.</p>}
      {fresh && (
        <div className="p-4 rounded-lg border border-green bg-white">
          <div className="font-semibold text-green">{fresh.generated} stickers ready — {fresh.size} · {formatPaise(fresh.amountPaise)} each ({fresh.label})</div>
          <div className="text-xs text-ink-soft mb-3">Serials {fresh.codes[0].serial} → {fresh.codes[fresh.codes.length - 1].serial}. These codes will not be shown again after you leave this page.</div>
          <div className="flex gap-6 flex-wrap items-start">
            <div>
              <style>{STICKER_CSS}</style>
              <div className="border border-dashed border-line inline-block" style={{ width: `${pageSizeMm(paper)[0]}mm`, height: '50mm', margin: '0mm' }} dangerouslySetInnerHTML={{ __html: stickerRowPreview(fresh.codes, paper) }} />
              <div className="text-[11px] text-ink-soft mt-1">Preview of the first roll row (each sticker 50 × 50 mm, {paper.columns} across)</div>
            </div>
            <div className="grid gap-3 max-w-sm">
              <div className="flex flex-col gap-2">
                <span className="text-xs text-ink-soft">Stickers across roll</span>
                <div className="flex gap-2" role="group" aria-label="Stickers across roll">
                  {([1, 2] as const).map((n) => (
                    <button key={n} type="button" aria-pressed={paper.columns === n} onClick={() => setPaper({ ...paper, columns: n })}
                      className={`rounded-md border px-3 py-2 text-xs font-semibold ${paper.columns === n ? 'border-teal bg-teal-soft text-teal' : 'border-line bg-white text-ink-soft'}`}>{n} across</button>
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
          </div>
        </div>
      )}
    </>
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
            ? `${result.serial} is already active and ready for a painter to claim.`
            : `Activated ${result.serial} (${result.size}). It is now ready for a painter to claim.`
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
    <Panel title="Activate printed reward stickers" subtitle="New reward stickers cannot be claimed until an admin scans them here. Use a barcode scanner gun or your device camera, then put activated stickers inside paint buckets.">
      <Flash kind="err">{error}</Flash>
      <Flash kind="ok">{ok}</Flash>
      <div className="flex gap-2 my-4">
        <button type="button" onClick={() => setMode('manual')} className={`text-xs font-semibold px-3 py-1.5 rounded-md ${mode === 'manual' ? 'bg-blue text-white' : 'border border-line text-ink-soft'}`}>
          Type / Barcode Scanner Gun
        </button>
        <button type="button" onClick={() => setMode('camera')} className={`text-xs font-semibold px-3 py-1.5 rounded-md ${mode === 'camera' ? 'bg-blue text-white' : 'border border-line text-ink-soft'}`}>
          Scan with device camera
        </button>
      </div>
      {mode === 'manual' ? (
        <>
          <p className="text-xs text-ink-soft mb-3">Type the sticker code or scan its QR with a USB/Bluetooth scanner. A full sticker link or the code itself is accepted; press Enter to activate. The field stays focused for the next sticker.</p>
          <form onSubmit={handleManualSubmit} className="flex gap-3 items-end">
            <Field label="Scan or type reward sticker QR" className="flex-1">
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
      <div className="mt-6">
        <h3 className="text-base font-semibold mb-3">Activated stickers</h3>
        <Flash kind="err">{activeListError}</Flash>
        <Table columns={['Sticker', 'Bucket size', 'Run', 'Status', 'Activated']} isEmpty={activeRows.length === 0} emptyLabel={activeLoading ? 'Loading activated stickers…' : 'No active stickers yet.'}>
          {activeRows.map((sticker) => (
            <tr key={sticker.serial} className="border-b border-line">
              <td className="py-2 px-2.5 mono">{sticker.serial}</td>
              <td className="py-2 px-2.5">{sticker.size}</td>
              <td className="py-2 px-2.5">{sticker.batchLabel || '—'}</td>
              <td className="py-2 px-2.5"><StatusPill status={sticker.status} /></td>
              <td className="py-2 px-2.5 text-xs">{fmt(sticker.updatedAt)}</td>
            </tr>
          ))}
        </Table>
        <Pager page={activePage} hasNext={activeHasNext} onPage={setActivePage} />
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------------ printed stickers + cancel
function StickersTab({ onChange }: { onChange: () => void }) {
  const [runs, setRuns] = useState<BarcodeRun[]>([]);
  const [serial, setSerial] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const load = useCallback(() => { api.getBarcodeRuns().then(setRuns).catch((e) => setError(errMsg(e))); }, []);
  useEffect(() => { load(); }, [load]);

  async function cancel(e: FormEvent) {
    e.preventDefault(); setError(''); setOk('');
    try { await api.voidBarcode(serial.trim().toUpperCase(), reason.trim()); setOk(`${serial.toUpperCase()} cancelled.`); setSerial(''); setReason(''); load(); onChange(); } catch (err) { setError(errMsg(err)); }
  }
  return (
    <>
      <Flash kind="err">{error}</Flash>
      <Flash kind="ok">{ok}</Flash>
      <Table columns={['Run', 'Size', 'Serials', 'Printed', 'Not activated', 'Ready to claim', 'Claimed', 'Cancelled', 'Created']} isEmpty={runs.length === 0} emptyLabel="No stickers printed yet.">
        {runs.map((r) => (
          <tr key={`${r.batchLabel}|${r.size}`} className="border-b border-line">
            <td className="py-2 px-2.5 font-semibold">{r.batchLabel || '—'}</td>
            <td className="py-2 px-2.5">{r.size}</td>
            <td className="py-2 px-2.5 mono text-xs">{r.firstSerial} → {r.lastSerial}</td>
            <td className="py-2 px-2.5">{r.total}</td>
            <td className="py-2 px-2.5">{r.INACTIVE}</td>
            <td className="py-2 px-2.5">{r.ACTIVE}</td>
            <td className="py-2 px-2.5">{r.CLAIMED}</td>
            <td className="py-2 px-2.5">{r.VOID}</td>
            <td className="py-2 px-2.5 text-xs">{fmt(r.createdAt)}</td>
          </tr>
        ))}
      </Table>
      <form onSubmit={cancel} className="flex flex-wrap gap-3 items-end mt-5">
        <Field label="Cancel an unused sticker — serial" className="w-52"><TextInput placeholder="RB-000123" value={serial} onChange={(e) => setSerial(e.target.value)} required /></Field>
        <Field label="Reason" className="min-w-[240px]"><TextInput placeholder="lost / damaged / wrong sheet" value={reason} onChange={(e) => setReason(e.target.value)} required /></Field>
        <Button type="submit" variant="ochre" disabled={!serial.trim() || reason.trim().length < 3}>Cancel sticker</Button>
      </form>
    </>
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
    <>
      <Flash kind="err">{error}</Flash>
      <Field label="Search ID / name / mobile / city / UPI" className="max-w-md mb-3"><TextInput value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
      <Table columns={['Painter', 'Mobile', 'UPI ID', 'Claims', 'Paid', 'Last claim', 'Status', '']} isEmpty={rows.length === 0} emptyLabel="No painters yet.">
        {rows.map((p) => (
          <tr key={p.id} className="border-b border-line">
            <td className="py-2 px-2.5"><div className="font-semibold">{p.name}</div><div className="mono text-[11px] text-ink-soft">{p.id} · {p.city}</div></td>
            <td className="py-2 px-2.5 mono">{p.mobile}</td>
            <td className="py-2 px-2.5 mono">{p.upiId || '—'}</td>
            <td className="py-2 px-2.5">{p.claims}</td>
            <td className="py-2 px-2.5">{formatPaise(p.paidPaise)}</td>
            <td className="py-2 px-2.5 text-xs">{fmt(p.lastClaimAt)}</td>
            <td className="py-2 px-2.5"><StatusPill status={p.status} /></td>
            <td className="py-2 px-2.5 whitespace-nowrap">
              {p.status === 'BLOCKED' ? <LinkButton type="button" onClick={() => setStatus(p, 'ACTIVE')}>Unblock</LinkButton> : <LinkButton type="button" onClick={() => window.confirm(`Block ${p.name}? They will not be able to claim any more rewards.`) && setStatus(p, 'BLOCKED')}>Block</LinkButton>}
            </td>
          </tr>
        ))}
      </Table>
      <Pager page={page} hasNext={hasNext} onPage={setPage} />
    </>
  );
}