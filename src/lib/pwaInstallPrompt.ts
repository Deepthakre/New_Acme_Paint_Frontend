export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type InstallPromptListener = (event: BeforeInstallPromptEvent | null) => void;

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<InstallPromptListener>();

function notifyListeners() {
  listeners.forEach((listener) => listener(deferredPrompt));
}

window.addEventListener('beforeinstallprompt', (event: Event) => {
  event.preventDefault();
  deferredPrompt = event as BeforeInstallPromptEvent;
  notifyListeners();
});

window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  notifyListeners();
});

export function subscribeToInstallPrompt(listener: InstallPromptListener) {
  listeners.add(listener);
  listener(deferredPrompt);
  return () => listeners.delete(listener);
}

export function clearDeferredInstallPrompt(event: BeforeInstallPromptEvent) {
  if (deferredPrompt !== event) return;
  deferredPrompt = null;
  notifyListeners();
}
