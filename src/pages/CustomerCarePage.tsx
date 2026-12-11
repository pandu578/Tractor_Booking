import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  Headphones,
  HelpCircle,
  MessageCircle,
  Phone,
  PhoneCall,
  Send,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import {
  createSupportRequest,
  DEFAULT_TRACTOR_SETTINGS,
  fetchPublicCatalog,
  type SupportCategory,
  type TractorSettingsDoc,
} from '../services/tractorDb.ts';
import { normalizeIndianMobile } from '../utils/format.ts';

const CATEGORIES: SupportCategory[] = [
  'Booking Help',
  'Billing & Balance',
  'Tractor Arrival',
  'Other',
];

function getSavedMobile(): string {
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
    // Ignore storage errors
  }
  return '';
}

function formatIndianPhoneDisplay(tenDigits: string): string {
  if (!/^\d{10}$/.test(tenDigits)) return tenDigits;
  return `+91 ${tenDigits.slice(0, 5)} ${tenDigits.slice(5)}`;
}

export function CustomerCarePage() {
  const { t, translateSupportCategory } = useLanguage();
  const [searchParams] = useSearchParams();
  const queryMobile = normalizeIndianMobile(searchParams.get('mobile') ?? '');
  const queryBooking = (searchParams.get('booking') ?? '').trim().toUpperCase().slice(0, 24);

  const [tractor, setTractor] = useState<TractorSettingsDoc>(DEFAULT_TRACTOR_SETTINGS);

  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState(
    /^\d{10}$/.test(queryMobile) ? queryMobile : getSavedMobile()
  );
  const [customerVillage, setCustomerVillage] = useState('');
  const [bookingCode, setBookingCode] = useState(queryBooking);
  const [category, setCategory] = useState<SupportCategory>('Booking Help');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    let active = true;
    fetchPublicCatalog()
      .then((catalog) => {
        if (active) setTractor(catalog.tractor);
      })
      .catch(() => {
        // Keep defaults if catalog fails to load
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanMobile = normalizeIndianMobile(customerMobile);
    if (customerName.trim().length < 2) {
      setError(t.care.errName);
      return;
    }
    if (!/^\d{10}$/.test(cleanMobile)) {
      setError(t.care.errMobile);
      return;
    }
    if (customerVillage.trim().length < 2) {
      setError(t.care.errVillage);
      return;
    }
    if (message.trim().length < 3) {
      setError(t.care.errMessage);
      return;
    }

    setSubmitting(true);
    try {
      await createSupportRequest({
        customerName: customerName.trim(),
        customerMobile: cleanMobile,
        customerVillage: customerVillage.trim(),
        bookingCode: bookingCode.trim(),
        category,
        message: message.trim(),
      });
      try {
        window.localStorage.setItem('vts_customer_mobile', cleanMobile);
      } catch {
        // Ignore restricted storage
      }
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.care.errSubmit);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setSubmitted(false);
    setMessage('');
    setBookingCode('');
    setError('');
  };

  const hasPhone = /^\d{10}$/.test(tractor.supportPhone);
  const hasWhatsApp = /^\d{10}$/.test(tractor.supportWhatsApp);
  const whatsappText = encodeURIComponent(
    `Hello Vijay Tractor Service, I need help${bookingCode ? ` regarding booking ${bookingCode}` : ''}.`
  );

  return (
    <div className="container py-4 py-md-5" style={{ maxWidth: '1040px' }}>
      {/* Page Header */}
      <div className="mb-4">
        <div
          className="d-inline-flex align-items-center gap-2 small fw-semibold mb-2"
          style={{ color: '#0f5c2e' }}
        >
          <Headphones size={16} />
          <span>{t.care.badge}</span>
        </div>
        <h1 className="font-display fw-bold mb-2" style={{ color: '#0f3d21' }}>
          {t.care.title}
        </h1>
        <p className="text-secondary mb-0" style={{ maxWidth: '720px' }}>
          {t.care.subtitle}
        </p>
      </div>

      {/* Contact Channels Row */}
      <div className="row g-3 mb-4">
        <div className="col-md-4">
          <div className="vts-card p-4 h-100 d-flex flex-column">
            <div className="d-flex align-items-center gap-2 mb-2" style={{ color: '#0f3d21' }}>
              <PhoneCall size={20} />
              <h2 className="h6 font-display fw-bold mb-0">{t.care.callCardTitle}</h2>
            </div>
            <p className="small text-secondary mb-3 flex-grow-1">{t.care.callCardSub}</p>
            {hasPhone ? (
              <div>
                <div className="font-mono-num fw-bold fs-5 mb-2" style={{ color: '#0f3d21' }}>
                  {formatIndianPhoneDisplay(tractor.supportPhone)}
                </div>
                <a
                  href={`tel:+91${tractor.supportPhone}`}
                  className="btn vts-btn-primary w-100 d-inline-flex align-items-center justify-content-center gap-2"
                >
                  <Phone size={16} />
                  <span>{t.care.callNowBtn}</span>
                </a>
              </div>
            ) : (
              <div className="small text-secondary border-top pt-2">{t.care.contactNotSet}</div>
            )}
          </div>
        </div>

        <div className="col-md-4">
          <div className="vts-card p-4 h-100 d-flex flex-column">
            <div className="d-flex align-items-center gap-2 mb-2" style={{ color: '#0f3d21' }}>
              <MessageCircle size={20} />
              <h2 className="h6 font-display fw-bold mb-0">{t.care.whatsappCardTitle}</h2>
            </div>
            <p className="small text-secondary mb-3 flex-grow-1">{t.care.whatsappCardSub}</p>
            {hasWhatsApp ? (
              <div>
                <div className="font-mono-num fw-bold fs-5 mb-2" style={{ color: '#0f3d21' }}>
                  {formatIndianPhoneDisplay(tractor.supportWhatsApp)}
                </div>
                <a
                  href={`https://wa.me/91${tractor.supportWhatsApp}?text=${whatsappText}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn vts-btn-outline w-100 d-inline-flex align-items-center justify-content-center gap-2"
                >
                  <MessageCircle size={16} />
                  <span>{t.care.whatsappBtn}</span>
                </a>
              </div>
            ) : (
              <div className="small text-secondary border-top pt-2">{t.care.contactNotSet}</div>
            )}
          </div>
        </div>

        <div className="col-md-4">
          <div className="vts-card p-4 h-100 d-flex flex-column">
            <div className="d-flex align-items-center gap-2 mb-2" style={{ color: '#0f3d21' }}>
              <Clock size={20} />
              <h2 className="h6 font-display fw-bold mb-0">{t.care.hoursCardTitle}</h2>
            </div>
            <p className="small text-secondary mb-3 flex-grow-1">{t.care.hoursCardSub}</p>
            <div
              className="p-3 rounded-2 border fw-semibold"
              style={{ backgroundColor: '#f4f9f5', borderColor: '#dce5de', color: '#0f3d21' }}
            >
              {tractor.supportHours || DEFAULT_TRACTOR_SETTINGS.supportHours}
            </div>
          </div>
        </div>
      </div>

      {/* Callback Form + Quick Help */}
      <div className="row g-4 align-items-start">
        <div className="col-lg-7">
          <div className="vts-card p-4 p-md-5">
            {submitted ? (
              <div className="text-center py-3">
                <CheckCircle2 size={46} className="text-success mb-3" />
                <h2 className="font-display fw-bold h4 mb-2" style={{ color: '#0f3d21' }}>
                  {t.care.successTitle}
                </h2>
                <p className="text-secondary mb-4">{t.care.successSub}</p>
                <div className="d-flex flex-wrap justify-content-center gap-2">
                  <Link
                    to={
                      /^\d{10}$/.test(normalizeIndianMobile(customerMobile))
                        ? `/status?mobile=${normalizeIndianMobile(customerMobile)}`
                        : '/status'
                    }
                    className="btn vts-btn-primary"
                  >
                    {t.care.checkDashboardBtn}
                  </Link>
                  <button type="button" onClick={handleReset} className="btn vts-btn-outline">
                    {t.care.sendAnotherBtn}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <h2 className="font-display fw-bold h4 mb-1" style={{ color: '#0f3d21' }}>
                  {t.care.formTitle}
                </h2>
                <p className="small text-secondary mb-4">{t.care.formSub}</p>

                {error ? (
                  <div className="alert alert-danger mb-3" role="alert">
                    {error}
                  </div>
                ) : null}

                <form onSubmit={handleSubmit}>
                  <div className="row g-3">
                    <div className="col-md-6">
                      <label htmlFor="careName" className="form-label fw-semibold">
                        {t.care.nameLabel}
                      </label>
                      <input
                        id="careName"
                        type="text"
                        className="form-control"
                        placeholder={t.care.namePlaceholder}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        required
                      />
                    </div>
                    <div className="col-md-6">
                      <label htmlFor="careMobile" className="form-label fw-semibold">
                        {t.care.mobileLabel}
                      </label>
                      <input
                        id="careMobile"
                        type="tel"
                        inputMode="numeric"
                        maxLength={16}
                        className="form-control font-mono-num"
                        placeholder="9876543210"
                        value={customerMobile}
                        onChange={(e) => setCustomerMobile(normalizeIndianMobile(e.target.value))}
                        required
                      />
                    </div>
                    <div className="col-md-6">
                      <label htmlFor="careVillage" className="form-label fw-semibold">
                        {t.care.villageLabel}
                      </label>
                      <input
                        id="careVillage"
                        type="text"
                        className="form-control"
                        placeholder={t.care.villagePlaceholder}
                        value={customerVillage}
                        onChange={(e) => setCustomerVillage(e.target.value)}
                        required
                      />
                    </div>
                    <div className="col-md-6">
                      <label htmlFor="careBookingCode" className="form-label fw-semibold">
                        {t.care.bookingCodeLabel}
                      </label>
                      <input
                        id="careBookingCode"
                        type="text"
                        maxLength={24}
                        className="form-control font-mono-num"
                        placeholder={t.care.bookingCodePlaceholder}
                        value={bookingCode}
                        onChange={(e) => setBookingCode(e.target.value.toUpperCase())}
                      />
                    </div>
                    <div className="col-12">
                      <label htmlFor="careCategory" className="form-label fw-semibold">
                        {t.care.categoryLabel}
                      </label>
                      <select
                        id="careCategory"
                        className="form-select"
                        value={category}
                        onChange={(e) => setCategory(e.target.value as SupportCategory)}
                      >
                        {CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {translateSupportCategory(cat)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-12">
                      <label htmlFor="careMessage" className="form-label fw-semibold">
                        {t.care.messageLabel}
                      </label>
                      <textarea
                        id="careMessage"
                        rows={4}
                        maxLength={600}
                        className="form-control"
                        placeholder={t.care.messagePlaceholder}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        required
                      />
                    </div>
                    <div className="col-12 pt-1">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="btn vts-btn-primary w-100 py-2 d-inline-flex align-items-center justify-content-center gap-2"
                      >
                        <Send size={17} />
                        <span>{submitting ? t.care.submittingBtn : t.care.submitBtn}</span>
                      </button>
                    </div>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>

        <div className="col-lg-5">
          <div className="vts-card p-4">
            <div className="d-flex align-items-center gap-2 mb-3" style={{ color: '#0f3d21' }}>
              <HelpCircle size={20} />
              <h2 className="font-display fw-bold h5 mb-0">{t.care.faqTitle}</h2>
            </div>

            <div className="d-flex flex-column gap-3">
              <div className="pb-3 border-bottom" style={{ borderColor: '#edf2ee' }}>
                <div className="fw-semibold mb-1" style={{ color: '#0f3d21' }}>
                  {t.care.faq1Q}
                </div>
                <p className="small text-secondary mb-0">{t.care.faq1A}</p>
              </div>
              <div className="pb-3 border-bottom" style={{ borderColor: '#edf2ee' }}>
                <div className="fw-semibold mb-1" style={{ color: '#0f3d21' }}>
                  {t.care.faq2Q}
                </div>
                <p className="small text-secondary mb-0">{t.care.faq2A}</p>
              </div>
              <div>
                <div className="fw-semibold mb-1" style={{ color: '#0f3d21' }}>
                  {t.care.faq3Q}
                </div>
                <p className="small text-secondary mb-0">{t.care.faq3A}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
