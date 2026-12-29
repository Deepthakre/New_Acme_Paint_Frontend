import { useState, useEffect, useCallback, type ReactNode } from 'react';
import { Panel, Flash } from '../../components/ui/Misc';
import { Field, TextInput } from '../../components/ui/Field';
import Button from '../../components/ui/Button';
import ConveyorTracker from '../../components/layout/ConveyorTracker';
import * as api from '../../lib/apiClient';
import { useAuth } from '../../context/useAuth';
import type { VerifyProductFound, VerifyProductResult } from '../../types';

function DetailRow({ label, value, mono, className = '' }: { label: string; value: ReactNode; mono?: boolean; className?: string }) {
  return (
    <div className={className}>
      <div className="text-ink-soft text-xs font-semibold uppercase">{label}</div>
      <div className={mono ? 'mono' : 'font-medium'}>{value}</div>
    </div>
  );
}

export default function ProductQrVerification({
  initialQr = '',
  detailsOnly = false,
}: {
  initialQr?: string;
  detailsOnly?: boolean;
}) {
  const { user } = useAuth();
  const [qrString, setQrString] = useState(initialQr);
  const [result, setResult] = useState<VerifyProductFound | null>(null);
  const [tamperFlag, setTamperFlag] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [activateBusy, setActivateBusy] = useState(false);
  const [activateMsg, setActivateMsg] = useState('');

   const runVerify = useCallback(async (value: string) => {
    setError(''); setResult(null); setTamperFlag(false); setBusy(true);
    try {
      const data: VerifyProductResult = await api.verifyProduct(value.trim());
      if (!data.found) {
        // The backend already checks the HMAC signature server-side (with
        // the real secret, which never reaches this bundle) before ever
        // doing a database lookup — so "not found because the signature
        // didn't match" and "not found because it just doesn't exist" are
        // both reported here, not by re-deriving a signature client-side.
        if (data.reason === 'signature_mismatch') {
          setTamperFlag(true);
          setError('This QR signature does not match its product ID. Treat this bucket as unverified.');
        } else if (data.reason === 'replaced_qr') {
          setError('This QR sticker has been replaced. Scan the current sticker to verify this bucket.');
        } else {
          setError('This QR code was not found. It may be fake, mistyped, or not yet registered.');
        }
        return;
      }
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  }, []);

  // Interactive verification can activate a unit for factory/warehouse staff;
  // the public label-scan view is details-only and never exposes this action.
  const canActivate = !detailsOnly && Boolean(user && (user.role === 'admin' || user.role === 'warehouse'));
  async function handleActivateHere() {
    if (!qrString) return;
    setActivateMsg(''); setError(''); setActivateBusy(true);
    try {
      await api.activateScan(qrString);
      setActivateMsg('Activated — ready for dispatch.');
      await runVerify(qrString);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Activation failed.');
    } finally {
      setActivateBusy(false);
    }
  }

  useEffect(() => {
    if (initialQr) runVerify(initialQr);
  }, [initialQr, runVerify]);

  if (detailsOnly) {
    return (
      <main className="min-h-screen bg-bg px-4 py-8 sm:px-6">
        <div className="mx-auto max-w-3xl">
          <header className="mb-6">
            <div className="text-lg font-bold tracking-wide text-ink">ACME<span className="text-teal">PAINTS</span></div>
            <p className="mt-1 text-sm text-ink-soft">Paint product verification</p>
          </header>
          {!initialQr && (
            <Panel title="Product QR not provided">
              <p className="text-sm text-ink-soft">Scan a product label QR code to view its details.</p>
            </Panel>
          )}
          {busy && (
            <Panel title="Verifying product">
              <p className="text-sm text-ink-soft">Checking the product QR code…</p>
            </Panel>
          )}
          {error && (
            <Panel title={tamperFlag ? 'Signature mismatch' : 'Product not verified'}>
              <Flash kind="err">{error}</Flash>
            </Panel>
          )}
          {result && (
            <Panel title={result.product.product} subtitle={`${result.product.size} · Item code ${result.master.itemCode}`}>
              <p className="mb-4 text-sm text-ink-soft">{result.master.usp}</p>
              <div className="grid grid-cols-1 gap-x-6 gap-y-3 border-t border-line pt-4 text-sm sm:grid-cols-2">
                <DetailRow label="Bucket ID" value={result.product.qr} mono />
                <DetailRow label="Current status" value={result.product.status} />
                <DetailRow label="Activation" value={result.product.active ? 'Active — ready for dispatch' : 'Not yet activated'} />
                <DetailRow label="Item / Product Code" value={result.master.itemCode} />
                <DetailRow label="Size / Quantity" value={result.product.size} />
                <DetailRow label="MRP" value={result.mrp ? `₹${result.mrp}` : '—'} />
                <DetailRow label="Manufacturing Date" value={result.manufacturingDate || '—'} />
                <DetailRow label="Manufactured By" value={result.master.manufacturedBy} />
                <DetailRow label="Manufacturer Address" value={result.master.address} />
                <DetailRow label="Helpline" value={result.master.helpline} />
              </div>
            </Panel>
          )}
        </div>
      </main>
    );
  }

  return (
    <>
      <Panel title="Verify Your Paint" subtitle="Scan the QR printed on the bucket label to confirm it is genuine.">
        <Flash kind="err">{error}</Flash>
        <form onSubmit={(e) => { e.preventDefault(); runVerify(qrString); }} className="flex flex-wrap gap-4 items-end mb-2">
          <Field label="QR code" className="flex-1 min-w-[240px]">
            <TextInput value={qrString} onChange={(e) => setQrString(e.target.value)} placeholder="PRD-2026-004624.a1b2c3d4e5f6" required autoFocus />
          </Field>
          <Button type="submit" variant="violet" disabled={busy}>{busy ? 'Checking…' : 'Verify'}</Button>
        </form>
      </Panel>

      {tamperFlag && <Panel title="⚠ Signature mismatch"><p className="text-red text-sm">This QR signature does not match its product ID. Treat this bucket as unverified.</p></Panel>}

      {result?.found && (
        <>
          <Panel title={result.product.product} subtitle={`${result.product.size} · Item code ${result.master.itemCode}`}>
            <ConveyorTracker current={result.product.status} />
            <p className="text-sm text-ink-soft mb-4">{result.master.usp}</p>
            <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm border-t border-line pt-4">
              <DetailRow label="QR ID" value={result.product.qr} mono />
              <DetailRow label="Current status" value={result.product.status} />
              <DetailRow label="Activation" value={result.product.active ? 'Active — ready for dispatch' : 'Not yet activated'} />
              <DetailRow label="Item / Product Code" value={result.master.itemCode} />
              <DetailRow label="Size / Quantity" value={result.product.size} />
              <DetailRow label="MRP" value={result.mrp ? `₹${result.mrp}` : '—'} />
              <DetailRow label="Manufacturing Date" value={result.manufacturingDate || '—'} />
              <DetailRow label="Manufactured By" value={result.master.manufacturedBy} />
              <DetailRow label="Manufacturer Address" value={result.master.address} />
              <DetailRow label="Helpline" value={result.master.helpline} className="col-span-2" />
            </div>
            {canActivate && (
              <div className="mt-4 pt-4 border-t border-line flex items-center justify-between gap-4">
                {activateMsg && <div className="text-sm font-semibold text-green">{activateMsg}</div>}
                {!result.product.active ? (
                  <>
                    <div className="text-sm text-ink-soft">Scanned this label at the factory? Activate it now — no need to switch to Manufacturing → Activate QR.</div>
                    <Button variant="green" disabled={activateBusy} onClick={handleActivateHere}>
                      {activateBusy ? 'Activating…' : 'Activate for Dispatch'}
                    </Button>
                  </>
                ) : (
                  !activateMsg && <div className="text-sm text-ink-soft">Already activated.</div>
                )}
              </div>
            )}
          </Panel>

        </>
      )}
    </>
  );
}
