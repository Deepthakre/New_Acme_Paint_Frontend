import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';
// import PageShell from '../../components/layout/PageShell';
import PainterShell from '../../components/layout/PainterShell';
import { Panel, Flash, Modal, StatCard } from '../../components/ui/Misc';
import { Field, TextInput } from '../../components/ui/Field';
import Button, { LinkButton } from '../../components/ui/Button';
import QrScanner from '../../components/ui/QrScanner';
import StatusPill from '../../components/ui/StatusPill';
import PainterVerify from './PainterVerify';
import { rewardApi, getSession, clearSession, rememberSaved, UPI_RE, type PainterSession } from '../../lib/rewardApi';
import { formatPaise, type ClaimOutcome, type CodeInfo, type MyClaim } from '../../types';

const LABEL: Record<string, string> = { QUEUED: 'Pending', PROCESSING: 'Processing', PAID: 'Successful', FAILED: 'Failed' };
const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

/**
 * Opens from the sticker inside the bucket:  /r/<code>
 *   1. mobile + OTP  2. we show "this sticker is worth ₹X"  3. name, city, UPI ID  4. confirm  5. money is sent automatically.
 * Profile, totals, claimed rewards and history are shown on the same page.
 */
export default function RewardRedeemPage() {
  const { code: codeParam } = useParams();
  const [searchParams] = useSearchParams();
  const productQr = searchParams.get('productQr');
  const [code, setCode] = useState(codeParam || '');
  const [session, setSession] = useState<PainterSession | null>(() => getSession());
  const [info, setInfo] = useState<CodeInfo | null>(null);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [upi, setUpi] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<ClaimOutcome | null>(null);
  const [fixUpi, setFixUpi] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const prefilled = useRef(false);
  const [rows, setRows] = useState<MyClaim[]>([]);
  const [total, setTotal] = useState(0);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [fixing, setFixing] = useState<{ id: string; upi: string } | null>(null);

  // A 401 means the OTP session ran out: ask for the OTP again, but keep the code and what was typed.
  const handleError = useCallback((err: unknown, fallback: string) => {
    const status = (err as { status?: number })?.status;
    if (status === 401) setSession(null);
    setError(err instanceof Error ? err.message : fallback);
  }, []);

  // Pre-fill the form with the details this mobile used before.
  useEffect(() => {
    if (session?.saved && !prefilled.current) {
      prefilled.current = true;
      setName((v) => v || session.saved!.name);
      setCity((v) => v || session.saved!.city);
      setUpi((v) => v || session.saved!.upiId);
    }
  }, [session]);

  // Once verified and a code is present: ask the server what this sticker is worth.
  useEffect(() => {
    if (!session || !code.trim() || result) {
      setInfo(null);
      return undefined;
    }
    let cancelled = false;
    setError('');
    rewardApi
      .check(code.trim())
      .then((i) => { if (!cancelled) setInfo(i); })
      .catch((err) => { if (!cancelled) { setInfo(null); handleError(err, 'Could not check this code.'); } });
    return () => { cancelled = true; };
  }, [session, code, result, handleError]);

  const loadClaims = useCallback(async (p: number) => {
    setLoading(true);
    setHistoryError('');
    try {
      const r = await rewardApi.claims(p);
      setRows((cur) => (p === 1 ? r.data : [...cur, ...r.data]));
      setTotal(r.totalPaidPaise);
      setCount(r.pagination.totalItems);
      setMore(r.pagination.hasNextPage);
      setPage(p);
    } catch (err) {
      if ((err as { status?: number }).status === 401) setSession(null);
      setHistoryError(err instanceof Error ? err.message : 'Could not load your rewards.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session) void loadClaims(1);
  }, [session, loadClaims]);

  function remember(upiId: string) {
    const saved = { name: name.trim() || session?.saved?.name || '', city: city.trim() || session?.saved?.city || '', upiId };
    rememberSaved(saved);
    setSession(getSession());
  }

  function signOut() {
    clearSession();
    setSession(null);
    setRows([]); setTotal(0); setCount(0); setMore(false);
    setName(''); setCity(''); setUpi('');
    setResult(null); setInfo(null); setConfirming(false); setFixing(null); setError('');
    prefilled.current = false;
  }

  async function retryRow() {
    if (!fixing) return;
    setBusy(true);
    setHistoryError('');
    try {
      const r = await rewardApi.retry(fixing.id, fixing.upi.trim().toLowerCase());
      if (result?.claimId === r.claimId) setResult(r);
      remember(r.upiId);
      setFixing(null);
      await loadClaims(1); // remember() also reloads; this keeps the button busy until the list is fresh
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Could not retry.');
    } finally {
      setBusy(false);
    }
  }

  const upiOk = UPI_RE.test(upi.trim().toLowerCase());
  const canSubmit = !!info && name.trim().length >= 2 && city.trim().length >= 2 && upiOk;

  async function claim() {
    setError('');
    setBusy(true);
    try {
      const r = await rewardApi.claim({ code: code.trim(), name: name.trim(), city: city.trim(), upiId: upi.trim().toLowerCase() });
      setResult(r);
      setFixUpi(r.upiId);
      remember(r.upiId); // updates the profile and reloads the history
      setCode('');
      setConfirming(false);
      window.history.replaceState(null, '', '/r'); // do not leave the one-time code in the address bar / history
    } catch (err) {
      setConfirming(false);
      handleError(err, 'Could not claim this reward.');
    } finally {
      setBusy(false);
    }
  }

  async function retry() {
    if (!result) return;
    setError('');
    setBusy(true);
    try {
      const r = await rewardApi.retry(result.claimId, fixUpi.trim().toLowerCase());
      setResult(r);
      setFixUpi(r.upiId);
      remember(r.upiId);
    } catch (err) {
      handleError(err, 'Could not retry.');
    } finally {
      setBusy(false);
    }
  }

  function again() {
    setResult(null);
    setInfo(null);
    setError('');
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (canSubmit) setConfirming(true);
  }

  if (productQr) {
    return <Navigate to={`/product-verify?qr=${encodeURIComponent(productQr)}`} replace />;
  }

  // ------------------------------------------------------------------ not verified yet
  if (!session) {
    return (
     <PainterShell>
        {error && <Flash kind="err">{error}</Flash>}
        {codeParam && <Flash kind="ok">Reward sticker detected. Verify your mobile number to claim it.</Flash>}
        <PainterVerify
          intro="Verify your mobile number to claim your cash reward. It takes less than a minute."
          initialName={name}
          onVerified={(s, verifiedName) => { setName(verifiedName); setSession(s); setError(''); }}
        />
      </PainterShell>
    );
  }

  // ------------------------------------------------------------------ verified: everything on one page
  const paid = result?.status === 'PAID';
  const failed = result?.status === 'FAILED';
  const profile = session.saved;
  const open = rows.filter((c) => c.status !== 'PAID');
  const history = rows.filter((c) => c.status === 'PAID');

  const claimCard = result ? (
        <Panel title={failed ? 'Payment did not go through' : paid ? '✓ Reward successful!' : result.status === 'PROCESSING' ? 'Reward processing' : 'Reward pending'} subtitle={`${result.size} bucket · ${formatPaise(result.amountPaise)}${result.bucketId ? ` · ${result.bucketId}` : ''}`}>
          <Flash kind="err">{error}</Flash>
          <div className={`p-5 rounded-xl border mb-5 bg-white ${failed ? 'border-red' : 'border-green'}`}>
            <div className={`text-2xl font-semibold ${failed ? 'text-red' : 'text-green'}`}>{formatPaise(result.amountPaise)}</div>
            <p className="text-sm mt-2">{result.message}</p>
            <div className="text-xs text-ink-soft mt-2">Reference: <span className="mono">{result.claimId}</span></div>
            {result.bucketId && <div className="text-xs text-ink-soft mt-2">Bucket <span className="mono">{result.bucketId}</span> · Dealer {result.dealer || '—'}</div>}
          </div>
          {failed && (
            <div className="grid gap-3 max-w-md mb-5">
              <Field label="Correct UPI ID · सही UPI ID डालें"><TextInput value={fixUpi} onChange={(e) => setFixUpi(e.target.value)} autoCapitalize="none" autoComplete="off" /></Field>
              <Button variant="green" disabled={busy || !UPI_RE.test(fixUpi.trim().toLowerCase())} onClick={retry}>{busy ? 'Sending…' : 'Send again'}</Button>
            </div>
          )}
          <div className="flex gap-3 flex-wrap">
            <Button variant="blue" onClick={again}>Claim another bucket</Button>
          </div>
        </Panel>
  ) : (
      <Panel title="🎨 Claim your cash reward · इनाम पाएँ" subtitle="The money is sent straight to your UPI ID - automatically.">
        <Flash kind="err">{error}</Flash>
        {!code && (
          <div className="mb-4 grid gap-3 max-w-xl">
            <Field label="Reward code (QR sticker inside the bucket)">
              <div className="flex gap-2">
                <TextInput className="flex-1" value={code} onChange={(e) => setCode(e.target.value)} placeholder="K7QH-2M9X-PD4T-7A" autoCapitalize="characters" autoComplete="off" />
                <Button type="button" variant="violet" onClick={() => setScanning((s) => !s)}>{scanning ? 'Close' : 'Scan'}</Button>
              </div>
            </Field>
            {scanning && <QrScanner active={scanning} onScan={(text) => { setScanning(false); setCode(text); }} />}
          </div>
        )}
        {code && !info && !error && <div className="text-sm text-ink-soft mb-4">Checking your sticker…</div>}
        {code && error && (
          <div className="mb-4"><LinkButton type="button" onClick={() => { setCode(''); setError(''); window.history.replaceState(null, '', '/r'); }}>Scan / enter a different code</LinkButton></div>
        )}

        {info && (
          <form onSubmit={onSubmit} className="grid gap-4 max-w-xl">
            <div className="p-4 rounded-xl border border-green bg-white">
              <div className="text-xs uppercase font-semibold text-ink-soft">Your reward · आपका इनाम</div>
              <div className="text-3xl font-semibold text-green">{formatPaise(info.amountPaise)}</div>
              <div className="text-sm text-ink-soft">for this {info.size} bucket</div>
              {info.bucketId && <div className="text-xs text-ink-soft mt-2">Bucket <span className="mono">{info.bucketId}</span> · Dealer {info.dealer || '—'}</div>}
            </div>
            <Field label="Your name · आपका नाम"><TextInput value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required /></Field>
            <Field label="City · शहर"><TextInput value={city} onChange={(e) => setCity(e.target.value)} autoComplete="address-level2" required /></Field>
            <Field label="Your UPI ID · आपका UPI ID" error={upi && !upiOk ? 'Enter a valid UPI ID, e.g. name@upi' : undefined}>
              <TextInput value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="name@upi" autoCapitalize="none" autoComplete="off" required />
            </Field>
            <Button type="submit" variant="green" disabled={!canSubmit}>Continue</Button>
            <p className="text-xs text-ink-soft">Check your UPI ID carefully - a payment sent to a wrong UPI ID cannot be taken back.</p>
          </form>
        )}

        {info && confirming && (
          <Modal title="Please confirm · कृपया पुष्टि करें" onClose={() => !busy && setConfirming(false)}>
            <div className="grid gap-4 max-w-xl">
              <div className="p-5 rounded-xl border border-ochre bg-white">
                <div className="text-2xl font-semibold mt-1">{formatPaise(info.amountPaise)} → <span className="mono break-all">{upi.trim().toLowerCase()}</span></div>
                <div className="text-sm mt-2">Payout method: <strong>UPI ID</strong></div>
                <div className="text-sm text-ink-soft mt-2">{name.trim()} · {city.trim()} · {session.mobile}</div>
                {info.bucketId && <div className="text-sm text-ink-soft mt-2">Bucket <span className="mono">{info.bucketId}</span> · Dealer {info.dealer || '—'}</div>}
              </div>
              <div className="flex gap-3 flex-wrap">
                <Button variant="green" disabled={busy} onClick={claim}>{busy ? 'Confirming…' : 'Confirm'}</Button>
                <Button variant="violet" disabled={busy} onClick={() => setConfirming(false)}>Edit details</Button>
              </div>
            </div>
          </Modal>
        )}
      </Panel>
  );

  const claimRow = (c: MyClaim) => (
    <li key={c.id} className="py-4">
      <div className="flex justify-between gap-3 items-start">
        <div className="min-w-0">
          <div className="text-lg font-semibold">{formatPaise(c.amountPaise)} <span className="text-sm font-normal text-ink-soft">{c.size} bucket</span></div>
          <div className="text-xs text-ink-soft break-all">{fmt(c.createdAt)}, to {c.upiId}</div>
          {c.bucketId && <div className="text-xs text-ink-soft">Bucket <span className="mono">{c.bucketId}</span> · Dealer {c.dealer || '—'}</div>}
          {c.status === 'PAID' && c.utr && <div className="text-xs text-ink-soft break-all">UTR: {c.utr}</div>}
        </div>
        <StatusPill status={c.status}>{LABEL[c.status] || c.status}</StatusPill>
      </div>
      {c.status === 'FAILED' && (
        <div className="mt-2 text-sm">
          <div className="text-red">{c.failureReason || 'The payment could not be completed.'}</div>
          {fixing?.id === c.id ? (
            <div className="flex gap-2 mt-2 flex-wrap">
              <TextInput className="flex-1 min-w-[200px]" value={fixing.upi} onChange={(e) => setFixing({ id: c.id, upi: e.target.value })} placeholder="name@upi" autoCapitalize="none" />
              <Button variant="green" disabled={busy || !UPI_RE.test(fixing.upi.trim().toLowerCase())} onClick={retryRow}>{busy ? 'Sending…' : 'Send again'}</Button>
              <LinkButton type="button" onClick={() => setFixing(null)}>Cancel</LinkButton>
            </div>
          ) : (
            <LinkButton type="button" onClick={() => setFixing({ id: c.id, upi: c.upiId })}>Fix UPI ID &amp; send again</LinkButton>
          )}
        </div>
      )}
    </li>
  );
  const list = (items: MyClaim[], empty: string) =>
    items.length ? <ul className="divide-y divide-line">{items.map(claimRow)}</ul> : <p className="text-sm text-ink-soft">{loading ? 'Loading…' : empty}</p>;

  return (
    <PainterShell onLogout={signOut}>
      <div className="grid gap-5 max-w-5xl mx-auto">
        <section aria-label="Painter profile" className="rounded-2xl bg-green text-white p-5 sm:p-7 flex flex-wrap justify-between gap-5">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold break-words">{profile?.name || 'Welcome, painter'}</h1>
            <p className="text-sm mt-1">{profile?.city ? `${profile.city}, ` : ''}{session.mobile}</p>
            <p className="text-sm break-all">{profile?.upiId || 'Your name, city and UPI ID are saved with your first claim.'}</p>
            <Button type="button" variant="violet" className="mt-3" onClick={signOut} title="Sign out and verify another number">
              Logout
            </Button>
          </div>
          <div className="sm:text-right">
            <div className="text-sm">Total received</div>
            <div className="text-4xl font-semibold">{formatPaise(total)}</div>
          </div>
        </section>

        <div className="grid grid-cols-2 gap-4">
          <StatCard n={String(count)} label="Rewards claimed" />
          <StatCard n={String(open.length)} label={more ? 'Not yet received (in list)' : 'Not yet received'} />
        </div>

        <div id="claim-reward" className="scroll-mt-20">{claimCard}</div>

        <div id="my-rewards" className="scroll-mt-20 grid gap-5 lg:grid-cols-2 items-start">
          <Panel title="Claimed rewards" subtitle="Payments being sent or needing a fix" actions={<LinkButton type="button" disabled={loading} onClick={() => void loadClaims(1)}>Refresh</LinkButton>}>
            <Flash kind="err">{historyError}</Flash>
            {list(open, 'No payments waiting.')}
          </Panel>
          <Panel title="Transaction history" subtitle="Money received on your UPI ID">
            {list(history, 'No payments yet. Scan the sticker inside a paint bucket.')}
          </Panel>
        </div>
        {more && <Button variant="violet" disabled={loading} onClick={() => void loadClaims(page + 1)}>{loading ? 'Loading…' : 'Load older rewards'}</Button>}
      </div>
    </PainterShell>
  );
}