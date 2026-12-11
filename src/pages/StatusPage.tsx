import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  Headphones,
  IndianRupee,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  formatBillableMinutes,
  formatDateIN,
  formatINR,
  getStatusColorClass,
  normalizeIndianMobile,
} from '../utils/format.ts';
import { useLanguage } from '../context/LanguageContext.tsx';
import {
  fetchCustomerPublicStatus,
  roundCurrency,
  subscribeCustomerPublicStatus,
  type PublicStatusBookingDoc,
} from '../services/tractorDb.ts';

type PublicStatusBooking = PublicStatusBookingDoc;
type FilterKey = 'ALL' | 'DUE' | 'COMPLETED' | 'ACTIVE';

interface PublicStatusResponse {
  customer: {
    name: string;
    mobile: string;
    village: string;
  };
  bookings: PublicStatusBooking[];
}

function getSavedCustomerMobile(): string {
  if (typeof window === 'undefined') return '';
  try {
    const session = normalizeIndianMobile(
      window.sessionStorage.getItem('vts_last_booking_mobile') ?? ''
    );
    if (/^\d{10}$/.test(session)) return session;
    const local = normalizeIndianMobile(
      window.localStorage.getItem('vts_customer_mobile') ?? ''
    );
    if (/^\d{10}$/.test(local)) return local;
  } catch {
    // Ignore restricted storage environments
  }
  return '';
}

function saveCustomerMobile(cleanMobile: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem('vts_last_booking_mobile', cleanMobile);
    window.localStorage.setItem('vts_customer_mobile', cleanMobile);
  } catch {
    // Ignore restricted storage environments
  }
}

