import { useState, type ReactNode } from 'react';
import { IconDroplet, IconQrCode, IconX, IconUsers } from '../ui/Icons';

/**
 * Layout for the PUBLIC painter pages (/r/<code>).
 * Same look as the staff app (dark left sidebar + header), but the sidebar is the PAINTER menu:
 * no login needed, and none of the admin links - even if an admin is logged in on the same browser.
 */
const LINKS = [
  { target: 'claim-reward', label: 'Claim Reward', icon: IconQrCode },
];

export default function PainterShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(LINKS[0].target);
  const current = LINKS.find((l) => l.target === active) ?? LINKS[0];

  // Everything lives on one page: the menu scrolls to a section instead of changing the route.
  function go(target: string) {
    setActive(target);
    setOpen(false);
    const el = document.getElementById(target);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="app-shell min-h-screen bg-bg">
      <aside className={`app-sidebar no-print ${open ? 'mobile-open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-mark"><IconDroplet className="w-5 h-5" strokeWidth={2.2} /></div>
          <div>
            <div className="brand-name">Acme<span>Paint</span></div>
            <div className="brand-sub">PAINTER REWARDS</div>
          </div>
          <button className="sidebar-close lg:hidden" onClick={() => setOpen(false)} aria-label="Close navigation">
            <IconX className="w-4 h-4" />
          </button>
        </div>

        <div className="sidebar-section-label">PAINTER</div>
        <nav className="sidebar-nav">
          {LINKS.map((l) => (
            <button key={l.target} type="button" onClick={() => go(l.target)} className={`sidebar-link w-full text-left ${active === l.target ? 'is-active' : ''}`}>
              <span className="sidebar-icon"><l.icon className="w-[18px] h-[18px]" /></span>
              <span>{l.label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-spacer" />
        <div className="sidebar-profile">
          <div className="avatar"><IconUsers className="w-4 h-4" /></div>
          <div className="profile-copy">
            <div className="profile-name">Painter</div>
            <div className="profile-role">Reward programme</div>
          </div>
        </div>
      </aside>

      <div className="mobile-topbar no-print">
        <button className="mobile-menu" onClick={() => setOpen(true)} aria-label="Open navigation"><span /><span /><span /></button>
        <div className="mobile-title">
          <div className="brand-mark small"><IconDroplet className="w-4 h-4" /></div>
          <div>
            <div className="brand-name">Acme<span>Paint</span></div>
            <div className="mobile-page">{current.label}</div>
          </div>
        </div>
        <span style={{ width: 38 }} />
      </div>
      {open && <button className="mobile-scrim no-print" aria-label="Close navigation" onClick={() => setOpen(false)} />}

      <main className="app-main min-h-screen">
        <div className="app-content max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-9 py-5 sm:py-7">
          {children}
        </div>
      </main>
    </div>
  );
}