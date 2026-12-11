import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  Phone,
  Tractor,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useBookingNotifications } from '../context/BookingNotificationContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { formatDateIN, normalizeIndianMobile } from '../utils/format.ts';

export function BookingNotificationBell() {
  const { user } = useAuth();
  const { lang, t, translateServiceName } = useLanguage();
  const navigate = useNavigate();
  const {
    pendingBookings,
    unreadIds,
    unreadCount,
    soundEnabled,
    permission,
    requestBrowserPermission,
    toggleSound,
    playNotificationChime,
    markSeen,
    markAllSeen,
  } = useBookingNotifications();

  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!user || (user.role !== 'owner' && user.role !== 'driver')) {
    return null;
  }

  const n = t.notifications;
  const dashboardPath = user.role === 'owner' ? '/owner-dashboard' : '/driver-dashboard';

  const handleOpenBooking = (bookingId: string) => {
    markSeen(bookingId);
    setOpen(false);
    navigate(dashboardPath);
  };

  return (
    <div ref={containerRef} className="position-relative flex-shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="btn vts-btn-outline position-relative d-inline-flex align-items-center justify-content-center p-2"
        style={{ minHeight: '38px', minWidth: '40px' }}
        aria-label={n.bellLabel}
        aria-expanded={open}
      >
        {unreadCount > 0 ? (
          <BellRing size={18} style={{ color: '#166534' }} />
        ) : (
          <Bell size={18} />
        )}
        {unreadCount > 0 ? (
          <span
            className="position-absolute top-0 start-100 translate-middle badge rounded-pill bg-danger font-mono-num"
            style={{ fontSize: '0.7rem', padding: '0.22rem 0.42rem' }}
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          className="vts-card bg-white shadow-lg position-fixed overflow-hidden"
          style={{
            width: 'min(380px, calc(100vw - 24px))',
            top: '68px',
            right: '12px',
            zIndex: 1055,
            borderColor: '#cbd6ce',
          }}
          role="region"
          aria-label={n.panelTitle}
        >
          <div
            className="p-3 border-bottom d-flex justify-content-between align-items-center gap-2"
            style={{ backgroundColor: '#f4f9f5' }}
          >
            <div className="d-flex align-items-center gap-2 fw-bold small" style={{ color: '#0f3d21' }}>
              <BellRing size={16} />
              <span>
                {n.panelTitle} ({pendingBookings.length})
              </span>
            </div>
            <div className="d-flex align-items-center gap-1">
              {unreadCount > 0 ? (
                <button
                  type="button"
                  onClick={markAllSeen}
                  className="btn btn-sm btn-link text-decoration-none py-0 px-1 small fw-semibold"
                  style={{ color: '#166534' }}
                >
                  <CheckCheck size={14} className="me-1" />
                  <span>{n.markAllRead}</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="btn btn-sm btn-link text-secondary p-1"
                aria-label={n.dismiss}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="px-3 py-2 border-bottom bg-light d-flex flex-wrap align-items-center gap-2">
            {permission === 'default' ? (
              <button
                type="button"
                onClick={() => void requestBrowserPermission()}
                className="btn btn-sm btn-success d-inline-flex align-items-center gap-1 fw-semibold"
              >
                <BellRing size={13} />
                <span>{n.enablePhoneAlerts}</span>
              </button>
            ) : permission === 'granted' ? (
              <span className="small fw-semibold text-success d-inline-flex align-items-center gap-1">
                <Bell size={13} />
                <span>{n.alertsEnabled}</span>
              </span>
            ) : permission === 'denied' ? (
              <span className="small text-danger d-inline-flex align-items-center gap-1">
                <BellOff size={13} />
                <span>{n.alertsBlocked}</span>
              </span>
            ) : (
              <span className="small text-secondary">{n.alertsUnsupported}</span>
            )}

            <div className="ms-auto d-inline-flex align-items-center gap-1">
              <button
                type="button"
                onClick={toggleSound}
                className={`btn btn-sm d-inline-flex align-items-center gap-1 ${
                  soundEnabled ? 'btn-outline-success bg-white' : 'btn-outline-secondary bg-white'
                }`}
              >
                {soundEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
                <span>{soundEnabled ? n.soundOn : n.soundMuted}</span>
              </button>
              {soundEnabled ? (
                <button
                  type="button"
                  onClick={playNotificationChime}
                  className="btn btn-sm btn-outline-secondary bg-white"
                  title={n.testAlert}
                >
                  {n.testAlert}
                </button>
              ) : null}
            </div>
          </div>

          <div style={{ maxHeight: '360px', overflowY: 'auto' }}>
            {pendingBookings.length === 0 ? (
              <div className="p-4 text-center small text-secondary">{n.empty}</div>
            ) : (
              pendingBookings.map((b) => {
                const isUnread = unreadIds.has(b._id);
                const cleanMobile = normalizeIndianMobile(b.customerMobile);
                return (
                  <div
                    key={b._id}
                    className="p-3 border-bottom"
                    style={{ backgroundColor: isUnread ? '#f4f9f5' : '#ffffff' }}
                  >
                    <div className="d-flex justify-content-between align-items-start gap-2">
                      <div>
                        <div className="d-flex align-items-center gap-2">
                          <span className="fw-bold small" style={{ color: '#0f3d21' }}>
                            {b.customerName}
                          </span>
                          {isUnread ? (
                            <span
                              className="fw-bold px-1 rounded-1"
                              style={{
                                fontSize: '0.68rem',
                                backgroundColor: '#dcfce7',
                                color: '#166534',
                              }}
                            >
                              {n.newTag}
                            </span>
                          ) : null}
                        </div>
                        <div className="small text-secondary">
                          {b.customerVillage} ·{' '}
                          <span className="font-mono-num">{b.customerMobile}</span>
                        </div>
                        <div className="small text-secondary mt-1">
                          <span className="fw-semibold text-dark">
                            {translateServiceName(b.serviceName)}
                          </span>{' '}
                          · {formatDateIN(b.bookingDate, lang)} ·{' '}
                          <span className="font-mono-num">{b.bookingCode}</span>
                        </div>
                      </div>
                    </div>

                    <div className="d-flex flex-wrap gap-2 mt-2">
                      <button
                        type="button"
                        onClick={() => handleOpenBooking(b._id)}
                        className="btn btn-sm vts-btn-primary py-1 px-2 d-inline-flex align-items-center gap-1"
                        style={{ minHeight: '32px', fontSize: '0.8rem' }}
                      >
                        <Tractor size={13} />
                        <span>{n.viewBooking}</span>
                      </button>
                      {/^\d{10}$/.test(cleanMobile) ? (
                        <a
                          href={`tel:+91${cleanMobile}`}
                          className="btn btn-sm btn-outline-secondary bg-white py-1 px-2 d-inline-flex align-items-center gap-1"
                          style={{ minHeight: '32px', fontSize: '0.8rem' }}
                        >
                          <Phone size={13} />
                          <span>{n.callFarmer}</span>
                        </a>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function BookingNotificationOverlay() {
  const { user } = useAuth();
  const { lang, t, translateServiceName } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const {
    activeToasts,
    permission,
    bannerDismissed,
    requestBrowserPermission,
    markSeen,
    dismissToast,
    dismissEnableBanner,
  } = useBookingNotifications();

  if (!user || (user.role !== 'owner' && user.role !== 'driver')) {
    return null;
  }

  const n = t.notifications;
  const dashboardPath = user.role === 'owner' ? '/owner-dashboard' : '/driver-dashboard';
  const isStaffPage =
    location.pathname === '/owner-dashboard' || location.pathname === '/driver-dashboard';

  return (
    <>
      {isStaffPage && permission === 'default' && !bannerDismissed ? (
        <div
          className="border-bottom no-print"
          style={{ backgroundColor: '#eaf4ee', borderColor: '#c3decb' }}
        >
          <div className="container py-2 d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2">
            <div className="d-flex align-items-start align-items-sm-center gap-2 small">
              <BellRing size={17} className="flex-shrink-0 mt-1 mt-sm-0" style={{ color: '#166534' }} />
              <div>
                <span className="fw-bold" style={{ color: '#0f3d21' }}>
                  {n.enableBannerTitle}
                </span>{' '}
                <span className="text-secondary d-none d-md-inline">— {n.enableBannerSub}</span>
              </div>
            </div>
            <div className="d-flex align-items-center gap-2 flex-shrink-0">
              <button
                type="button"
                onClick={() => void requestBrowserPermission()}
                className="btn btn-sm btn-success fw-semibold d-inline-flex align-items-center gap-1"
              >
                <BellRing size={14} />
                <span>{n.enableBannerBtn}</span>
              </button>
              <button
                type="button"
                onClick={dismissEnableBanner}
                className="btn btn-sm btn-outline-secondary bg-white p-1"
                aria-label={n.dismiss}
              >
                <X size={15} />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {activeToasts.length > 0 ? (
        <div
          className="position-fixed end-0 p-3 d-flex flex-column gap-2 no-print"
          style={{
            top: '74px',
            width: 'min(400px, 100vw)',
            zIndex: 1070,
            pointerEvents: 'none',
          }}
          aria-live="assertive"
        >
          {activeToasts.map((b) => {
            const cleanMobile = normalizeIndianMobile(b.customerMobile);
            return (
              <div
                key={b._id}
                className="vts-card bg-white shadow-lg p-3"
                style={{
                  borderColor: '#166534',
                  borderLeftWidth: '5px',
                  pointerEvents: 'auto',
                }}
                role="alert"
              >
                <div className="d-flex justify-content-between align-items-start gap-2">
                  <div className="d-flex align-items-center gap-2 fw-bold" style={{ color: '#166534' }}>
                    <BellRing size={18} />
                    <span>{n.newBookingTitle}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissToast(b._id)}
                    className="btn btn-sm btn-link text-secondary p-0"
                    aria-label={n.dismiss}
                  >
                    <X size={16} />
                  </button>
                </div>

                <div className="mt-2 small">
                  <div className="fw-bold fs-6 text-dark">{b.customerName}</div>
                  <div className="text-secondary">
                    {b.customerVillage} · <span className="font-mono-num">{b.customerMobile}</span>
                  </div>
                  <div className="mt-1">
                    <span className="fw-semibold" style={{ color: '#0f3d21' }}>
                      {translateServiceName(b.serviceName)}
                    </span>{' '}
                    · {formatDateIN(b.bookingDate, lang)} ·{' '}
                    <span className="font-mono-num text-secondary">{b.bookingCode}</span>
                  </div>
                </div>

                <div className="d-flex flex-wrap gap-2 mt-3">
                  <button
                    type="button"
                    onClick={() => {
                      markSeen(b._id);
                      navigate(dashboardPath);
                    }}
                    className="btn btn-sm vts-btn-primary py-1 px-3 d-inline-flex align-items-center gap-1"
                    style={{ minHeight: '36px' }}
                  >
                    <Tractor size={14} />
                    <span>{n.viewBooking}</span>
                  </button>
                  {/^\d{10}$/.test(cleanMobile) ? (
                    <a
                      href={`tel:+91${cleanMobile}`}
                      className="btn btn-sm vts-btn-outline py-1 px-3 d-inline-flex align-items-center gap-1"
                      style={{ minHeight: '36px' }}
                    >
                      <Phone size={14} />
                      <span>{n.callFarmer}</span>
                    </a>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </>
  );
}
