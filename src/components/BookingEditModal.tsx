import { useEffect, useState, type FormEvent } from 'react';
import { Calculator, Save, Trash2, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import {
  deleteBookingByStaff,
  editBookingByStaff,
  roundCurrency,
  type BookingDoc,
  type DeletedRecordDoc,
  type TractorServiceDoc,
} from '../services/tractorDb.ts';
import { formatINR, normalizeIndianMobile } from '../utils/format.ts';

interface BookingEditModalProps {
  booking: BookingDoc;
  services: TractorServiceDoc[];
  editorRole: 'owner' | 'driver';
  editorName: string;
  onClose: () => void;
  onSaved: (updated: BookingDoc) => void;
  onDeleted: (bookingId: string, trashRecord: DeletedRecordDoc) => void;
}

export function BookingEditModal({
  booking,
  services,
  editorRole,
  editorName,
  onClose,
  onSaved,
  onDeleted,
}: BookingEditModalProps) {
  const { t, translateServiceName } = useLanguage();

  const initialTotalMins = Math.max(0, Math.round(booking.finalBillableMinutes || 0));
  const [customerName, setCustomerName] = useState(booking.customerName);
  const [customerMobile, setCustomerMobile] = useState(booking.customerMobile);
  const [customerVillage, setCustomerVillage] = useState(booking.customerVillage);
  const [serviceId, setServiceId] = useState(booking.serviceId);
  const [hourlyRate, setHourlyRate] = useState(String(booking.hourlyRateSnapshot));
  const [bookingDate, setBookingDate] = useState(booking.bookingDate);

  const [workHours, setWorkHours] = useState(String(Math.floor(initialTotalMins / 60)));
  const [workMinutes, setWorkMinutes] = useState(String(initialTotalMins % 60));
  const [finalAmount, setFinalAmount] = useState(String(booking.finalAmount));
  const [paidAmount, setPaidAmount] = useState(String(booking.paidAmount || 0));

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');

  const isCompleted = booking.status === 'Completed';

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !saving && !deleting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving, deleting]);

  const handleServiceChange = (nextId: string) => {
    setServiceId(nextId);
    const svc = services.find((s) => s._id === nextId);
    if (svc) {
      setHourlyRate(String(svc.hourlyRate));
    }
  };

  const handleAutoCalcBill = () => {
    const h = Math.max(0, parseInt(workHours || '0', 10) || 0);
    const m = Math.max(0, Math.min(59, parseInt(workMinutes || '0', 10) || 0));
    const rate = parseFloat(hourlyRate) || 0;
    const totalMins = h * 60 + m;
    if (totalMins > 0 && rate > 0) {
      const calc = roundCurrency((totalMins / 60) * rate);
      setFinalAmount(String(calc));
    }
  };

  const canEditPaid = booking.status !== 'Cancelled';
  const parsedFinal = Math.max(0, parseFloat(finalAmount || '0') || 0);
  const parsedPaid = Math.max(0, parseFloat(paidAmount || '0') || 0);
  const previewPending = isCompleted ? roundCurrency(Math.max(0, parsedFinal - parsedPaid)) : 0;
  const previewAdvance = isCompleted
    ? roundCurrency(Math.max(0, parsedPaid - parsedFinal))
    : roundCurrency(parsedPaid);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanMobile = normalizeIndianMobile(customerMobile);
    if (customerName.trim().length < 2) {
      setError('Farmer name must be at least 2 characters.');
      return;
    }
    if (!/^\d{10}$/.test(cleanMobile)) {
      setError('Mobile number must be exactly 10 digits.');
      return;
    }
    if (customerVillage.trim().length < 2) {
      setError('Village name must be at least 2 characters.');
      return;
    }
    const rate = parseFloat(hourlyRate);
    if (Number.isNaN(rate) || rate < 1) {
      setError('Hourly rate must be at least ₹1.');
      return;
    }

    const chosenService = services.find((s) => s._id === serviceId);
    const nextServiceName = chosenService ? chosenService.name : booking.serviceName;

    let nextMinutes = booking.finalBillableMinutes;
    let nextFinalAmt = booking.finalAmount;
    let nextPaidAmt = booking.paidAmount;

    if (isCompleted) {
      const h = parseInt(workHours || '0', 10);
      const m = parseInt(workMinutes || '0', 10);
      if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || m < 0 || m > 59) {
        setError('Enter valid Hours (0+) and Minutes (0–59).');
        return;
      }
      nextMinutes = h * 60 + m;
      if (nextMinutes < 1) {
        setError('Working time must be at least 1 minute.');
        return;
      }
      nextFinalAmt = parseFloat(finalAmount);
      if (Number.isNaN(nextFinalAmt) || nextFinalAmt < 0) {
        setError('Enter a valid Total Bill Amount.');
        return;
      }
    }

    if (canEditPaid) {
      nextPaidAmt = parseFloat(paidAmount || '0');
      if (Number.isNaN(nextPaidAmt) || nextPaidAmt < 0 || nextPaidAmt > 10000000) {
        setError('Enter a valid Paid / Advance Amount.');
        return;
      }
    }

    setSaving(true);
    try {
      const updated = await editBookingByStaff({
        booking,
        customerName: customerName.trim(),
        customerMobile: cleanMobile,
        customerVillage: customerVillage.trim(),
        serviceId: chosenService ? chosenService._id : booking.serviceId,
        serviceName: nextServiceName,
        hourlyRateSnapshot: rate,
        bookingDate,
        finalBillableMinutes: nextMinutes,
        finalAmount: nextFinalAmt,
        paidAmount: nextPaidAmt,
        editorRole,
        editorName,
      });
      onSaved(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setError('');
    setDeleting(true);
    try {
      const trashRecord = await deleteBookingByStaff(booking, {
        role: editorRole,
        name: editorName,
      });
      onDeleted(booking._id, trashRecord);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete booking.');
      setDeleting(false);
    }
  };

  return (
    <div
      className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
      style={{ backgroundColor: 'rgba(15, 29, 20, 0.55)', zIndex: 1060 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="editBookingModalTitle"
    >
      <div
        className="vts-card bg-white w-100 overflow-auto"
        style={{ maxWidth: '640px', maxHeight: '90vh' }}
      >
        <div className="d-flex justify-content-between align-items-start gap-2 p-4 border-bottom">
          <div>
            <div className="font-mono-num small text-secondary fw-semibold">
              {booking.bookingCode}
            </div>
            <h2
              id="editBookingModalTitle"
              className="font-display fw-bold h5 mb-1"
              style={{ color: '#0f3d21' }}
            >
              {t.editDelete.editBookingTitle}
            </h2>
            <div className="small text-secondary">{t.editDelete.editBookingSub}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving || deleting}
            className="btn btn-sm btn-outline-secondary"
            aria-label={t.editDelete.cancel}
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4">
          {error ? (
            <div className="alert alert-danger py-2 small mb-3" role="alert">
              {error}
            </div>
          ) : null}

          <div className="row g-3">
            <div className="col-sm-6">
              <label htmlFor="editCustName" className="form-label small fw-semibold">
                {t.editDelete.farmerName}
              </label>
              <input
                id="editCustName"
                type="text"
                className="form-control"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                required
              />
            </div>

            <div className="col-sm-6">
              <label htmlFor="editCustMobile" className="form-label small fw-semibold">
                {t.editDelete.mobile}
              </label>
              <input
                id="editCustMobile"
                type="tel"
                inputMode="numeric"
                maxLength={16}
                className="form-control font-mono-num"
                value={customerMobile}
                onChange={(e) => setCustomerMobile(normalizeIndianMobile(e.target.value))}
                required
              />
            </div>

            <div className="col-sm-6">
              <label htmlFor="editCustVillage" className="form-label small fw-semibold">
                {t.editDelete.village}
              </label>
              <input
                id="editCustVillage"
                type="text"
                className="form-control"
                value={customerVillage}
                onChange={(e) => setCustomerVillage(e.target.value)}
                required
              />
            </div>

            <div className="col-sm-6">
              <label htmlFor="editBookingDate" className="form-label small fw-semibold">
                {t.editDelete.bookingDate}
              </label>
              <input
                id="editBookingDate"
                type="date"
                className="form-control font-mono-num"
                value={bookingDate}
                onChange={(e) => setBookingDate(e.target.value)}
                required
              />
            </div>

            <div className="col-sm-6">
              <label htmlFor="editService" className="form-label small fw-semibold">
                {t.editDelete.service}
              </label>
              <select
                id="editService"
                className="form-select"
                value={serviceId}
                onChange={(e) => handleServiceChange(e.target.value)}
              >
                {services.map((svc) => (
                  <option key={svc._id} value={svc._id}>
                    {translateServiceName(svc.name)} ({formatINR(svc.hourlyRate)})
                  </option>
                ))}
              </select>
            </div>

            <div className="col-sm-6">
              <label htmlFor="editRate" className="form-label small fw-semibold">
                {t.editDelete.hourlyRate}
              </label>
              <input
                id="editRate"
                type="number"
                step="0.01"
                min={1}
                className="form-control font-mono-num"
                value={hourlyRate}
                onChange={(e) => setHourlyRate(e.target.value)}
                required
              />
            </div>

            {isCompleted ? (
              <>
                <div className="col-12">
                  <hr className="my-1" />
                </div>

                <div className="col-6">
                  <label htmlFor="editWorkHours" className="form-label small fw-semibold">
                    {t.editDelete.workHours}
                  </label>
                  <input
                    id="editWorkHours"
                    type="number"
                    min={0}
                    max={100}
                    className="form-control font-mono-num"
                    value={workHours}
                    onChange={(e) => setWorkHours(e.target.value)}
                    required
                  />
                </div>

                <div className="col-6">
                  <label htmlFor="editWorkMinutes" className="form-label small fw-semibold">
                    {t.editDelete.workMinutes}
                  </label>
                  <input
                    id="editWorkMinutes"
                    type="number"
                    min={0}
                    max={59}
                    className="form-control font-mono-num"
                    value={workMinutes}
                    onChange={(e) => setWorkMinutes(e.target.value)}
                    required
                  />
                </div>

                <div className="col-12">
                  <button
                    type="button"
                    onClick={handleAutoCalcBill}
                    className="btn btn-sm vts-btn-outline d-inline-flex align-items-center gap-1"
                  >
                    <Calculator size={14} />
                    <span>{t.editDelete.recalcFromTime}</span>
                  </button>
                </div>

                <div className="col-sm-6">
                  <label htmlFor="editFinalAmount" className="form-label small fw-semibold">
                    {t.editDelete.totalBillAmount}
                  </label>
                  <input
                    id="editFinalAmount"
                    type="number"
                    step="0.01"
                    min={0}
                    className="form-control font-mono-num fw-semibold"
                    value={finalAmount}
                    onChange={(e) => setFinalAmount(e.target.value)}
                    required
                  />
                </div>

                <div className="col-sm-6">
                  <label htmlFor="editPaidAmount" className="form-label small fw-semibold">
                    {t.editDelete.paidAmount}
                  </label>
                  <input
                    id="editPaidAmount"
                    type="number"
                    step="0.01"
                    min={0}
                    className="form-control font-mono-num fw-semibold"
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    required
                  />
                  <div className="form-text small">{t.editDelete.overpayHint}</div>
                </div>

                <div className="col-12">
                  <div
                    className="p-2 px-3 rounded-2 d-flex justify-content-between align-items-center gap-2 small"
                    style={{ backgroundColor: '#f4f8f5' }}
                  >
                    <div>
                      <div className="text-secondary fw-semibold">
                        {previewAdvance > 0 ? t.editDelete.advanceCredit : t.editDelete.pendingPreview}
                      </div>
                      {previewAdvance > 0 ? (
                        <div className="text-success" style={{ fontSize: '0.78rem' }}>
                          {t.editDelete.advanceOnlyThisCustomer}
                        </div>
                      ) : null}
                    </div>
                    <span
                      className={`font-mono-num fw-bold fs-6 text-nowrap ${
                        previewAdvance > 0
                          ? 'text-success'
                          : previewPending > 0
                            ? 'text-danger'
                            : 'text-success'
                      }`}
                    >
                      {previewAdvance > 0 ? `+${formatINR(previewAdvance)}` : formatINR(previewPending)}
                    </span>
                  </div>
                </div>
              </>
            ) : canEditPaid ? (
              <>
                <div className="col-12">
                  <hr className="my-1" />
                </div>

                <div className="col-12">
                  <label htmlFor="editPaidAmount" className="form-label small fw-semibold">
                    {t.editDelete.advancePaidBeforeWork} (₹)
                  </label>
                  <input
                    id="editPaidAmount"
                    type="number"
                    step="0.01"
                    min={0}
                    className="form-control font-mono-num fw-semibold"
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    required
                  />
                  <div className="form-text small">{t.editDelete.overpayHint}</div>
                </div>

                {previewAdvance > 0 ? (
                  <div className="col-12">
                    <div
                      className="p-2 px-3 rounded-2 d-flex justify-content-between align-items-center gap-2 small"
                      style={{ backgroundColor: '#f4f8f5' }}
                    >
                      <div>
                        <div className="text-success fw-semibold">{t.editDelete.advanceCredit}</div>
                        <div className="text-secondary" style={{ fontSize: '0.78rem' }}>
                          {t.editDelete.advanceOnlyThisCustomer}
                        </div>
                      </div>
                      <span className="font-mono-num fw-bold fs-6 text-success text-nowrap">
                        +{formatINR(previewAdvance)}
                      </span>
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>

          {/* Delete confirmation box */}
          {confirmDelete ? (
            <div className="alert alert-danger mt-4 mb-0">
              <div className="fw-bold small mb-1">
                {t.editDelete.deleteBookingConfirm} {booking.bookingCode}?
              </div>
              <div className="small mb-1">{t.editDelete.deleteBookingWarning}</div>
              <div className="small text-success fw-semibold mb-3">
                {t.editDelete.savedToTrashHint}
              </div>
              <div className="d-flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleDelete()}
                  className="btn btn-sm btn-danger d-inline-flex align-items-center gap-1"
                >
                  <Trash2 size={14} />
                  <span>{deleting ? t.editDelete.deleting : t.editDelete.confirmDeleteBtn}</span>
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmDelete(false)}
                  className="btn btn-sm btn-outline-secondary bg-white"
                >
                  {t.editDelete.cancel}
                </button>
              </div>
            </div>
          ) : null}

          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-4 pt-3 border-top">
            <div>
              {!confirmDelete ? (
                <button
                  type="button"
                  disabled={saving || deleting || booking.isTimerRunning}
                  onClick={() => setConfirmDelete(true)}
                  className="btn btn-sm btn-outline-danger d-inline-flex align-items-center gap-1"
                  title={booking.isTimerRunning ? t.editDelete.pauseFirstHint : undefined}
                >
                  <Trash2 size={14} />
                  <span>
                    {booking.isTimerRunning ? t.editDelete.pauseFirstHint : t.editDelete.delete}
                  </span>
                </button>
              ) : null}
            </div>

            <div className="d-flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving || deleting}
                className="btn btn-outline-secondary"
              >
                {t.editDelete.cancel}
              </button>
              <button
                type="submit"
                disabled={saving || deleting}
                className="btn vts-btn-primary d-inline-flex align-items-center gap-2"
              >
                <Save size={16} />
                <span>{saving ? t.editDelete.saving : t.editDelete.saveChanges}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
