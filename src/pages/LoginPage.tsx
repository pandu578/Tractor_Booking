import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, LogIn, ShieldCheck, Tractor } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { OWNER_EMAIL } from '../firebase.ts';

function isEmbeddedIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function LoginPage() {
  const { user, authLoading, authError, authErrorCode, clearAuthError, signInWithGoogle } =
    useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [tab, setTab] = useState<'owner' | 'driver'>('owner');
  const [submitting, setSubmitting] = useState(false);

  const inIframe = isEmbeddedIframe();
  const currentUrl = typeof window !== 'undefined' ? window.location.href : '/login';

  useEffect(() => {
    if (user) {
      navigate(user.role === 'owner' ? '/owner-dashboard' : '/driver-dashboard', {
        replace: true,
      });
    }
  }, [user, navigate]);

  const handleGoogleLogin = async () => {
    clearAuthError();
    setSubmitting(true);
    try {
      const staff = await signInWithGoogle(tab);
      if (staff) {
        if (tab === 'driver' && staff.role === 'owner') {
          navigate('/driver-dashboard', { replace: true });
        } else {
          navigate(staff.role === 'owner' ? '/owner-dashboard' : '/driver-dashboard', {
            replace: true,
          });
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading) {
    return (
      <div className="container py-5 text-center text-secondary">{t.login.checkingStatus}</div>
    );
  }

  const showNewTabHelper =
    inIframe ||
    authErrorCode === 'auth/popup-blocked' ||
    authErrorCode === 'auth/popup-closed-by-user' ||
    authErrorCode === 'auth/web-storage-unsupported' ||
    authErrorCode === 'auth/operation-not-supported-in-this-environment';

  return (
    <div className="container py-5" style={{ maxWidth: '520px' }}>
      <div className="mb-4">
        <div className="small text-secondary mb-1">{t.login.subtitle}</div>
        <h1 className="font-display fw-bold h2 mb-2" style={{ color: '#0f3d21' }}>
          {t.login.title}
        </h1>
        <p className="text-secondary mb-0">{t.login.description}</p>
      </div>

      <div className="vts-card p-4 p-md-5">
        <div
          className="d-grid gap-2 p-1 rounded-3 mb-4"
          style={{ gridTemplateColumns: '1fr 1fr', backgroundColor: '#eef3ef' }}
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'owner'}
            className={`btn fw-semibold d-inline-flex align-items-center justify-content-center gap-2 ${
              tab === 'owner' ? 'bg-white text-dark shadow-sm' : 'text-secondary border-0'
            }`}
            onClick={() => {
              setTab('owner');
              clearAuthError();
            }}
          >
            <ShieldCheck size={17} />
            <span>{t.login.ownerTab}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'driver'}
            className={`btn fw-semibold d-inline-flex align-items-center justify-content-center gap-2 ${
              tab === 'driver' ? 'bg-white text-dark shadow-sm' : 'text-secondary border-0'
            }`}
            onClick={() => {
              setTab('driver');
              clearAuthError();
            }}
          >
            <Tractor size={17} />
            <span>{t.login.driverTab}</span>
          </button>
        </div>

        {authError ? (
          <div className="alert alert-danger mb-4" role="alert">
            <div>{authError}</div>
            {showNewTabHelper ? (
              <div className="mt-2">
                <a
                  href={currentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-sm btn-outline-danger d-inline-flex align-items-center gap-1"
                >
                  <ExternalLink size={14} />
                  <span>{t.login.openNewTabErr}</span>
                </a>
              </div>
            ) : null}
          </div>
        ) : null}

        {tab === 'owner' ? (
          <div className="d-flex flex-column gap-3">
            <div
              className="p-3 rounded-3 border"
              style={{ backgroundColor: '#f8faf8', borderColor: '#dce5de' }}
            >
              <div className="fw-semibold mb-1" style={{ color: '#0f3d21' }}>
                {t.login.ownerCardTitle}
              </div>
              <p className="small text-secondary mb-2">{t.login.ownerCardDesc}</p>
              <div className="small">
                <span className="text-secondary">{t.login.registeredOwner} </span>
                <strong className="font-mono">{OWNER_EMAIL}</strong>
              </div>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={handleGoogleLogin}
              className="btn vts-btn-primary btn-lg w-100 d-inline-flex align-items-center justify-content-center gap-2"
            >
              <LogIn size={19} />
              <span>{submitting ? t.login.openingGoogle : t.login.ownerBtn}</span>
            </button>
          </div>
        ) : (
          <div className="d-flex flex-column gap-3">
            <div
              className="p-3 rounded-3 border"
              style={{ backgroundColor: '#f8faf8', borderColor: '#dce5de' }}
            >
              <div className="fw-semibold mb-1" style={{ color: '#0f3d21' }}>
                {t.login.driverCardTitle}
              </div>
              <p className="small text-secondary mb-0">{t.login.driverCardDesc}</p>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={handleGoogleLogin}
              className="btn vts-btn-primary btn-lg w-100 d-inline-flex align-items-center justify-content-center gap-2"
            >
              <LogIn size={19} />
              <span>{submitting ? t.login.openingGoogle : t.login.driverBtn}</span>
            </button>
          </div>
        )}

        {inIframe ? (
          <div className="mt-4 pt-3 border-top text-center" style={{ borderColor: '#e5ece7' }}>
            <div className="small text-secondary mb-2">{t.login.iframeHint}</div>
            <a
              href={currentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn vts-btn-outline btn-sm d-inline-flex align-items-center gap-2"
            >
              <ExternalLink size={15} />
              <span>{t.login.openNewTabBtn}</span>
            </a>
          </div>
        ) : null}
      </div>
    </div>
  );
}
