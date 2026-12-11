import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, Calendar, CheckCircle2, MapPin, Phone, Tractor } from 'lucide-react';
import { formatDateIN, formatINR, getTodayISO, normalizeIndianMobile } from '../utils/format.ts';
import { useLanguage } from '../context/LanguageContext.tsx';
import {
  createOnlineBooking,
  DEFAULT_SERVICES,
  DEFAULT_TRACTOR_SETTINGS,
  fetchPublicCatalog,
  type TractorServiceDoc,
} from '../services/tractorDb.ts';
import heroMasseyImg from '../assets/images/hero_massey_ferguson_745_1796732718013.jpg';
import servicePloughingImg from '../assets/images/service_ploughing_1796732720471.jpg';
import serviceRotavatorImg from '../assets/images/service_rotavator_1796732718174.jpg';

type PublicService = TractorServiceDoc;

interface BookingConfirmation {
  bookingCode: string;
  customerName: string;
  mobile: string;
  village: string;
  serviceName: string;
  hourlyRateSnapshot: number;
  bookingDate: string;
  status: string;
  tractorModel: string;
}

const HERO_IMAGE = heroMasseyImg;
const SERVICE_IMAGES: Record<string, string> = {
  Ploughing: servicePloughingImg,
  Rotavator: serviceRotavatorImg,
};

