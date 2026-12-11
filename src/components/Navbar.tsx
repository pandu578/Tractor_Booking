import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Languages, LogOut, Menu, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { BookingNotificationBell } from './BookingNotificationCenter.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';

export function Navbar() {
  const { user, logout } = useAuth();
  const { lang, setLang, t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    setMobileOpen(false);
    navigate('/');
  };

  const handleBookClick = () => {
    setMobileOpen(false);
    if (location.pathname === '/') {
      const el = document.getElementById('book-tractor-form');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
        return;
      }
    }
    navigate('/#book-tractor-form');
  };

  const isActive = (path: string) =>
    path === '/status'
      ? location.pathname === '/status' || location.pathname === '/customer-dashboard'
      : location.pathname === path;

  const languageSwitch = (
    <div
      className="d-inline-flex align-items-center p-1 rounded-2 border bg-light flex-shrink-0"
      style={{ borderColor: '#dce5de' }}
      role="group"
      aria-label="Language selection"
    >
      <span className="px-1 text-secondary d-none d-sm-inline-flex align-items-center" aria-hidden="true">
        <Languages size={15} />
      </span>
      <button
        type="button"
        onClick={() => setLang('en')}
        aria-pressed={lang === 'en'}
        className={`btn btn-sm py-1 px-2 border-0 fw-semibold ${
          lang === 'en' ? 'bg-white text-dark shadow-sm' : 'text-secondary'
        }`}
        style={{ fontSize: '0.8rem', lineHeight: 1.2 }}
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => setLang('te')}
        aria-pressed={lang === 'te'}
        className={`btn btn-sm py-1 px-2 border-0 fw-semibold ${
          lang === 'te' ? 'bg-white text-dark shadow-sm' : 'text-secondary'
        }`}
        style={{ fontSize: '0.82rem', lineHeight: 1.2 }}
      >
        తెలుగు
      </button>
    </div>
  );

  return (
    <header
      className="bg-white border-bottom sticky-top no-print"
      style={{ borderColor: '#dce5de', zIndex: 1030 }}
    >
      <div className="container py-3">
        <div className="d-flex align-items-center justify-content-between gap-2 gap-lg-4">
          <Link
            to="/"
            className="text-decoration-none font-display fw-bold fs-5 text-nowrap flex-shrink-0"
            style={{ color: '#0f3d21' }}
            onClick={() => setMobileOpen(false)}
          >
            {t.brand}
          </Link>

          <nav className="d-none d-lg-flex align-items-center gap-4">
            <Link to="/" className={`nav-link-clean ${isActive('/') ? 'active' : ''}`}>
              {t.nav.home}
            </Link>
            <Link to="/status" className={`nav-link-clean ${isActive('/status') ? 'active' : ''}`}>
              {t.nav.checkStatus}
            </Link>
            <Link
              to="/customer-care"
              className={`nav-link-clean ${isActive('/customer-care') ? 'active' : ''}`}
            >
              {t.nav.customerCare}
            </Link>
            {user?.role === 'owner' ? (
              <Link
                to="/owner-dashboard"
                className={`nav-link-clean ${isActive('/owner-dashboard') ? 'active' : ''}`}
              >
                {t.nav.ownerDashboard}
              </Link>
            ) : null}
            {user?.role === 'driver' || user?.role === 'owner' ? (
              <Link
                to="/driver-dashboard"
                className={`nav-link-clean ${isActive('/driver-dashboard') ? 'active' : ''}`}
              >
                {t.nav.driverDashboard}
              </Link>
            ) : null}
            {!user ? (
              <Link to="/login" className={`nav-link-clean ${isActive('/login') ? 'active' : ''}`}>
                {t.nav.staffLogin}
              </Link>
            ) : null}
          </nav>

          <div className="d-none d-lg-flex align-items-center gap-2 flex-shrink-0">
            <PWAInstallButton />
            <BookingNotificationBell />
            {languageSwitch}
            {user ? (
              <button
                type="button"
                onClick={handleLogout}
                className="btn vts-btn-outline d-inline-flex align-items-center gap-2 text-nowrap"
              >
                <LogOut size={16} />
                <span>{t.nav.signOut}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleBookClick}
                className="btn vts-btn-primary text-nowrap"
              >
                {t.nav.bookNow}
              </button>
            )}
          </div>

          <div className="d-flex d-lg-none align-items-center gap-2">
            <PWAInstallButton compact />
            <BookingNotificationBell />
            {languageSwitch}
            <button
              type="button"
              className="btn vts-btn-outline p-2"
              aria-label="Toggle navigation"
              onClick={() => setMobileOpen((prev) => !prev)}
            >
              {mobileOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>

        {mobileOpen ? (
          <div className="d-lg-none pt-3 mt-3 border-top d-flex flex-column gap-2">
            <Link
              to="/"
              className={`nav-link-clean py-2 ${isActive('/') ? 'active' : ''}`}
              onClick={() => setMobileOpen(false)}
            >
              {t.nav.home}
            </Link>
            <Link
              to="/status"
              className={`nav-link-clean py-2 ${isActive('/status') ? 'active' : ''}`}
              onClick={() => setMobileOpen(false)}
            >
              {t.nav.checkStatus}
            </Link>
            <Link
              to="/customer-care"
              className={`nav-link-clean py-2 ${isActive('/customer-care') ? 'active' : ''}`}
              onClick={() => setMobileOpen(false)}
            >
              {t.nav.customerCare}
            </Link>
            {user?.role === 'owner' ? (
              <Link
                to="/owner-dashboard"
                className={`nav-link-clean py-2 ${isActive('/owner-dashboard') ? 'active' : ''}`}
                onClick={() => setMobileOpen(false)}
              >
                {t.nav.ownerDashboard}
              </Link>
            ) : null}
            {user?.role === 'driver' || user?.role === 'owner' ? (
              <Link
                to="/driver-dashboard"
                className={`nav-link-clean py-2 ${isActive('/driver-dashboard') ? 'active' : ''}`}
                onClick={() => setMobileOpen(false)}
              >
                {t.nav.driverDashboard}
              </Link>
            ) : null}
            {!user ? (
              <Link
                to="/login"
                className={`nav-link-clean py-2 ${isActive('/login') ? 'active' : ''}`}
                onClick={() => setMobileOpen(false)}
              >
                {t.nav.staffLogin}
              </Link>
            ) : null}
            <div className="pt-2 d-flex flex-column gap-2">
              <PWAInstallButton fullWidth onAction={() => setMobileOpen(false)} />
              {user ? (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="btn vts-btn-outline w-100 d-inline-flex align-items-center justify-content-center gap-2"
                >
                  <LogOut size={16} />
                  <span>{t.nav.signOut}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleBookClick}
                  className="btn vts-btn-primary w-100"
                >
                  {t.nav.bookNow}
                </button>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </header>
  );
}
