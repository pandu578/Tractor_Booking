import { useEffect, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { Navbar } from './components/Navbar.tsx';
import { BookingNotificationOverlay } from './components/BookingNotificationCenter.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { PWAInstallBanner, PWAInstallButton } from './components/PWAInstallButton.tsx';
import { useAuth, type UserRole } from './context/AuthContext.tsx';
import { BookingNotificationProvider } from './context/BookingNotificationContext.tsx';
import { useLanguage } from './context/LanguageContext.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { StatusPage } from './pages/StatusPage.tsx';
import { CustomerCarePage } from './pages/CustomerCarePage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { DriverDashboard } from './pages/DriverDashboard.tsx';
import { OwnerDashboard } from './pages/OwnerDashboard.tsx';

function ProtectedRoute({
  allowedRoles,
  children,
}: {
  allowedRoles: UserRole[];
  children: ReactNode;
}) {
  const { user, authLoading } = useAuth();
  if (authLoading) {
    return (
      <div className="container py-5 text-center text-secondary">
        Verifying your session...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (!allowedRoles.includes(user.role)) {
    return (
      <Navigate
        to={user.role === 'owner' ? '/owner-dashboard' : '/driver-dashboard'}
        replace
      />
    );
  }
  return <>{children}</>;
}

function RouteSeoSync() {
  const { pathname } = useLocation();

  useEffect(() => {
    const titleByPath: Record<string, string> = {
      '/': 'Vijay Tractor Booking – Vijay Tractor Service (MF 7250)',
      '/status': 'Customer Dashboard – Vijay Tractor Booking & Balance',
      '/customer-dashboard': 'Customer Dashboard – Vijay Tractor Booking & Balance',
      '/customer-care': 'Customer Care – Vijay Tractor Booking Help Desk',
      '/login': 'Staff Login – Vijay Tractor Service',
      '/driver-dashboard': 'Driver Dashboard – Vijay Tractor Service',
      '/owner-dashboard': 'Owner Dashboard – Vijay Tractor Service',
    };
    document.title = titleByPath[pathname] ?? titleByPath['/'];

    const canonicalUrl = `${window.location.origin}${pathname}`;
    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', canonicalUrl);

    let ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (!ogUrl) {
      ogUrl = document.createElement('meta');
      ogUrl.setAttribute('property', 'og:url');
      document.head.appendChild(ogUrl);
    }
    ogUrl.setAttribute('content', canonicalUrl);
  }, [pathname]);

  return null;
}

export default function App() {
  const { t } = useLanguage();
  return (
    <ErrorBoundary>
      <BookingNotificationProvider>
        <RouteSeoSync />
        <div className="min-vh-100 d-flex flex-column">
          <Navbar />
          <BookingNotificationOverlay />
          <OfflineIndicator />
          <PWAInstallBanner />
          <main className="flex-grow-1">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/status" element={<StatusPage />} />
            <Route path="/customer-dashboard" element={<StatusPage />} />
            <Route path="/customer-care" element={<CustomerCarePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/driver-dashboard"
              element={
                <ProtectedRoute allowedRoles={['driver', 'owner']}>
                  <DriverDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/owner-dashboard"
              element={
                <ProtectedRoute allowedRoles={['owner']}>
                  <OwnerDashboard />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
        <footer
          className="bg-white border-top py-4 mt-auto no-print"
          style={{ borderColor: '#dce5de' }}
        >
          <div className="container d-flex flex-column flex-sm-row justify-content-between align-items-center gap-2 small text-secondary">
            <div className="fw-semibold" style={{ color: '#0f3d21' }}>
              {t.brand} · {t.tractorModel}
            </div>
            <div className="d-flex flex-wrap align-items-center gap-3">
              <span>{t.footerTagline}</span>
              <Link
                to="/customer-care"
                className="text-decoration-none fw-semibold"
                style={{ color: '#0f5c2e' }}
              >
                {t.nav.customerCare}
              </Link>
              <PWAInstallButton />
            </div>
          </div>
        </footer>
        </div>
      </BookingNotificationProvider>
    </ErrorBoundary>
  );
}
