import { useEffect, useState, type ReactNode } from 'react';
import { IconDroplet, IconQrCode, IconX, IconUsers } from '../ui/Icons';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type InstallHelp = 'ios' | 'browser' | null;

function isStandaloneApp(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function isIosDevice(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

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
        <div className="app-content painter-pwa-content max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-9 py-5 sm:py-7">
          {children}
        </div>
      </main>
      <PwaInstallButton />
    </div>
  );
}

function PwaInstallButton() {
  const [installed, setInstalled] = useState(isStandaloneApp);
  const [isIos, setIsIos] = useState(isIosDevice);
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [help, setHelp] = useState<InstallHelp>(null);

  useEffect(() => {
    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
    };
    const handleDisplayModeChange = (event: MediaQueryListEvent) => {
      setInstalled(event.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
    };

    setIsIos(isIosDevice());
    setInstalled(isStandaloneApp());
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    standaloneQuery.addEventListener('change', handleDisplayModeChange);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      standaloneQuery.removeEventListener('change', handleDisplayModeChange);
    };
  }, []);

  async function install() {
    if (isIos) {
      setHelp('ios');
      return;
    }
    if (!promptEvent) {
      setHelp('browser');
      return;
    }

    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      setPromptEvent(null);
      if (choice.outcome === 'accepted') setInstalled(true);
    } catch (error) {
      console.error('Could not open the AcmePaint Rewards install prompt.', error);
      setPromptEvent(null);
      setHelp('browser');
    }
  }

  if (installed) return null;

  return (
    <>
      <button type="button" className="painter-pwa-install" onClick={() => void install()} aria-haspopup="dialog">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none">
          <path d="M12 3.5c3 4 6 7.6 6 11a6 6 0 1 1-12 0c0-3.4 3-7 6-11Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span>Install App</span>
      </button>
      {help && (
        <div className="painter-pwa-help-backdrop" role="presentation" onClick={() => setHelp(null)}>
          <section
            className="painter-pwa-help"
            role="dialog"
            aria-modal="true"
            aria-labelledby="painter-pwa-help-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="painter-pwa-help-head">
              <h2 id="painter-pwa-help-title">{help === 'ios' ? 'Add AcmePaint to your Home Screen' : 'Install AcmePaint Rewards'}</h2>
              <button type="button" onClick={() => setHelp(null)} aria-label="Close install instructions">×</button>
            </div>
            {help === 'ios' ? (
              <ol>
                <li>Open this page in Safari, then tap the Share icon.</li>
                <li>Choose <strong>Add to Home Screen</strong> in the share menu.</li>
                <li>Tap <strong>Add</strong> to finish installing.</li>
              </ol>
            ) : (
              <p>Open your browser menu and choose <strong>Install app</strong> or <strong>Add to Home Screen</strong>. If you are on an iPhone or iPad, open this page in Safari and use its Share menu.</p>
            )}
          </section>
        </div>
      )}
    </>
  );
}