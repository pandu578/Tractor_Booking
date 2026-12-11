import { useState } from 'react';
import { Download, MessageCircle, Printer, Share2, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import {
  formatBillableMinutes,
  formatDateIN,
  formatINR,
  normalizeIndianMobile,
} from '../utils/format.ts';
import {
  buildReceiptFileName,
  buildReceiptShareText,
  renderReceiptPngBlob,
  triggerBlobDownload,
  type ReceiptExportData,
} from '../utils/receiptExport.ts';

export interface PrintableCustomer {
  name: string;
  mobile: string;
  village: string;
  totalHours: number;
  totalBilled: number;
  totalPaid: number;
  outstandingBalance: number;
}

export interface PrintableBooking {
  _id: string;
  bookingCode: string;
  serviceName: string;
  hourlyRateSnapshot: number;
  source: 'ONLINE' | 'FIELD';
  bookingDate: string;
  status: string;
  finalBillableMinutes: number;
  finalAmount: number;
  paidAmount: number;
  paymentStatus: string;
}

export interface PrintablePayment {
  _id: string;
  amount: number;
  paymentMode: 'Cash' | 'UPI';
  paymentDate: string;
  collectedByRole?: 'owner' | 'driver';
  collectedByName?: string;
  notes?: string;
  bookingId?: { bookingCode?: string; serviceName?: string } | null;
}

interface PrintableStatementProps {
  mode: 'single-bill' | 'full-statement';
  customer: PrintableCustomer;
  bookings: PrintableBooking[];
  payments: PrintablePayment[];
  onClose: () => void;
}

export function PrintableStatement({
  mode,
  customer,
  bookings,
  payments,
  onClose,
}: PrintableStatementProps) {
  const {
    lang,
    t,
    translateServiceName,
    translateStatus,
    translatePaymentMode,
  } = useLanguage();
  const s = t.statement;

  const [downloading, setDownloading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'danger'; text: string } | null>(
    null
  );

  const completedBookings = bookings.filter((b) => b.status === 'Completed');
  const displayBookings = mode === 'single-bill' ? bookings : completedBookings;

  const billedSum =
    mode === 'single-bill'
      ? displayBookings.reduce((sum, b) => sum + (b.finalAmount || 0), 0)
      : customer.totalBilled;
  const paidSum =
    mode === 'single-bill'
      ? displayBookings.reduce((sum, b) => sum + (b.paidAmount || 0), 0)
      : customer.totalPaid;
  const balanceSum = Math.max(0, Math.round((billedSum - paidSum) * 100) / 100);
  const advanceSum = Math.max(0, Math.round((paidSum - billedSum) * 100) / 100);

  const exportPayload: ReceiptExportData = {
    mode,
    lang,
    t,
    customer,
    displayBookings,
    payments,
    billedSum,
    paidSum,
    balanceSum,
    advanceSum,
    translateServiceName,
    translateStatus,
    translatePaymentMode,
  };

  const shareText = buildReceiptShareText(exportPayload);
  const cleanCustomerMobile = normalizeIndianMobile(customer.mobile);
  const whatsappHref =
    /^\d{10}$/.test(cleanCustomerMobile)
      ? `https://wa.me/91${cleanCustomerMobile}?text=${encodeURIComponent(shareText)}`
      : `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  const handleDownload = async () => {
    setFeedback(null);
    setDownloading(true);
    try {
      const blob = await renderReceiptPngBlob(exportPayload);
      const fileName = buildReceiptFileName(exportPayload);
      triggerBlobDownload(blob, fileName);
      setFeedback({ type: 'success', text: s.downloadedMsg });
    } catch {
      setFeedback({ type: 'danger', text: s.shareErrorMsg });
    } finally {
      setDownloading(false);
    }
  };

  const handleShare = async () => {
    setFeedback(null);
    setSharing(true);
    try {
      const title = `${t.brand} — ${mode === 'single-bill' ? s.docSingle : s.docFull}`;
      const nav = navigator as Navigator & {
        canShare?: (data?: ShareData) => boolean;
      };

      if (typeof nav.share === 'function') {
        try {
          const blob = await renderReceiptPngBlob(exportPayload);
          const fileName = buildReceiptFileName(exportPayload);
          const file = new File([blob], fileName, { type: 'image/png' });

          if (typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
            await nav.share({ title, text: shareText, files: [file] });
            setFeedback({ type: 'success', text: s.sharedMsg });
            return;
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
          // Fall through to text share if file share is unsupported
        }

        try {
          await nav.share({ title, text: shareText });
          setFeedback({ type: 'success', text: s.sharedMsg });
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
        }
      }

      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(shareText);
        setFeedback({ type: 'success', text: s.copiedMsg });
        return;
      }

      // Final fallback: download receipt image so user can attach it anywhere
      const blob = await renderReceiptPngBlob(exportPayload);
      triggerBlobDownload(blob, buildReceiptFileName(exportPayload));
      setFeedback({ type: 'success', text: s.downloadedMsg });
    } catch {
      setFeedback({ type: 'danger', text: s.shareErrorMsg });
    } finally {
      setSharing(false);
    }
  };

  return (
    <div
      className="print-overlay-backdrop position-fixed top-0 start-0 w-100 h-100 overflow-auto p-3 p-md-5"
      style={{ backgroundColor: 'rgba(15, 29, 20, 0.65)', zIndex: 1080 }}
      role="dialog"
      aria-modal="true"
      aria-label={s.dialogLabel}
    >
      <div
        className="print-only-container bg-white mx-auto rounded-3 p-4 p-md-5"
        style={{ maxWidth: '860px', border: '1px solid #dce5de' }}
      >
        <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3 pb-3 mb-4 border-bottom no-print">
          <span className="fw-semibold text-secondary">
            {mode === 'single-bill' ? s.previewSingle : s.previewFull}
          </span>
          <div className="d-flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-sm vts-btn-primary d-inline-flex align-items-center gap-1"
              style={{ minHeight: '40px', padding: '0.45rem 0.9rem' }}
              onClick={() => window.print()}
            >
              <Printer size={16} />
              <span>{s.printBtn}</span>
            </button>

            <button
              type="button"
              disabled={downloading}
              className="btn btn-sm vts-btn-outline d-inline-flex align-items-center gap-1"
              style={{ minHeight: '40px', padding: '0.45rem 0.9rem' }}
              onClick={() => void handleDownload()}
            >
              <Download size={16} />
              <span>{downloading ? s.downloadingBtn : s.downloadBtn}</span>
            </button>

            <button
              type="button"
              disabled={sharing}
              className="btn btn-sm vts-btn-outline d-inline-flex align-items-center gap-1"
              style={{ minHeight: '40px', padding: '0.45rem 0.9rem' }}
              onClick={() => void handleShare()}
            >
              <Share2 size={16} />
              <span>{sharing ? s.sharingBtn : s.shareBtn}</span>
            </button>

            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm btn-outline-success d-inline-flex align-items-center gap-1 fw-semibold"
              style={{ minHeight: '40px', padding: '0.45rem 0.9rem' }}
            >
              <MessageCircle size={16} />
              <span>{s.whatsappBtn}</span>
            </a>

            <button
              type="button"
              className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
              style={{ minHeight: '40px', padding: '0.45rem 0.85rem' }}
              onClick={onClose}
            >
              <X size={16} />
              <span>{s.closeBtn}</span>
            </button>
          </div>
        </div>

        {feedback ? (
          <div
            className={`alert alert-${feedback.type} py-2 px-3 small mb-4 no-print`}
            role="status"
          >
            {feedback.text}
          </div>
        ) : null}

        <div className="d-flex flex-column flex-sm-row justify-content-between align-items-sm-start gap-3 pb-4 border-bottom">
          <div>
            <h2 className="font-display fw-bold mb-1" style={{ color: '#0f3d21' }}>
              {t.brand}
            </h2>
            <p className="mb-0 text-secondary">{s.subtitle}</p>
          </div>
          <div className="text-sm-end">
            <div className="fw-bold fs-5">
              {mode === 'single-bill' ? s.docSingle : s.docFull}
            </div>
            <div className="text-secondary small">
              {s.dateIssued}: {formatDateIN(new Date(), lang)}
            </div>
          </div>
        </div>

        <div className="row g-3 py-4 border-bottom">
          <div className="col-sm-6">
            <div className="small text-secondary mb-1">{s.billedTo}</div>
            <div className="fw-bold fs-5">{customer.name}</div>
            <div className="text-secondary">
              {s.village}: {customer.village}
            </div>
            <div className="text-secondary font-mono-num">
              {s.mobile}: {customer.mobile}
            </div>
          </div>
          <div className="col-sm-6 text-sm-end">
            <div className="small text-secondary mb-1">{s.summary}</div>
            <div className="d-flex flex-wrap justify-content-sm-end gap-4 mt-2">
              <div>
                <div className="small text-secondary">{s.totalBilled}</div>
                <div className="fw-bold font-mono-num fs-5">{formatINR(billedSum)}</div>
              </div>
              <div>
                <div className="small text-secondary">{s.totalPaid}</div>
                <div className="fw-bold font-mono-num fs-5 text-success">{formatINR(paidSum)}</div>
              </div>
              <div>
                <div className="small text-secondary">
                  {advanceSum > 0.009 ? s.advanceCredit : s.balanceDue}
                </div>
                <div
                  className={`fw-bold font-mono-num fs-5 ${
                    advanceSum > 0.009
                      ? 'text-success'
                      : balanceSum > 0
                        ? 'text-danger'
                        : 'text-success'
                  }`}
                >
                  {advanceSum > 0.009 ? `+${formatINR(advanceSum)}` : formatINR(balanceSum)}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="py-4">
          <h5 className="font-display fw-semibold mb-3">{s.workHeading}</h5>
          <div className="table-responsive">
            <table className="table table-bordered align-middle mb-0">
              <thead className="table-light">
                <tr>
                  <th>{s.colBookingId}</th>
                  <th>{s.colDate}</th>
                  <th>{s.colService}</th>
                  <th className="text-end">{s.colTime}</th>
                  <th className="text-end">{s.colRate}</th>
                  <th className="text-end">{s.colTotal}</th>
                  <th className="text-end">{s.colPaid}</th>
                  <th className="text-end">{s.colStatus}</th>
                </tr>
              </thead>
              <tbody>
                {displayBookings.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center text-secondary py-3">
                      {s.noCompleted}
                    </td>
                  </tr>
                ) : (
                  displayBookings.map((b) => (
                    <tr key={b._id}>
                      <td className="font-mono-num fw-semibold">{b.bookingCode}</td>
                      <td>{formatDateIN(b.bookingDate, lang)}</td>
                      <td>{translateServiceName(b.serviceName)}</td>
                      <td className="text-end font-mono-num">
                        {formatBillableMinutes(b.finalBillableMinutes, lang)}
                      </td>
                      <td className="text-end font-mono-num">{formatINR(b.hourlyRateSnapshot)}</td>
                      <td className="text-end font-mono-num fw-semibold">
                        {formatINR(b.finalAmount)}
                      </td>
                      <td className="text-end font-mono-num text-success">
                        {formatINR(b.paidAmount)}
                      </td>
                      <td className="text-end fw-semibold">{translateStatus(b.paymentStatus)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {mode === 'full-statement' && payments.length > 0 ? (
          <div className="pt-2 pb-4">
            <h5 className="font-display fw-semibold mb-3">{s.paymentHeading}</h5>
            <div className="table-responsive">
              <table className="table table-bordered align-middle mb-0">
                <thead className="table-light">
                  <tr>
                    <th>{s.colDate}</th>
                    <th>{s.colMode}</th>
                    <th>{s.colCollectedBy}</th>
                    <th>{s.colAppliedTo}</th>
                    <th>{s.colNotes}</th>
                    <th className="text-end">{s.colAmount}</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p._id}>
                      <td>{formatDateIN(p.paymentDate, lang)}</td>
                      <td>{translatePaymentMode(p.paymentMode)}</td>
                      <td>
                        {p.collectedByRole === 'driver'
                          ? `${t.owner.driverLabel} (${p.collectedByName || s.driverField})`
                          : t.owner.ownerLabel}
                      </td>
                      <td className="font-mono-num">
                        {p.bookingId?.bookingCode ? p.bookingId.bookingCode : s.accountPayment}
                      </td>
                      <td>{p.notes || '—'}</td>
                      <td className="text-end font-mono-num fw-semibold text-success">
                        {formatINR(p.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        <div className="d-flex justify-content-between align-items-end pt-4 mt-2 border-top small text-secondary">
          <div>{s.thankYou}</div>
          <div className="text-end">
            <div className="mb-4">{s.signature}</div>
            <div className="fw-semibold text-dark">{t.brand}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
