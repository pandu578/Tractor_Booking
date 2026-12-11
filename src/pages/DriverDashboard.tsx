import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  IndianRupee,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Timer,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { BookingEditModal } from '../components/BookingEditModal.tsx';
import {
  collectFieldPayment,
  completeBookingWork,
  createFieldBooking,
  DEFAULT_SERVICES,
  fetchAllServicesForStaff,
  lookupCustomerForDriver,
  pauseBookingTimer,
  restoreDeletedRecord,
  startBookingTimer,
  subscribeDeletedRecords,
  subscribeDriverBookings,
  type BookingDoc,
  type DeletedRecordDoc,
  type TractorServiceDoc,
} from '../services/tractorDb.ts';
import {
  formatBillableMinutes,
  formatDateIN,
  formatINR,
  formatStopwatch,
  formatTimeIN,
  getStatusColorClass,
  normalizeIndianMobile,
} from '../utils/format.ts';

interface BillableDraft {
  hours: string;
  minutes: string;
}

export function DriverDashboard() {
  const { user, authLoading } = useAuth();
  const { t, translateStatus, translateServiceName, translateSource, translatePaymentMode } =
    useLanguage();

  const [bookings, setBookings] = useState<BookingDoc[]>([]);
  const [services, setServices] = useState<TractorServiceDoc[]>(DEFAULT_SERVICES);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [completedSummary, setCompletedSummary] = useState<BookingDoc | null>(null);
  const [editingBooking, setEditingBooking] = useState<BookingDoc | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deletedRecords, setDeletedRecords] = useState<DeletedRecordDoc[]>([]);
  const [lastDeleted, setLastDeleted] = useState<DeletedRecordDoc | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [showTrash, setShowTrash] = useState(false);

  // Payment collection state for completed jobs (full, partial, or pay later)
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<'Cash' | 'UPI'>('Cash');
  const [payNotes, setPayNotes] = useState('');
  const [collectingPayment, setCollectingPayment] = useState(false);

  // Optional manual time override state per booking
  const [manualModeIds, setManualModeIds] = useState<Record<string, boolean>>({});
  const [billableDrafts, setBillableDrafts] = useState<Record<string, BillableDraft>>({});

  // Walk-In / On-Field Booking Form (for farmers who don't book online)
  const [showFieldForm, setShowFieldForm] = useState(false);
  const [fieldMobile, setFieldMobile] = useState('');
  const [fieldName, setFieldName] = useState('');
  const [fieldVillage, setFieldVillage] = useState('');
  const [fieldServiceId, setFieldServiceId] = useState(DEFAULT_SERVICES[0]._id);
  const [startImmediately, setStartImmediately] = useState(true);
  const [lookupStatus, setLookupStatus] = useState<'idle' | 'searching' | 'found' | 'new'>('idle');
  const [creatingField, setCreatingField] = useState(false);

  const uid = user?.id;

  useEffect(() => {
    if (authLoading || !uid) return;

    let active = true;
    fetchAllServicesForStaff()
      .then((loaded) => {
        if (!active) return;
        const activeServices = loaded.filter((s) => s.isActive);
        const list = activeServices.length > 0 ? activeServices : DEFAULT_SERVICES;
        setServices(list);
        setFieldServiceId((prev) =>
          list.some((s) => s._id === prev) ? prev : list[0]._id
        );
      })
      .catch(() => {
        if (active) setServices(DEFAULT_SERVICES);
      });

    const unsubscribe = subscribeDriverBookings(
      (items) => {
        setBookings(items);
        setLoading(false);
        setError('');
      },
      (errMsg) => {
        setError(errMsg);
        setLoading(false);
      }
    );

    const unsubTrash = subscribeDeletedRecords(
      'driver',
      (items) => setDeletedRecords(items),
      () => {}
    );

    return () => {
      active = false;
      unsubscribe();
      unsubTrash();
    };
  }, [authLoading, uid]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const getElapsedSeconds = (booking: BookingDoc): number => {
    if (booking.status === 'Completed' || booking.timerStopped) {
      return booking.actualDurationSeconds || booking.accumulatedSeconds || 0;
    }
    let total = booking.accumulatedSeconds || 0;
    if (booking.isTimerRunning && booking.stopwatchStartTimeMs > 0) {
      const diff = Math.max(0, Math.floor((nowMs - booking.stopwatchStartTimeMs) / 1000));
      total += diff;
    }
    return total;
  };

  const handleStopwatchAction = async (booking: BookingDoc, action: 'start' | 'pause') => {
    setError('');
    setCompletedSummary(null);
    setBusyId(booking._id);
    try {
      if (action === 'start') {
        await startBookingTimer(booking, bookings);
      } else {
        await pauseBookingTimer(booking);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `Unable to ${action} work.`);
    } finally {
      setBusyId(null);
    }
  };

  const openPaymentCollector = (booking: BookingDoc) => {
    const due =
      booking.status === 'Completed'
        ? Math.max(0, Math.round((booking.finalAmount - (booking.paidAmount || 0)) * 100) / 100)
        : 0;
    setCompletedSummary(booking);
    setPayAmount(due > 0 ? String(due) : '');
    setPayMode('Cash');
    setPayNotes('');
    setNotice('');
    setError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCompleteWorkAuto = async (booking: BookingDoc) => {
    setError('');
    setNotice('');
    setBusyId(booking._id);
    try {
      const completed = await completeBookingWork(booking, { mode: 'auto' });
      openPaymentCollector(completed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete work.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleManualAdjust = (booking: BookingDoc) => {
    const elapsedSec = getElapsedSeconds(booking);
    const totalMin = Math.max(1, Math.round(elapsedSec / 60));
    setBillableDrafts((prev) => ({
      ...prev,
      [booking._id]: prev[booking._id] ?? {
        hours: String(Math.floor(totalMin / 60)),
        minutes: String(totalMin % 60),
      },
    }));
    setManualModeIds((prev) => ({ ...prev, [booking._id]: !prev[booking._id] }));
  };

  const handleCompleteWorkManual = async (e: FormEvent, booking: BookingDoc) => {
    e.preventDefault();
    setError('');
    setNotice('');

    const draft = billableDrafts[booking._id] ?? { hours: '0', minutes: '0' };
    const hours = parseInt(draft.hours || '0', 10);
    const minutes = parseInt(draft.minutes || '0', 10);

    if (Number.isNaN(hours) || Number.isNaN(minutes) || hours < 0 || minutes < 0 || minutes > 59) {
      setError('Enter valid Hours (0+) and Minutes (0–59).');
      return;
    }
    if (hours * 60 + minutes < 1) {
      setError('Billable duration must be at least 1 minute.');
      return;
    }

    setBusyId(booking._id);
    try {
      const completed = await completeBookingWork(booking, {
        mode: 'manual',
        hours,
        minutes,
      });
      setManualModeIds((prev) => ({ ...prev, [booking._id]: false }));
      openPaymentCollector(completed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit completed work.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCollectPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!completedSummary) return;
    setError('');
    setNotice('');

    const amt = parseFloat(payAmount);
    if (Number.isNaN(amt) || amt <= 0) {
      setError('Enter the amount received from the farmer (greater than ₹0), or tap Pay Later.');
      return;
    }

    setCollectingPayment(true);
    try {
      const res = await collectFieldPayment({
        booking: completedSummary,
        amount: amt,
        paymentMode: payMode,
        notes: payNotes.trim(),
        collectorRole: user?.role === 'owner' ? 'owner' : 'driver',
        collectorName: user?.name || 'Driver',
      });
      setCompletedSummary(res.booking);
      const nextDue =
        res.booking.status === 'Completed'
          ? Math.max(
              0,
              Math.round((res.booking.finalAmount - (res.booking.paidAmount || 0)) * 100) / 100
            )
          : 0;
      setPayAmount(nextDue > 0 ? String(nextDue) : '');
      setPayNotes('');
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record payment.');
    } finally {
      setCollectingPayment(false);
    }
  };

  const lookupCustomerByMobile = async (digits: string) => {
    const clean = normalizeIndianMobile(digits);
    if (!/^\d{10}$/.test(clean)) return;
    setError('');
    setLookupStatus('searching');
    try {
      const found = await lookupCustomerForDriver(clean);
      if (found) {
        setFieldName(found.name);
        setFieldVillage(found.village);
        setLookupStatus('found');
      } else {
        setLookupStatus('new');
      }
    } catch (err) {
      setLookupStatus('idle');
      setError(err instanceof Error ? err.message : 'Lookup failed.');
    }
  };

  const handleFieldMobileChange = (raw: string) => {
    const clean = normalizeIndianMobile(raw);
    setFieldMobile(clean);
    setLookupStatus('idle');
    if (clean.length === 10) {
      void lookupCustomerByMobile(clean);
    }
  };

  const handleCreateFieldBooking = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setCompletedSummary(null);

    const cleanMobile = normalizeIndianMobile(fieldMobile);
    if (!/^\d{10}$/.test(cleanMobile)) {
      setError('Mobile number must be exactly 10 digits.');
      return;
    }
    if (fieldName.trim().length < 2 || fieldVillage.trim().length < 2) {
      setError('Enter farmer name and village.');
      return;
    }
    const chosenService = services.find((s) => s._id === fieldServiceId) ?? services[0];
    if (!chosenService) {
      setError('Select a tractor service.');
      return;
    }

    setCreatingField(true);
    try {
      await createFieldBooking({
        customerName: fieldName.trim(),
        mobile: cleanMobile,
        village: fieldVillage.trim(),
        serviceId: chosenService._id,
        serviceName: chosenService.name,
        hourlyRateSnapshot: chosenService.hourlyRate,
        startImmediately,
        existingBookings: bookings,
      });

      setShowFieldForm(false);
      setFieldMobile('');
      setFieldName('');
      setFieldVillage('');
      setLookupStatus('idle');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create field work.');
    } finally {
      setCreatingField(false);
    }
  };

  const handleRestoreRecord = async (rec: DeletedRecordDoc) => {
    setError('');
    setRestoringId(rec._id);
    try {
      await restoreDeletedRecord(rec);
      if (lastDeleted?._id === rec._id) {
        setLastDeleted(null);
      }
      setNotice(t.editDelete.recordRestored);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to restore record.');
    } finally {
      setRestoringId(null);
    }
  };

  const inProgressBookings = bookings.filter((b) => b.status === 'In Progress');
  const incomingOnlineAndQueued = bookings.filter(
    (b) => b.status === 'Pending' || b.status === 'Approved'
  );
  const completedBookings = bookings.filter((b) => b.status === 'Completed');

  const renderJobCard = (booking: BookingDoc) => {
    const elapsedSec = getElapsedSeconds(booking);
    const liveCalculatedMoney =
      Math.round((elapsedSec / 3600) * booking.hourlyRateSnapshot * 100) / 100;
    const isBusy = busyId === booking._id;
    const isManualOpen = Boolean(manualModeIds[booking._id]);
    const draft = billableDrafts[booking._id] ?? { hours: '0', minutes: '0' };
    const draftTotalMins =
      (parseInt(draft.hours || '0', 10) || 0) * 60 + (parseInt(draft.minutes || '0', 10) || 0);
    const manualPreviewMoney =
      Math.round((draftTotalMins / 60) * booking.hourlyRateSnapshot * 100) / 100;

    return (
      <div className="col-lg-6" key={booking._id}>
        <div className="vts-card p-4 h-100 d-flex flex-column">
          <div className="d-flex justify-content-between align-items-start gap-2 pb-3 border-bottom">
            <div>
              <div className="d-flex flex-wrap align-items-center gap-2">
                <span className="font-mono-num fw-bold fs-5" style={{ color: '#0f3d21' }}>
                  {booking.bookingCode}
                </span>
                <span className="text-secondary" aria-hidden="true">
                  ·
                </span>
                <span className="small fw-semibold text-secondary">
                  {booking.source === 'ONLINE'
                    ? t.driver.onlineBookingTag
                    : t.driver.fieldBookingTag}
                </span>
              </div>
              <div className="fw-bold fs-5 mt-1">{booking.customerName || 'Farmer'}</div>
              <div className="small text-secondary">
                <span>{booking.customerVillage}</span>
                <span className="mx-2" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono-num">{booking.customerMobile}</span>
              </div>
            </div>

            <div className="text-end">
              <div className="fw-semibold">{translateServiceName(booking.serviceName)}</div>
              <div className="font-mono-num small text-secondary">
                {formatINR(booking.hourlyRateSnapshot)} {t.home.perHr}
              </div>
              <div className={`small mt-1 ${getStatusColorClass(booking.status)}`}>
                {booking.status === 'Pending'
                  ? t.driver.newOnlineRequest
                  : translateStatus(booking.status)}
              </div>
              <div className="d-flex justify-content-end flex-wrap gap-1 mt-2">
                <button
                  type="button"
                  onClick={() => openPaymentCollector(booking)}
                  className="btn btn-sm vts-btn-outline d-inline-flex align-items-center gap-1"
                >
                  <IndianRupee size={13} />
                  <span>{t.editDelete.collectAdvanceBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditingBooking(booking)}
                  className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                >
                  <Pencil size={13} />
                  <span>{t.editDelete.edit}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 small text-secondary py-2">
            <span>
              {t.driver.date}: {formatDateIN(booking.bookingDate)}
            </span>
            {(booking.paidAmount || 0) > 0.009 ? (
              <span className="font-mono-num fw-semibold text-success">
                {t.editDelete.advancePaidBeforeWork}: {formatINR(booking.paidAmount)}
              </span>
            ) : null}
            {booking.workStartTimeMs > 0 ? (
              <span className="font-mono-num">
                {t.driver.started}: {formatTimeIN(new Date(booking.workStartTimeMs))}
              </span>
            ) : null}
          </div>

          <div className="stopwatch-panel p-4 my-2">
            <div
              className="d-flex justify-content-between align-items-center mb-2 small"
              style={{ color: '#a8cbb4' }}
            >
              <span className="d-inline-flex align-items-center gap-1">
                <Timer size={15} />
                <span>{t.driver.workTimer}</span>
              </span>
              <span>
                {booking.isTimerRunning
                  ? t.driver.running
                  : booking.accumulatedSeconds > 0
                  ? t.driver.paused
                  : t.driver.readyToStart}
              </span>
            </div>

            <div className="row align-items-center text-center g-2 py-2">
              <div className="col-7 border-end" style={{ borderColor: '#1e3a29' }}>
                <div className="small" style={{ color: '#a8cbb4' }}>
                  {t.driver.elapsedTime}
                </div>
                <div
                  className="font-mono-num fw-bold"
                  style={{ fontSize: 'clamp(1.75rem, 4vw, 2.4rem)', letterSpacing: '0.03em' }}
                >
                  {formatStopwatch(elapsedSec)}
                </div>
              </div>
              <div className="col-5">
                <div className="small" style={{ color: '#a8cbb4' }}>
                  {t.driver.calculatedMoney}
                </div>
                <div
                  className="font-mono-num fw-bold"
                  style={{ fontSize: 'clamp(1.5rem, 3.5vw, 2rem)', color: '#7be3a0' }}
                >
                  {formatINR(liveCalculatedMoney)}
                </div>
              </div>
            </div>

            {booking.status !== 'In Progress' ? (
              <div className="mt-3">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleStopwatchAction(booking, 'start')}
                  className="btn btn-success btn-lg fw-semibold w-100 d-inline-flex align-items-center justify-content-center gap-2"
                  style={{ minHeight: '54px' }}
                >
                  <Play size={20} />
                  <span>{isBusy ? t.driver.starting : t.driver.startWork}</span>
                </button>
              </div>
            ) : (
              <div className="d-flex flex-column gap-2 mt-3">
                <div className="d-grid gap-2" style={{ gridTemplateColumns: '1fr 1.4fr' }}>
                  {booking.isTimerRunning ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleStopwatchAction(booking, 'pause')}
                      className="btn btn-warning btn-lg fw-semibold d-inline-flex align-items-center justify-content-center gap-2"
                      style={{ minHeight: '54px' }}
                    >
                      <Pause size={18} />
                      <span>{t.driver.pause}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleStopwatchAction(booking, 'start')}
                      className="btn btn-outline-light btn-lg fw-semibold d-inline-flex align-items-center justify-content-center gap-2"
                      style={{ minHeight: '54px' }}
                    >
                      <Play size={18} />
                      <span>{t.driver.resume}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleCompleteWorkAuto(booking)}
                    className="btn btn-success btn-lg fw-semibold d-inline-flex align-items-center justify-content-center gap-2"
                    style={{ minHeight: '54px' }}
                  >
                    <CheckCircle2 size={18} />
                    <span>{isBusy ? t.driver.completing : t.driver.completeWork}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => handleToggleManualAdjust(booking)}
                  className="btn btn-link btn-sm text-decoration-none d-inline-flex align-items-center justify-content-center gap-1 mt-1"
                  style={{ color: '#a8cbb4' }}
                >
                  <SlidersHorizontal size={14} />
                  <span>{isManualOpen ? t.driver.hideManual : t.driver.adjustManual}</span>
                </button>
              </div>
            )}
          </div>

          {booking.status === 'In Progress' && isManualOpen ? (
            <form
              onSubmit={(e) => handleCompleteWorkManual(e, booking)}
              className="mt-3 pt-3 border-top"
            >
              <div className="fw-semibold small mb-2" style={{ color: '#0f3d21' }}>
                {t.driver.manualOverrideTitle}
              </div>
              <div className="row g-2 mb-3">
                <div className="col-6">
                  <label htmlFor={`hrs-${booking._id}`} className="form-label small fw-semibold">
                    {t.driver.hours}
                  </label>
                  <input
                    id={`hrs-${booking._id}`}
                    type="number"
                    min={0}
                    max={100}
                    className="form-control font-mono-num"
                    value={draft.hours}
                    onChange={(e) =>
                      setBillableDrafts((prev) => ({
                        ...prev,
                        [booking._id]: { ...draft, hours: e.target.value },
                      }))
                    }
                    required
                  />
                </div>
                <div className="col-6">
                  <label htmlFor={`mins-${booking._id}`} className="form-label small fw-semibold">
                    {t.driver.minutes}
                  </label>
                  <input
                    id={`mins-${booking._id}`}
                    type="number"
                    min={0}
                    max={59}
                    className="form-control font-mono-num"
                    value={draft.minutes}
                    onChange={(e) =>
                      setBillableDrafts((prev) => ({
                        ...prev,
                        [booking._id]: { ...draft, minutes: e.target.value },
                      }))
                    }
                    required
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={isBusy}
                className="btn vts-btn-outline w-100 fw-semibold"
              >
                {t.driver.completeWith} {formatBillableMinutes(draftTotalMins)} (
                {formatINR(manualPreviewMoney)})
              </button>
            </form>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <div className="container py-4 py-md-5">
      <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3 pb-4 mb-4 border-bottom">
        <div>
          <div className="small text-secondary">
            {t.driver.portalLabel} · {user?.name} ({user?.mobile || user?.email}) · {t.tractorModel}
          </div>
          <h1 className="font-display fw-bold h2 mb-0" style={{ color: '#0f3d21' }}>
            {t.driver.title}
          </h1>
        </div>

        <div className="d-flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowFieldForm((prev) => !prev)}
            className="btn vts-btn-primary d-inline-flex align-items-center gap-2"
          >
            {showFieldForm ? <X size={18} /> : <Plus size={18} />}
            <span>{showFieldForm ? t.driver.closeForm : t.driver.newFieldWork}</span>
          </button>
        </div>
      </div>

      {error ? (
        <div className="alert alert-danger mb-4" role="alert">
          {error}
        </div>
      ) : null}

      {notice ? (
        <div
          className="alert alert-success d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4"
          role="alert"
        >
          <span>{notice}</span>
          {lastDeleted ? (
            <button
              type="button"
              disabled={restoringId === lastDeleted._id}
              onClick={() => void handleRestoreRecord(lastDeleted)}
              className="btn btn-sm btn-success d-inline-flex align-items-center gap-1 fw-semibold"
            >
              <RotateCcw size={14} />
              <span>
                {restoringId === lastDeleted._id ? t.editDelete.restoring : t.editDelete.undoBtn}
              </span>
            </button>
          ) : null}
        </div>
      ) : null}

      {completedSummary
        ? (() => {
            const isCompletedJob = completedSummary.status === 'Completed';
            const remainingDue = isCompletedJob
              ? Math.max(
                  0,
                  Math.round(
                    (completedSummary.finalAmount - (completedSummary.paidAmount || 0)) * 100
                  ) / 100
                )
              : 0;
            const advanceCredit = isCompletedJob
              ? Math.max(
                  0,
                  Math.round(
                    ((completedSummary.paidAmount || 0) - completedSummary.finalAmount) * 100
                  ) / 100
                )
              : Math.round((completedSummary.paidAmount || 0) * 100) / 100;
            return (
              <div
                className="vts-card p-4 mb-4"
                style={{ backgroundColor: '#f4f9f5', borderColor: '#98c7a7' }}
              >
                <div className="d-flex justify-content-between align-items-start gap-2 mb-3">
                  <div className="d-flex align-items-center gap-2 text-success fw-bold fs-5">
                    {isCompletedJob ? <CheckCircle2 size={22} /> : <IndianRupee size={22} />}
                    <span>
                      {isCompletedJob ? t.driver.workCompleted : t.editDelete.collectAdvanceBtn} —{' '}
                      {completedSummary.bookingCode}
                    </span>
                  </div>
                  <div className="d-flex gap-2">
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary bg-white d-inline-flex align-items-center gap-1"
                      onClick={() => setEditingBooking(completedSummary)}
                    >
                      <Pencil size={13} />
                      <span>{t.editDelete.edit}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary"
                      onClick={() => setCompletedSummary(null)}
                    >
                      {t.driver.close}
                    </button>
                  </div>
                </div>
                <div className="row g-3 pb-3 border-bottom">
                  <div className="col-6 col-md-3">
                    <div className="small text-secondary">{t.driver.farmerService}</div>
                    <div className="fw-bold">{completedSummary.customerName}</div>
                    <div className="small text-secondary">
                      {completedSummary.customerVillage} ·{' '}
                      {translateServiceName(completedSummary.serviceName)}
                    </div>
                  </div>
                  <div className="col-6 col-md-3">
                    <div className="small text-secondary">{t.driver.startFinish}</div>
                    <div className="font-mono-num small fw-semibold">
                      {completedSummary.workStartTimeMs > 0
                        ? formatTimeIN(new Date(completedSummary.workStartTimeMs))
                        : '—'}{' '}
                      →{' '}
                      {completedSummary.workEndTimeMs > 0
                        ? formatTimeIN(new Date(completedSummary.workEndTimeMs))
                        : '—'}
                    </div>
                    <div className="font-mono-num small text-secondary">
                      {isCompletedJob
                        ? `${t.driver.time}: ${formatBillableMinutes(completedSummary.finalBillableMinutes)}`
                        : translateStatus(completedSummary.status)}
                    </div>
                  </div>
                  <div className="col-6 col-md-3">
                    <div className="small text-secondary">{t.driver.totalBill}</div>
                    <div className="font-mono-num fw-bold fs-4" style={{ color: '#0f3d21' }}>
                      {isCompletedJob ? formatINR(completedSummary.finalAmount) : '—'}
                    </div>
                    <div className="small text-success font-mono-num">
                      {t.driver.paid}: {formatINR(completedSummary.paidAmount || 0)}
                    </div>
                  </div>
                  <div className="col-6 col-md-3">
                    <div className="small text-secondary">
                      {advanceCredit > 0 ? t.editDelete.advanceCredit : t.driver.pendingBalance}
                    </div>
                    <div
                      className={`font-mono-num fw-bold fs-4 ${
                        advanceCredit > 0
                          ? 'text-success'
                          : remainingDue > 0
                            ? 'text-danger'
                            : 'text-success'
                      }`}
                    >
                      {advanceCredit > 0 ? `+${formatINR(advanceCredit)}` : formatINR(remainingDue)}
                    </div>
                    <div
                      className={`small fw-semibold ${
                        advanceCredit > 0
                          ? 'text-success'
                          : getStatusColorClass(completedSummary.paymentStatus)
                      }`}
                    >
                      {advanceCredit > 0
                        ? t.editDelete.advanceOnlyThisCustomer
                        : translateStatus(completedSummary.paymentStatus)}
                    </div>
                  </div>
                </div>

                <form onSubmit={handleCollectPayment} className="pt-3">
                  <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-2 mb-3">
                    <div>
                      <div
                        className="fw-bold d-inline-flex align-items-center gap-1"
                        style={{ color: '#0f3d21' }}
                      >
                        <IndianRupee size={18} />
                        <span>
                          {isCompletedJob ? t.driver.collectTitle : t.editDelete.collectAdvanceBtn}
                        </span>
                      </div>
                      <div className="small text-secondary">{t.editDelete.overpayHint}</div>
                    </div>
                    <div className="d-flex flex-wrap gap-2">
                      {remainingDue > 0 ? (
                        <button
                          type="button"
                          className="btn btn-sm vts-btn-outline fw-semibold"
                          onClick={() => setPayAmount(String(remainingDue))}
                        >
                          {t.driver.fullBtn} ({formatINR(remainingDue)})
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary bg-white fw-semibold"
                        onClick={() => setPayAmount('')}
                      >
                        {t.driver.partialBtn}
                      </button>
                      {remainingDue > 0 ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary bg-white"
                          onClick={() => {
                            setNotice(
                              `${completedSummary.customerName}: ${formatINR(remainingDue)} (${t.driver.pendingBalance})`
                            );
                            setCompletedSummary(null);
                          }}
                        >
                          {t.driver.payLaterBtn}
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="row g-3 align-items-end">
                    <div className="col-sm-4">
                      <label htmlFor="driverPayAmount" className="form-label small fw-semibold">
                        {t.driver.amountReceivedNow}
                      </label>
                      <input
                        id="driverPayAmount"
                        type="number"
                        step="0.01"
                        min="1"
                        className="form-control form-control-lg font-mono-num"
                        placeholder={t.driver.amountPlaceholder}
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        required
                      />
                    </div>
                    <div className="col-sm-3">
                      <label className="form-label small fw-semibold d-block">
                        {t.driver.paymentMode}
                      </label>
                      <div className="btn-group w-100" role="group" aria-label="Payment mode">
                        <button
                          type="button"
                          onClick={() => setPayMode('Cash')}
                          className={`btn btn-lg fw-semibold ${
                            payMode === 'Cash' ? 'btn-success' : 'btn-outline-secondary bg-white'
                          }`}
                        >
                          {t.driver.cash}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPayMode('UPI')}
                          className={`btn btn-lg fw-semibold ${
                            payMode === 'UPI' ? 'btn-success' : 'btn-outline-secondary bg-white'
                          }`}
                        >
                          {t.driver.upi}
                        </button>
                      </div>
                    </div>
                    <div className="col-sm-5">
                      <label htmlFor="driverPayNotes" className="form-label small fw-semibold">
                        {t.driver.noteOptional}
                      </label>
                      <input
                        id="driverPayNotes"
                        type="text"
                        className="form-control form-control-lg"
                        placeholder={t.driver.notePlaceholder}
                        value={payNotes}
                        onChange={(e) => setPayNotes(e.target.value)}
                      />
                    </div>
                    <div className="col-12 d-flex flex-wrap gap-2">
                      <button
                        type="submit"
                        disabled={collectingPayment}
                        className="btn vts-btn-primary btn-lg fw-semibold"
                      >
                        {collectingPayment
                          ? t.driver.savingPayment
                          : payAmount &&
                            !Number.isNaN(parseFloat(payAmount)) &&
                            parseFloat(payAmount) > 0
                          ? `${t.driver.recordPrefix} ${formatINR(parseFloat(payAmount))} ${t.driver.receivedSuffix} (${translatePaymentMode(payMode)})`
                          : t.driver.recordPaymentBtn}
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            );
          })()
        : null}

      {showFieldForm ? (
        <form onSubmit={handleCreateFieldBooking} className="vts-card p-4 mb-4">
          <h2 className="font-display fw-bold h5 mb-1" style={{ color: '#0f3d21' }}>
            {t.driver.createFieldTitle}
          </h2>
          <p className="small text-secondary mb-3">{t.driver.createFieldSub}</p>

          <div className="row g-3">
            <div className="col-md-6">
              <label htmlFor="fieldMobile" className="form-label fw-semibold">
                {t.driver.farmerMobile}
              </label>
              <div className="input-group">
                <input
                  id="fieldMobile"
                  type="tel"
                  inputMode="numeric"
                  maxLength={16}
                  className="form-control font-mono-num"
                  placeholder="9876543210"
                  value={fieldMobile}
                  onChange={(e) => handleFieldMobileChange(e.target.value)}
                  required
                />
                <button
                  type="button"
                  onClick={() => void lookupCustomerByMobile(fieldMobile)}
                  className="btn vts-btn-outline d-inline-flex align-items-center gap-1"
                >
                  <Search size={16} />
                  <span>{t.driver.lookup}</span>
                </button>
              </div>
              {lookupStatus === 'found' ? (
                <div className="small text-success mt-1">{t.driver.farmerFound}</div>
              ) : lookupStatus === 'new' ? (
                <div className="small text-secondary mt-1">{t.driver.farmerNew}</div>
              ) : null}
            </div>

            <div className="col-md-6">
              <label htmlFor="fieldService" className="form-label fw-semibold">
                {t.driver.tractorService}
              </label>
              <select
                id="fieldService"
                className="form-select"
                value={fieldServiceId}
                onChange={(e) => setFieldServiceId(e.target.value)}
                required
              >
                {services.map((svc) => (
                  <option key={svc._id} value={svc._id}>
                    {translateServiceName(svc.name)} — {formatINR(svc.hourlyRate)} {t.home.perHr}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-md-6">
              <label htmlFor="fieldName" className="form-label fw-semibold">
                {t.driver.farmerName}
              </label>
              <input
                id="fieldName"
                type="text"
                className="form-control"
                placeholder={t.driver.farmerNamePlaceholder}
                value={fieldName}
                onChange={(e) => setFieldName(e.target.value)}
                required
              />
            </div>

            <div className="col-md-6">
              <label htmlFor="fieldVillage" className="form-label fw-semibold">
                {t.driver.village}
              </label>
              <input
                id="fieldVillage"
                type="text"
                className="form-control"
                placeholder={t.driver.villagePlaceholder}
                value={fieldVillage}
                onChange={(e) => setFieldVillage(e.target.value)}
                required
              />
            </div>

            <div className="col-12">
              <div className="form-check">
                <input
                  id="startImmediatelyCheck"
                  type="checkbox"
                  className="form-check-input"
                  checked={startImmediately}
                  onChange={(e) => setStartImmediately(e.target.checked)}
                />
                <label htmlFor="startImmediatelyCheck" className="form-check-label fw-semibold">
                  {t.driver.startImmediately}
                </label>
              </div>
            </div>

            <div className="col-12">
              <button
                type="submit"
                disabled={creatingField}
                className="btn vts-btn-primary btn-lg"
              >
                {creatingField
                  ? t.driver.startingWork
                  : startImmediately
                  ? t.driver.createAndStart
                  : t.driver.saveFieldWork}
              </button>
            </div>
          </div>
        </form>
      ) : null}

      {inProgressBookings.length > 0 ? (
        <div className="mb-5">
          <h2 className="font-display fw-bold h4 mb-3" style={{ color: '#0f3d21' }}>
            {t.driver.activeJobsTitle} ({inProgressBookings.length})
          </h2>
          <div className="row g-4">{inProgressBookings.map(renderJobCard)}</div>
        </div>
      ) : null}

      <div className="mb-5">
        <div className="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
          <h2 className="font-display fw-bold h4 mb-0" style={{ color: '#0f3d21' }}>
            {t.driver.incomingTitle} ({incomingOnlineAndQueued.length})
          </h2>
          <span className="small text-secondary">{t.driver.tapStartHint}</span>
        </div>

        {loading ? (
          <div className="vts-card p-5 text-center text-secondary">{t.driver.loadingBookings}</div>
        ) : incomingOnlineAndQueued.length === 0 && inProgressBookings.length === 0 ? (
          <div className="vts-card p-5 text-center">
            <p className="text-secondary mb-3">{t.driver.noPendingMsg}</p>
            <button
              type="button"
              onClick={() => setShowFieldForm(true)}
              className="btn vts-btn-primary"
            >
              {t.driver.createFieldBtn}
            </button>
          </div>
        ) : incomingOnlineAndQueued.length === 0 ? (
          <div className="vts-card p-4 text-secondary">{t.driver.noAdditionalQueued}</div>
        ) : (
          <div className="row g-4">{incomingOnlineAndQueued.map(renderJobCard)}</div>
        )}
      </div>

      <div>
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <h2 className="font-display fw-bold h5 mb-0" style={{ color: '#0f3d21' }}>
            {t.driver.completedTitle} ({completedBookings.length})
          </h2>
          <span className="small text-secondary">{t.driver.collectHint}</span>
        </div>
        <div className="vts-card overflow-hidden">
          <div className="table-responsive">
            <table className="table table-hover align-middle mb-0">
              <thead className="table-light">
                <tr>
                  <th>{t.driver.colBookingId}</th>
                  <th>{t.driver.colFarmerVillage}</th>
                  <th>{t.driver.colService}</th>
                  <th>{t.driver.colStartFinish}</th>
                  <th className="text-end">{t.driver.colTotalBill}</th>
                  <th className="text-end">{t.driver.colPaidDue}</th>
                  <th className="text-end">{t.driver.colCollect}</th>
                </tr>
              </thead>
              <tbody>
                {completedBookings.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center text-secondary py-4">
                      {t.driver.noCompletedYet}
                    </td>
                  </tr>
                ) : (
                  completedBookings.map((b) => {
                    const due = Math.max(
                      0,
                      Math.round((b.finalAmount - (b.paidAmount || 0)) * 100) / 100
                    );
                    const advance = Math.max(
                      0,
                      Math.round(((b.paidAmount || 0) - b.finalAmount) * 100) / 100
                    );
                    return (
                      <tr key={b._id}>
                        <td className="font-mono-num fw-semibold">{b.bookingCode}</td>
                        <td>
                          <div className="fw-semibold">{b.customerName}</div>
                          <div className="small text-secondary">{b.customerVillage}</div>
                        </td>
                        <td>
                          {translateServiceName(b.serviceName)} ·{' '}
                          <span className="small text-secondary">{translateSource(b.source)}</span>
                        </td>
                        <td className="font-mono-num small text-secondary">
                          <div>
                            {b.workStartTimeMs > 0 ? formatTimeIN(new Date(b.workStartTimeMs)) : '—'}{' '}
                            → {b.workEndTimeMs > 0 ? formatTimeIN(new Date(b.workEndTimeMs)) : '—'}
                          </div>
                          <div>{formatBillableMinutes(b.finalBillableMinutes)}</div>
                        </td>
                        <td className="text-end font-mono-num fw-bold" style={{ color: '#0f3d21' }}>
                          {formatINR(b.finalAmount)}
                        </td>
                        <td className="text-end font-mono-num small">
                          <div className="text-success fw-semibold">
                            {t.driver.paid} {formatINR(b.paidAmount || 0)}
                          </div>
                          {due > 0 ? (
                            <div className="text-danger fw-semibold">
                              {t.driver.due} {formatINR(due)} ({translateStatus(b.paymentStatus)})
                            </div>
                          ) : advance > 0 ? (
                            <div className="text-success fw-semibold">
                              {t.editDelete.advanceCredit}: +{formatINR(advance)}
                            </div>
                          ) : (
                            <div className="text-success">{t.driver.settled}</div>
                          )}
                        </td>
                        <td className="text-end text-nowrap">
                          <div className="d-inline-flex align-items-center gap-1">
                            {due > 0 ? (
                              <button
                                type="button"
                                onClick={() => openPaymentCollector(b)}
                                className="btn btn-sm vts-btn-primary fw-semibold text-nowrap"
                              >
                                {t.driver.collectPayment}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openPaymentCollector(b)}
                                className="btn btn-sm vts-btn-outline fw-semibold text-nowrap"
                              >
                                {t.editDelete.collectExtraBtn}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setEditingBooking(b)}
                              className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                            >
                              <Pencil size={13} />
                              <span>{t.editDelete.edit}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {deletedRecords.length > 0 ? (
        <div className="mt-4">
          <div className="vts-card overflow-hidden">
            <button
              type="button"
              onClick={() => setShowTrash((prev) => !prev)}
              className="w-100 btn btn-light d-flex justify-content-between align-items-center p-3 text-start border-0 rounded-0"
            >
              <span className="d-inline-flex align-items-center gap-2 fw-bold" style={{ color: '#0f3d21' }}>
                <RotateCcw size={16} />
                <span>
                  {t.editDelete.recycleBin} ({deletedRecords.length})
                </span>
              </span>
              <span className="small text-secondary fw-semibold">
                {showTrash ? t.driver.close : t.editDelete.restoreBtn}
              </span>
            </button>
            {showTrash ? (
              <div className="border-top divide-y">
                {deletedRecords.map((rec) => (
                  <div
                    key={rec._id}
                    className="p-3 d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2 border-bottom"
                  >
                    <div>
                      <div className="fw-bold small" style={{ color: '#0f3d21' }}>
                        {rec.title}
                      </div>
                      <div className="small text-secondary">{rec.subtitle}</div>
                      <div className="small text-secondary">
                        {t.editDelete.deletedBy}: {rec.deletedByName}
                        {rec.deletedAtMs > 0
                          ? ` · ${formatDateIN(new Date(rec.deletedAtMs))} ${formatTimeIN(new Date(rec.deletedAtMs))}`
                          : ''}
                      </div>
                    </div>
                    <div className="d-flex align-items-center gap-3">
                      {rec.amount > 0 ? (
                        <span className="font-mono-num fw-bold text-dark">
                          {formatINR(rec.amount)}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        disabled={restoringId === rec._id}
                        onClick={() => void handleRestoreRecord(rec)}
                        className="btn btn-sm vts-btn-primary d-inline-flex align-items-center gap-1 fw-semibold text-nowrap"
                      >
                        <RotateCcw size={14} />
                        <span>
                          {restoringId === rec._id ? t.editDelete.restoring : t.editDelete.restoreBtn}
                        </span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {editingBooking ? (
        <BookingEditModal
          booking={editingBooking}
          services={services}
          editorRole={user?.role === 'owner' ? 'owner' : 'driver'}
          editorName={user?.name || 'Driver'}
          onClose={() => setEditingBooking(null)}
          onSaved={(updated) => {
            setEditingBooking(null);
            if (completedSummary && completedSummary._id === updated._id) {
              setCompletedSummary(updated);
              const nextDue = Math.max(
                0,
                Math.round((updated.finalAmount - (updated.paidAmount || 0)) * 100) / 100
              );
              setPayAmount(nextDue > 0 ? String(nextDue) : '');
            }
            setLastDeleted(null);
            setNotice(t.editDelete.bookingUpdated);
          }}
          onDeleted={(deletedId, trashRecord) => {
            setEditingBooking(null);
            if (completedSummary && completedSummary._id === deletedId) {
              setCompletedSummary(null);
            }
            setLastDeleted(trashRecord);
            setNotice(t.editDelete.bookingDeleted);
          }}
        />
      ) : null}
    </div>
  );
}
