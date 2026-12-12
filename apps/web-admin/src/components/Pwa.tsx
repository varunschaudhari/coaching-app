import { Download, Share, SquarePlus, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useI18n } from '../lib/i18n';
import { promptInstall, useInstallMode, useOnline } from '../lib/pwa';
import { Button, Modal } from './ui';

/** How often an open tab asks the server whether a new version was deployed. */
const UPDATE_CHECK_MS = 60 * 60 * 1000;

/**
 * Registers the service worker and, when a new version has been deployed, offers a reload.
 * The new version only takes over when the person presses Reload, so an open form is safe.
 */
export function UpdatePrompt() {
  const { t } = useI18n();
  const shown = useRef(false);
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      setInterval(() => {
        if (navigator.onLine && !registration.installing) void registration.update();
      }, UPDATE_CHECK_MS);
    },
  });

  useEffect(() => {
    if (!needRefresh || shown.current) return;
    shown.current = true;
    toast(t('pwa.updateTitle'), {
      description: t('pwa.updateBody'),
      duration: Infinity,
      action: { label: t('pwa.reload'), onClick: () => void updateServiceWorker(true) },
    });
  }, [needRefresh, t, updateServiceWorker]);

  return null;
}

/** Thin bar at the top while the device has no internet. */
export function OfflineBanner() {
  const online = useOnline();
  const { t } = useI18n();
  if (online) return null;
  return (
    <div
      role="status"
      className="no-print sticky top-0 z-[60] flex items-center justify-center gap-2 bg-amber-500 px-4 py-1.5 text-center text-xs font-medium text-amber-950"
    >
      <WifiOff className="size-3.5 shrink-0" />
      {t('pwa.offline')}
    </div>
  );
}

/**
 * "Install app": Chrome, Edge and Android show their own install dialog; on iPhone and iPad
 * we explain Safari's Share → Add to Home Screen. Hidden once the app is installed.
 */
export function InstallButton({ className, compact }: { className?: string; compact?: boolean }) {
  const mode = useInstallMode();
  const { t } = useI18n();
  const [iosHelp, setIosHelp] = useState(false);

  if (mode === 'installed' || mode === 'none') return null;

  return (
    <>
      <Button
        variant="subtle"
        size="sm"
        icon={Download}
        className={className}
        aria-label={t('pwa.install')}
        title={t('pwa.install')}
        onClick={async () => {
          if (mode === 'ios') {
            setIosHelp(true);
            return;
          }
          if (await promptInstall()) toast.success(t('pwa.installed'));
        }}
      >
        {/* In the crowded top bar of a phone, the icon alone is enough. */}
        {compact ? <span className="hidden sm:inline">{t('pwa.install')}</span> : t('pwa.install')}
      </Button>
      <Modal
        open={iosHelp}
        onClose={() => setIosHelp(false)}
        title={t('pwa.iosTitle')}
        size="sm"
        footer={<Button onClick={() => setIosHelp(false)}>{t('pwa.gotIt')}</Button>}
      >
        <ol className="space-y-3 text-sm text-slate-700">
          <li className="flex items-center gap-3">
            <Share className="size-5 shrink-0 text-brand-600" />
            {t('pwa.iosStep1')}
          </li>
          <li className="flex items-center gap-3">
            <SquarePlus className="size-5 shrink-0 text-brand-600" />
            {t('pwa.iosStep2')}
          </li>
        </ol>
      </Modal>
    </>
  );
}
