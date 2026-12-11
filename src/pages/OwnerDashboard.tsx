import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Headphones,
  IndianRupee,
  MessageCircle,
  Pencil,
  Phone,
  Printer,
  RotateCcw,
  Save,
  Search,
  Settings,
  Tractor,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { BookingEditModal } from '../components/BookingEditModal.tsx';
import {
  PrintableStatement,
  type PrintableBooking,
  type PrintableCustomer,
  type PrintablePayment,
} from '../components/PrintableStatement.tsx';
import {
  DEFAULT_SERVICES,
  DEFAULT_TRACTOR_SETTINGS,
  deleteCustomerByOwner,
  deletePaymentByOwner,
  editCustomerByOwner,
  editPaymentByOwner,
  fetchAllServicesForStaff,
  fetchDriverProfile,
  fetchPublicCatalog,
  permanentlyDeleteTrashRecord,
  recordOwnerPayment,
  restoreDeletedRecord,
  roundCurrency,
  saveDriverProfileByOwner,
  saveTractorSettingsByOwner,
  subscribeDeletedRecords,
  subscribeOwnerBookings,
  subscribeOwnerCustomers,
  subscribeOwnerPayments,
  subscribeOwnerSupportRequests,
  updateBookingStatusByOwner,
  updateServiceByOwner,
  updateSupportRequestByOwner,
  type BookingDoc,
  type CustomerDoc,
  type DeletedEntityType,
  type DeletedRecordDoc,
  type DriverProfileDoc,
  type PaymentDoc,
  type SupportRequestDoc,
  type SupportRequestStatus,
  type TractorServiceDoc,
  type TractorSettingsDoc,
} from '../services/tractorDb.ts';
import {
  formatBillableMinutes,
  formatDateIN,
  formatINR,
  formatStopwatch,
  formatTimeIN,
  getStatusColorClass,
  getTodayISO,
  normalizeIndianMobile,
} from '../utils/format.ts';

function toPrintablePayments(items: PaymentDoc[]): PrintablePayment[] {
  return items.map((p) => ({
    _id: p._id,
    amount: p.amount,
    paymentMode: p.paymentMode,
    paymentDate: p.paymentDate,
    collectedByRole: p.collectedByRole,
    collectedByName: p.collectedByName,
    notes: p.notes,
    bookingId: p.bookingCode ? { bookingCode: p.bookingCode } : null,
  }));
}