export function HomePage() {
  const { t, translateServiceName, translateServiceDesc, translateStatus } = useLanguage();
  const location = useLocation();
  const [services, setServices] = useState<PublicService[]>([]);
  const [tractorAvailable, setTractorAvailable] = useState(true);
  const [availabilityNote, setAvailabilityNote] = useState('');
  const [loadingInfo, setLoadingInfo] = useState(true);

  const [customerName, setCustomerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [village, setVillage] = useState('');
  const [bookingDate, setBookingDate] = useState(getTodayISO());
  const [serviceId, setServiceId] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmation, setConfirmation] = useState<BookingConfirmation | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    async function loadPublicInfo() {
      try {
        const data = await fetchPublicCatalog();
        if (!active) return;
        const loadedServices = data.services.length > 0 ? data.services : DEFAULT_SERVICES;
        setServices(loadedServices);
        if (loadedServices.length > 0) {
          setServiceId((prev) => prev || loadedServices[0]._id);
        }
        setTractorAvailable(data.tractor.isAvailable);
        setAvailabilityNote(data.tractor.availabilityNote);
      } catch {
        if (!active) return;
        setServices(DEFAULT_SERVICES);
        setServiceId((prev) => prev || DEFAULT_SERVICES[0]._id);
        setTractorAvailable(DEFAULT_TRACTOR_SETTINGS.isAvailable);
        setAvailabilityNote(DEFAULT_TRACTOR_SETTINGS.availabilityNote);
      } finally {
        if (active) setLoadingInfo(false);
      }
    }
    void loadPublicInfo();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (location.hash === '#book-tractor-form') {
      const el = document.getElementById('book-tractor-form');
      if (el) {
        setTimeout(() => el.scrollIntoView({ behavior: 'smooth' }), 100);
      }
    }
  }, [location.hash]);

  const handleSelectServiceAndScroll = (id: string) => {
    setServiceId(id);
    setConfirmation(null);
    const el = document.getElementById('book-tractor-form');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanMobile = normalizeIndianMobile(mobile);
    if (customerName.trim().length < 2) {
      setFormError(t.home.errName);
      return;
    }
    if (!/^\d{10}$/.test(cleanMobile)) {
      setFormError(t.home.errMobile);
      return;
    }
    if (village.trim().length < 2) {
      setFormError(t.home.errVillage);
      return;
    }
    const chosenService = services.find((s) => s._id === serviceId) ?? services[0];
    if (!chosenService) {
      setFormError(t.home.errService);
      return;
    }

    setSubmitting(true);
    try {
      const created = await createOnlineBooking({
        customerName: customerName.trim(),
        mobile: cleanMobile,
        village: village.trim(),
        bookingDate,
        serviceId: chosenService._id,
        serviceName: chosenService.name,
        hourlyRateSnapshot: chosenService.hourlyRate,
      });

      try {
        window.sessionStorage.setItem('vts_last_booking_mobile', cleanMobile);
        window.localStorage.setItem('vts_customer_mobile', cleanMobile);
      } catch {
        // Ignore restricted storage environments
      }
      setConfirmation(created);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.home.errSubmit);
    } finally {
      setSubmitting(false);
    }
  };

  const selectedService = services.find((s) => s._id === serviceId);

  return (
    <div>
      {/* Hero Section */}
      <section className="py-4 py-lg-5 bg-white border-bottom" style={{ borderColor: '#dce5de' }}>
        <div className="container">
          <div className="row g-4 g-lg-5 align-items-stretch">
            <div className="col-lg-6 d-flex flex-column justify-content-center">
              <div className="text-secondary small fw-medium mb-3">
                <span>{t.tractorModel}</span>
                <span className="mx-2" aria-hidden="true">·</span>
                <span className={tractorAvailable ? 'text-success fw-semibold' : 'text-danger fw-semibold'}>
                  {tractorAvailable ? t.home.available : t.home.unavailable}
                </span>
              </div>

              <h1
                className="font-display fw-bold mb-3"
                style={{
                  fontSize: 'clamp(2.1rem, 3.8vw, 3.3rem)',
                  lineHeight: 1.12,
                  color: '#0f3d21',
                  textWrap: 'balance',
                }}
              >
                {t.home.heroTitle}
              </h1>

              <p className="fs-5 text-secondary mb-4" style={{ maxWidth: '52ch', lineHeight: 1.65 }}>
                {t.home.heroSubtitle}
              </p>

              <div className="d-flex flex-wrap align-items-center gap-3 mb-4">
                <a
                  href="#book-tractor-form"
                  className="btn vts-btn-primary btn-lg d-inline-flex align-items-center gap-2 text-nowrap"
                >
                  <span>{t.home.bookNow}</span>
                  <ArrowRight size={19} />
                </a>
                <Link
                  to="/status"
                  className="btn vts-btn-outline btn-lg text-nowrap"
                >
                  {t.home.checkStatusBtn}
                </Link>
              </div>

              <div className="pt-3 border-top d-flex flex-wrap gap-4 text-secondary small" style={{ borderColor: '#e6ede8' }}>
                <div>
                  <div className="fw-semibold text-dark">{t.home.singleTractorTitle}</div>
                  <div>{t.home.singleTractorSub}</div>
                </div>
                <div>
                  <div className="fw-semibold text-dark">{t.home.billingTitle}</div>
                  <div>{t.home.billingSub}</div>
                </div>
              </div>
            </div>

            <div className="col-lg-6">
              <div
                className="position-relative overflow-hidden rounded-3 h-100"
                style={{ minHeight: '320px', border: '1px solid #dce5de', backgroundColor: '#eaf4ee' }}
              >
                {!brokenImages.hero ? (
                  <img
                    src={HERO_IMAGE}
                    alt="Massey Ferguson 7250 tractor working in green agricultural farmland"
                    referrerPolicy="no-referrer"
                    onError={() => setBrokenImages((prev) => ({ ...prev, hero: true }))}
                    className="w-100 h-100 object-fit-cover"
                    style={{ minHeight: '340px' }}
                  />
                ) : (
                  <div className="d-flex flex-column align-items-center justify-content-center h-100 p-5 text-center">
                    <Tractor size={52} style={{ color: '#166534' }} />
                    <div className="fw-bold mt-3 fs-5">{t.tractorModel}</div>
                    <div className="text-secondary small">{t.brand}</div>
                  </div>
                )}
                <div
                  className="position-absolute bottom-0 start-0 end-0 p-3 p-md-4 text-white"
                  style={{
                    background:
                      'linear-gradient(to top, rgba(10, 26, 16, 0.85) 0%, rgba(10, 26, 16, 0.45) 60%, transparent 100%)',
                  }}
                >
                  <div className="fw-semibold">{t.home.activeFieldUnit}</div>
                  <div className="small" style={{ color: '#e2eee6' }}>
                    {availabilityNote || t.home.defaultAvailNote}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Live Services & Rates Section */}
      <section className="py-5">
        <div className="container">
          <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-end gap-2 mb-4">
            <div>
              <h2 className="font-display fw-bold mb-1" style={{ color: '#0f3d21' }}>
                {t.home.servicesHeading}
              </h2>
              <p className="text-secondary mb-0">{t.home.servicesSub}</p>
            </div>
            <div className="small text-secondary">{t.home.tractorCurrency}</div>
          </div>

          {loadingInfo ? (
            <div className="row g-4">
              {[1, 2].map((n) => (
                <div className="col-md-6" key={n}>
                  <div className="vts-card p-4 placeholder-glow">
                    <div className="placeholder col-5 mb-3" style={{ height: '24px' }} />
                    <div className="placeholder col-12 mb-2" style={{ height: '16px' }} />
                    <div className="placeholder col-8" style={{ height: '16px' }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="row g-4">
              {services.map((service, idx) => {
                const imgSrc = SERVICE_IMAGES[service.name];
                const isBroken = brokenImages[service.name];
                const displayName = translateServiceName(service.name);
                return (
                  <div className="col-md-6" key={service._id}>
                    <div className="vts-card h-100 overflow-hidden d-flex flex-column">
                      <div
                        className="overflow-hidden"
                        style={{ height: '230px', backgroundColor: '#eaf4ee' }}
                      >
                        {imgSrc && !isBroken ? (
                          <img
                            src={imgSrc}
                            alt={`${service.name} tractor operation in Indian farmland`}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenImages((prev) => ({ ...prev, [service.name]: true }))
                            }
                            className="w-100 h-100 object-fit-cover"
                          />
                        ) : (
                          <div className="w-100 h-100 d-flex flex-column align-items-center justify-content-center">
                            <Tractor size={40} style={{ color: '#166534' }} />
                            <span className="mt-2 fw-semibold">{displayName}</span>
                          </div>
                        )}
                      </div>
                      <div className="p-4 d-flex flex-column flex-grow-1">
                        <div className="d-flex justify-content-between align-items-baseline gap-3 mb-2">
                          <h3 className="font-display fw-bold h4 mb-0" style={{ color: '#0f3d21' }}>
                            0{idx + 1}. {displayName}
                          </h3>
                          <div className="font-mono-num fw-bold fs-4 text-nowrap" style={{ color: '#166534' }}>
                            {formatINR(service.hourlyRate)}
                            <span className="fs-6 fw-normal text-secondary"> {t.home.perHr}</span>
                          </div>
                        </div>
                        <p className="text-secondary mb-4 flex-grow-1">
                          {translateServiceDesc(service.name, service.description)}
                        </p>
                        <button
                          type="button"
                          onClick={() => handleSelectServiceAndScroll(service._id)}
                          className="btn vts-btn-outline w-100 d-inline-flex align-items-center justify-content-center gap-2"
                        >
                          <span>
                            {t.home.selectPrefix} {displayName}
                          </span>
                          <ArrowRight size={16} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Online Booking Form Section */}
      <section
        id="book-tractor-form"
        className="py-5 bg-white border-top"
        style={{ borderColor: '#dce5de' }}
      >
        <div className="container">
          <div className="row g-4 g-lg-5">
            <div className="col-lg-5">
              <h2 className="font-display fw-bold mb-2" style={{ color: '#0f3d21' }}>
                {t.home.bookOnlineHeading}
              </h2>
              <p className="text-secondary mb-4">{t.home.bookOnlineSub}</p>

              <div className="vts-card p-4" style={{ backgroundColor: '#f8faf8' }}>
                <div className="fw-semibold mb-3" style={{ color: '#0f3d21' }}>
                  {t.home.howItWorks}
                </div>
                <ol className="ps-3 mb-0 d-flex flex-column gap-2 text-secondary">
                  <li>{t.home.step1}</li>
                  <li>{t.home.step2}</li>
                  <li>{t.home.step3}</li>
                  <li>{t.home.step4}</li>
                </ol>
              </div>
            </div>

            <div className="col-lg-7">
              {confirmation ? (
                <div className="vts-card p-4 p-md-5" style={{ backgroundColor: '#f4f9f5', borderColor: '#b7d6c0' }}>
                  <div className="d-flex align-items-center gap-2 text-success mb-2">
                    <CheckCircle2 size={26} />
                    <span className="fw-bold fs-5">{t.home.confirmedTitle}</span>
                  </div>
                  <p className="text-secondary mb-4">{t.home.confirmedSub}</p>

                  <div className="bg-white rounded-3 p-4 border mb-4" style={{ borderColor: '#dce5de' }}>
                    <div className="row g-3">
                      <div className="col-sm-6">
                        <div className="small text-secondary">{t.home.bookingId}</div>
                        <div className="font-mono-num fw-bold fs-4" style={{ color: '#0f3d21' }}>
                          {confirmation.bookingCode}
                        </div>
                      </div>
                      <div className="col-sm-6">
                        <div className="small text-secondary">{t.home.status}</div>
                        <div className="fw-bold fs-5 text-warning-emphasis">
                          {translateStatus(confirmation.status)}
                        </div>
                      </div>
                      <div className="col-sm-6">
                        <div className="small text-secondary">{t.home.farmerVillage}</div>
                        <div className="fw-semibold">
                          {confirmation.customerName} · {confirmation.village}
                        </div>
                        <div className="small font-mono-num text-secondary">{confirmation.mobile}</div>
                      </div>
                      <div className="col-sm-6">
                        <div className="small text-secondary">{t.home.serviceRate}</div>
                        <div className="fw-semibold">
                          {translateServiceName(confirmation.serviceName)} (
                          {formatINR(confirmation.hourlyRateSnapshot)} {t.home.perHr})
                        </div>
                      </div>
                      <div className="col-sm-6">
                        <div className="small text-secondary">{t.home.bookingDate}</div>
                        <div className="fw-semibold">
                          {formatDateIN(confirmation.bookingDate)}
                        </div>
                      </div>
                      <div className="col-sm-6">
                        <div className="small text-secondary">{t.home.tractorAssigned}</div>
                        <div className="fw-semibold">{t.tractorModel}</div>
                      </div>
                    </div>
                  </div>

                  <div className="d-flex flex-wrap gap-3">
                    <Link
                      to={`/status?mobile=${encodeURIComponent(confirmation.mobile)}`}
                      className="btn vts-btn-primary"
                    >
                      {t.home.viewLiveStatus}
                    </Link>
                    <button
                      type="button"
                      className="btn vts-btn-outline"
                      onClick={() => setConfirmation(null)}
                    >
                      {t.home.makeAnother}
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="vts-card p-4 p-md-5" noValidate>
                  {!tractorAvailable ? (
                    <div className="alert alert-warning mb-4" role="alert">
                      <strong>{t.home.unavailablePrefix}</strong>{' '}
                      {availabilityNote || t.home.unavailableDefault}
                    </div>
                  ) : null}

                  {formError ? (
                    <div className="alert alert-danger mb-4" role="alert">
                      {formError}
                    </div>
                  ) : null}

                  <div className="row g-3">
                    <div className="col-md-6">
                      <label htmlFor="customerName" className="form-label fw-semibold">
                        {t.home.farmerFullName}
                      </label>
                      <input
                        id="customerName"
                        type="text"
                        className="form-control"
                        placeholder={t.home.farmerNamePlaceholder}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        required
                      />
                    </div>

                    <div className="col-md-6">
                      <label htmlFor="customerMobile" className="form-label fw-semibold">
                        {t.home.mobileLabel}
                      </label>
                      <div className="input-group">
                        <span className="input-group-text bg-light text-secondary">
                          <Phone size={16} />
                        </span>
                        <input
                          id="customerMobile"
                          type="tel"
                          inputMode="numeric"
                          maxLength={16}
                          className="form-control font-mono-num"
                          placeholder="9876543210"
                          value={mobile}
                          onChange={(e) => setMobile(normalizeIndianMobile(e.target.value))}
                          required
                        />
                      </div>
                    </div>

                    <div className="col-md-6">
                      <label htmlFor="customerVillage" className="form-label fw-semibold">
                        {t.home.villageLabel}
                      </label>
                      <div className="input-group">
                        <span className="input-group-text bg-light text-secondary">
                          <MapPin size={16} />
                        </span>
                        <input
                          id="customerVillage"
                          type="text"
                          className="form-control"
                          placeholder={t.home.villagePlaceholder}
                          value={village}
                          onChange={(e) => setVillage(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <div className="col-md-6">
                      <label htmlFor="serviceSelect" className="form-label fw-semibold">
                        {t.home.selectService}
                      </label>
                      <select
                        id="serviceSelect"
                        className="form-select"
                        value={serviceId}
                        onChange={(e) => setServiceId(e.target.value)}
                        required
                      >
                        {services.map((svc) => (
                          <option key={svc._id} value={svc._id}>
                            {translateServiceName(svc.name)} — {formatINR(svc.hourlyRate)}{' '}
                            {t.home.perHr}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="col-md-6">
                      <label htmlFor="bookingDate" className="form-label fw-semibold">
                        {t.home.bookingDate}
                      </label>
                      <div className="input-group">
                        <span className="input-group-text bg-light text-secondary">
                          <Calendar size={16} />
                        </span>
                        <input
                          id="bookingDate"
                          type="date"
                          min={getTodayISO()}
                          className="form-control font-mono-num"
                          value={bookingDate}
                          onChange={(e) => setBookingDate(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <div className="col-md-6 d-flex align-items-end">
                      <div className="small text-secondary pb-2">
                        {selectedService
                          ? `${t.home.rateSummaryPrefix} ${formatINR(selectedService.hourlyRate)} ${t.home.perHr} · ${t.tractorModel}`
                          : t.home.hourlyBillingFallback}
                      </div>
                    </div>

                    <div className="col-12 pt-2">
                      <button
                        type="submit"
                        disabled={submitting || !tractorAvailable}
                        className="btn vts-btn-primary btn-lg w-100"
                      >
                        {submitting ? t.home.submittingBooking : t.home.confirmBookingBtn}
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
