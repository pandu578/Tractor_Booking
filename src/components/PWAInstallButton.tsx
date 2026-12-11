import { useState } from 'react';
import { Download, MoreVertical, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { useLanguage } from '../context/LanguageContext.tsx';

interface PWAInstallButtonProps {
  compact?: boolean;
  fullWidth?: boolean;
  onAction?: () => void;
}

export function PWAInstallButton({
  compact = false,
  fullWidth = false,
  onAction,
}: PWAInstallButtonProps) {
  const { canInstall, isIOS, isInstalled, promptInstall } = usePWAInstall();
  const { t } = useLanguage();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (canInstall) {
      await promptInstall();
      onAction?.();
      return;
    }
    setShowGuideModal(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          compact
            ? 'btn vts-btn-outline p-2 d-inline-flex align-items-center justify-content-center'
            : `btn vts-btn-outline d-inline-flex align-items-center justify-content-center gap-2 text-nowrap ${
                fullWidth ? 'w-100' : 'btn-sm py-2 px-3'
              }`
        }
        aria-label={t.pwa.installApp}
        title={t.pwa.installApp}
      >
        <Download size={compact ? 18 : 16} />
        {!compact ? <span>{t.pwa.installApp}</span> : null}
      </button>

      {showGuideModal ? (
        <div
          className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3 no-print"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)', zIndex: 1080 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="vts-pwa-install-title"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="bg-white rounded-4 shadow-lg border p-4 w-100"
            style={{ maxWidth: '410px', borderColor: '#dce5de' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="d-flex align-items-start justify-content-between gap-2 mb-3">
              <div className="d-flex align-items-center gap-2">
                <img
                  src="/pwa-192x192.png"
                  alt="Vijay Tractor Service"
                  width={38}
                  height={38}
                  className="rounded-2"
                />
                <div>
                  <h2
                    id="vts-pwa-install-title"
                    className="h6 fw-bold mb-0"
                    style={{ color: '#0f3d21' }}
                  >
                    {isIOS ? t.pwa.iosTitle : t.pwa.androidTitle}
                  </h2>
                  <p className="small text-secondary mb-0">
                    {isIOS ? t.pwa.iosSubtitle : t.pwa.androidSubtitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-light border p-1"
                onClick={() => setShowGuideModal(false)}
                aria-label={t.pwa.close}
              >
                <X size={16} />
              </button>
            </div>

            <div className="d-flex flex-column gap-3 mb-4 small">
              <div className="d-flex align-items-start gap-2 p-2 rounded-3 bg-light border">
                <span
                  className="d-inline-flex align-items-center justify-content-center rounded-2 flex-shrink-0 mt-1"
                  style={{ width: 28, height: 28, backgroundColor: '#dcfce7', color: '#15803d' }}
                >
                  {isIOS ? <Share size={15} /> : <MoreVertical size={15} />}
                </span>
                <div>
                  <div className="fw-semibold text-dark">
                    {isIOS ? t.pwa.iosStep1Title : t.pwa.androidStep1Title}
                  </div>
                  <div className="text-secondary">
                    {isIOS ? t.pwa.iosStep1Desc : t.pwa.androidStep1Desc}
                  </div>
                </div>
              </div>

              <div className="d-flex align-items-start gap-2 p-2 rounded-3 bg-light border">
                <span
                  className="d-inline-flex align-items-center justify-content-center rounded-2 flex-shrink-0 mt-1"
                  style={{ width: 28, height: 28, backgroundColor: '#dcfce7', color: '#15803d' }}
                >
                  {isIOS ? <PlusSquare size={15} /> : <Smartphone size={15} />}
                </span>
                <div>
                  <div className="fw-semibold text-dark">
                    {isIOS ? t.pwa.iosStep2Title : t.pwa.androidStep2Title}
                  </div>
                  <div className="text-secondary">
                    {isIOS ? t.pwa.iosStep2Desc : t.pwa.androidStep2Desc}
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowGuideModal(false);
                onAction?.();
              }}
              className="btn vts-btn-primary w-100"
            >
              {t.pwa.close}
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