export function OwnerDashboard() {
  const { user, authLoading } = useAuth();
  const {
    t,
    translateStatus,
    translateSource,
    translateServiceName,
    translatePaymentMode,
    translateSupportCategory,
  } = useLanguage();

  const [activeTab, setActiveTab] = useState<
    'bookings' | 'customers' | 'care' | 'services' | 'driver' | 'trash'
  >('bookings');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [bookings, setBookings] = useState<BookingDoc[]>([]);
  const [storedCustomers, setStoredCustomers] = useState<CustomerDoc[]>([]);
  const [payments, setPayments] = useState<PaymentDoc[]>([]);
  const [supportRequests, setSupportRequests] = useState<SupportRequestDoc[]>([]);
  const [careFilter, setCareFilter] = useState<'ALL' | 'Open' | 'Resolved'>('ALL');
  const [careNoteDrafts, setCareNoteDrafts] = useState<Record<string, string>>({});
  const [savingCareId, setSavingCareId] = useState<string | null>(null);

  const [services, setServices] = useState<TractorServiceDoc[]>(DEFAULT_SERVICES);
  const [rateDrafts, setRateDrafts] = useState<
    Record<string, { hourlyRate: string; description: string }>
  >({});
  const [tractorSettings, setTractorSettings] =
    useState<TractorSettingsDoc>(DEFAULT_TRACTOR_SETTINGS);

  const [driver, setDriver] = useState<DriverProfileDoc | null>(null);
  const [driverName, setDriverName] = useState('');
  const [driverMobile, setDriverMobile] = useState('');
  const [driverEmail, setDriverEmail] = useState('');
  const [driverIsActive, setDriverIsActive] = useState(true);
  const [savingDriver, setSavingDriver] = useState(false);

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');

  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomerMobile, setSelectedCustomerMobile] = useState<string | null>(null);

  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState<'Cash' | 'UPI'>('Cash');
  const [paymentBookingId, setPaymentBookingId] = useState('');
  const [paymentDate, setPaymentDate] = useState(getTodayISO());
  const [paymentNotes, setPaymentNotes] = useState('');
  const [recordingPayment, setRecordingPayment] = useState(false);

  // Edit & Delete state (Bookings, Customers, Payments)
  const [editingBooking, setEditingBooking] = useState<BookingDoc | null>(null);
  const [editingCustomer, setEditingCustomer] = useState(false);
  const [editCustName, setEditCustName] = useState('');
  const [editCustMobile, setEditCustMobile] = useState('');
  const [editCustVillage, setEditCustVillage] = useState('');
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [confirmDeleteCustomer, setConfirmDeleteCustomer] = useState(false);
  const [deletingCustomer, setDeletingCustomer] = useState(false);

  const [editingPayment, setEditingPayment] = useState<PaymentDoc | null>(null);
  const [editPayAmount, setEditPayAmount] = useState('');
  const [editPayMode, setEditPayMode] = useState<'Cash' | 'UPI'>('Cash');
  const [editPayDate, setEditPayDate] = useState(getTodayISO());
  const [editPayNotes, setEditPayNotes] = useState('');
  const [savingPaymentEdit, setSavingPaymentEdit] = useState(false);
  const [confirmDeletePaymentId, setConfirmDeletePaymentId] = useState<string | null>(null);
  const [deletingPaymentId, setDeletingPaymentId] = useState<string | null>(null);

  // Recycle Bin / Recovery state
  const [deletedRecords, setDeletedRecords] = useState<DeletedRecordDoc[]>([]);
  const [trashFilter, setTrashFilter] = useState<'ALL' | DeletedEntityType>('ALL');
  const [lastDeleted, setLastDeleted] = useState<DeletedRecordDoc | null>(null);
  const [restoringTrashId, setRestoringTrashId] = useState<string | null>(null);
  const [confirmPermanentDeleteId, setConfirmPermanentDeleteId] = useState<string | null>(null);
  const [clearingTrashId, setClearingTrashId] = useState<string | null>(null);

  const [printState, setPrintState] = useState<{
    mode: 'single-bill' | 'full-statement';
    customer: PrintableCustomer;
    bookings: PrintableBooking[];
    payments: PrintablePayment[];
  } | null>(null);

  const uid = user?.id;

  useEffect(() => {
    if (authLoading || !uid) return;
    let active = true;

    async function loadConfig() {
      try {
        const [allServices, catalog, driverProfile] = await Promise.all([
          fetchAllServicesForStaff(),
          fetchPublicCatalog(),
          fetchDriverProfile(),
        ]);
        if (!active) return;
        const svcList = allServices.length > 0 ? allServices : DEFAULT_SERVICES;
        setServices(svcList);
        const drafts: Record<string, { hourlyRate: string; description: string }> = {};
        for (const s of svcList) {
          drafts[s._id] = {
            hourlyRate: String(s.hourlyRate),
            description: s.description || '',
          };
        }
        setRateDrafts(drafts);
        setTractorSettings(catalog.tractor);
        setDriver(driverProfile);
        if (driverProfile) {
          setDriverName(driverProfile.name);
          setDriverMobile(driverProfile.mobile);
          setDriverEmail(driverProfile.email);
          setDriverIsActive(driverProfile.isActive);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load tractor configuration.');
        }
      }
    }

    void loadConfig();

    const unsubBookings = subscribeOwnerBookings(
      (items) => {
        setBookings(items);
        setLoading(false);
      },
      (msg) => {
        setError(msg);
        setLoading(false);
      }
    );
    const unsubCustomers = subscribeOwnerCustomers(
      (items) => setStoredCustomers(items),
      (msg) => setError(msg)
    );
    const unsubPayments = subscribeOwnerPayments(
      (items) => setPayments(items),
      (msg) => setError(msg)
    );
    const unsubSupport = subscribeOwnerSupportRequests(
      (items) => {
        setSupportRequests(items);
        setCareNoteDrafts((prev) => {
          const next = { ...prev };
          for (const item of items) {
            if (next[item._id] === undefined) {
              next[item._id] = item.ownerNote;
            }
          }
          return next;
        });
      },
      (msg) => setError(msg)
    );

    const unsubTrash = subscribeDeletedRecords(
      'owner',
      (items) => setDeletedRecords(items),
      () => {}
    );

    return () => {
      active = false;
      unsubBookings();
      unsubCustomers();
      unsubPayments();
      unsubSupport();
      unsubTrash();
    };
  }, [authLoading, uid]);

  // Merge stored /customers records with any newly submitted ONLINE booking customers
  const mergedCustomers = useMemo<CustomerDoc[]>(() => {
    const map = new Map<string, CustomerDoc>();
    for (const c of storedCustomers) {
      map.set(c.mobile, { ...c });
    }
    for (const b of bookings) {
      if (!map.has(b.customerMobile)) {
        map.set(b.customerMobile, {
          _id: b.customerMobile,
          name: b.customerName,
          mobile: b.customerMobile,
          village: b.customerVillage,
          totalHours: 0,
          totalBilled: 0,
          totalPaid: 0,
          outstandingBalance: 0,
          createdAt: b.createdAt,
        });
      }
    }

    // Recompute accurate live totals per customer directly from bookings + payments
    const bookingsByMobile = new Map<string, BookingDoc[]>();
    for (const b of bookings) {
      const list = bookingsByMobile.get(b.customerMobile) ?? [];
      list.push(b);
      bookingsByMobile.set(b.customerMobile, list);
    }

    const paymentsByMobile = new Map<string, PaymentDoc[]>();
    for (const p of payments) {
      const list = paymentsByMobile.get(p.customerMobile) ?? [];
      list.push(p);
      paymentsByMobile.set(p.customerMobile, list);
    }

    const list: CustomerDoc[] = [];
    for (const [mobile, cust] of map.entries()) {
      const cBookings = (bookingsByMobile.get(mobile) ?? []).filter(
        (b) => b.status === 'Completed'
      );
      const cPayments = paymentsByMobile.get(mobile) ?? [];
      const totalMinutes = cBookings.reduce((sum, b) => sum + (b.finalBillableMinutes || 0), 0);
      const totalBilled = roundCurrency(
        cBookings.reduce((sum, b) => sum + (b.finalAmount || 0), 0)
      );
      const totalPaid = roundCurrency(cPayments.reduce((sum, p) => sum + (p.amount || 0), 0));
      const outstandingBalance = roundCurrency(Math.max(0, totalBilled - totalPaid));
      list.push({
        ...cust,
        totalHours: Math.round((totalMinutes / 60) * 100) / 100,
        totalBilled,
        totalPaid,
        outstandingBalance,
      });
    }

    return list.sort(
      (a, b) => b.outstandingBalance - a.outstandingBalance || a.name.localeCompare(b.name)
    );
  }, [storedCustomers, bookings, payments]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return mergedCustomers;
    return mergedCustomers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.mobile.includes(q) ||
        c.village.toLowerCase().includes(q)
    );
  }, [mergedCustomers, customerSearch]);

  const selectedCustomerDetail = useMemo(() => {
    if (!selectedCustomerMobile) return null;
    const customer = mergedCustomers.find((c) => c.mobile === selectedCustomerMobile);
    if (!customer) return null;
    const cBookings = bookings.filter((b) => b.customerMobile === selectedCustomerMobile);
    const cPayments = payments.filter((p) => p.customerMobile === selectedCustomerMobile);
    return { customer, bookings: cBookings, payments: cPayments };
  }, [selectedCustomerMobile, mergedCustomers, bookings, payments]);

  const kpis = useMemo(() => {
    const totalBookings = bookings.length;
    const pendingBookings = bookings.filter((b) => b.status === 'Pending').length;
    const activeJobs = bookings.filter(
      (b) => b.status === 'Approved' || b.status === 'In Progress'
    ).length;
    const completedBookings = bookings.filter((b) => b.status === 'Completed').length;
    const totalRevenue = roundCurrency(
      bookings
        .filter((b) => b.status === 'Completed')
        .reduce((sum, b) => sum + (b.finalAmount || 0), 0)
    );
    const totalPaid = roundCurrency(payments.reduce((sum, p) => sum + (p.amount || 0), 0));
    const driverCollectedTotal = roundCurrency(
      payments
        .filter((p) => p.collectedByRole === 'driver')
        .reduce((sum, p) => sum + (p.amount || 0), 0)
    );
    // Sum pending balances and advance credits STRICTLY per customer so Customer A's advance never offsets Customer B's due
    const totalPendingBalance = roundCurrency(
      mergedCustomers.reduce((sum, c) => sum + c.outstandingBalance, 0)
    );
    const totalAdvanceCredit = roundCurrency(
      mergedCustomers.reduce((sum, c) => sum + Math.max(0, roundCurrency(c.totalPaid - c.totalBilled)), 0)
    );

    return {
      totalBookings,
      pendingBookings,
      activeJobs,
      completedBookings,
      totalCustomers: mergedCustomers.length,
      totalRevenue,
      totalPaid,
      driverCollectedTotal,
      totalPendingBalance,
      totalAdvanceCredit,
    };
  }, [bookings, payments, mergedCustomers]);

  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (statusFilter !== 'ALL' && b.status !== statusFilter) return false;
      if (sourceFilter !== 'ALL' && b.source !== sourceFilter) return false;
      return true;
    });
  }, [bookings, statusFilter, sourceFilter]);

  const openSupportCount = useMemo(
    () => supportRequests.filter((r) => r.status === 'Open').length,
    [supportRequests]
  );

  const filteredSupportRequests = useMemo(() => {
    if (careFilter === 'ALL') return supportRequests;
    return supportRequests.filter((r) => r.status === careFilter);
  }, [supportRequests, careFilter]);

  const selectCustomer = (mobile: string) => {
    setSelectedCustomerMobile(mobile);
    const cust = mergedCustomers.find((c) => c.mobile === mobile);
    setPaymentBookingId('');
    setPaymentAmount(cust && cust.outstandingBalance > 0 ? String(cust.outstandingBalance) : '');
    setPaymentNotes('');
    setEditingCustomer(false);
    setConfirmDeleteCustomer(false);
    setEditingPayment(null);
    setConfirmDeletePaymentId(null);
  };

  const openCustomerEdit = () => {
    if (!selectedCustomerDetail) return;
    setEditCustName(selectedCustomerDetail.customer.name);
    setEditCustMobile(selectedCustomerDetail.customer.mobile);
    setEditCustVillage(selectedCustomerDetail.customer.village);
    setConfirmDeleteCustomer(false);
    setEditingCustomer(true);
  };

  const handleSaveCustomerEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedCustomerDetail) return;
    setError('');
    setNotice('');
    setSavingCustomer(true);
    try {
      const nextMobile = await editCustomerByOwner({
        oldMobile: selectedCustomerDetail.customer.mobile,
        name: editCustName,
        mobile: editCustMobile,
        village: editCustVillage,
      });
      setSelectedCustomerMobile(nextMobile);
      setEditingCustomer(false);
      setNotice(t.editDelete.customerUpdated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update customer details.');
    } finally {
      setSavingCustomer(false);
    }
  };

  const handleDeleteCustomer = async () => {
    if (!selectedCustomerDetail) return;
    setError('');
    setNotice('');
    setDeletingCustomer(true);
    try {
      const trashRecord = await deleteCustomerByOwner(selectedCustomerDetail.customer.mobile, {
        name: user?.name || 'Owner',
      });
      setSelectedCustomerMobile(null);
      setConfirmDeleteCustomer(false);
      setEditingCustomer(false);
      setLastDeleted(trashRecord);
      setNotice(t.editDelete.customerDeleted);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete customer.');
    } finally {
      setDeletingCustomer(false);
    }
  };

  const startEditPayment = (p: PaymentDoc) => {
    setEditingPayment(p);
    setEditPayAmount(String(p.amount));
    setEditPayMode(p.paymentMode);
    setEditPayDate(p.paymentDate);
    setEditPayNotes(p.notes || '');
    setConfirmDeletePaymentId(null);
  };

  const handleSavePaymentEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingPayment || !selectedCustomerDetail) return;
    const amt = parseFloat(editPayAmount);
    if (Number.isNaN(amt) || amt <= 0) {
      setError('Payment amount must be greater than ₹0.');
      return;
    }
    setError('');
    setNotice('');
    setSavingPaymentEdit(true);
    try {
      await editPaymentByOwner({
        payment: editingPayment,
        customer: selectedCustomerDetail.customer,
        customerBookings: selectedCustomerDetail.bookings,
        customerPayments: selectedCustomerDetail.payments,
        amount: amt,
        paymentMode: editPayMode,
        paymentDate: editPayDate,
        notes: editPayNotes,
      });
      setEditingPayment(null);
      setNotice(t.editDelete.paymentUpdated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update payment.');
    } finally {
      setSavingPaymentEdit(false);
    }
  };

  const handleDeletePayment = async (p: PaymentDoc) => {
    if (!selectedCustomerDetail) return;
    setError('');
    setNotice('');
    setDeletingPaymentId(p._id);
    try {
      const trashRecord = await deletePaymentByOwner({
        payment: p,
        customer: selectedCustomerDetail.customer,
        customerBookings: selectedCustomerDetail.bookings,
        customerPayments: selectedCustomerDetail.payments,
        deletedByName: user?.name || 'Owner',
      });
      setConfirmDeletePaymentId(null);
      if (editingPayment?._id === p._id) {
        setEditingPayment(null);
      }
      setLastDeleted(trashRecord);
      setNotice(t.editDelete.paymentDeleted);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete payment.');
    } finally {
      setDeletingPaymentId(null);
    }
  };

  const handleRestoreTrash = async (rec: DeletedRecordDoc) => {
    setError('');
    setRestoringTrashId(rec._id);
    try {
      await restoreDeletedRecord(rec);
      if (lastDeleted?._id === rec._id) {
        setLastDeleted(null);
      }
      setConfirmPermanentDeleteId(null);
      setNotice(t.editDelete.recordRestored);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to restore record.');
    } finally {
      setRestoringTrashId(null);
    }
  };

  const handlePermanentDeleteTrash = async (recordId: string) => {
    setError('');
    setClearingTrashId(recordId);
    try {
      await permanentlyDeleteTrashRecord(recordId);
      if (lastDeleted?._id === recordId) {
        setLastDeleted(null);
      }
      setConfirmPermanentDeleteId(null);
      setNotice(t.editDelete.recordCleared);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove backup.');
    } finally {
      setClearingTrashId(null);
    }
  };

  const openCustomerFromBooking = (mobile: string) => {
    setActiveTab('customers');
    selectCustomer(mobile);
  };

  const openPrintSingleBooking = (booking: BookingDoc) => {
    const cust = mergedCustomers.find((c) => c.mobile === booking.customerMobile) ?? {
      name: booking.customerName,
      mobile: booking.customerMobile,
      village: booking.customerVillage,
      totalHours: Math.round((booking.finalBillableMinutes / 60) * 100) / 100,
      totalBilled: booking.finalAmount,
      totalPaid: booking.paidAmount,
      outstandingBalance: Math.max(0, booking.finalAmount - booking.paidAmount),
    };
    const custPayments = payments.filter((p) => p.customerMobile === booking.customerMobile);
    setPrintState({
      mode: 'single-bill',
      customer: cust,
      bookings: [booking],
      payments: toPrintablePayments(custPayments),
    });
  };

  const handleBookingStatusChange = async (
    booking: BookingDoc,
    status: 'Approved' | 'Cancelled'
  ) => {
    setError('');
    setNotice('');
    try {
      await updateBookingStatusByOwner(booking, status);
      setNotice(`Booking ${booking.bookingCode} marked as ${status}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update booking.');
    }
  };

  const handleSaveService = async (serviceId: string) => {
    const draft = rateDrafts[serviceId];
    if (!draft) return;
    const rate = parseFloat(draft.hourlyRate);
    if (Number.isNaN(rate) || rate < 1) {
      setError('Hourly rate must be a positive number in ₹.');
      return;
    }

    setError('');
    setNotice('');
    try {
      await updateServiceByOwner(serviceId, {
        hourlyRate: rate,
        description: draft.description,
      });
      setServices((prev) =>
        prev.map((s) =>
          s._id === serviceId ? { ...s, hourlyRate: rate, description: draft.description } : s
        )
      );
      setNotice('Service rate updated live for all farmers.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update service rate.');
    }
  };

  const handleSaveTractorSettings = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await saveTractorSettingsByOwner({
        isAvailable: tractorSettings.isAvailable,
        availabilityNote: tractorSettings.availabilityNote,
        supportPhone: tractorSettings.supportPhone,
        supportWhatsApp: tractorSettings.supportWhatsApp,
        supportHours: tractorSettings.supportHours,
      });
      setNotice('Tractor availability and Customer Care contact settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save tractor settings.');
    }
  };

  const handleUpdateSupportRequest = async (
    req: SupportRequestDoc,
    nextStatus: SupportRequestStatus
  ) => {
    setError('');
    setNotice('');
    setSavingCareId(req._id);
    const noteToSave = careNoteDrafts[req._id] ?? req.ownerNote;
    try {
      await updateSupportRequestByOwner(req._id, {
        status: nextStatus,
        ownerNote: noteToSave,
      });
      setNotice(
        `Customer care request from ${req.customerName} updated (${nextStatus}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update customer care request.');
    } finally {
      setSavingCareId(null);
    }
  };

  const handleSaveDriver = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    const cleanMobile = normalizeIndianMobile(driverMobile);
    if (!/^\d{10}$/.test(cleanMobile)) {
      setError('Driver mobile number must be 10 digits.');
      return;
    }

    setSavingDriver(true);
    try {
      const saved = await saveDriverProfileByOwner({
        name: driverName.trim(),
        mobile: cleanMobile,
        email: driverEmail.trim().toLowerCase(),
        isActive: driverIsActive,
      });
      setDriver(saved);
      setDriverMobile(saved.mobile);
      setDriverEmail(saved.email);
      setNotice(
        `Authorized single Driver (${saved.name} · ${saved.email}). They can now sign in with Google on any phone.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save driver account.');
    } finally {
      setSavingDriver(false);
    }
  };

  const handleRecordPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedCustomerDetail) return;
    setError('');
    setNotice('');

    const amt = parseFloat(paymentAmount);
    if (Number.isNaN(amt) || amt <= 0) {
      setError('Enter a valid payment amount greater than ₹0.');
      return;
    }

    setRecordingPayment(true);
    try {
      await recordOwnerPayment({
        customer: selectedCustomerDetail.customer,
        customerBookings: selectedCustomerDetail.bookings,
        bookingId: paymentBookingId,
        amount: amt,
        paymentMode,
        paymentDate,
        notes: paymentNotes.trim(),
        ownerName: user?.name || 'Owner',
      });
      const nextDue = Math.max(0, roundCurrency(selectedCustomerDetail.customer.outstandingBalance - amt));
      setPaymentAmount(nextDue > 0 ? String(nextDue) : '');
      setPaymentNotes('');
      setPaymentBookingId('');
      setNotice(`Recorded ${formatINR(amt)} via ${paymentMode}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record payment.');
    } finally {
      setRecordingPayment(false);
    }
  };

  return (
    <div className="container py-4 py-md-5">
      <div className="no-print">
        <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3 pb-4 mb-4 border-bottom">
          <div>
            <div className="small text-secondary">
              {t.owner.portalLabel} · {user?.name} ({user?.email})
            </div>
            <h1 className="font-display fw-bold h2 mb-0" style={{ color: '#0f3d21' }}>
              {t.owner.title}
            </h1>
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
                disabled={restoringTrashId === lastDeleted._id}
                onClick={() => void handleRestoreTrash(lastDeleted)}
                className="btn btn-sm btn-success d-inline-flex align-items-center gap-1 fw-semibold"
              >
                <RotateCcw size={14} />
                <span>
                  {restoringTrashId === lastDeleted._id
                    ? t.editDelete.restoring
                    : t.editDelete.undoBtn}
                </span>
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="row g-3 mb-4">
          <div className="col-6 col-lg">
            <div className="vts-card p-3 h-100">
              <div className="small text-secondary">{t.owner.totalBookings}</div>
              <div className="font-mono-num fw-bold fs-3 mt-1">{kpis.totalBookings}</div>
              <div className="small text-secondary mt-1">
                {kpis.pendingBookings} {t.owner.pending} · {kpis.activeJobs} {t.owner.active}
              </div>
            </div>
          </div>
          <div className="col-6 col-lg">
            <div className="vts-card p-3 h-100">
              <div className="small text-secondary">{t.owner.totalCustomers}</div>
              <div className="font-mono-num fw-bold fs-3 mt-1">{kpis.totalCustomers}</div>
              <div className="small text-secondary mt-1">{t.owner.villageLedger}</div>
            </div>
          </div>
          <div className="col-6 col-lg">
            <div className="vts-card p-3 h-100">
              <div className="small text-secondary">{t.owner.totalRevenue}</div>
              <div className="font-mono-num fw-bold fs-3 mt-1" style={{ color: '#0f3d21' }}>
                {formatINR(kpis.totalRevenue)}
              </div>
              <div className="small text-secondary mt-1">
                {kpis.completedBookings} {t.owner.completedJobs}
              </div>
            </div>
          </div>
          <div className="col-6 col-lg">
            <div className="vts-card p-3 h-100">
              <div className="small text-secondary">{t.owner.totalPaid}</div>
              <div className="font-mono-num fw-bold fs-3 mt-1 text-success">
                {formatINR(kpis.totalPaid)}
              </div>
              <div className="small text-secondary mt-1">
                {kpis.driverCollectedTotal > 0
                  ? `${formatINR(kpis.driverCollectedTotal)} ${t.owner.includesViaDriver}`
                  : t.owner.cashUpiCollected}
              </div>
            </div>
          </div>
          <div className="col-12 col-lg">
            <div className="vts-card p-3 h-100">
              <div className="small text-secondary">{t.owner.pendingBalance}</div>
              <div
                className={`font-mono-num fw-bold fs-3 mt-1 ${
                  kpis.totalPendingBalance > 0 ? 'text-danger' : 'text-success'
                }`}
              >
                {formatINR(kpis.totalPendingBalance)}
              </div>
              <div className="small text-secondary mt-1">{t.owner.outstandingReceivables}</div>
              {kpis.totalAdvanceCredit > 0 ? (
                <div className="small text-success fw-semibold font-mono-num mt-1">
                  +{formatINR(kpis.totalAdvanceCredit)} {t.editDelete.advanceCreditHeld}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <div
          className="d-flex flex-wrap gap-1 p-1 rounded-3 mb-4"
          style={{ backgroundColor: '#eaf0ec' }}
          role="tablist"
        >
          {[
            {
              id: 'bookings' as const,
              label:
                kpis.pendingBookings > 0
                  ? `${t.owner.tabBookings} (${kpis.pendingBookings} ${t.owner.newSuffix})`
                  : t.owner.tabBookings,
              icon: Tractor,
            },
            { id: 'customers' as const, label: t.owner.tabCustomers, icon: Users },
            {
              id: 'care' as const,
              label:
                openSupportCount > 0
                  ? `${t.owner.tabCare} (${openSupportCount} ${t.owner.openSuffix})`
                  : t.owner.tabCare,
              icon: Headphones,
            },
            { id: 'services' as const, label: t.owner.tabServices, icon: Settings },
            { id: 'driver' as const, label: t.owner.tabDriver, icon: UserCheck },
            {
              id: 'trash' as const,
              label:
                deletedRecords.length > 0
                  ? `${t.editDelete.recycleBin} (${deletedRecords.length})`
                  : t.editDelete.recycleBin,
              icon: RotateCcw,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveTab(tab.id)}
                className={`btn fw-semibold d-inline-flex align-items-center gap-2 text-nowrap ${
                  isSelected ? 'bg-white text-dark shadow-sm' : 'text-secondary border-0'
                }`}
                style={{ minHeight: '42px' }}
              >
                <Icon size={16} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className="vts-card p-5 text-center text-secondary">{t.owner.loadingDashboard}</div>
        ) : null}

        {!loading && activeTab === 'bookings' ? (
          <div>
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3">
              <div className="d-flex flex-wrap gap-2">
                {['ALL', 'Pending', 'Approved', 'In Progress', 'Completed', 'Cancelled'].map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`btn btn-sm fw-semibold ${
                        statusFilter === st ? 'btn-success' : 'btn-outline-secondary bg-white'
                      }`}
                    >
                      {st === 'ALL' ? t.owner.allStatuses : translateStatus(st)}
                    </button>
                  )
                )}
              </div>

              <div className="d-flex gap-2">
                {['ALL', 'ONLINE', 'FIELD'].map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setSourceFilter(src)}
                    className={`btn btn-sm fw-semibold ${
                      sourceFilter === src ? 'btn-dark' : 'btn-outline-secondary bg-white'
                    }`}
                  >
                    {src === 'ALL' ? t.owner.allSources : translateSource(src)}
                  </button>
                ))}
              </div>
            </div>

            <div className="vts-card overflow-hidden">
              <div className="table-responsive">
                <table className="table table-hover mb-0">
                  <thead className="table-light">
                    <tr>
                      <th>{t.owner.colBookingSource}</th>
                      <th>{t.owner.colCustomer}</th>
                      <th>{t.owner.colServiceDate}</th>
                      <th>{t.owner.colStatus}</th>
                      <th className="text-end">{t.owner.colStopwatch}</th>
                      <th className="text-end">{t.owner.colBillable}</th>
                      <th className="text-end">{t.owner.colAmountPaid}</th>
                      <th className="text-end">{t.owner.colActions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredBookings.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="text-center text-secondary py-5">
                          {t.owner.noBookingsMatch}
                        </td>
                      </tr>
                    ) : (
                      filteredBookings.map((b) => {
                        const actualMins = Math.round((b.actualDurationSeconds || 0) / 60);
                        const hasVariance =
                          b.status === 'Completed' &&
                          Math.abs(actualMins - b.finalBillableMinutes) >= 5;

                        return (
                          <tr key={b._id}>
                            <td>
                              <div className="font-mono-num fw-bold">{b.bookingCode}</div>
                              <div className="small text-secondary">
                                {translateSource(b.source)}
                              </div>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="btn btn-link p-0 text-start text-decoration-none"
                                onClick={() => openCustomerFromBooking(b.customerMobile)}
                              >
                                <div className="fw-semibold text-dark">{b.customerName}</div>
                                <div className="small text-secondary">
                                  {b.customerVillage} ·{' '}
                                  <span className="font-mono-num">{b.customerMobile}</span>
                                </div>
                              </button>
                            </td>
                            <td>
                              <div className="fw-semibold">
                                {translateServiceName(b.serviceName)} (
                                {formatINR(b.hourlyRateSnapshot)} {t.home.perHr})
                              </div>
                              <div className="small text-secondary">
                                {formatDateIN(b.bookingDate)}
                              </div>
                            </td>
                            <td>
                              <div className={getStatusColorClass(b.status)}>
                                {translateStatus(b.status)}
                              </div>
                              {b.status === 'Completed' ? (
                                <div className={`small ${getStatusColorClass(b.paymentStatus)}`}>
                                  {translateStatus(b.paymentStatus)}
                                </div>
                              ) : null}
                            </td>
                            <td className="text-end font-mono-num">
                              {b.actualDurationSeconds > 0
                                ? formatStopwatch(b.actualDurationSeconds)
                                : '—'}
                            </td>
                            <td className="text-end font-mono-num">
                              {b.status === 'Completed' ? (
                                <div>
                                  <div className="fw-semibold">
                                    {formatBillableMinutes(b.finalBillableMinutes)}
                                  </div>
                                  {hasVariance ? (
                                    <div className="small text-warning-emphasis">
                                      {t.owner.diffVsTimer}
                                    </div>
                                  ) : null}
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="text-end font-mono-num">
                              {b.status === 'Completed' ? (
                                <div>
                                  <div className="fw-bold">{formatINR(b.finalAmount)}</div>
                                  <div className="small text-success">
                                    {t.driver.paid}: {formatINR(b.paidAmount)}
                                  </div>
                                  {b.paidAmount > b.finalAmount + 0.009 ? (
                                    <div className="small text-success fw-semibold">
                                      {t.editDelete.advanceCredit}: +
                                      {formatINR(roundCurrency(b.paidAmount - b.finalAmount))}
                                    </div>
                                  ) : null}
                                </div>
                              ) : b.paidAmount > 0.009 ? (
                                <div className="small text-success fw-semibold">
                                  {t.editDelete.advancePaidBeforeWork}: {formatINR(b.paidAmount)}
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="text-end text-nowrap">
                              <div className="d-inline-flex gap-1 align-items-center">
                                {b.status === 'Pending' ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleBookingStatusChange(b, 'Approved')}
                                      className="btn btn-sm btn-success d-inline-flex align-items-center gap-1"
                                    >
                                      <Check size={14} />
                                      <span>{t.owner.approve}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleBookingStatusChange(b, 'Cancelled')}
                                      className="btn btn-sm btn-outline-danger d-inline-flex align-items-center gap-1"
                                    >
                                      <X size={14} />
                                      <span>{t.owner.cancel}</span>
                                    </button>
                                  </>
                                ) : b.status === 'Approved' ? (
                                  <button
                                    type="button"
                                    onClick={() => handleBookingStatusChange(b, 'Cancelled')}
                                    className="btn btn-sm btn-outline-danger"
                                  >
                                    {t.owner.cancel}
                                  </button>
                                ) : b.status === 'Completed' ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => openPrintSingleBooking(b)}
                                      className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                                    >
                                      <Printer size={14} />
                                      <span>{t.owner.bill}</span>
                                    </button>
                                    {b.paymentStatus !== 'Paid' ? (
                                      <button
                                        type="button"
                                        onClick={() => openCustomerFromBooking(b.customerMobile)}
                                        className="btn btn-sm btn-success d-inline-flex align-items-center gap-1"
                                      >
                                        <IndianRupee size={14} />
                                        <span>{t.owner.pay}</span>
                                      </button>
                                    ) : null}
                                  </>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => setEditingBooking(b)}
                                  className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                                  title={t.editDelete.edit}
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
        ) : null}

        {!loading && activeTab === 'customers' ? (
          <div className="row g-4">
            <div className="col-lg-5">
              <div className="vts-card p-3 mb-3">
                <label htmlFor="customerSearchInput" className="form-label small fw-semibold mb-2">
                  {t.owner.searchCustomersLabel}
                </label>
                <div className="input-group">
                  <span className="input-group-text bg-light text-secondary">
                    <Search size={16} />
                  </span>
                  <input
                    id="customerSearchInput"
                    type="text"
                    className="form-control"
                    placeholder={t.owner.searchPlaceholder}
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                  />
                </div>
              </div>

              <div className="vts-card overflow-hidden">
                <div className="list-group list-group-flush">
                  {filteredCustomers.length === 0 ? (
                    <div className="p-4 text-center text-secondary">
                      {t.owner.noCustomersFound}
                    </div>
                  ) : (
                    filteredCustomers.map((c) => {
                      const isSelected = selectedCustomerMobile === c.mobile;
                      const custAdvance = roundCurrency(Math.max(0, c.totalPaid - c.totalBilled));
                      return (
                        <button
                          key={c.mobile}
                          type="button"
                          onClick={() => selectCustomer(c.mobile)}
                          className={`list-group-item list-group-item-action p-3 text-start ${
                            isSelected ? 'bg-success-subtle' : ''
                          }`}
                        >
                          <div className="d-flex justify-content-between align-items-start gap-2">
                            <div>
                              <div className="fw-bold text-dark">{c.name}</div>
                              <div className="small text-secondary">
                                {c.village} · <span className="font-mono-num">{c.mobile}</span>
                              </div>
                            </div>
                            <div className="text-end font-mono-num">
                              {custAdvance > 0 ? (
                                <>
                                  <div className="fw-bold text-success">
                                    +{formatINR(custAdvance)}
                                  </div>
                                  <div className="small text-success">
                                    {t.editDelete.advanceCredit}
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div
                                    className={`fw-bold ${
                                      c.outstandingBalance > 0 ? 'text-danger' : 'text-success'
                                    }`}
                                  >
                                    {formatINR(c.outstandingBalance)}
                                  </div>
                                  <div className="small text-secondary">
                                    {c.outstandingBalance > 0 ? t.driver.due : t.driver.settled}
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            <div className="col-lg-7">
              {!selectedCustomerDetail ? (
                <div className="vts-card p-5 text-center text-secondary">
                  {t.owner.selectCustomerPrompt}
                </div>
              ) : (
                <div className="d-flex flex-column gap-4">
                  <div className="vts-card p-4">
                    <div className="d-flex flex-column flex-sm-row justify-content-between align-items-sm-start gap-3 pb-3 border-bottom">
                      <div>
                        <h2 className="font-display fw-bold h4 mb-1" style={{ color: '#0f3d21' }}>
                          {selectedCustomerDetail.customer.name}
                        </h2>
                        <div className="text-secondary small">
                          <span>
                            {t.status.village}: {selectedCustomerDetail.customer.village}
                          </span>
                          <span className="mx-2" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono-num">
                            {selectedCustomerDetail.customer.mobile}
                          </span>
                        </div>
                      </div>

                      <div className="d-flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={openCustomerEdit}
                          className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                        >
                          <Pencil size={14} />
                          <span>{t.editDelete.editCustomerBtn}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCustomer(false);
                            setConfirmDeleteCustomer((prev) => !prev);
                          }}
                          className="btn btn-sm btn-outline-danger d-inline-flex align-items-center gap-1"
                        >
                          <Trash2 size={14} />
                          <span>{t.editDelete.delete}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPrintState({
                              mode: 'full-statement',
                              customer: selectedCustomerDetail.customer,
                              bookings: selectedCustomerDetail.bookings,
                              payments: toPrintablePayments(selectedCustomerDetail.payments),
                            })
                          }
                          className="btn btn-sm vts-btn-outline d-inline-flex align-items-center gap-1 text-nowrap"
                        >
                          <Printer size={14} />
                          <span>{t.owner.printStatement}</span>
                        </button>
                      </div>
                    </div>

                    {editingCustomer ? (
                      <form
                        onSubmit={handleSaveCustomerEdit}
                        className="p-3 mt-3 rounded-2 border"
                        style={{ backgroundColor: '#f6faf7', borderColor: '#dce5de' }}
                      >
                        <div className="fw-semibold small mb-2" style={{ color: '#0f3d21' }}>
                          {t.editDelete.editCustomerTitle}
                        </div>
                        <div className="row g-2">
                          <div className="col-sm-4">
                            <label className="form-label small fw-semibold mb-1">
                              {t.editDelete.farmerName}
                            </label>
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              value={editCustName}
                              onChange={(e) => setEditCustName(e.target.value)}
                              required
                            />
                          </div>
                          <div className="col-sm-4">
                            <label className="form-label small fw-semibold mb-1">
                              {t.editDelete.mobile}
                            </label>
                            <input
                              type="tel"
                              inputMode="numeric"
                              maxLength={16}
                              className="form-control form-control-sm font-mono-num"
                              value={editCustMobile}
                              onChange={(e) =>
                                setEditCustMobile(normalizeIndianMobile(e.target.value))
                              }
                              required
                            />
                          </div>
                          <div className="col-sm-4">
                            <label className="form-label small fw-semibold mb-1">
                              {t.editDelete.village}
                            </label>
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              value={editCustVillage}
                              onChange={(e) => setEditCustVillage(e.target.value)}
                              required
                            />
                          </div>
                          <div className="col-12 d-flex gap-2 pt-1">
                            <button
                              type="submit"
                              disabled={savingCustomer}
                              className="btn btn-sm vts-btn-primary d-inline-flex align-items-center gap-1"
                            >
                              <Save size={13} />
                              <span>
                                {savingCustomer ? t.editDelete.saving : t.editDelete.saveChanges}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={savingCustomer}
                              onClick={() => setEditingCustomer(false)}
                              className="btn btn-sm btn-outline-secondary bg-white"
                            >
                              {t.editDelete.cancel}
                            </button>
                          </div>
                        </div>
                      </form>
                    ) : null}

                    {confirmDeleteCustomer ? (
                      <div className="alert alert-danger mt-3 mb-0">
                        <div className="small fw-semibold mb-2">
                          {t.editDelete.deleteCustomerConfirm}
                        </div>
                        <div className="d-flex gap-2">
                          <button
                            type="button"
                            disabled={deletingCustomer}
                            onClick={() => void handleDeleteCustomer()}
                            className="btn btn-sm btn-danger d-inline-flex align-items-center gap-1"
                          >
                            <Trash2 size={13} />
                            <span>
                              {deletingCustomer
                                ? t.editDelete.deleting
                                : t.editDelete.confirmDeleteBtn}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={deletingCustomer}
                            onClick={() => setConfirmDeleteCustomer(false)}
                            className="btn btn-sm btn-outline-secondary bg-white"
                          >
                            {t.editDelete.cancel}
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {(() => {
                      const custAdvance = roundCurrency(
                        Math.max(
                          0,
                          selectedCustomerDetail.customer.totalPaid -
                            selectedCustomerDetail.customer.totalBilled
                        )
                      );
                      return (
                        <div className="row g-3 pt-3">
                          <div className="col-6 col-sm-3">
                            <div className="small text-secondary">{t.owner.totalHours}</div>
                            <div className="font-mono-num fw-bold fs-5">
                              {selectedCustomerDetail.customer.totalHours} hr
                            </div>
                          </div>
                          <div className="col-6 col-sm-3">
                            <div className="small text-secondary">{t.owner.totalBilled}</div>
                            <div className="font-mono-num fw-bold fs-5">
                              {formatINR(selectedCustomerDetail.customer.totalBilled)}
                            </div>
                          </div>
                          <div className="col-6 col-sm-3">
                            <div className="small text-secondary">{t.owner.totalPaid}</div>
                            <div className="font-mono-num fw-bold fs-5 text-success">
                              {formatINR(selectedCustomerDetail.customer.totalPaid)}
                            </div>
                          </div>
                          <div className="col-6 col-sm-3">
                            <div className="small text-secondary">
                              {custAdvance > 0 ? t.editDelete.advanceCredit : t.owner.outstanding}
                            </div>
                            <div
                              className={`font-mono-num fw-bold fs-5 ${
                                custAdvance > 0
                                  ? 'text-success'
                                  : selectedCustomerDetail.customer.outstandingBalance > 0
                                    ? 'text-danger'
                                    : 'text-success'
                              }`}
                            >
                              {custAdvance > 0
                                ? `+${formatINR(custAdvance)}`
                                : formatINR(selectedCustomerDetail.customer.outstandingBalance)}
                            </div>
                            {custAdvance > 0 ? (
                              <div className="small text-success" style={{ fontSize: '0.75rem' }}>
                                {t.editDelete.advanceOnlyThisCustomer}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  <form onSubmit={handleRecordPayment} className="vts-card p-4">
                    <h3 className="font-display fw-bold h5 mb-1" style={{ color: '#0f3d21' }}>
                      {t.owner.recordPaymentTitle}
                    </h3>
                    <div className="small text-secondary mb-3">{t.editDelete.overpayHint}</div>
                    <div className="row g-3">
                      <div className="col-sm-4">
                        <label htmlFor="payAmount" className="form-label small fw-semibold">
                          {t.owner.amountLabel}
                        </label>
                        <input
                          id="payAmount"
                          type="number"
                          step="0.01"
                          min="1"
                          className="form-control font-mono-num"
                          placeholder="1000"
                          value={paymentAmount}
                          onChange={(e) => setPaymentAmount(e.target.value)}
                          required
                        />
                      </div>
                      <div className="col-sm-4">
                        <label htmlFor="payMode" className="form-label small fw-semibold">
                          {t.owner.paymentMode}
                        </label>
                        <select
                          id="payMode"
                          className="form-select"
                          value={paymentMode}
                          onChange={(e) => setPaymentMode(e.target.value as 'Cash' | 'UPI')}
                        >
                          <option value="Cash">{t.driver.cash}</option>
                          <option value="UPI">{t.driver.upi}</option>
                        </select>
                      </div>
                      <div className="col-sm-4">
                        <label htmlFor="payDate" className="form-label small fw-semibold">
                          {t.owner.paymentDate}
                        </label>
                        <input
                          id="payDate"
                          type="date"
                          className="form-control font-mono-num"
                          value={paymentDate}
                          onChange={(e) => setPaymentDate(e.target.value)}
                          required
                        />
                      </div>
                      <div className="col-sm-6">
                        <label htmlFor="payBooking" className="form-label small fw-semibold">
                          {t.owner.applyToBooking}
                        </label>
                        <select
                          id="payBooking"
                          className="form-select"
                          value={paymentBookingId}
                          onChange={(e) => setPaymentBookingId(e.target.value)}
                        >
                          <option value="">{t.owner.accountLevelAuto}</option>
                          {selectedCustomerDetail.bookings
                            .filter((b) => b.status !== 'Cancelled')
                            .map((b) => {
                              const due = roundCurrency(Math.max(0, b.finalAmount - b.paidAmount));
                              return (
                                <option key={b._id} value={b._id}>
                                  {b.bookingCode} —{' '}
                                  {b.status === 'Completed'
                                    ? due > 0
                                      ? `${t.driver.due} ${formatINR(due)}`
                                      : `${translateStatus('Paid')} (${t.editDelete.advanceCredit})`
                                    : `${translateStatus(b.status)} · ${t.editDelete.advancePaidBeforeWork}`}
                                </option>
                              );
                            })}
                        </select>
                      </div>
                      <div className="col-sm-6">
                        <label htmlFor="payNotes" className="form-label small fw-semibold">
                          {t.owner.notesLabel}
                        </label>
                        <input
                          id="payNotes"
                          type="text"
                          className="form-control"
                          placeholder={t.owner.notesPlaceholder}
                          value={paymentNotes}
                          onChange={(e) => setPaymentNotes(e.target.value)}
                        />
                      </div>
                      <div className="col-12">
                        <button
                          type="submit"
                          disabled={recordingPayment}
                          className="btn vts-btn-primary"
                        >
                          {recordingPayment ? t.owner.recordingPayment : t.owner.savePaymentBtn}
                        </button>
                      </div>
                    </div>
                  </form>

                  <div className="vts-card overflow-hidden">
                    <div className="p-3 border-bottom fw-semibold">
                      {t.owner.serviceHistory} ({selectedCustomerDetail.bookings.length})
                    </div>
                    <div className="table-responsive">
                      <table className="table table-sm table-hover mb-0">
                        <thead className="table-light">
                          <tr>
                            <th>{t.owner.colCode}</th>
                            <th>{t.owner.colDateService}</th>
                            <th className="text-end">{t.owner.colTimerBillable}</th>
                            <th className="text-end">{t.owner.colBilledPaid}</th>
                            <th className="text-end">{t.owner.bill}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedCustomerDetail.bookings.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="text-center text-secondary py-3">
                                {t.owner.noBookingsYet}
                              </td>
                            </tr>
                          ) : (
                            selectedCustomerDetail.bookings.map((b) => (
                              <tr key={b._id}>
                                <td className="font-mono-num fw-semibold">
                                  {b.bookingCode}
                                  <div className="small text-secondary fw-normal">
                                    {translateSource(b.source)}
                                  </div>
                                </td>
                                <td>
                                  <div>{translateServiceName(b.serviceName)}</div>
                                  <div className="small text-secondary">
                                    {formatDateIN(b.bookingDate)} · {translateStatus(b.status)}
                                  </div>
                                </td>
                                <td className="text-end font-mono-num small">
                                  <div>{formatStopwatch(b.actualDurationSeconds)}</div>
                                  <div className="fw-semibold">
                                    {formatBillableMinutes(b.finalBillableMinutes)}
                                  </div>
                                </td>
                                <td className="text-end font-mono-num">
                                  {b.status === 'Completed' ? (
                                    <>
                                      <div className="fw-semibold">{formatINR(b.finalAmount)}</div>
                                      <div className="small text-success">
                                        {t.driver.paid} {formatINR(b.paidAmount)} (
                                        {translateStatus(b.paymentStatus)})
                                      </div>
                                      {b.paidAmount > b.finalAmount + 0.009 ? (
                                        <div className="small text-success fw-semibold">
                                          {t.editDelete.advanceCredit}: +
                                          {formatINR(roundCurrency(b.paidAmount - b.finalAmount))}
                                        </div>
                                      ) : null}
                                    </>
                                  ) : b.paidAmount > 0.009 ? (
                                    <div className="small text-success fw-semibold">
                                      {t.editDelete.advancePaidBeforeWork}: {formatINR(b.paidAmount)}
                                    </div>
                                  ) : (
                                    <div className="small text-secondary">—</div>
                                  )}
                                </td>
                                <td className="text-end text-nowrap">
                                  <div className="d-inline-flex gap-1">
                                    {b.status === 'Completed' ? (
                                      <button
                                        type="button"
                                        onClick={() => openPrintSingleBooking(b)}
                                        className="btn btn-sm btn-outline-secondary"
                                        title={t.owner.bill}
                                      >
                                        <Printer size={14} />
                                      </button>
                                    ) : null}
                                    <button
                                      type="button"
                                      onClick={() => setEditingBooking(b)}
                                      className="btn btn-sm btn-outline-secondary"
                                      title={t.editDelete.edit}
                                    >
                                      <Pencil size={13} />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="vts-card overflow-hidden">
                    <div className="p-3 border-bottom fw-semibold">
                      {t.owner.paymentLedger} ({selectedCustomerDetail.payments.length})
                    </div>

                    {editingPayment ? (
                      <form
                        onSubmit={handleSavePaymentEdit}
                        className="p-3 border-bottom"
                        style={{ backgroundColor: '#f6faf7' }}
                      >
                        <div className="fw-semibold small mb-2" style={{ color: '#0f3d21' }}>
                          {t.editDelete.editPaymentTitle}
                        </div>
                        <div className="row g-2">
                          <div className="col-6 col-sm-3">
                            <label className="form-label small fw-semibold mb-1">
                              {t.owner.amountLabel}
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min="1"
                              className="form-control form-control-sm font-mono-num"
                              value={editPayAmount}
                              onChange={(e) => setEditPayAmount(e.target.value)}
                              required
                            />
                          </div>
                          <div className="col-6 col-sm-3">
                            <label className="form-label small fw-semibold mb-1">
                              {t.owner.paymentMode}
                            </label>
                            <select
                              className="form-select form-select-sm"
                              value={editPayMode}
                              onChange={(e) => setEditPayMode(e.target.value as 'Cash' | 'UPI')}
                            >
                              <option value="Cash">{t.driver.cash}</option>
                              <option value="UPI">{t.driver.upi}</option>
                            </select>
                          </div>
                          <div className="col-6 col-sm-3">
                            <label className="form-label small fw-semibold mb-1">
                              {t.owner.paymentDate}
                            </label>
                            <input
                              type="date"
                              className="form-control form-control-sm font-mono-num"
                              value={editPayDate}
                              onChange={(e) => setEditPayDate(e.target.value)}
                              required
                            />
                          </div>
                          <div className="col-6 col-sm-3">
                            <label className="form-label small fw-semibold mb-1">
                              {t.owner.colNotes}
                            </label>
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              value={editPayNotes}
                              onChange={(e) => setEditPayNotes(e.target.value)}
                            />
                          </div>
                          <div className="col-12 d-flex gap-2 pt-1">
                            <button
                              type="submit"
                              disabled={savingPaymentEdit}
                              className="btn btn-sm vts-btn-primary d-inline-flex align-items-center gap-1"
                            >
                              <Save size={13} />
                              <span>
                                {savingPaymentEdit
                                  ? t.editDelete.saving
                                  : t.editDelete.saveChanges}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={savingPaymentEdit}
                              onClick={() => setEditingPayment(null)}
                              className="btn btn-sm btn-outline-secondary bg-white"
                            >
                              {t.editDelete.cancel}
                            </button>
                          </div>
                        </div>
                      </form>
                    ) : null}

                    <div className="table-responsive">
                      <table className="table table-sm mb-0 align-middle">
                        <thead className="table-light">
                          <tr>
                            <th>{t.owner.colDate}</th>
                            <th>{t.owner.colMode}</th>
                            <th>{t.owner.colCollectedBy}</th>
                            <th>{t.owner.colAppliedTo}</th>
                            <th>{t.owner.colNotes}</th>
                            <th className="text-end">{t.owner.colAmount}</th>
                            <th className="text-end">{t.owner.colActions}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedCustomerDetail.payments.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="text-center text-secondary py-3">
                                {t.owner.noPaymentsYet}
                              </td>
                            </tr>
                          ) : (
                            selectedCustomerDetail.payments.map((p) => (
                              <tr key={p._id}>
                                <td>{formatDateIN(p.paymentDate)}</td>
                                <td>{translatePaymentMode(p.paymentMode)}</td>
                                <td className="small fw-semibold">
                                  {p.collectedByRole === 'driver' ? (
                                    <span style={{ color: '#166534' }}>
                                      {t.owner.driverLabel} ({p.collectedByName || 'Field'})
                                    </span>
                                  ) : (
                                    <span className="text-secondary">{t.owner.ownerLabel}</span>
                                  )}
                                </td>
                                <td className="font-mono-num small">
                                  {p.bookingCode || t.owner.accountLabel}
                                </td>
                                <td className="small text-secondary">{p.notes || '—'}</td>
                                <td className="text-end font-mono-num fw-bold text-success">
                                  {formatINR(p.amount)}
                                </td>
                                <td className="text-end text-nowrap">
                                  {confirmDeletePaymentId === p._id ? (
                                    <div className="d-inline-flex gap-1">
                                      <button
                                        type="button"
                                        disabled={deletingPaymentId === p._id}
                                        onClick={() => void handleDeletePayment(p)}
                                        className="btn btn-sm btn-danger"
                                      >
                                        {deletingPaymentId === p._id
                                          ? t.editDelete.deleting
                                          : t.editDelete.confirmDeleteBtn}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={deletingPaymentId === p._id}
                                        onClick={() => setConfirmDeletePaymentId(null)}
                                        className="btn btn-sm btn-outline-secondary"
                                      >
                                        {t.editDelete.cancel}
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="d-inline-flex gap-1">
                                      <button
                                        type="button"
                                        onClick={() => startEditPayment(p)}
                                        className="btn btn-sm btn-outline-secondary"
                                        title={t.editDelete.edit}
                                      >
                                        <Pencil size={13} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeletePaymentId(p._id)}
                                        className="btn btn-sm btn-outline-danger"
                                        title={t.editDelete.delete}
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : null}

        {!loading && activeTab === 'care' ? (
          <div>
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3 mb-3">
              <div>
                <h2 className="font-display fw-bold h5 mb-1" style={{ color: '#0f3d21' }}>
                  {t.owner.careInboxTitle}
                </h2>
                <div className="small text-secondary">{t.owner.careInboxSub}</div>
              </div>

              <div className="d-flex flex-wrap gap-2">
                {(
                  [
                    { key: 'ALL', label: `${t.owner.careFilterAll} (${supportRequests.length})` },
                    { key: 'Open', label: `${t.owner.careFilterOpen} (${openSupportCount})` },
                    {
                      key: 'Resolved',
                      label: `${t.owner.careFilterResolved} (${
                        supportRequests.length - openSupportCount
                      })`,
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setCareFilter(item.key)}
                    className={`btn btn-sm fw-semibold ${
                      careFilter === item.key ? 'btn-success' : 'btn-outline-secondary bg-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredSupportRequests.length === 0 ? (
              <div className="vts-card p-5 text-center text-secondary">
                {t.owner.careNoRequests}
              </div>
            ) : (
              <div className="d-flex flex-column gap-3">
                {filteredSupportRequests.map((req) => {
                  const isOpen = req.status === 'Open';
                  const draftNote = careNoteDrafts[req._id] ?? req.ownerNote;
                  const isBusy = savingCareId === req._id;
                  const createdLabel = req.createdAtMs
                    ? new Date(req.createdAtMs).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : '';

                  return (
                    <div
                      key={req._id}
                      className="vts-card p-4"
                      style={{
                        borderColor: isOpen ? '#b7d6c0' : '#dce5de',
                        backgroundColor: isOpen ? '#ffffff' : '#fafcfa',
                      }}
                    >
                      <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start gap-3 pb-3 border-bottom">
                        <div>
                          <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                            <span className="fw-bold fs-5" style={{ color: '#0f3d21' }}>
                              {req.customerName}
                            </span>
                            <span
                              className={`small fw-semibold px-2 py-1 rounded-2 ${
                                isOpen
                                  ? 'bg-warning-subtle text-warning-emphasis'
                                  : 'bg-success-subtle text-success'
                              }`}
                            >
                              {isOpen ? t.owner.careStatusOpen : t.owner.careStatusResolved}
                            </span>
                            <span className="small fw-semibold px-2 py-1 rounded-2 bg-light text-dark border">
                              {translateSupportCategory(req.category)}
                            </span>
                            {req.bookingCode ? (
                              <span className="small font-mono-num text-secondary">
                                {t.owner.careBookingRef}: <strong>{req.bookingCode}</strong>
                              </span>
                            ) : null}
                          </div>
                          <div className="small text-secondary">
                            <span>{req.customerVillage}</span>
                            <span className="mx-2" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-mono-num fw-semibold text-dark">
                              {req.customerMobile}
                            </span>
                            {createdLabel ? (
                              <>
                                <span className="mx-2" aria-hidden="true">
                                  ·
                                </span>
                                <span>{createdLabel}</span>
                              </>
                            ) : null}
                          </div>
                        </div>

                        <div className="d-flex flex-wrap gap-2">
                          <a
                            href={`tel:+91${req.customerMobile}`}
                            className="btn btn-sm vts-btn-primary d-inline-flex align-items-center gap-1"
                          >
                            <Phone size={14} />
                            <span>{t.owner.careCallFarmer}</span>
                          </a>
                          <a
                            href={`https://wa.me/91${req.customerMobile}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-sm vts-btn-outline d-inline-flex align-items-center gap-1"
                          >
                            <MessageCircle size={14} />
                            <span>{t.owner.careWhatsAppFarmer}</span>
                          </a>
                        </div>
                      </div>

                      <div
                        className="p-3 rounded-2 my-3"
                        style={{ backgroundColor: '#f4f8f5', color: '#1b2b20' }}
                      >
                        {req.message}
                      </div>

                      <div className="row g-2 align-items-end">
                        <div className="col-md-7">
                          <label
                            htmlFor={`care-note-${req._id}`}
                            className="form-label small fw-semibold mb-1"
                          >
                            {t.owner.careOwnerNoteLabel}
                          </label>
                          <input
                            id={`care-note-${req._id}`}
                            type="text"
                            maxLength={300}
                            className="form-control form-control-sm"
                            placeholder={t.owner.careOwnerNotePlaceholder}
                            value={draftNote}
                            onChange={(e) =>
                              setCareNoteDrafts((prev) => ({
                                ...prev,
                                [req._id]: e.target.value,
                              }))
                            }
                          />
                        </div>
                        <div className="col-md-5 d-flex flex-wrap justify-content-md-end gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleUpdateSupportRequest(req, req.status)}
                            className="btn btn-sm vts-btn-outline"
                          >
                            {t.owner.careSaveNote}
                          </button>
                          {isOpen ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleUpdateSupportRequest(req, 'Resolved')}
                              className="btn btn-sm btn-success d-inline-flex align-items-center gap-1"
                            >
                              <CheckCircle2 size={14} />
                              <span>{t.owner.careMarkResolved}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleUpdateSupportRequest(req, 'Open')}
                              className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                            >
                              <RotateCcw size={14} />
                              <span>{t.owner.careReopen}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {!loading && activeTab === 'services' ? (
          <div className="row g-4">
            <div className="col-lg-7">
              <h2 className="font-display fw-bold h5 mb-3" style={{ color: '#0f3d21' }}>
                {t.owner.hourlyRatesHeading}
              </h2>
              <div className="d-flex flex-column gap-3">
                {services.map((svc) => {
                  const draft = rateDrafts[svc._id] ?? {
                    hourlyRate: String(svc.hourlyRate),
                    description: svc.description || '',
                  };
                  const svcDisplayName = translateServiceName(svc.name);
                  return (
                    <div key={svc._id} className="vts-card p-4">
                      <div className="d-flex justify-content-between align-items-center mb-3">
                        <h3 className="font-display fw-bold h5 mb-0">{svcDisplayName}</h3>
                        <span className="font-mono-num fw-bold text-success">
                          {t.owner.currentRate} {formatINR(svc.hourlyRate)} {t.home.perHr}
                        </span>
                      </div>

                      <div className="row g-3">
                        <div className="col-sm-5">
                          <label className="form-label small fw-semibold">
                            {t.owner.hourlyRateLabel}
                          </label>
                          <input
                            type="number"
                            min={1}
                            className="form-control font-mono-num"
                            value={draft.hourlyRate}
                            onChange={(e) =>
                              setRateDrafts((prev) => ({
                                ...prev,
                                [svc._id]: { ...draft, hourlyRate: e.target.value },
                              }))
                            }
                          />
                        </div>
                        <div className="col-sm-7">
                          <label className="form-label small fw-semibold">
                            {t.owner.descriptionLabel}
                          </label>
                          <input
                            type="text"
                            className="form-control"
                            value={draft.description}
                            onChange={(e) =>
                              setRateDrafts((prev) => ({
                                ...prev,
                                [svc._id]: { ...draft, description: e.target.value },
                              }))
                            }
                          />
                        </div>
                        <div className="col-12">
                          <button
                            type="button"
                            onClick={() => void handleSaveService(svc._id)}
                            className="btn vts-btn-primary"
                          >
                            {t.owner.saveRatePrefix} {svcDisplayName} {t.owner.rateSuffix}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="col-lg-5">
              <h2 className="font-display fw-bold h5 mb-3" style={{ color: '#0f3d21' }}>
                {t.owner.tractorAvailHeading}
              </h2>
              <form onSubmit={handleSaveTractorSettings} className="vts-card p-4">
                <div className="form-check form-switch mb-3">
                  <input
                    id="tractorAvailSwitch"
                    type="checkbox"
                    className="form-check-input"
                    checked={tractorSettings.isAvailable}
                    onChange={(e) =>
                      setTractorSettings((prev) => ({ ...prev, isAvailable: e.target.checked }))
                    }
                  />
                  <label htmlFor="tractorAvailSwitch" className="form-check-label fw-semibold">
                    {tractorSettings.isAvailable ? t.owner.availOnline : t.owner.pausedMaint}
                  </label>
                </div>

                <div className="mb-3">
                  <label htmlFor="tractorNote" className="form-label small fw-semibold">
                    {t.owner.publicNoteLabel}
                  </label>
                  <textarea
                    id="tractorNote"
                    rows={3}
                    className="form-control"
                    placeholder={t.owner.publicNotePlaceholder}
                    value={tractorSettings.availabilityNote}
                    onChange={(e) =>
                      setTractorSettings((prev) => ({
                        ...prev,
                        availabilityNote: e.target.value,
                      }))
                    }
                  />
                </div>

                <hr className="my-4" />

                <h3 className="font-display fw-bold h6 mb-1" style={{ color: '#0f3d21' }}>
                  {t.owner.careSettingsHeading}
                </h3>
                <p className="small text-secondary mb-3">{t.owner.careSettingsSub}</p>

                <div className="mb-3">
                  <label htmlFor="supportPhoneInput" className="form-label small fw-semibold">
                    {t.owner.supportPhoneLabel}
                  </label>
                  <input
                    id="supportPhoneInput"
                    type="tel"
                    inputMode="numeric"
                    maxLength={16}
                    className="form-control font-mono-num"
                    placeholder="9876543210"
                    value={tractorSettings.supportPhone}
                    onChange={(e) =>
                      setTractorSettings((prev) => ({
                        ...prev,
                        supportPhone: normalizeIndianMobile(e.target.value),
                      }))
                    }
                  />
                </div>

                <div className="mb-3">
                  <label htmlFor="supportWhatsAppInput" className="form-label small fw-semibold">
                    {t.owner.supportWhatsAppLabel}
                  </label>
                  <input
                    id="supportWhatsAppInput"
                    type="tel"
                    inputMode="numeric"
                    maxLength={16}
                    className="form-control font-mono-num"
                    placeholder="9876543210"
                    value={tractorSettings.supportWhatsApp}
                    onChange={(e) =>
                      setTractorSettings((prev) => ({
                        ...prev,
                        supportWhatsApp: normalizeIndianMobile(e.target.value),
                      }))
                    }
                  />
                </div>

                <div className="mb-3">
                  <label htmlFor="supportHoursInput" className="form-label small fw-semibold">
                    {t.owner.supportHoursLabel}
                  </label>
                  <input
                    id="supportHoursInput"
                    type="text"
                    maxLength={100}
                    className="form-control"
                    placeholder={t.owner.supportHoursPlaceholder}
                    value={tractorSettings.supportHours}
                    onChange={(e) =>
                      setTractorSettings((prev) => ({
                        ...prev,
                        supportHours: e.target.value,
                      }))
                    }
                  />
                </div>

                <button type="submit" className="btn vts-btn-primary w-100">
                  {t.owner.saveTractorBtn}
                </button>
              </form>
            </div>
          </div>
        ) : null}

        {!loading && activeTab === 'driver' ? (
          <div style={{ maxWidth: '640px' }}>
            <div className="vts-card p-4 p-md-5">
              <h2 className="font-display fw-bold h4 mb-1" style={{ color: '#0f3d21' }}>
                {t.owner.singleDriverTitle}
              </h2>
              <p className="text-secondary small mb-4">{t.owner.singleDriverSub}</p>

              <form onSubmit={handleSaveDriver} className="d-flex flex-column gap-3">
                <div>
                  <label htmlFor="drvName" className="form-label fw-semibold">
                    {t.owner.driverNameLabel}
                  </label>
                  <input
                    id="drvName"
                    type="text"
                    className="form-control"
                    placeholder="e.g. Suresh Yadav"
                    value={driverName}
                    onChange={(e) => setDriverName(e.target.value)}
                    required
                  />
                </div>

                <div>
                  <label htmlFor="drvMobile" className="form-label fw-semibold">
                    {t.owner.driverMobileLabel}
                  </label>
                  <input
                    id="drvMobile"
                    type="tel"
                    inputMode="numeric"
                    maxLength={16}
                    className="form-control font-mono-num"
                    placeholder="9876543210"
                    value={driverMobile}
                    onChange={(e) => setDriverMobile(normalizeIndianMobile(e.target.value))}
                    required
                  />
                </div>

                <div>
                  <label htmlFor="drvEmail" className="form-label fw-semibold">
                    {t.owner.driverEmailLabel}
                  </label>
                  <input
                    id="drvEmail"
                    type="email"
                    className="form-control"
                    placeholder="driver.name@gmail.com"
                    value={driverEmail}
                    onChange={(e) => setDriverEmail(e.target.value)}
                    required
                  />
                  <div className="form-text">{t.owner.driverEmailHelp}</div>
                </div>

                <div className="form-check form-switch">
                  <input
                    id="drvActive"
                    type="checkbox"
                    className="form-check-input"
                    checked={driverIsActive}
                    onChange={(e) => setDriverIsActive(e.target.checked)}
                  />
                  <label htmlFor="drvActive" className="form-check-label fw-semibold">
                    {driverIsActive ? t.owner.driverActive : t.owner.driverDisabled}
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={savingDriver}
                  className="btn vts-btn-primary btn-lg mt-2"
                >
                  {savingDriver
                    ? t.owner.saving
                    : driver
                    ? t.owner.updateDriverBtn
                    : t.owner.authorizeDriverBtn}
                </button>
              </form>
            </div>
          </div>
        ) : null}
        {!loading && activeTab === 'trash' ? (
          <div>
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3 mb-3">
              <div>
                <h2 className="font-display fw-bold h5 mb-1" style={{ color: '#0f3d21' }}>
                  {t.editDelete.recycleBinTitle}
                </h2>
                <p className="small text-secondary mb-0">{t.editDelete.recycleBinSub}</p>
              </div>
              <div className="d-flex flex-wrap gap-2">
                {(['ALL', 'booking', 'customer', 'payment'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setTrashFilter(kind)}
                    className={`btn btn-sm fw-semibold ${
                      trashFilter === kind ? 'btn-success' : 'btn-outline-secondary bg-white'
                    }`}
                  >
                    {kind === 'ALL'
                      ? t.editDelete.filterAll
                      : kind === 'booking'
                        ? t.editDelete.typeBooking
                        : kind === 'customer'
                          ? t.editDelete.typeCustomer
                          : t.editDelete.typePayment}
                  </button>
                ))}
              </div>
            </div>

            {(() => {
              const visibleTrash =
                trashFilter === 'ALL'
                  ? deletedRecords
                  : deletedRecords.filter((r) => r.entityType === trashFilter);

              if (visibleTrash.length === 0) {
                return (
                  <div className="vts-card p-5 text-center text-secondary">
                    <RotateCcw size={28} className="mb-2 opacity-50" />
                    <div>{t.editDelete.recycleBinEmpty}</div>
                  </div>
                );
              }

              return (
                <div className="d-flex flex-column gap-3">
                  {visibleTrash.map((rec) => {
                    const typeLabel =
                      rec.entityType === 'booking'
                        ? t.editDelete.typeBooking
                        : rec.entityType === 'customer'
                          ? t.editDelete.typeCustomer
                          : t.editDelete.typePayment;
                    const isConfirming = confirmPermanentDeleteId === rec._id;

                    return (
                      <div key={rec._id} className="vts-card p-3 p-md-4">
                        <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3">
                          <div>
                            <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                              <span
                                className="small fw-bold px-2 py-0 rounded-1"
                                style={{
                                  backgroundColor:
                                    rec.entityType === 'customer'
                                      ? '#fce8e6'
                                      : rec.entityType === 'payment'
                                        ? '#e6f4ea'
                                        : '#e8f0fe',
                                  color:
                                    rec.entityType === 'customer'
                                      ? '#b3261e'
                                      : rec.entityType === 'payment'
                                        ? '#137333'
                                        : '#1967d2',
                                }}
                              >
                                {typeLabel}
                              </span>
                              <span className="fw-bold" style={{ color: '#0f3d21' }}>
                                {rec.title}
                              </span>
                            </div>
                            <div className="small text-secondary">{rec.subtitle}</div>
                            <div className="small text-secondary mt-1">
                              {t.editDelete.deletedBy}:{' '}
                              <span className="fw-semibold text-dark">
                                {rec.deletedByName} (
                                {rec.deletedByRole === 'owner'
                                  ? t.owner.ownerLabel
                                  : t.owner.driverLabel}
                                )
                              </span>
                              {rec.deletedAtMs > 0
                                ? ` · ${formatDateIN(new Date(rec.deletedAtMs))} ${formatTimeIN(new Date(rec.deletedAtMs))}`
                                : ''}
                            </div>
                          </div>

                          <div className="d-flex flex-wrap align-items-center gap-2">
                            {rec.amount > 0 ? (
                              <div className="font-mono-num fw-bold fs-5 me-2 text-dark">
                                {formatINR(rec.amount)}
                              </div>
                            ) : null}

                            <button
                              type="button"
                              disabled={restoringTrashId === rec._id || clearingTrashId === rec._id}
                              onClick={() => void handleRestoreTrash(rec)}
                              className="btn btn-sm vts-btn-primary d-inline-flex align-items-center gap-1 fw-semibold"
                            >
                              <RotateCcw size={14} />
                              <span>
                                {restoringTrashId === rec._id
                                  ? t.editDelete.restoring
                                  : t.editDelete.restoreBtn}
                              </span>
                            </button>

                            {!isConfirming ? (
                              <button
                                type="button"
                                disabled={
                                  restoringTrashId === rec._id || clearingTrashId === rec._id
                                }
                                onClick={() => setConfirmPermanentDeleteId(rec._id)}
                                className="btn btn-sm btn-outline-danger d-inline-flex align-items-center gap-1"
                              >
                                <Trash2 size={14} />
                                <span>{t.editDelete.deleteForeverBtn}</span>
                              </button>
                            ) : null}
                          </div>
                        </div>

                        {isConfirming ? (
                          <div className="alert alert-danger py-2 px-3 mt-3 mb-0 d-flex flex-wrap justify-content-between align-items-center gap-2">
                            <span className="small fw-semibold">
                              {t.editDelete.confirmDeleteForever}
                            </span>
                            <div className="d-flex gap-2">
                              <button
                                type="button"
                                disabled={clearingTrashId === rec._id}
                                onClick={() => void handlePermanentDeleteTrash(rec._id)}
                                className="btn btn-sm btn-danger"
                              >
                                {clearingTrashId === rec._id
                                  ? t.editDelete.deleting
                                  : t.editDelete.deleteForeverBtn}
                              </button>
                              <button
                                type="button"
                                disabled={clearingTrashId === rec._id}
                                onClick={() => setConfirmPermanentDeleteId(null)}
                                className="btn btn-sm btn-outline-secondary bg-white"
                              >
                                {t.editDelete.cancel}
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        ) : null}
      </div>

      {editingBooking ? (
        <BookingEditModal
          booking={editingBooking}
          services={services}
          editorRole="owner"
          editorName={user?.name || 'Owner'}
          onClose={() => setEditingBooking(null)}
          onSaved={() => {
            setEditingBooking(null);
            setLastDeleted(null);
            setNotice(t.editDelete.bookingUpdated);
          }}
          onDeleted={(_deletedId, trashRecord) => {
            setEditingBooking(null);
            setLastDeleted(trashRecord);
            setNotice(t.editDelete.bookingDeleted);
          }}
        />
      ) : null}

      {printState ? (
        <PrintableStatement
          mode={printState.mode}
          customer={printState.customer}
          bookings={printState.bookings}
          payments={printState.payments}
          onClose={() => setPrintState(null)}
        />
      ) : null}
    </div>
  );
}
