import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';
import { useLanguage } from '../context/LanguageContext.tsx';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  const { t } = useLanguage();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="position-fixed bottom-0 start-0 m-3 px-3 py-2 rounded-3 shadow d-flex align-items-center gap-2 small fw-semibold no-print"
      style={{
        zIndex: 1060,
        backgroundColor: '#fef3c7',
        color: '#92400e',
        border: '1px solid #f59e0b',
        maxWidth: 'calc(100vw - 2rem)',
      }}
    >
      <WifiOff size={16} className="flex-shrink-0" />
      <span>{t.pwa.offlineNotice}</span>
    </div>
  );
}
