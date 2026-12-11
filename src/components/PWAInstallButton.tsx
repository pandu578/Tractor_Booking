import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { getAndroidChromeIntentUrl, usePWAInstall } from '../hooks/usePWAInstall.ts';
import { useLanguage } from '../context/LanguageContext.tsx';

interface PWAInstallButtonProps {
  compact?: boolean;
  fullWidth?: boolean;
  onAction?: () => void;
}

const BANNER_DISMISSED_KEY = 'vts_pwa_banner_dismissed_v1';

export function PWAInstallButton({
  compact = false,
  fullWidth = false,
  onAction,
}: PWAInstallButtonProps) {
  const { canInstall, isIOS, isAndroid, isInAppBrowser, isInstalled, promptInstall } =
    usePWAInstall();
  const { t } = useLanguage();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) {
    return null;
  }

  const chromeIntentUrl = getAndroidChromeIntentUrl();

  const handleClick = async () => {
    if (canInstall) {
      await promptInstall();
      onAction?.();
      return;
    }
    setCopied(false);
    setShowGuideModal(true);
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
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
            style={{ maxWidth: '420px', borderColor: '#dce5de' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="d-flex align-items-start justify-content-between gap-2 mb-3">
              <div className="d-flex align-items-center gap-2">
                <img
                  src="/pwa-192x192.png"
                  alt="Vijay Tractor Service"
                  width={40}
                  height={40}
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

            {canInstall ? (
              <button
                type="button"
                onClick={async () => {
                  await promptInstall();
                  setShowGuideModal(false);
                  onAction?.();
                }}
                className="btn vts-btn-primary w-100 d-inline-flex align-items-center justify-content-center gap-2 mb-3"
              >
                <Download size={16} />
                <span>{t.pwa.directInstallNow}</span>
              </button>
            ) : null}

            {isInAppBrowser && isAndroid ? (
              <div
                className="p-3 rounded-3 mb-3 small"
                style={{
                  backgroundColor: '#fef9c3',
                  border: '1px solid #facc15',
                  color: '#713f12',
                }}
              >
                {t.pwa.inAppNotice}
              </div>
            ) : null}

            {isAndroid && chromeIntentUrl && !canInstall ? (
              <div className="d-flex flex-column gap-2 mb-3">
                <a
                  href={chromeIntentUrl}
                  className="btn vts-btn-primary w-100 d-inline-flex align-items-center justify-content-center gap-2 text-decoration-none"
                >
                  <ExternalLink size={16} />
                  <span>{t.pwa.openInChromeBtn}</span>
                </a>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="btn vts-btn-outline btn-sm w-100 d-inline-flex align-items-center justify-content-center gap-2"
                >
                  {copied ? <Check size={15} /> : <Copy size={15} />}
                  <span>{copied ? t.pwa.linkCopied : t.pwa.copyLinkBtn}</span>
                </button>
              </div>
            ) : null}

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
              className="btn vts-btn-outline w-100"
            >
              {t.pwa.close}
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function PWAInstallBanner() {
  const { canInstall, isInstalled, promptInstall } = usePWAInstall();
  const { t } = useLanguage();
  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem(BANNER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (isInstalled || !canInstall || dismissed) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(BANNER_DISMISSED_KEY, '1');
    } catch {
      // ignore storage restrictions
    }
  };

  return (
    <div
      className="position-fixed bottom-0 start-50 translate-middle-x mb-3 px-3 w-100 no-print"
      style={{ maxWidth: '480px', zIndex: 1055 }}
      role="region"
      aria-label={t.pwa.bannerTitle}
    >
      <div
        className="bg-white rounded-4 shadow-lg border p-3 d-flex align-items-center justify-content-between gap-2"
        style={{ borderColor: '#15803d' }}
      >
        <div className="d-flex align-items-center gap-2 min-w-0">
          <img
            src="/pwa-192x192.png"
            alt="Vijay Tractor Service"
            width={40}
            height={40}
            className="rounded-2 flex-shrink-0"
          />
          <div className="min-w-0">
            <div className="fw-bold small text-truncate" style={{ color: '#0f3d21' }}>
              {t.pwa.bannerTitle}
            </div>
            <div className="text-secondary text-truncate" style={{ fontSize: '0.78rem' }}>
              {t.pwa.bannerSub}
            </div>
          </div>
        </div>

        <div className="d-flex align-items-center gap-1 flex-shrink-0">
          <button
            type="button"
            onClick={() => void promptInstall()}
            className="btn vts-btn-primary btn-sm px-3 py-2 text-nowrap d-inline-flex align-items-center gap-1"
          >
            <Download size={14} />
            <span>{t.pwa.directInstallNow}</span>
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            className="btn btn-sm btn-light border-0 p-1 text-secondary"
            aria-label={t.pwa.close}
          >
            <X size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