export function StatusPage() {
  const { t, translateStatus, translateServiceName } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryMobile = normalizeIndianMobile(searchParams.get('mobile') ?? '');
  const initialMobile = /^\d{10}$/.test(queryMobile) ? queryMobile : getSavedCustomerMobile();

  const [mobileInput, setMobileInput] = useState(initialMobile);
  const [activeMobile, setActiveMobile] = useState(
    /^\d{10}$/.test(initialMobile) ? initialMobile : ''
  );
  const [loading, setLoading] = useState(Boolean(/^\d{10}$/.test(initialMobile)));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PublicStatusResponse | null>(null);
  const [filter, setFilter] = useState<FilterKey>('ALL');

  // Sync URL ?mobile= changes into activeMobile
  useEffect(() => {
    if (/^\d{10}$/.test(queryMobile) && queryMobile !== activeMobile) {
      setMobileInput(queryMobile);
      setActiveMobile(queryMobile);
    }
  }, [queryMobile, activeMobile]);

  // Live real-time Firestore subscription for the active customer mobile
  useEffect(() => {
    if (!/^\d{10}$/.test(activeMobile)) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');

    const unsubscribe = subscribeCustomerPublicStatus(
      activeMobile,
      (data) => {
        setLoading(false);
        if (!data) {
          setResult(null);
          setError(t.status.noBookingsFound);
          return;
        }
        setError('');
        setResult(data);
        saveCustomerMobile(activeMobile);
      },
      (errMsg) => {
        setLoading(false);
        setError(errMsg || t.status.errLookup);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [activeMobile, t.status.errLookup, t.status.noBookingsFound]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = normalizeIndianMobile(mobileInput);
    setMobileInput(clean);
    if (!/^\d{10}$/.test(clean)) {
      setError(t.status.errMobile);
      return;
    }
    setError('');
    setFilter('ALL');
    setSearchParams({ mobile: clean });
    setActiveMobile(clean);
  };

  const handleManualRefresh = async () => {
    if (!/^\d{10}$/.test(activeMobile)) return;
    setRefreshing(true);
    try {
      const data = await fetchCustomerPublicStatus(activeMobile);
      if (data) {
        setResult(data);
        setError('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.status.errLookup);
    } finally {
      setRefreshing(false);
    }
  };

  const summary = useMemo(() => {
    const bookings = result?.bookings ?? [];
    let totalAmount = 0;
    let totalPaid = 0;
    let totalMinutes = 0;
    let completedCount = 0;
    let activeCount = 0;
    let dueCount = 0;

    for (const b of bookings) {
      if (b.status === 'Completed' && b.bill) {
        completedCount += 1;
        totalAmount += b.bill.finalAmount;
        totalPaid += b.bill.paidAmount;
        totalMinutes += b.bill.finalBillableMinutes;
        if (b.bill.pendingBalance > 0.009) {
          dueCount += 1;
        }
      } else if (
        b.status === 'Pending' ||
        b.status === 'Approved' ||
        b.status === 'In Progress'
      ) {
        activeCount += 1;
        totalPaid += b.paidAmount || 0;
      }
    }

    const cleanAmount = roundCurrency(totalAmount);
    const cleanPaid = roundCurrency(totalPaid);
    const totalPending = roundCurrency(Math.max(0, cleanAmount - cleanPaid));
    const advanceCredit = roundCurrency(Math.max(0, cleanPaid - cleanAmount));

    return {
      totalAmount: cleanAmount,
      totalPaid: cleanPaid,
      totalPending,
      advanceCredit,
      totalMinutes: Math.round(totalMinutes * 100) / 100,
      completedCount,
      activeCount,
      dueCount,
      totalCount: bookings.length,
    };
  }, [result]);

  const filteredBookings = useMemo(() => {
    const bookings = result?.bookings ?? [];
    if (filter === 'DUE') {
      return bookings.filter(
        (b) => b.status === 'Completed' && (b.bill?.pendingBalance ?? 0) > 0.009
      );
    }
    if (filter === 'COMPLETED') {
      return bookings.filter((b) => b.status === 'Completed');
    }
    if (filter === 'ACTIVE') {
      return bookings.filter(
        (b) => b.status === 'Pending' || b.status === 'Approved' || b.status === 'In Progress'
      );
    }
    return bookings;
  }, [result, filter]);

  return (
    <div className="container py-4 py-md-5" style={{ maxWidth: '980px' }}>
      <div className="mb-4">
        <h1 className="font-display fw-bold mb-2" style={{ color: '#0f3d21' }}>
          {t.status.title}
        </h1>
        <p className="text-secondary mb-0">{t.status.subtitle}</p>
      </div>

      <form onSubmit={handleSubmit} className="vts-card p-4 mb-4">
        <div className="row g-3 align-items-end">
          <div className="col-md-8">
            <label htmlFor="statusMobile" className="form-label fw-semibold">
              {t.status.mobileLabel}
            </label>
            <div className="input-group">
              <span className="input-group-text bg-light text-secondary">
                <Phone size={18} />
              </span>
              <input
                id="statusMobile"
                type="tel"
                inputMode="numeric"
                maxLength={16}
                className="form-control font-mono-num fs-5"
                placeholder="9876543210"
                value={mobileInput}
                onChange={(e) => setMobileInput(normalizeIndianMobile(e.target.value))}
                required
              />
            </div>
          </div>
          <div className="col-md-4">
            <button
              type="submit"
              disabled={loading}
              className="btn vts-btn-primary w-100 d-inline-flex align-items-center justify-content-center gap-2"
            >
              <Search size={18} />
              <span>{loading ? t.status.checking : t.status.checkBtn}</span>
            </button>
          </div>
        </div>
      </form>

      {error ? (
        <div className="alert alert-danger mb-4" role="alert">
          {error}
        </div>
      ) : null}

      {result ? (
        <div>
          {/* Customer Identity Header */}
          <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3 pb-3 mb-4 border-bottom">
            <div>
              <div className="small text-secondary">{t.status.customerAccount}</div>
              <h2 className="font-display fw-bold h3 mb-1" style={{ color: '#0f3d21' }}>
                {result.customer.name}
              </h2>
              <div className="text-secondary small">
                <span>
                  {t.status.village}: {result.customer.village}
                </span>
                <span className="mx-2" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono-num">{result.customer.mobile}</span>
              </div>
            </div>
            <div className="d-flex flex-wrap align-items-center gap-2">
              <button
                type="button"
                onClick={() => void handleManualRefresh()}
                disabled={refreshing}
                className="btn btn-sm vts-btn-outline d-inline-flex align-items-center gap-1"
              >
                <RefreshCw size={14} />
                <span>{t.status.refresh}</span>
              </button>
              <Link
                to="/#book-tractor-form"
                className="btn btn-sm vts-btn-primary d-inline-flex align-items-center gap-1"
              >
                <Plus size={15} />
                <span>{t.status.bookAgain}</span>
              </Link>
            </div>
          </div>

          {/* Customer Amount & Balance KPI Summary Cards */}
          <div className="row g-3 mb-4">
            <div className="col-6 col-lg-3">
              <div className="vts-card p-3 p-md-4 h-100">
                <div className="small text-secondary d-flex align-items-center gap-1 mb-1">
                  <IndianRupee size={14} />
                  <span>{t.status.totalBilledCard}</span>
                </div>
                <div className="font-mono-num fw-bold fs-3" style={{ color: '#0f3d21' }}>
                  {formatINR(summary.totalAmount)}
                </div>
                <div className="small text-secondary mt-1">
                  {summary.completedCount} {t.status.completedJobsSub}
                </div>
              </div>
            </div>

            <div className="col-6 col-lg-3">
              <div className="vts-card p-3 p-md-4 h-100">
                <div className="small text-secondary d-flex align-items-center gap-1 mb-1">
                  <CheckCircle2 size={14} className="text-success" />
                  <span>{t.status.totalPaidCard}</span>
                </div>
                <div className="font-mono-num fw-bold fs-3 text-success">
                  {formatINR(summary.totalPaid)}
                </div>
                <div className="small text-secondary mt-1">
                  {summary.totalAmount > 0
                    ? `${Math.min(100, Math.round((summary.totalPaid / summary.totalAmount) * 100))}%`
                    : summary.advanceCredit > 0
                      ? t.editDelete.advancePaidBeforeWork
                      : '0%'}
                </div>
              </div>
            </div>

            <div className="col-6 col-lg-3">
              <div
                className="vts-card p-3 p-md-4 h-100"
                style={{
                  borderColor: summary.totalPending > 0 ? '#f1b5b5' : '#b7d6c0',
                  backgroundColor: summary.totalPending > 0 ? '#fff9f9' : '#f4f9f5',
                }}
              >
                <div className="small text-secondary d-flex align-items-center gap-1 mb-1">
                  <Wallet
                    size={14}
                    className={summary.totalPending > 0 ? 'text-danger' : 'text-success'}
                  />
                  <span>
                    {summary.advanceCredit > 0
                      ? t.editDelete.advanceCredit
                      : t.status.pendingBalanceCard}
                  </span>
                </div>
                <div
                  className={`font-mono-num fw-bold fs-3 ${
                    summary.advanceCredit > 0
                      ? 'text-success'
                      : summary.totalPending > 0
                        ? 'text-danger'
                        : 'text-success'
                  }`}
                >
                  {summary.advanceCredit > 0
                    ? `+${formatINR(summary.advanceCredit)}`
                    : formatINR(summary.totalPending)}
                </div>
                <div className="small mt-1">
                  <span
                    className={
                      summary.advanceCredit > 0
                        ? 'text-success fw-semibold'
                        : summary.totalPending > 0
                          ? 'text-danger fw-semibold'
                          : 'text-success fw-semibold'
                    }
                  >
                    {summary.advanceCredit > 0
                      ? t.editDelete.advanceOnlyThisCustomer
                      : summary.totalPending > 0
                        ? t.status.balanceRemaining
                        : t.status.allSettled}
                  </span>
                </div>
              </div>
            </div>

            <div className="col-6 col-lg-3">
              <div className="vts-card p-3 p-md-4 h-100">
                <div className="small text-secondary d-flex align-items-center gap-1 mb-1">
                  <Clock size={14} />
                  <span>{t.status.totalWorkCard}</span>
                </div>
                <div className="font-mono-num fw-bold fs-3" style={{ color: '#0f3d21' }}>
                  {summary.totalMinutes > 0 ? formatBillableMinutes(summary.totalMinutes) : '0 min'}
                </div>
                <div className="small text-secondary mt-1">
                  {summary.activeCount} {t.status.activeJobsSub}
                </div>
              </div>
            </div>
          </div>

          {/* Filter Tabs */}
          <div className="d-flex flex-wrap gap-2 mb-3">
            {(
              [
                { key: 'ALL', label: `${t.status.filterAll} (${summary.totalCount})` },
                { key: 'DUE', label: `${t.status.filterDue} (${summary.dueCount})` },
                { key: 'COMPLETED', label: `${t.status.filterCompleted} (${summary.completedCount})` },
                { key: 'ACTIVE', label: `${t.status.filterActive} (${summary.activeCount})` },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setFilter(item.key)}
                className={`btn btn-sm fw-semibold ${
                  filter === item.key ? 'btn-success' : 'btn-outline-secondary bg-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Bookings & Bill History */}
          {filteredBookings.length === 0 ? (
            <div className="vts-card p-5 text-center">
              <p className="text-secondary mb-3">
                {result.bookings.length === 0 ? t.status.noBookingsYet : t.status.noFilterMatches}
              </p>
              {result.bookings.length === 0 ? (
                <Link to="/#book-tractor-form" className="btn vts-btn-primary">
                  {t.nav.bookNow}
                </Link>
              ) : null}
            </div>
          ) : (
            <div className="d-flex flex-column gap-3">
              {filteredBookings.map((booking) => {
                const paidPct =
                  booking.bill && booking.bill.finalAmount > 0
                    ? Math.min(
                        100,
                        Math.round((booking.bill.paidAmount / booking.bill.finalAmount) * 100)
                      )
                    : 0;
                return (
                  <div key={booking.bookingCode} className="vts-card p-4">
                    <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-2 pb-3 border-bottom">
                      <div>
                        <div className="d-flex flex-wrap align-items-center gap-2">
                          <span className="font-mono-num fw-bold fs-5" style={{ color: '#0f3d21' }}>
                            {booking.bookingCode}
                          </span>
                          <span className="text-secondary" aria-hidden="true">
                            ·
                          </span>
                          <span className="fw-semibold">
                            {translateServiceName(booking.serviceName)}
                          </span>
                        </div>
                        <div className="small text-secondary mt-1">
                          <span>{formatDateIN(booking.bookingDate)}</span>
                        </div>
                      </div>

                      <div
                        className={`d-inline-flex align-items-center gap-1 ${getStatusColorClass(
                          booking.status
                        )}`}
                      >
                        {booking.status === 'Completed' ? (
                          <CheckCircle2 size={17} />
                        ) : booking.status === 'Cancelled' ? (
                          <XCircle size={17} />
                        ) : (
                          <Clock size={17} />
                        )}
                        <span>{translateStatus(booking.status)}</span>
                      </div>
                    </div>

                    {booking.status === 'Completed' && booking.bill ? (
                      <div className="pt-3">
                        <div className="row g-3">
                          <div className="col-6 col-md-4">
                            <div className="small text-secondary">{t.status.finalTime}</div>
                            <div className="fw-bold font-mono-num">
                              {formatBillableMinutes(booking.bill.finalBillableMinutes)}
                            </div>
                          </div>
                          <div className="col-6 col-md-4">
                            <div className="small text-secondary">{t.status.hourlyRate}</div>
                            <div className="fw-bold font-mono-num">
                              {formatINR(booking.bill.hourlyRate)} {t.home.perHr}
                            </div>
                          </div>
                          <div className="col-6 col-md-4">
                            <div className="small text-secondary">{t.status.finalTotal}</div>
                            <div className="fw-bold font-mono-num fs-5" style={{ color: '#0f3d21' }}>
                              {formatINR(booking.bill.finalAmount)}
                            </div>
                          </div>
                          <div className="col-6 col-md-4">
                            <div className="small text-secondary">{t.status.paidAmount}</div>
                            <div className="fw-bold font-mono-num text-success">
                              {formatINR(booking.bill.paidAmount)}
                            </div>
                          </div>
                          <div className="col-6 col-md-4">
                            {booking.bill.paidAmount > booking.bill.finalAmount + 0.009 ? (
                              <>
                                <div className="small text-secondary">
                                  {t.editDelete.advanceCredit}
                                </div>
                                <div className="fw-bold font-mono-num fs-5 text-success">
                                  +
                                  {formatINR(
                                    roundCurrency(booking.bill.paidAmount - booking.bill.finalAmount)
                                  )}
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="small text-secondary">
                                  {t.status.pendingBalance}
                                </div>
                                <div
                                  className={`fw-bold font-mono-num fs-5 ${
                                    booking.bill.pendingBalance > 0 ? 'text-danger' : 'text-success'
                                  }`}
                                >
                                  {formatINR(booking.bill.pendingBalance)}
                                </div>
                              </>
                            )}
                          </div>
                          <div className="col-6 col-md-4">
                            <div className="small text-secondary">{t.status.paymentStatus}</div>
                            <div className={getStatusColorClass(booking.bill.paymentStatus)}>
                              {translateStatus(booking.bill.paymentStatus)}
                            </div>
                          </div>
                        </div>

                        {/* Payment Progress Bar */}
                        <div className="mt-3 pt-3 border-top" style={{ borderColor: '#edf2ee' }}>
                          <div className="d-flex justify-content-between small text-secondary mb-1">
                            <span>{t.status.paymentProgress}</span>
                            <span className="font-mono-num fw-semibold">{paidPct}%</span>
                          </div>
                          <div
                            className="progress"
                            style={{ height: '8px', backgroundColor: '#e9efeb' }}
                          >
                            <div
                              className={`progress-bar ${
                                paidPct >= 100 ? 'bg-success' : 'bg-warning'
                              }`}
                              role="progressbar"
                              style={{ width: `${paidPct}%` }}
                              aria-valuenow={paidPct}
                              aria-valuemin={0}
                              aria-valuemax={100}
                            />
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="pt-3 small text-secondary">
                        <div>
                          {booking.status === 'Pending' && t.status.msgPending}
                          {booking.status === 'Approved' && t.status.msgApproved}
                          {booking.status === 'In Progress' && t.status.msgInProgress}
                          {booking.status === 'Cancelled' && t.status.msgCancelled}
                        </div>
                        {booking.status !== 'Cancelled' && (booking.paidAmount || 0) > 0.009 ? (
                          <div
                            className="mt-2 p-2 px-3 rounded-2 d-flex justify-content-between align-items-center flex-wrap gap-2"
                            style={{ backgroundColor: '#f4f9f5', border: '1px solid #cde3d3' }}
                          >
                            <span className="text-success fw-semibold">
                              {t.editDelete.advancePaidBeforeWork} ·{' '}
                              <span className="fw-normal text-secondary">
                                {t.editDelete.advanceOnlyThisCustomer}
                              </span>
                            </span>
                            <span className="font-mono-num fw-bold text-success">
                              +{formatINR(booking.paidAmount)}
                            </span>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <div className="mt-4 text-center">
            <Link
              to={`/customer-care?mobile=${result.customer.mobile}`}
              className="btn btn-sm vts-btn-outline d-inline-flex align-items-center gap-2"
            >
              <Headphones size={15} />
              <span>{t.status.needHelpLink}</span>
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
