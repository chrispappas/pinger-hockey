import { signal } from '@preact/signals';

// "Install app": Chrome/Edge/Android hand us a prompt event to fire from a button; iOS Safari has
// none, so there we explain Share → Add to Home Screen. Nothing shows once it's installed.
type PromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};
let deferred: PromptEvent | null = null;
const standalone = () =>
  matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches ||
  (navigator as { standalone?: boolean }).standalone === true;
const ios =
  /iPhone|iPad|iPod/.test(navigator.userAgent) && !(window as { MSStream?: unknown }).MSStream;

/** 'prompt': we can show the browser's install dialog; 'ios': show the how-to; null: nothing */
export const installable = signal<'prompt' | 'ios' | null>(!standalone() && ios ? 'ios' : null);

export function initInstall() {
  if ('serviceWorker' in navigator && import.meta.env.PROD)
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as PromptEvent;
    installable.value = 'prompt';
  });
  addEventListener('appinstalled', () => {
    deferred = null;
    installable.value = null;
  });
}

export async function install() {
  if (!deferred) return;
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  if (outcome === 'accepted') installable.value = null;
}
