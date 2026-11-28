'use client';
import { useEffect, useSyncExternalStore } from 'react';
import { Toaster, toast } from 'sonner';
import { SuccessCheck } from '@/components/ui/success-check';

const PHONE = '(max-width: 640px)';
function subscribe(change: () => void) {
  const media = window.matchMedia(PHONE);
  const theme = new MutationObserver(change);
  theme.observe(document.documentElement, { attributeFilter: ['class'] });
  media.addEventListener('change', change);
  return () => {
    media.removeEventListener('change', change);
    theme.disconnect();
  };
}
/* Toasts follow the Studio theme (the `dark` class), sit at the top centre on
   desktop and above the composer on phones. */
const layout = () =>
  `${window.matchMedia(PHONE).matches ? 'phone' : 'desktop'}:${document.documentElement.classList.contains('dark') ? 'dark' : 'light'}`;

export function StudioNotifications() {
  useEffect(() => {
    function dismiss(event: MouseEvent) {
      const target = event.target as HTMLElement;
      if (target.closest('button, a, input')) return;
      const notification = target.closest<HTMLElement>('[data-sonner-toast]');
      if (!notification) return;
      const id = notification.dataset.testid?.replace('irsal-toast-', '');
      if (id) toast.dismiss(Number.isNaN(Number(id)) ? id : Number(id));
    }
    document.addEventListener('click', dismiss);
    function key(event: KeyboardEvent) {
      if (
        (event.key === 'Enter' || event.key === ' ') &&
        event.target instanceof HTMLElement &&
        event.target.matches('[data-sonner-toast]')
      ) {
        event.preventDefault();
        event.target.click();
      }
    }
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('click', dismiss);
      document.removeEventListener('keydown', key);
    };
  }, []);
  const [place, theme] = useSyncExternalStore(
    subscribe,
    layout,
    () => 'desktop:light',
  ).split(':') as ['phone' | 'desktop', 'dark' | 'light'];
  return (
    <Toaster
      position={place === 'phone' ? 'bottom-center' : 'top-center'}
      theme={theme}
      offset={{ top: 68 }}
      mobileOffset={{ bottom: 'calc(var(--ds-composer-height) + 12px)' }}
      closeButton={false}
      toastOptions={{ className: 'studio-notification' }}
      icons={{ success: <SuccessCheck size={16} /> }}
    />
  );
}
