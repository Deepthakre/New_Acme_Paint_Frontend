import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconX } from './Icons';

interface PanelProps { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; }

function SubtitleTooltip({ subtitle }: { subtitle: ReactNode }) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });

  function updatePosition() {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(340, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    const top = rect.bottom + 10 + 220 > window.innerHeight
      ? Math.max(12, rect.top - 230)
      : rect.bottom + 10;
    setPosition({ top, left });
  }

  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    const closeOutside = (event: Event) => {
      if (!triggerRef.current?.contains(event.target as Node)) close();
    };
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    document.addEventListener('pointerdown', closeOutside);
    return () => {
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
      document.removeEventListener('pointerdown', closeOutside);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="ui-info-tooltip-trigger"
        aria-label="Show section information"
        aria-expanded={open}
        onMouseEnter={() => { updatePosition(); setOpen(true); }}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => { updatePosition(); setOpen(true); }}
        onBlur={() => setOpen(false)}
        onClick={() => { updatePosition(); setOpen(true); }}
      >
        ⓘ
      </button>
      {open && createPortal(
        <div
          className="ui-info-tooltip"
          style={{ top: position.top, left: position.left, width: Math.min(340, window.innerWidth - 24) }}
          role="tooltip"
          onMouseEnter={() => setOpen(true)}
          onMouseLeave={() => setOpen(false)}
        >
          {subtitle}
        </div>,
        document.body
      )}
    </>
  );
}

export function Panel({ title, subtitle, actions, children, className = '' }: PanelProps) {
  const hasBody = children !== undefined && children !== null && children !== false && children !== '';
  return (
    <section className={`ui-panel ${className}`}>
      <div className="ui-panel-head">
        <div className="min-w-0">
          <div className="ui-panel-title-row">
            <h2 className="ui-panel-title">{title}</h2>
            {subtitle && <SubtitleTooltip subtitle={subtitle} />}
          </div>
        </div>
        {actions && <div className="ui-panel-actions">{actions}</div>}
      </div>
      {hasBody && <div className="ui-panel-body">{children}</div>}
    </section>
  );
}

interface TableProps { columns: ReactNode[]; children?: ReactNode; emptyLabel?: string; isEmpty?: boolean; }
export function Table({ columns, children, emptyLabel = 'Nothing here yet.', isEmpty }: TableProps) {
  return (
    <div className="ui-table-wrap">
      <table className="ui-table">
        <thead><tr>{columns.map((c, index) => <th key={index}>{c}</th>)}</tr></thead>
        <tbody>
          {isEmpty ? <tr><td colSpan={columns.length} className="ui-table-empty">{emptyLabel}</td></tr> : children}
        </tbody>
      </table>
    </div>
  );
}

interface FlashProps { kind?: 'err' | 'ok'; children?: ReactNode; }
export function Flash({ kind, children }: FlashProps) {
  if (!children) return null;
  return (
    <div role={kind === 'err' ? 'alert' : 'status'} className={`ui-flash ${kind === 'err' ? 'is-error' : 'is-success'}`}>
      <span className="ui-flash-dot" aria-hidden="true">{kind === 'err' ? '!' : '✓'}</span>
      <span>{children}</span>
    </div>
  );
}

interface StatCardProps { n: ReactNode; label: ReactNode; icon?: ReactNode; }
export function StatCard({ n, label, icon }: StatCardProps) {
  return (
    <div className="stat-card">
      <div><div className="stat-number">{n}</div><div className="stat-label">{label}</div></div>
      {icon && <div className="stat-icon">{icon}</div>}
    </div>
  );
}

export function ProgressBar({ pct }: { pct: number }) {
  const clamped = Math.min(100, Math.max(0, pct));
  return <div className="progress-track"><div className={`progress-fill ${clamped >= 100 ? 'complete' : ''}`} style={{ width: `${clamped}%` }} /></div>;
}

interface ModalProps { title: ReactNode; onClose: () => void; children?: ReactNode; }
export function Modal({ title, onClose, children }: ModalProps) {
  return (
    <div className="ui-modal-backdrop no-print" onClick={onClose}>
      <div className="ui-modal" onClick={(e: MouseEvent<HTMLDivElement>) => e.stopPropagation()}>
        <div className="ui-modal-head"><h3>{title}</h3><button onClick={onClose} aria-label="Close"><IconX className="w-4 h-4" /></button></div>
        <div className="ui-modal-body">{children}</div>
      </div>
    </div>
  );
}
