import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase.ts';
import { getTodayISO, normalizeIndianMobile } from '../utils/format.ts';

export type BookingSource = 'ONLINE' | 'FIELD';
export type BookingStatus = 'Pending' | 'Approved' | 'In Progress' | 'Completed' | 'Cancelled';
export type PaymentStatus = 'Pending' | 'Partial' | 'Paid';
export type PaymentMode = 'Cash' | 'UPI';
export type SupportCategory = 'Booking Help' | 'Billing & Balance' | 'Tractor Arrival' | 'Other';
export type SupportRequestStatus = 'Open' | 'Resolved';

export interface TractorServiceDoc {
  _id: string;
  name: string;
  hourlyRate: number;
  description: string;
  isActive: boolean;
}

export interface TractorSettingsDoc {
  tractorModel: string;
  isAvailable: boolean;
  availabilityNote: string;
  supportPhone: string;
  supportWhatsApp: string;
  supportHours: string;
}

export interface SupportRequestDoc {
  _id: string;
  customerName: string;
  customerMobile: string;
  customerVillage: string;
  bookingCode: string;
  category: SupportCategory;
  message: string;
  status: SupportRequestStatus;
  ownerNote: string;
  createdAtMs: number;
  createdAt: string;
}

export interface DriverProfileDoc {
  name: string;
  mobile: string;
  email: string;
  isActive: boolean;
}

export interface CustomerDoc {
  _id: string;
  name: string;
  mobile: string;
  village: string;
  totalHours: number;
  totalBilled: number;
  totalPaid: number;
  outstandingBalance: number;
  createdAt: string;
}

export interface BookingDoc {
  _id: string;
  bookingCode: string;
  customerMobile: string;
  customerName: string;
  customerVillage: string;
  serviceId: string;
  serviceName: string;
  hourlyRateSnapshot: number;
  source: BookingSource;
  bookingDate: string;
  status: BookingStatus;
  workStartTimeMs: number;
  workEndTimeMs: number;
  stopwatchStartTimeMs: number;
  accumulatedSeconds: number;
  isTimerRunning: boolean;
  timerStopped: boolean;
  actualDurationSeconds: number;
  finalBillableMinutes: number;
  finalAmount: number;
  paidAmount: number;
  paymentStatus: PaymentStatus;
  createdAtMs: number;
  createdAt: string;
}

export interface PublicStatusBookingDoc {
  bookingCode: string;
  serviceName: string;
  bookingDate: string;
  status: BookingStatus;
  paidAmount: number;
  paymentStatus: PaymentStatus;
  createdAt: string;
  createdAtMs: number;
  bill?: {
    finalBillableMinutes: number;
    hourlyRate: number;
    finalAmount: number;
    paidAmount: number;
    pendingBalance: number;
    paymentStatus: PaymentStatus;
  };
}

export interface PaymentDoc {
  _id: string;
  customerMobile: string;
  customerName: string;
  bookingId: string;
  bookingCode: string;
  amount: number;
  paymentMode: PaymentMode;
  paymentDate: string;
  collectedByRole: 'owner' | 'driver';
  collectedByName: string;
  notes: string;
  createdAtMs: number;
}

export type DeletedEntityType = 'booking' | 'customer' | 'payment';

export interface DeletedCustomerSnapshot {
  name: string;
  mobile: string;
  village: string;
  totalHours: number;
  totalBilled: number;
  totalPaid: number;
  outstandingBalance: number;
}

export interface DeletedRecordDoc {
  _id: string;
  entityType: DeletedEntityType;
  originalId: string;
  title: string;
  subtitle: string;
  customerMobile: string;
  customerName: string;
  amount: number;
  deletedByRole: 'owner' | 'driver';
  deletedByName: string;
  deletedAtMs: number;
  deletedAt: string;
  customerData: Partial<DeletedCustomerSnapshot>;
  bookings: BookingDoc[];
  payments: PaymentDoc[];
}

export const DEFAULT_SERVICES: TractorServiceDoc[] = [
  {
    _id: 'ploughing',
    name: 'Ploughing',
    hourlyRate: 1000,
    description:
      'Deep primary soil tilling and furrow preparation with Massey Ferguson 7250 heavy-duty cultivator plough.',
    isActive: true,
  },
  {
    _id: 'rotavator',
    name: 'Rotavator',
    hourlyRate: 1000,
    description:
      'High-precision rotary tilling for fine seedbed preparation, weed pulverization, and moisture retention.',
    isActive: true,
  },
];

export const DEFAULT_TRACTOR_SETTINGS: TractorSettingsDoc = {
  tractorModel: 'Massey Ferguson 7250',
  isAvailable: true,
  availabilityNote: 'Ready for field bookings across local villages.',
  supportPhone: '',
  supportWhatsApp: '',
  supportHours: '6:00 AM – 9:00 PM (Daily)',
};

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function toTimestampMs(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (value && typeof value === 'object' && 'toMillis' in value && typeof (value as { toMillis: () => number }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function toIso(ms: number): string {
  return ms > 0 ? new Date(ms).toISOString() : new Date().toISOString();
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}_${Date.now()}_${rand}`;
}

function makeBookingCode(): string {
  const year = new Date().getFullYear();
  const suffix = `${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 4)}`
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '0')
    .slice(0, 6);
  return `VTS-${year}-${suffix}`;
}

function mapBookingDoc(id: string, data: Record<string, unknown>): BookingDoc {
  const createdAtMs = toTimestampMs(data.createdAt);
  return {
    _id: id,
    bookingCode: String(data.bookingCode ?? ''),
    customerMobile: String(data.customerMobile ?? ''),
    customerName: String(data.customerName ?? ''),
    customerVillage: String(data.customerVillage ?? ''),
    serviceId: String(data.serviceId ?? ''),
    serviceName: String(data.serviceName ?? ''),
    hourlyRateSnapshot: Number(data.hourlyRateSnapshot ?? 1000),
    source: data.source === 'FIELD' ? 'FIELD' : 'ONLINE',
    bookingDate: String(data.bookingDate ?? ''),
    status: (data.status as BookingStatus) ?? 'Pending',
    workStartTimeMs: Number(data.workStartTimeMs ?? 0),
    workEndTimeMs: Number(data.workEndTimeMs ?? 0),
    stopwatchStartTimeMs: Number(data.stopwatchStartTimeMs ?? 0),
    accumulatedSeconds: Number(data.accumulatedSeconds ?? 0),
    isTimerRunning: Boolean(data.isTimerRunning),
    timerStopped: Boolean(data.timerStopped),
    actualDurationSeconds: Number(data.actualDurationSeconds ?? 0),
    finalBillableMinutes: Number(data.finalBillableMinutes ?? 0),
    finalAmount: Number(data.finalAmount ?? 0),
    paidAmount: Number(data.paidAmount ?? 0),
    paymentStatus: (data.paymentStatus as PaymentStatus) ?? 'Pending',
    createdAtMs,
    createdAt: toIso(createdAtMs),
  };
}

function mapCustomerDoc(id: string, data: Record<string, unknown>): CustomerDoc {
  const createdAtMs = toTimestampMs(data.createdAt);
  return {
    _id: id,
    name: String(data.name ?? ''),
    mobile: String(data.mobile ?? id),
    village: String(data.village ?? ''),
    totalHours: Number(data.totalHours ?? 0),
    totalBilled: Number(data.totalBilled ?? 0),
    totalPaid: Number(data.totalPaid ?? 0),
    outstandingBalance: Number(data.outstandingBalance ?? 0),
    createdAt: toIso(createdAtMs),
  };
}

function mapPaymentDoc(id: string, data: Record<string, unknown>): PaymentDoc {
  return {
    _id: id,
    customerMobile: String(data.customerMobile ?? ''),
    customerName: String(data.customerName ?? ''),
    bookingId: String(data.bookingId ?? ''),
    bookingCode: String(data.bookingCode ?? ''),
    amount: Number(data.amount ?? 0),
    paymentMode: data.paymentMode === 'UPI' ? 'UPI' : 'Cash',
    paymentDate: String(data.paymentDate ?? getTodayISO()),
    collectedByRole: data.collectedByRole === 'driver' ? 'driver' : 'owner',
    collectedByName: String(data.collectedByName ?? 'Owner'),
    notes: String(data.notes ?? ''),
    createdAtMs: toTimestampMs(data.createdAt),
  };
}

function mapSupportRequestDoc(id: string, data: Record<string, unknown>): SupportRequestDoc {
  const createdAtMs = toTimestampMs(data.createdAt);
  const rawCategory = String(data.category ?? 'Other');
  const category: SupportCategory =
    rawCategory === 'Booking Help' ||
    rawCategory === 'Billing & Balance' ||
    rawCategory === 'Tractor Arrival'
      ? rawCategory
      : 'Other';
  return {
    _id: id,
    customerName: String(data.customerName ?? ''),
    customerMobile: String(data.customerMobile ?? ''),
    customerVillage: String(data.customerVillage ?? ''),
    bookingCode: String(data.bookingCode ?? ''),
    category,
    message: String(data.message ?? ''),
    status: data.status === 'Resolved' ? 'Resolved' : 'Open',
    ownerNote: String(data.ownerNote ?? ''),
    createdAtMs,
    createdAt: toIso(createdAtMs),
  };
}

// ============================================================================
// Public Catalog & Seeding
// ============================================================================

export async function fetchPublicCatalog(): Promise<{
  services: TractorServiceDoc[];
  tractor: TractorSettingsDoc;
}> {
  try {
    const [servicesSnap, settingsSnap] = await Promise.all([
      getDocs(query(collection(db, 'services'), where('isActive', '==', true), limit(20))),
      getDoc(doc(db, 'app_config', 'tractor_settings')),
    ]);

    const services: TractorServiceDoc[] = servicesSnap.empty
      ? DEFAULT_SERVICES
      : servicesSnap.docs
          .map((d) => {
            const raw = d.data();
            return {
              _id: d.id,
              name: String(raw.name ?? ''),
              hourlyRate: Number(raw.hourlyRate ?? 1000),
              description: String(raw.description ?? '').replace(/Massey Ferguson 745/gi, 'Massey Ferguson 7250'),
              isActive: Boolean(raw.isActive ?? true),
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name));

    const rawModel = settingsSnap.exists()
      ? String(settingsSnap.data().tractorModel ?? 'Massey Ferguson 7250')
      : 'Massey Ferguson 7250';
    const normalizedModel = rawModel.replace(/Massey Ferguson 745/gi, 'Massey Ferguson 7250');

    const tractor: TractorSettingsDoc = settingsSnap.exists()
      ? {
          tractorModel: normalizedModel,
          isAvailable: Boolean(settingsSnap.data().isAvailable ?? true),
          availabilityNote: String(settingsSnap.data().availabilityNote ?? ''),
          supportPhone: String(settingsSnap.data().supportPhone ?? ''),
          supportWhatsApp: String(settingsSnap.data().supportWhatsApp ?? ''),
          supportHours: String(
            settingsSnap.data().supportHours ?? DEFAULT_TRACTOR_SETTINGS.supportHours
          ),
        }
      : DEFAULT_TRACTOR_SETTINGS;

    return { services, tractor };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'services');
  }
}

export async function fetchAllServicesForStaff(): Promise<TractorServiceDoc[]> {
  try {
    const snap = await getDocs(query(collection(db, 'services'), limit(20)));
    if (snap.empty) return DEFAULT_SERVICES;
    return snap.docs
      .map((d) => {
        const raw = d.data();
        return {
          _id: d.id,
          name: String(raw.name ?? ''),
          hourlyRate: Number(raw.hourlyRate ?? 1000),
          description: String(raw.description ?? ''),
          isActive: Boolean(raw.isActive ?? true),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'services');
  }
}

export async function ensureOwnerCatalogSeeded(): Promise<void> {
  try {
    const settingsRef = doc(db, 'app_config', 'tractor_settings');
    const [settingsSnap, ploughSnap, rotaSnap] = await Promise.all([
      getDoc(settingsRef),
      getDoc(doc(db, 'services', 'ploughing')),
      getDoc(doc(db, 'services', 'rotavator')),
    ]);

    const batch = writeBatch(db);
    let dirty = false;

    if (!settingsSnap.exists()) {
      batch.set(settingsRef, {
        tractorModel: DEFAULT_TRACTOR_SETTINGS.tractorModel,
        isAvailable: DEFAULT_TRACTOR_SETTINGS.isAvailable,
        availabilityNote: DEFAULT_TRACTOR_SETTINGS.availabilityNote,
        supportPhone: DEFAULT_TRACTOR_SETTINGS.supportPhone,
        supportWhatsApp: DEFAULT_TRACTOR_SETTINGS.supportWhatsApp,
        supportHours: DEFAULT_TRACTOR_SETTINGS.supportHours,
        updatedAt: serverTimestamp(),
      });
      dirty = true;
    }

    if (!ploughSnap.exists()) {
      batch.set(doc(db, 'services', 'ploughing'), {
        name: DEFAULT_SERVICES[0].name,
        hourlyRate: DEFAULT_SERVICES[0].hourlyRate,
        description: DEFAULT_SERVICES[0].description,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      dirty = true;
    }

    if (!rotaSnap.exists()) {
      batch.set(doc(db, 'services', 'rotavator'), {
        name: DEFAULT_SERVICES[1].name,
        hourlyRate: DEFAULT_SERVICES[1].hourlyRate,
        description: DEFAULT_SERVICES[1].description,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      dirty = true;
    }

    if (dirty) {
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'services');
  }
}

// ============================================================================
// Public Customer Online Booking & Status Lookup (No Login Required)
// ============================================================================

export async function createOnlineBooking(input: {
  customerName: string;
  mobile: string;
  village: string;
  bookingDate: string;
  serviceId: string;
  serviceName: string;
  hourlyRateSnapshot: number;
}): Promise<{
  bookingCode: string;
  customerName: string;
  mobile: string;
  village: string;
  serviceName: string;
  hourlyRateSnapshot: number;
  bookingDate: string;
  status: string;
  tractorModel: string;
}> {
  const cleanMobile = normalizeIndianMobile(input.mobile);
  const cleanName = input.customerName.trim().slice(0, 120);
  const cleanVillage = input.village.trim().slice(0, 120);
  const cleanServiceId = input.serviceId.trim().slice(0, 80);
  const cleanServiceName = input.serviceName.trim().slice(0, 80);
  const cleanDate = input.bookingDate.trim().slice(0, 10);
  const rate = roundCurrency(input.hourlyRateSnapshot);

  if (!/^\d{10}$/.test(cleanMobile)) {
    throw new Error('Please enter a valid 10-digit mobile number.');
  }
  if (cleanName.length < 2) {
    throw new Error('Please enter your full name.');
  }
  if (cleanVillage.length < 2) {
    throw new Error('Please enter your village name.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    throw new Error('Please choose a valid booking date.');
  }

  const bookingId = makeDocId('bk');
  const bookingCode = makeBookingCode();

  try {
    const batch = writeBatch(db);
    const now = serverTimestamp();

    batch.set(doc(db, 'bookings', bookingId), {
      bookingCode,
      customerMobile: cleanMobile,
      customerName: cleanName,
      customerVillage: cleanVillage,
      serviceId: cleanServiceId,
      serviceName: cleanServiceName,
      hourlyRateSnapshot: rate,
      source: 'ONLINE',
      bookingDate: cleanDate,
      status: 'Pending',
      workStartTimeMs: 0,
      workEndTimeMs: 0,
      stopwatchStartTimeMs: 0,
      accumulatedSeconds: 0,
      isTimerRunning: false,
      timerStopped: false,
      actualDurationSeconds: 0,
      finalBillableMinutes: 0,
      finalAmount: 0,
      paidAmount: 0,
      paymentStatus: 'Pending',
      createdAt: now,
      updatedAt: now,
    });

    batch.set(doc(db, 'public_status', cleanMobile, 'bookings', bookingId), {
      bookingCode,
      mobile: cleanMobile,
      customerName: cleanName,
      customerVillage: cleanVillage,
      serviceName: cleanServiceName,
      hourlyRate: rate,
      bookingDate: cleanDate,
      status: 'Pending',
      finalBillableMinutes: 0,
      finalAmount: 0,
      paidAmount: 0,
      paymentStatus: 'Pending',
      createdAt: now,
      updatedAt: now,
    });

    await batch.commit();

    return {
      bookingCode,
      customerName: cleanName,
      mobile: cleanMobile,
      village: cleanVillage,
      serviceName: cleanServiceName,
      hourlyRateSnapshot: rate,
      bookingDate: cleanDate,
      status: 'Pending',
      tractorModel: 'Massey Ferguson 7250',
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `bookings/${bookingId}`);
  }
}

function mapPublicStatusSnapshot(
  cleanMobile: string,
  docs: Array<{ data: () => Record<string, unknown> }>
): {
  customer: { name: string; mobile: string; village: string };
  bookings: PublicStatusBookingDoc[];
} | null {
  if (docs.length === 0) return null;

  const mapped = docs
    .map((d) => {
      const raw = d.data();
      const createdAtMs = toTimestampMs(raw.createdAt);
      const status = (raw.status as BookingStatus) ?? 'Pending';
      const finalAmount = roundCurrency(Number(raw.finalAmount ?? 0));
      const paidAmount = roundCurrency(Number(raw.paidAmount ?? 0));
      const paymentStatus = (raw.paymentStatus as PaymentStatus) ?? 'Pending';
      const base: PublicStatusBookingDoc & { _name: string; _village: string } = {
        bookingCode: String(raw.bookingCode ?? ''),
        serviceName: String(raw.serviceName ?? ''),
        bookingDate: String(raw.bookingDate ?? ''),
        status,
        paidAmount,
        paymentStatus,
        createdAt: toIso(createdAtMs),
        createdAtMs,
        _name: String(raw.customerName ?? 'Farmer'),
        _village: String(raw.customerVillage ?? ''),
      };

      if (status === 'Completed') {
        base.bill = {
          finalBillableMinutes: Number(raw.finalBillableMinutes ?? 0),
          hourlyRate: Number(raw.hourlyRate ?? 1000),
          finalAmount,
          paidAmount,
          pendingBalance: roundCurrency(Math.max(0, finalAmount - paidAmount)),
          paymentStatus,
        };
      }
      return base;
    })
    .sort((a, b) => b.createdAtMs - a.createdAtMs);

  const latest = mapped[0];
  return {
    customer: {
      name: latest._name,
      mobile: cleanMobile,
      village: latest._village,
    },
    bookings: mapped.map(({ _name: _n, _village: _v, ...rest }) => rest),
  };
}

export async function fetchCustomerPublicStatus(mobileInput: string): Promise<{
  customer: { name: string; mobile: string; village: string };
  bookings: PublicStatusBookingDoc[];
} | null> {
  const cleanMobile = normalizeIndianMobile(mobileInput);
  if (!/^\d{10}$/.test(cleanMobile)) {
    throw new Error('Please enter a valid 10-digit mobile number.');
  }

  const path = `public_status/${cleanMobile}/bookings`;
  try {
    const q = query(
      collection(db, 'public_status', cleanMobile, 'bookings'),
      where('mobile', '==', cleanMobile),
      limit(50)
    );
    const snap = await getDocs(q);
    return mapPublicStatusSnapshot(cleanMobile, snap.docs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export function subscribeCustomerPublicStatus(
  mobileInput: string,
  onData: (
    data: {
      customer: { name: string; mobile: string; village: string };
      bookings: PublicStatusBookingDoc[];
    } | null
  ) => void,
  onError: (message: string) => void
): Unsubscribe {
  const cleanMobile = normalizeIndianMobile(mobileInput);
  const path = `public_status/${cleanMobile}/bookings`;
  const q = query(
    collection(db, 'public_status', cleanMobile, 'bookings'),
    where('mobile', '==', cleanMobile),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(mapPublicStatusSnapshot(cleanMobile, snap.docs));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped.message : 'Unable to sync account status.');
      }
    }
  );
}

// ============================================================================
// Real-Time Listeners (Live Cross-Device Sync)
// ============================================================================

export function subscribeDriverBookings(
  onData: (bookings: BookingDoc[]) => void,
  onError: (message: string) => void
): Unsubscribe {
  const path = 'bookings';
  const q = query(
    collection(db, 'bookings'),
    where('status', 'in', ['Pending', 'Approved', 'In Progress', 'Completed']),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapBookingDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped.message : 'Unable to sync bookings.');
      }
    }
  );
}

export function subscribeOwnerBookings(
  onData: (bookings: BookingDoc[]) => void,
  onError: (message: string) => void
): Unsubscribe {
  const path = 'bookings';
  const q = query(collection(db, 'bookings'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapBookingDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped.message : 'Unable to sync bookings.');
      }
    }
  );
}

export function subscribePendingBookingAlerts(
  onData: (bookings: BookingDoc[]) => void,
  onError: (message: string) => void
): Unsubscribe {
  const path = 'bookings';
  const q = query(
    collection(db, 'bookings'),
    where('status', 'in', ['Pending', 'Approved', 'In Progress']),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapBookingDoc(d.id, d.data() as Record<string, unknown>))
        .filter((b) => b.source === 'ONLINE' || b.status === 'Pending')
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped.message : 'Unable to listen for booking alerts.');
      }
    }
  );
}

export function subscribeOwnerCustomers(
  onData: (customers: CustomerDoc[]) => void,
  onError: (message: string) => void
): Unsubscribe {
  const path = 'customers';
  const q = query(collection(db, 'customers'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) =>
        mapCustomerDoc(d.id, d.data() as Record<string, unknown>)
      );
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped.message : 'Unable to sync customers.');
      }
    }
  );
}

export function subscribeOwnerPayments(
  onData: (payments: PaymentDoc[]) => void,
  onError: (message: string) => void
): Unsubscribe {
  const path = 'payments';
  const q = query(collection(db, 'payments'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapPaymentDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped.message : 'Unable to sync payments.');
      }
    }
  );
}

// ============================================================================
// Driver Field Operations
// ============================================================================

export async function lookupCustomerForDriver(
  mobileInput: string
): Promise<{ name: string; mobile: string; village: string } | null> {
  const cleanMobile = normalizeIndianMobile(mobileInput);
  if (!/^\d{10}$/.test(cleanMobile)) return null;
  const path = `customers/${cleanMobile}`;
  try {
    const snap = await getDoc(doc(db, 'customers', cleanMobile));
    if (!snap.exists()) return null;
    const raw = snap.data();
    return {
      name: String(raw.name ?? ''),
      mobile: cleanMobile,
      village: String(raw.village ?? ''),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function createFieldBooking(input: {
  customerName: string;
  mobile: string;
  village: string;
  serviceId: string;
  serviceName: string;
  hourlyRateSnapshot: number;
  startImmediately: boolean;
  existingBookings: BookingDoc[];
}): Promise<string> {
  const cleanMobile = normalizeIndianMobile(input.mobile);
  const cleanName = input.customerName.trim().slice(0, 120);
  const cleanVillage = input.village.trim().slice(0, 120);
  const cleanServiceId = input.serviceId.trim().slice(0, 80);
  const cleanServiceName = input.serviceName.trim().slice(0, 80);
  const rate = roundCurrency(input.hourlyRateSnapshot);

  if (!/^\d{10}$/.test(cleanMobile)) {
    throw new Error('Mobile number must be exactly 10 digits.');
  }
  if (cleanName.length < 2 || cleanVillage.length < 2) {
    throw new Error('Enter farmer name and village.');
  }

  if (input.startImmediately) {
    const running = input.existingBookings.find((b) => b.isTimerRunning);
    if (running) {
      throw new Error(
        `Stopwatch is already running on job ${running.bookingCode}. Pause or complete it before starting a new job on the Massey Ferguson 7250.`
      );
    }
  }

  const bookingId = makeDocId('bk');
  const bookingCode = makeBookingCode();
  const todayIso = getTodayISO();
  const nowMs = Date.now();
  const status: BookingStatus = input.startImmediately ? 'In Progress' : 'Approved';

  try {
    const custRef = doc(db, 'customers', cleanMobile);
    const custSnap = await getDoc(custRef);

    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    if (!custSnap.exists()) {
      batch.set(custRef, {
        name: cleanName,
        mobile: cleanMobile,
        village: cleanVillage,
        totalHours: 0,
        totalBilled: 0,
        totalPaid: 0,
        outstandingBalance: 0,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    } else {
      batch.update(custRef, {
        name: cleanName,
        village: cleanVillage,
        updatedAt: nowTs,
      });
    }

    batch.set(doc(db, 'bookings', bookingId), {
      bookingCode,
      customerMobile: cleanMobile,
      customerName: cleanName,
      customerVillage: cleanVillage,
      serviceId: cleanServiceId,
      serviceName: cleanServiceName,
      hourlyRateSnapshot: rate,
      source: 'FIELD',
      bookingDate: todayIso,
      status,
      workStartTimeMs: input.startImmediately ? nowMs : 0,
      workEndTimeMs: 0,
      stopwatchStartTimeMs: input.startImmediately ? nowMs : 0,
      accumulatedSeconds: 0,
      isTimerRunning: Boolean(input.startImmediately),
      timerStopped: false,
      actualDurationSeconds: 0,
      finalBillableMinutes: 0,
      finalAmount: 0,
      paidAmount: 0,
      paymentStatus: 'Pending',
      createdAt: nowTs,
      updatedAt: nowTs,
    });

    batch.set(doc(db, 'public_status', cleanMobile, 'bookings', bookingId), {
      bookingCode,
      mobile: cleanMobile,
      customerName: cleanName,
      customerVillage: cleanVillage,
      serviceName: cleanServiceName,
      hourlyRate: rate,
      bookingDate: todayIso,
      status,
      finalBillableMinutes: 0,
      finalAmount: 0,
      paidAmount: 0,
      paymentStatus: 'Pending',
      createdAt: nowTs,
      updatedAt: nowTs,
    });

    await batch.commit();
    return bookingId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `bookings/${bookingId}`);
  }
}

export async function startBookingTimer(
  booking: BookingDoc,
  allBookings: BookingDoc[]
): Promise<void> {
  if (booking.timerStopped || booking.status === 'Completed' || booking.status === 'Cancelled') {
    throw new Error('This booking can no longer be started.');
  }
  if (booking.isTimerRunning) return;

  const otherRunning = allBookings.find((b) => b._id !== booking._id && b.isTimerRunning);
  if (otherRunning) {
    throw new Error(
      `Massey Ferguson 7250 is currently running job ${otherRunning.bookingCode}. Pause or complete it first.`
    );
  }

  const nowMs = Date.now();
  try {
    const custRef = doc(db, 'customers', booking.customerMobile);
    const custSnap = await getDoc(custRef);
    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    if (!custSnap.exists()) {
      batch.set(custRef, {
        name: booking.customerName,
        mobile: booking.customerMobile,
        village: booking.customerVillage,
        totalHours: 0,
        totalBilled: 0,
        totalPaid: 0,
        outstandingBalance: 0,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    }

    batch.update(doc(db, 'bookings', booking._id), {
      status: 'In Progress',
      workStartTimeMs: booking.workStartTimeMs > 0 ? booking.workStartTimeMs : nowMs,
      stopwatchStartTimeMs: nowMs,
      accumulatedSeconds: booking.accumulatedSeconds || 0,
      isTimerRunning: true,
      updatedAt: nowTs,
    });

    batch.update(doc(db, 'public_status', booking.customerMobile, 'bookings', booking._id), {
      status: 'In Progress',
      updatedAt: nowTs,
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `bookings/${booking._id}`);
  }
}

export async function pauseBookingTimer(booking: BookingDoc): Promise<void> {
  if (!booking.isTimerRunning || booking.stopwatchStartTimeMs <= 0) {
    throw new Error('Stopwatch is not currently running.');
  }

  const elapsed = Math.max(0, Math.floor((Date.now() - booking.stopwatchStartTimeMs) / 1000));
  const nextAccumulated = (booking.accumulatedSeconds || 0) + elapsed;

  try {
    await updateDoc(doc(db, 'bookings', booking._id), {
      status: 'In Progress',
      workStartTimeMs: booking.workStartTimeMs,
      stopwatchStartTimeMs: 0,
      accumulatedSeconds: nextAccumulated,
      isTimerRunning: false,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `bookings/${booking._id}`);
  }
}

export async function completeBookingWork(
  booking: BookingDoc,
  options: { mode: 'auto' } | { mode: 'manual'; hours: number; minutes: number }
): Promise<BookingDoc> {
  if (booking.status !== 'In Progress') {
    throw new Error('Start the job first before completing it.');
  }

  const nowMs = Date.now();
  let totalSeconds = booking.accumulatedSeconds || 0;
  if (booking.isTimerRunning && booking.stopwatchStartTimeMs > 0) {
    totalSeconds += Math.max(0, Math.floor((nowMs - booking.stopwatchStartTimeMs) / 1000));
  }

  let finalBillableMinutes: number;
  let exactFinalAmount: number;

  if (options.mode === 'manual') {
    finalBillableMinutes = options.hours * 60 + options.minutes;
    if (finalBillableMinutes < 1) {
      throw new Error('Final billable duration must be at least 1 minute.');
    }
    exactFinalAmount = roundCurrency((finalBillableMinutes / 60) * booking.hourlyRateSnapshot);
  } else {
    const billableSeconds = Math.max(1, totalSeconds);
    finalBillableMinutes = Math.round((billableSeconds / 60) * 100) / 100;
    exactFinalAmount = roundCurrency((billableSeconds / 3600) * booking.hourlyRateSnapshot);
  }

  const addedHours = Math.round((finalBillableMinutes / 60) * 100) / 100;

  try {
    const custRef = doc(db, 'customers', booking.customerMobile);
    const [custSnap, custBookingsSnap, thisPublicSnap] = await Promise.all([
      getDoc(custRef),
      getDocs(
        query(
          collection(db, 'bookings'),
          where('customerMobile', '==', booking.customerMobile),
          limit(200)
        )
      ),
      getDoc(doc(db, 'public_status', booking.customerMobile, 'bookings', booking._id)),
    ]);

    const prevBilled = custSnap.exists() ? roundCurrency(Number(custSnap.data().totalBilled ?? 0)) : 0;
    const prevPaid = custSnap.exists() ? roundCurrency(Number(custSnap.data().totalPaid ?? 0)) : 0;
    const existingCustomerAdvance = roundCurrency(Math.max(0, prevPaid - prevBilled));

    // Preserve any advance already paid on this booking, and auto-apply this customer's own unused advance credit
    const alreadyOnThisBooking = roundCurrency(Math.max(0, booking.paidAmount || 0));
    let appliedPaid = alreadyOnThisBooking;
    let needed = roundCurrency(Math.max(0, exactFinalAmount - appliedPaid));

    const otherBookings = custBookingsSnap.docs
      .filter((d) => d.id !== booking._id)
      .map((d) => mapBookingDoc(d.id, d.data() as Record<string, unknown>))
      .filter((b) => b.status !== 'Cancelled')
      .sort((a, b) => a.createdAtMs - b.createdAtMs);

    const otherBookingTransfers: Array<{
      booking: BookingDoc;
      nextPaid: number;
      nextStatus: PaymentStatus;
    }> = [];

    if (needed > 0.009 && existingCustomerAdvance > 0.009) {
      const totalAssignedAcrossBookings = roundCurrency(
        alreadyOnThisBooking + otherBookings.reduce((s, b) => s + Math.max(0, b.paidAmount || 0), 0)
      );
      const unallocatedAdvance = roundCurrency(
        Math.max(0, Math.min(existingCustomerAdvance, prevPaid - totalAssignedAcrossBookings))
      );

      if (unallocatedAdvance > 0.009) {
        const fromUnallocated = roundCurrency(Math.min(needed, unallocatedAdvance));
        appliedPaid = roundCurrency(appliedPaid + fromUnallocated);
        needed = roundCurrency(Math.max(0, needed - fromUnallocated));
      }

      for (const other of otherBookings) {
        if (needed <= 0.009) break;
        const otherSurplus =
          other.status === 'Completed'
            ? roundCurrency(Math.max(0, (other.paidAmount || 0) - other.finalAmount))
            : roundCurrency(Math.max(0, other.paidAmount || 0));
        if (otherSurplus <= 0.009) continue;

        const transfer = roundCurrency(Math.min(needed, otherSurplus));
        const nextOtherPaid = roundCurrency(Math.max(0, (other.paidAmount || 0) - transfer));
        const nextOtherStatus: PaymentStatus =
          other.status === 'Completed'
            ? computePaymentStatusForAmounts(other.finalAmount, nextOtherPaid)
            : nextOtherPaid > 0.009
              ? 'Partial'
              : 'Pending';

        otherBookingTransfers.push({
          booking: other,
          nextPaid: nextOtherPaid,
          nextStatus: nextOtherStatus,
        });
        appliedPaid = roundCurrency(appliedPaid + transfer);
        needed = roundCurrency(Math.max(0, needed - transfer));
      }
    }

    const otherPublicSnaps =
      otherBookingTransfers.length > 0
        ? await Promise.all(
            otherBookingTransfers.map((item) =>
              getDoc(doc(db, 'public_status', item.booking.customerMobile, 'bookings', item.booking._id))
            )
          )
        : [];

    const nextPayStatus = computePaymentStatusForAmounts(exactFinalAmount, appliedPaid);

    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    batch.update(doc(db, 'bookings', booking._id), {
      status: 'Completed',
      workEndTimeMs: nowMs,
      stopwatchStartTimeMs: 0,
      accumulatedSeconds: totalSeconds,
      isTimerRunning: false,
      timerStopped: true,
      actualDurationSeconds: totalSeconds,
      finalBillableMinutes,
      finalAmount: exactFinalAmount,
      paidAmount: appliedPaid,
      paymentStatus: nextPayStatus,
      updatedAt: nowTs,
    });

    if (thisPublicSnap.exists()) {
      batch.update(doc(db, 'public_status', booking.customerMobile, 'bookings', booking._id), {
        status: 'Completed',
        finalBillableMinutes,
        finalAmount: exactFinalAmount,
        paidAmount: appliedPaid,
        paymentStatus: nextPayStatus,
        updatedAt: nowTs,
      });
    } else {
      batch.set(doc(db, 'public_status', booking.customerMobile, 'bookings', booking._id), {
        bookingCode: booking.bookingCode,
        mobile: booking.customerMobile,
        customerName: booking.customerName,
        customerVillage: booking.customerVillage,
        serviceName: booking.serviceName,
        hourlyRate: booking.hourlyRateSnapshot,
        bookingDate: booking.bookingDate,
        status: 'Completed',
        finalBillableMinutes,
        finalAmount: exactFinalAmount,
        paidAmount: appliedPaid,
        paymentStatus: nextPayStatus,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    }

    otherBookingTransfers.forEach((item, idx) => {
      batch.update(doc(db, 'bookings', item.booking._id), {
        paidAmount: item.nextPaid,
        paymentStatus: item.nextStatus,
        updatedAt: nowTs,
      });
      if (otherPublicSnaps[idx]?.exists()) {
        batch.update(
          doc(db, 'public_status', item.booking.customerMobile, 'bookings', item.booking._id),
          {
            paidAmount: item.nextPaid,
            paymentStatus: item.nextStatus,
            updatedAt: nowTs,
          }
        );
      }
    });

    if (!custSnap.exists()) {
      const nextDue = roundCurrency(Math.max(0, exactFinalAmount - appliedPaid));
      batch.set(custRef, {
        name: booking.customerName,
        mobile: booking.customerMobile,
        village: booking.customerVillage,
        totalHours: addedHours,
        totalBilled: exactFinalAmount,
        totalPaid: appliedPaid,
        outstandingBalance: nextDue,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    } else {
      const prev = custSnap.data();
      const nextHours = Math.round((Number(prev.totalHours ?? 0) + addedHours) * 100) / 100;
      const nextBilled = roundCurrency(prevBilled + exactFinalAmount);
      const nextDue = roundCurrency(Math.max(0, nextBilled - prevPaid));
      batch.update(custRef, {
        name: booking.customerName,
        village: booking.customerVillage,
        totalHours: nextHours,
        totalBilled: nextBilled,
        totalPaid: prevPaid,
        outstandingBalance: nextDue,
        updatedAt: nowTs,
      });
    }

    await batch.commit();

    return {
      ...booking,
      status: 'Completed',
      workEndTimeMs: nowMs,
      stopwatchStartTimeMs: 0,
      accumulatedSeconds: totalSeconds,
      isTimerRunning: false,
      timerStopped: true,
      actualDurationSeconds: totalSeconds,
      finalBillableMinutes,
      finalAmount: exactFinalAmount,
      paidAmount: appliedPaid,
      paymentStatus: nextPayStatus,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `bookings/${booking._id}`);
  }
}

export async function collectFieldPayment(input: {
  booking: BookingDoc;
  amount: number;
  paymentMode: PaymentMode;
  notes: string;
  collectorRole: 'owner' | 'driver';
  collectorName: string;
}): Promise<{ booking: BookingDoc; message: string }> {
  const { booking } = input;
  if (booking.status === 'Cancelled') {
    throw new Error('Cannot collect payment for a cancelled booking.');
  }

  const amount = roundCurrency(input.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) {
    throw new Error('Enter an amount greater than ₹0.');
  }

  const isCompleted = booking.status === 'Completed';
  const nextPaid = roundCurrency((booking.paidAmount || 0) + amount);
  const nextPayStatus: PaymentStatus = isCompleted
    ? computePaymentStatusForAmounts(booking.finalAmount, nextPaid)
    : 'Partial';

  const extraCredit = isCompleted
    ? roundCurrency(Math.max(0, nextPaid - booking.finalAmount))
    : nextPaid;

  const defaultNote = !isCompleted
    ? 'Advance payment collected before work'
    : extraCredit > 0.009
      ? 'Payment + advance credit collected on field'
      : nextPayStatus === 'Paid'
        ? 'Full payment collected on field by driver'
        : 'Partial payment collected on field by driver';

  const paymentId = makeDocId('pay');

  try {
    const custRef = doc(db, 'customers', booking.customerMobile);
    const publicRef = doc(db, 'public_status', booking.customerMobile, 'bookings', booking._id);
    const [custSnap, publicSnap] = await Promise.all([getDoc(custRef), getDoc(publicRef)]);

    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    if (!custSnap.exists()) {
      const billed = isCompleted ? booking.finalAmount : 0;
      const custDue = roundCurrency(Math.max(0, billed - nextPaid));
      batch.set(custRef, {
        name: booking.customerName,
        mobile: booking.customerMobile,
        village: booking.customerVillage,
        totalHours: isCompleted ? Math.round((booking.finalBillableMinutes / 60) * 100) / 100 : 0,
        totalBilled: billed,
        totalPaid: nextPaid,
        outstandingBalance: custDue,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    } else {
      const prev = custSnap.data();
      const totalBilled = roundCurrency(Number(prev.totalBilled ?? 0));
      const nextTotalPaid = roundCurrency(Number(prev.totalPaid ?? 0) + amount);
      const nextDue = roundCurrency(Math.max(0, totalBilled - nextTotalPaid));
      batch.update(custRef, {
        totalPaid: nextTotalPaid,
        outstandingBalance: nextDue,
        updatedAt: nowTs,
      });
    }

    batch.set(doc(db, 'payments', paymentId), {
      customerMobile: booking.customerMobile,
      customerName: booking.customerName,
      bookingId: booking._id,
      bookingCode: booking.bookingCode,
      amount,
      paymentMode: input.paymentMode,
      paymentDate: getTodayISO(),
      collectedByRole: input.collectorRole,
      collectedByName: (input.collectorName || 'Driver').trim().slice(0, 100),
      notes: (input.notes.trim() || defaultNote).slice(0, 300),
      createdAt: nowTs,
    });

    batch.update(doc(db, 'bookings', booking._id), {
      paidAmount: nextPaid,
      paymentStatus: nextPayStatus,
      updatedAt: nowTs,
    });

    if (publicSnap.exists()) {
      batch.update(publicRef, {
        paidAmount: nextPaid,
        paymentStatus: nextPayStatus,
        updatedAt: nowTs,
      });
    } else {
      batch.set(publicRef, {
        bookingCode: booking.bookingCode,
        mobile: booking.customerMobile,
        customerName: booking.customerName,
        customerVillage: booking.customerVillage,
        serviceName: booking.serviceName,
        hourlyRate: booking.hourlyRateSnapshot,
        bookingDate: booking.bookingDate,
        status: booking.status,
        finalBillableMinutes: booking.finalBillableMinutes,
        finalAmount: booking.finalAmount,
        paidAmount: nextPaid,
        paymentStatus: nextPayStatus,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    }

    await batch.commit();

    const message = !isCompleted
      ? `Advance of ₹${amount} recorded for ${booking.customerName} only. It will auto-apply when work completes.`
      : extraCredit > 0.009
        ? `Payment recorded! Extra ₹${extraCredit} saved as advance credit for ${booking.customerName} only.`
        : nextPayStatus === 'Paid'
          ? 'Full payment collected and synced across all dashboards.'
          : 'Partial payment collected. Remaining balance saved for later payment.';

    return {
      booking: {
        ...booking,
        paidAmount: nextPaid,
        paymentStatus: nextPayStatus,
      },
      message,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `payments/${paymentId}`);
  }
}

// ============================================================================
// Owner Management Operations
// ============================================================================

export async function updateBookingStatusByOwner(
  booking: BookingDoc,
  status: 'Approved' | 'Cancelled'
): Promise<void> {
  if (booking.status === 'Completed') {
    throw new Error('Completed bookings cannot be modified.');
  }
  if (status === 'Cancelled' && booking.isTimerRunning) {
    throw new Error('Cannot cancel a booking while its stopwatch is running.');
  }

  try {
    const custRef = doc(db, 'customers', booking.customerMobile);
    const custSnap = await getDoc(custRef);

    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    if (!custSnap.exists()) {
      batch.set(custRef, {
        name: booking.customerName,
        mobile: booking.customerMobile,
        village: booking.customerVillage,
        totalHours: 0,
        totalBilled: 0,
        totalPaid: 0,
        outstandingBalance: 0,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    }

    batch.update(doc(db, 'bookings', booking._id), {
      status,
      updatedAt: nowTs,
    });

    batch.update(doc(db, 'public_status', booking.customerMobile, 'bookings', booking._id), {
      status,
      updatedAt: nowTs,
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `bookings/${booking._id}`);
  }
}

export async function recordOwnerPayment(input: {
  customer: CustomerDoc;
  customerBookings: BookingDoc[];
  bookingId: string;
  amount: number;
  paymentMode: PaymentMode;
  paymentDate: string;
  notes: string;
  ownerName: string;
}): Promise<void> {
  const amount = roundCurrency(input.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) {
    throw new Error('Payment amount must be greater than ₹0.');
  }

  const nonCancelledBookings = input.customerBookings
    .filter((b) => b.status !== 'Cancelled')
    .sort((a, b) => a.createdAtMs - b.createdAtMs);
  const completedBookings = nonCancelledBookings.filter((b) => b.status === 'Completed');

  let targetBooking: BookingDoc | undefined;
  if (input.bookingId) {
    targetBooking = nonCancelledBookings.find((b) => b._id === input.bookingId);
    if (!targetBooking) {
      throw new Error('Selected booking is cancelled or does not belong to this customer.');
    }
  }

  const paymentId = makeDocId('pay');

  try {
    const custRef = doc(db, 'customers', input.customer.mobile);
    const custSnap = await getDoc(custRef);

    // Pre-compute booking allocations (including advance/overpayment strictly for this customer)
    const bookingUpdates = new Map<
      string,
      { booking: BookingDoc; nextPaid: number; nextStatus: PaymentStatus }
    >();

    if (targetBooking && targetBooking.status !== 'Completed') {
      const nextPaid = roundCurrency((targetBooking.paidAmount || 0) + amount);
      bookingUpdates.set(targetBooking._id, {
        booking: targetBooking,
        nextPaid,
        nextStatus: 'Partial',
      });
    } else {
      let pool = amount;
      const allocationQueue = targetBooking
        ? [targetBooking, ...completedBookings.filter((b) => b._id !== targetBooking!._id)]
        : completedBookings;

      for (const b of allocationQueue) {
        if (pool <= 0.009) break;
        const due = roundCurrency(Math.max(0, b.finalAmount - (b.paidAmount || 0)));
        if (due <= 0.009) continue;
        const apply = roundCurrency(Math.min(pool, due));
        const nextPaid = roundCurrency((b.paidAmount || 0) + apply);
        const nextStatus = computePaymentStatusForAmounts(b.finalAmount, nextPaid);
        pool = roundCurrency(pool - apply);
        bookingUpdates.set(b._id, { booking: b, nextPaid, nextStatus });
      }

      // Preserve any surplus advance strictly on this customer's booking so Customer Dashboard reflects exact credit
      if (pool > 0.009) {
        const surplusHost =
          targetBooking ??
          (completedBookings.length > 0
            ? completedBookings[completedBookings.length - 1]
            : nonCancelledBookings[nonCancelledBookings.length - 1]);
        if (surplusHost) {
          const existingUpdate = bookingUpdates.get(surplusHost._id);
          const curPaid = existingUpdate ? existingUpdate.nextPaid : surplusHost.paidAmount || 0;
          const nextPaid = roundCurrency(curPaid + pool);
          const nextStatus: PaymentStatus =
            surplusHost.status === 'Completed'
              ? computePaymentStatusForAmounts(surplusHost.finalAmount, nextPaid)
              : 'Partial';
          bookingUpdates.set(surplusHost._id, {
            booking: surplusHost,
            nextPaid,
            nextStatus,
          });
        }
      }
    }

    const updatesList = Array.from(bookingUpdates.values());
    const publicSnaps =
      updatesList.length > 0
        ? await Promise.all(
            updatesList.map((u) =>
              getDoc(doc(db, 'public_status', u.booking.customerMobile, 'bookings', u.booking._id))
            )
          )
        : [];

    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    const totalHours =
      Math.round(
        (completedBookings.reduce((sum, b) => sum + b.finalBillableMinutes, 0) / 60) * 100
      ) / 100;
    const totalBilled = roundCurrency(
      completedBookings.reduce((sum, b) => sum + b.finalAmount, 0)
    );
    const prevTotalPaid = custSnap.exists()
      ? roundCurrency(Number(custSnap.data().totalPaid ?? 0))
      : roundCurrency(input.customer.totalPaid);
    const nextTotalPaid = roundCurrency(prevTotalPaid + amount);
    const nextOutstanding = roundCurrency(Math.max(0, totalBilled - nextTotalPaid));

    if (!custSnap.exists()) {
      batch.set(custRef, {
        name: input.customer.name,
        mobile: input.customer.mobile,
        village: input.customer.village,
        totalHours,
        totalBilled,
        totalPaid: nextTotalPaid,
        outstandingBalance: nextOutstanding,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    } else {
      batch.update(custRef, {
        totalHours,
        totalBilled,
        totalPaid: nextTotalPaid,
        outstandingBalance: nextOutstanding,
        updatedAt: nowTs,
      });
    }

    batch.set(doc(db, 'payments', paymentId), {
      customerMobile: input.customer.mobile,
      customerName: input.customer.name,
      bookingId: targetBooking ? targetBooking._id : '',
      bookingCode: targetBooking ? targetBooking.bookingCode : '',
      amount,
      paymentMode: input.paymentMode,
      paymentDate: /^\d{4}-\d{2}-\d{2}$/.test(input.paymentDate) ? input.paymentDate : getTodayISO(),
      collectedByRole: 'owner',
      collectedByName: (input.ownerName || 'Owner').trim().slice(0, 100),
      notes: input.notes.trim().slice(0, 300),
      createdAt: nowTs,
    });

    updatesList.forEach((u, idx) => {
      batch.update(doc(db, 'bookings', u.booking._id), {
        paidAmount: u.nextPaid,
        paymentStatus: u.nextStatus,
        updatedAt: nowTs,
      });
      if (publicSnaps[idx]?.exists()) {
        batch.update(
          doc(db, 'public_status', u.booking.customerMobile, 'bookings', u.booking._id),
          {
            paidAmount: u.nextPaid,
            paymentStatus: u.nextStatus,
            updatedAt: nowTs,
          }
        );
      }
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `payments/${paymentId}`);
  }
}

export async function updateServiceByOwner(
  serviceId: string,
  updates: { hourlyRate: number; description: string; isActive?: boolean }
): Promise<void> {
  const rate = roundCurrency(updates.hourlyRate);
  if (rate < 1) {
    throw new Error('Hourly rate must be at least ₹1.');
  }
  const ref = doc(db, 'services', serviceId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const def = DEFAULT_SERVICES.find((s) => s._id === serviceId);
      await setDoc(ref, {
        name: def?.name ?? serviceId,
        hourlyRate: rate,
        description: updates.description.trim().slice(0, 400),
        isActive: updates.isActive ?? true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        hourlyRate: rate,
        description: updates.description.trim().slice(0, 400),
        isActive: updates.isActive ?? Boolean(snap.data().isActive ?? true),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `services/${serviceId}`);
  }
}

export async function saveTractorSettingsByOwner(input: {
  isAvailable: boolean;
  availabilityNote: string;
  supportPhone?: string;
  supportWhatsApp?: string;
  supportHours?: string;
}): Promise<void> {
  const ref = doc(db, 'app_config', 'tractor_settings');
  const cleanPhone = (input.supportPhone ?? '').replace(/\D/g, '').slice(-10);
  const cleanWhatsApp = (input.supportWhatsApp ?? '').replace(/\D/g, '').slice(-10);
  const cleanHours = (input.supportHours ?? DEFAULT_TRACTOR_SETTINGS.supportHours)
    .trim()
    .slice(0, 100);

  if (cleanPhone && cleanPhone.length !== 10) {
    throw new Error('Customer Care phone number must be 10 digits or left blank.');
  }
  if (cleanWhatsApp && cleanWhatsApp.length !== 10) {
    throw new Error('WhatsApp number must be 10 digits or left blank.');
  }

  try {
    await setDoc(ref, {
      tractorModel: 'Massey Ferguson 7250',
      isAvailable: Boolean(input.isAvailable),
      availabilityNote: input.availabilityNote.trim().slice(0, 250),
      supportPhone: cleanPhone,
      supportWhatsApp: cleanWhatsApp,
      supportHours: cleanHours || DEFAULT_TRACTOR_SETTINGS.supportHours,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'app_config/tractor_settings');
  }
}

// ============================================================================
// Customer Care & Support Requests
// ============================================================================

export async function createSupportRequest(input: {
  customerName: string;
  customerMobile: string;
  customerVillage: string;
  bookingCode?: string;
  category: SupportCategory;
  message: string;
}): Promise<{ requestId: string }> {
  const cleanName = input.customerName.trim().slice(0, 120);
  const cleanMobile = normalizeIndianMobile(input.customerMobile);
  const cleanVillage = input.customerVillage.trim().slice(0, 120);
  const cleanBookingCode = (input.bookingCode ?? '').trim().toUpperCase().slice(0, 24);
  const cleanMessage = input.message.trim().slice(0, 600);

  if (cleanName.length < 2) {
    throw new Error('Please enter your full name.');
  }
  if (!/^\d{10}$/.test(cleanMobile)) {
    throw new Error('Please enter a valid 10-digit mobile number.');
  }
  if (cleanVillage.length < 2) {
    throw new Error('Please enter your village name.');
  }
  if (cleanMessage.length < 3) {
    throw new Error('Please describe how we can help you.');
  }

  const requestId = makeDocId('sup');
  const now = serverTimestamp();

  try {
    await setDoc(doc(db, 'support_requests', requestId), {
      customerName: cleanName,
      customerMobile: cleanMobile,
      customerVillage: cleanVillage,
      bookingCode: cleanBookingCode,
      category: input.category,
      message: cleanMessage,
      status: 'Open',
      ownerNote: '',
      createdAt: now,
      updatedAt: now,
    });
    return { requestId };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `support_requests/${requestId}`);
  }
}

export function subscribeOwnerSupportRequests(
  onData: (requests: SupportRequestDoc[]) => void,
  onError: (message: string) => void
): Unsubscribe {
  const path = 'support_requests';
  const q = query(collection(db, 'support_requests'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapSupportRequestDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(
          wrapped instanceof Error ? wrapped.message : 'Unable to sync customer care requests.'
        );
      }
    }
  );
}

export async function updateSupportRequestByOwner(
  requestId: string,
  updates: { status: SupportRequestStatus; ownerNote: string }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'support_requests', requestId), {
      status: updates.status,
      ownerNote: updates.ownerNote.trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `support_requests/${requestId}`);
  }
}

export async function fetchDriverProfile(): Promise<DriverProfileDoc | null> {
  try {
    const snap = await getDoc(doc(db, 'app_config', 'driver_profile'));
    if (!snap.exists()) return null;
    const raw = snap.data();
    return {
      name: String(raw.name ?? ''),
      mobile: String(raw.mobile ?? ''),
      email: String(raw.email ?? ''),
      isActive: Boolean(raw.isActive ?? true),
    };
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
    const msg = err instanceof Error ? err.message : String(err);
    // Expected permission denied for non-owner/non-driver accounts or when driver_profile is not yet created
    if (
      code === 'permission-denied' ||
      code === 'firestore/permission-denied' ||
      msg.includes('Missing or insufficient permissions') ||
      msg.includes('permission-denied')
    ) {
      return null;
    }
    handleFirestoreError(err, OperationType.GET, 'app_config/driver_profile');
  }
}

export async function saveDriverProfileByOwner(input: {
  name: string;
  mobile: string;
  email: string;
  isActive: boolean;
}): Promise<DriverProfileDoc> {
  const cleanName = input.name.trim().slice(0, 100);
  const cleanMobile = normalizeIndianMobile(input.mobile);
  const cleanEmail = input.email.trim().toLowerCase().slice(0, 150);

  if (cleanName.length < 2) {
    throw new Error('Driver name must be at least 2 characters.');
  }
  if (!/^\d{10}$/.test(cleanMobile)) {
    throw new Error('Driver mobile number must be exactly 10 digits.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Enter a valid Google email address for the Driver.');
  }

  const ref = doc(db, 'app_config', 'driver_profile');
  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        name: cleanName,
        mobile: cleanMobile,
        email: cleanEmail,
        isActive: Boolean(input.isActive),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: cleanName,
        mobile: cleanMobile,
        email: cleanEmail,
        isActive: Boolean(input.isActive),
        updatedAt: serverTimestamp(),
      });
    }

    return {
      name: cleanName,
      mobile: cleanMobile,
      email: cleanEmail,
      isActive: Boolean(input.isActive),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'app_config/driver_profile');
  }
}

// ============================================================================
// Staff Edit & Delete Operations (Bookings, Customers, Payments)
// ============================================================================

function computePaymentStatusForAmounts(finalAmount: number, paidAmount: number): PaymentStatus {
  const cleanFinal = roundCurrency(Math.max(0, finalAmount));
  const cleanPaid = roundCurrency(Math.max(0, paidAmount));
  if (cleanFinal <= 0.009 || cleanPaid >= cleanFinal - 0.009) return 'Paid';
  if (cleanPaid > 0.009) return 'Partial';
  return 'Pending';
}

function reallocateCustomerBookings(
  customerBookings: BookingDoc[],
  customerPayments: Array<{ bookingId: string; amount: number }>
): Map<string, { paidAmount: number; paymentStatus: PaymentStatus }> {
  const active = customerBookings
    .filter((b) => b.status !== 'Cancelled')
    .sort((a, b) => a.createdAtMs - b.createdAtMs);
  const completed = active.filter((b) => b.status === 'Completed');
  const paidById = new Map<string, number>();
  const bookingById = new Map<string, BookingDoc>();

  for (const b of active) {
    paidById.set(b._id, 0);
    bookingById.set(b._id, b);
  }

  let accountPool = 0;
  let lastSurplusTargetId = '';

  for (const p of customerPayments) {
    const amt = roundCurrency(Math.max(0, p.amount));
    if (amt <= 0) continue;
    if (p.bookingId && bookingById.has(p.bookingId)) {
      const target = bookingById.get(p.bookingId)!;
      if (target.status === 'Completed') {
        const cur = paidById.get(p.bookingId) ?? 0;
        const room = roundCurrency(Math.max(0, target.finalAmount - cur));
        const direct = roundCurrency(Math.min(amt, room));
        paidById.set(p.bookingId, roundCurrency(cur + direct));
        const overflow = roundCurrency(amt - direct);
        if (overflow > 0.009) {
          accountPool = roundCurrency(accountPool + overflow);
          lastSurplusTargetId = target._id;
        }
      } else {
        // Payment recorded specifically as advance on a non-completed booking
        const cur = paidById.get(p.bookingId) ?? 0;
        paidById.set(p.bookingId, roundCurrency(cur + amt));
      }
    } else {
      accountPool = roundCurrency(accountPool + amt);
    }
  }

  // First cover any remaining dues on completed bookings (oldest first)
  for (const b of completed) {
    if (accountPool <= 0.009) break;
    const cur = paidById.get(b._id) ?? 0;
    const due = roundCurrency(Math.max(0, b.finalAmount - cur));
    if (due <= 0.009) continue;
    const apply = roundCurrency(Math.min(accountPool, due));
    paidById.set(b._id, roundCurrency(cur + apply));
    accountPool = roundCurrency(accountPool - apply);
  }

  // Preserve remaining advance credit strictly on this customer's booking
  if (accountPool > 0.009 && active.length > 0) {
    const hostId =
      (lastSurplusTargetId && bookingById.has(lastSurplusTargetId) ? lastSurplusTargetId : '') ||
      (completed.length > 0 ? completed[completed.length - 1]._id : active[active.length - 1]._id);
    const cur = paidById.get(hostId) ?? 0;
    paidById.set(hostId, roundCurrency(cur + accountPool));
  }

  const result = new Map<string, { paidAmount: number; paymentStatus: PaymentStatus }>();
  for (const b of active) {
    const paid = roundCurrency(paidById.get(b._id) ?? 0);
    const paymentStatus: PaymentStatus =
      b.status === 'Completed'
        ? computePaymentStatusForAmounts(b.finalAmount, paid)
        : paid > 0.009
          ? 'Partial'
          : 'Pending';
    result.set(b._id, { paidAmount: paid, paymentStatus });
  }
  return result;
}

export async function editBookingByStaff(input: {
  booking: BookingDoc;
  customerName: string;
  customerMobile: string;
  customerVillage: string;
  serviceId: string;
  serviceName: string;
  hourlyRateSnapshot: number;
  bookingDate: string;
  finalBillableMinutes?: number;
  finalAmount?: number;
  paidAmount?: number;
  editorRole: 'owner' | 'driver';
  editorName: string;
}): Promise<BookingDoc> {
  const { booking } = input;
  const cleanName = input.customerName.trim().slice(0, 120);
  const cleanMobile = normalizeIndianMobile(input.customerMobile);
  const cleanVillage = input.customerVillage.trim().slice(0, 120);
  const cleanServiceId = input.serviceId.trim().slice(0, 80);
  const cleanServiceName = input.serviceName.trim().slice(0, 80);
  const cleanDate = input.bookingDate.trim().slice(0, 10);
  const rate = roundCurrency(input.hourlyRateSnapshot);

  if (cleanName.length < 2) {
    throw new Error('Farmer name must be at least 2 characters.');
  }
  if (!/^\d{10}$/.test(cleanMobile)) {
    throw new Error('Mobile number must be exactly 10 digits.');
  }
  if (cleanVillage.length < 2) {
    throw new Error('Village name must be at least 2 characters.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    throw new Error('Please choose a valid booking date.');
  }
  if (!Number.isFinite(rate) || rate < 1 || rate > 100000) {
    throw new Error('Hourly rate must be at least ₹1.');
  }

  const isCompleted = booking.status === 'Completed';
  const canEditPaid = booking.status !== 'Cancelled';
  const nextMinutes = isCompleted
    ? Math.round((input.finalBillableMinutes ?? booking.finalBillableMinutes) * 100) / 100
    : booking.finalBillableMinutes;
  const nextFinalAmount = isCompleted
    ? roundCurrency(input.finalAmount ?? booking.finalAmount)
    : booking.finalAmount;
  const nextPaidAmount = canEditPaid
    ? roundCurrency(input.paidAmount ?? booking.paidAmount)
    : booking.paidAmount;

  if (isCompleted) {
    if (!Number.isFinite(nextMinutes) || nextMinutes < 1 || nextMinutes > 6000) {
      throw new Error('Working time must be at least 1 minute.');
    }
    if (!Number.isFinite(nextFinalAmount) || nextFinalAmount < 0 || nextFinalAmount > 10000000) {
      throw new Error('Enter a valid total bill amount (₹0 or more).');
    }
  }
  if (canEditPaid) {
    if (!Number.isFinite(nextPaidAmount) || nextPaidAmount < 0 || nextPaidAmount > 10000000) {
      throw new Error('Enter a valid paid / advance amount (₹0 or more).');
    }
  }

  const cleanPaid = canEditPaid ? roundCurrency(nextPaidAmount) : booking.paidAmount;
  const nextPayStatus: PaymentStatus = isCompleted
    ? computePaymentStatusForAmounts(nextFinalAmount, cleanPaid)
    : canEditPaid
      ? cleanPaid > 0.009
        ? 'Partial'
        : 'Pending'
      : booking.paymentStatus;

  const oldMobile = booking.customerMobile;
  const mobileChanged = cleanMobile !== oldMobile;

  try {
    const [
      oldPublicSnap,
      newPublicSnap,
      linkedPaySnap,
      oldCustSnap,
      newCustSnap,
      oldCustBookingsSnap,
      oldCustPaymentsSnap,
      newCustBookingsSnap,
      newCustPaymentsSnap,
    ] = await Promise.all([
      getDoc(doc(db, 'public_status', oldMobile, 'bookings', booking._id)),
      mobileChanged
        ? getDoc(doc(db, 'public_status', cleanMobile, 'bookings', booking._id))
        : Promise.resolve(null),
      getDocs(query(collection(db, 'payments'), where('bookingId', '==', booking._id), limit(50))),
      getDoc(doc(db, 'customers', oldMobile)),
      mobileChanged ? getDoc(doc(db, 'customers', cleanMobile)) : Promise.resolve(null),
      getDocs(query(collection(db, 'bookings'), where('customerMobile', '==', oldMobile), limit(200))),
      getDocs(query(collection(db, 'payments'), where('customerMobile', '==', oldMobile), limit(200))),
      mobileChanged
        ? getDocs(query(collection(db, 'bookings'), where('customerMobile', '==', cleanMobile), limit(200)))
        : Promise.resolve(null),
      mobileChanged
        ? getDocs(query(collection(db, 'payments'), where('customerMobile', '==', cleanMobile), limit(200)))
        : Promise.resolve(null),
    ]);

    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    // 1. Update booking document
    batch.update(doc(db, 'bookings', booking._id), {
      customerName: cleanName,
      customerMobile: cleanMobile,
      customerVillage: cleanVillage,
      serviceId: cleanServiceId,
      serviceName: cleanServiceName,
      hourlyRateSnapshot: rate,
      bookingDate: cleanDate,
      finalBillableMinutes: nextMinutes,
      finalAmount: nextFinalAmount,
      paidAmount: cleanPaid,
      paymentStatus: nextPayStatus,
      updatedAt: nowTs,
    });

    // 2. Sync /public_status mirror
    if (mobileChanged) {
      if (oldPublicSnap.exists()) {
        batch.delete(doc(db, 'public_status', oldMobile, 'bookings', booking._id));
      }
      if (newPublicSnap && newPublicSnap.exists()) {
        batch.update(doc(db, 'public_status', cleanMobile, 'bookings', booking._id), {
          customerName: cleanName,
          customerVillage: cleanVillage,
          serviceName: cleanServiceName,
          hourlyRate: rate,
          bookingDate: cleanDate,
          status: booking.status,
          finalBillableMinutes: nextMinutes,
          finalAmount: nextFinalAmount,
          paidAmount: cleanPaid,
          paymentStatus: nextPayStatus,
          updatedAt: nowTs,
        });
      } else {
        batch.set(doc(db, 'public_status', cleanMobile, 'bookings', booking._id), {
          bookingCode: booking.bookingCode,
          mobile: cleanMobile,
          customerName: cleanName,
          customerVillage: cleanVillage,
          serviceName: cleanServiceName,
          hourlyRate: rate,
          bookingDate: cleanDate,
          status: booking.status,
          finalBillableMinutes: nextMinutes,
          finalAmount: nextFinalAmount,
          paidAmount: cleanPaid,
          paymentStatus: nextPayStatus,
          createdAt: nowTs,
          updatedAt: nowTs,
        });
      }
    } else if (oldPublicSnap.exists()) {
      batch.update(doc(db, 'public_status', oldMobile, 'bookings', booking._id), {
        customerName: cleanName,
        customerVillage: cleanVillage,
        serviceName: cleanServiceName,
        hourlyRate: rate,
        bookingDate: cleanDate,
        finalBillableMinutes: nextMinutes,
        finalAmount: nextFinalAmount,
        paidAmount: cleanPaid,
        paymentStatus: nextPayStatus,
        updatedAt: nowTs,
      });
    } else {
      batch.set(doc(db, 'public_status', cleanMobile, 'bookings', booking._id), {
        bookingCode: booking.bookingCode,
        mobile: cleanMobile,
        customerName: cleanName,
        customerVillage: cleanVillage,
        serviceName: cleanServiceName,
        hourlyRate: rate,
        bookingDate: cleanDate,
        status: booking.status,
        finalBillableMinutes: nextMinutes,
        finalAmount: nextFinalAmount,
        paidAmount: cleanPaid,
        paymentStatus: nextPayStatus,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    }

    // 3. Reconcile linked payments if paidAmount/advance or customer identity changed
    const linkedPayments = linkedPaySnap.docs
      .map((d) => mapPaymentDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);

    const paymentDeltaMap = new Map<string, { deleted?: boolean; nextAmount: number; mobile: string }>();
    for (const p of linkedPayments) {
      paymentDeltaMap.set(p._id, { nextAmount: p.amount, mobile: cleanMobile });
    }

    let createdPaymentAmount = 0;

    if (canEditPaid) {
      const linkedTotal = roundCurrency(linkedPayments.reduce((s, p) => s + p.amount, 0));
      const diff = roundCurrency(cleanPaid - linkedTotal);

      if (cleanPaid <= 0.009) {
        for (const p of linkedPayments) {
          batch.delete(doc(db, 'payments', p._id));
          paymentDeltaMap.set(p._id, { deleted: true, nextAmount: 0, mobile: cleanMobile });
        }
      } else if (Math.abs(diff) > 0.009) {
        if (linkedPayments.length === 0 && diff > 0) {
          const newPayId = makeDocId('pay');
          createdPaymentAmount = diff;
          batch.set(doc(db, 'payments', newPayId), {
            customerMobile: cleanMobile,
            customerName: cleanName,
            bookingId: booking._id,
            bookingCode: booking.bookingCode,
            amount: diff,
            paymentMode: 'Cash',
            paymentDate: getTodayISO(),
            collectedByRole: input.editorRole,
            collectedByName: (input.editorName || 'Staff').trim().slice(0, 100),
            notes: isCompleted
              ? cleanPaid > nextFinalAmount + 0.009
                ? 'Payment + advance credit updated via Edit'
                : 'Payment corrected via Edit'
              : 'Advance payment recorded via Edit',
            createdAt: nowTs,
          });
        } else if (diff > 0) {
          const latest = linkedPayments[0];
          const updatedAmt = roundCurrency(latest.amount + diff);
          batch.update(doc(db, 'payments', latest._id), {
            customerMobile: cleanMobile,
            customerName: cleanName,
            amount: updatedAmt,
          });
          paymentDeltaMap.set(latest._id, { nextAmount: updatedAmt, mobile: cleanMobile });
          for (const other of linkedPayments.slice(1)) {
            if (mobileChanged || cleanName !== other.customerName) {
              batch.update(doc(db, 'payments', other._id), {
                customerMobile: cleanMobile,
                customerName: cleanName,
              });
            }
          }
        } else {
          let toReduce = roundCurrency(Math.abs(diff));
          for (const p of linkedPayments) {
            if (toReduce <= 0.009) {
              if (mobileChanged || cleanName !== p.customerName) {
                batch.update(doc(db, 'payments', p._id), {
                  customerMobile: cleanMobile,
                  customerName: cleanName,
                });
              }
              continue;
            }
            if (p.amount <= toReduce + 0.009) {
              toReduce = roundCurrency(Math.max(0, toReduce - p.amount));
              batch.delete(doc(db, 'payments', p._id));
              paymentDeltaMap.set(p._id, { deleted: true, nextAmount: 0, mobile: cleanMobile });
            } else {
              const reducedAmt = roundCurrency(p.amount - toReduce);
              toReduce = 0;
              batch.update(doc(db, 'payments', p._id), {
                customerMobile: cleanMobile,
                customerName: cleanName,
                amount: reducedAmt,
              });
              paymentDeltaMap.set(p._id, { nextAmount: reducedAmt, mobile: cleanMobile });
            }
          }
        }
      } else if (mobileChanged || cleanName !== booking.customerName) {
        for (const p of linkedPayments) {
          batch.update(doc(db, 'payments', p._id), {
            customerMobile: cleanMobile,
            customerName: cleanName,
          });
        }
      }
    } else if (mobileChanged || cleanName !== booking.customerName) {
      for (const p of linkedPayments) {
        batch.update(doc(db, 'payments', p._id), {
          customerMobile: cleanMobile,
          customerName: cleanName,
        });
      }
    }

    // 4. Recompute and update customer ledger(s)
    const updatedBooking: BookingDoc = {
      ...booking,
      customerName: cleanName,
      customerMobile: cleanMobile,
      customerVillage: cleanVillage,
      serviceId: cleanServiceId,
      serviceName: cleanServiceName,
      hourlyRateSnapshot: rate,
      bookingDate: cleanDate,
      finalBillableMinutes: nextMinutes,
      finalAmount: nextFinalAmount,
      paidAmount: cleanPaid,
      paymentStatus: nextPayStatus,
    };

    const computeLedger = (
      bDocs: BookingDoc[],
      pDocs: Array<{ _id: string; amount: number }>
    ) => {
      const completed = bDocs.filter((b) => b.status === 'Completed');
      const totalHours =
        Math.round(
          (completed.reduce((s, b) => s + (b.finalBillableMinutes || 0), 0) / 60) * 100
        ) / 100;
      const totalBilled = roundCurrency(
        completed.reduce((s, b) => s + (b.finalAmount || 0), 0)
      );
      const totalPaid = roundCurrency(pDocs.reduce((s, p) => s + (p.amount || 0), 0));
      const outstandingBalance = roundCurrency(Math.max(0, totalBilled - totalPaid));
      return { totalHours, totalBilled, totalPaid, outstandingBalance };
    };

    if (!mobileChanged) {
      const bList = oldCustBookingsSnap.docs.map((d) =>
        d.id === booking._id
          ? updatedBooking
          : mapBookingDoc(d.id, d.data() as Record<string, unknown>)
      );
      const pList: Array<{ _id: string; amount: number }> = [];
      for (const d of oldCustPaymentsSnap.docs) {
        const delta = paymentDeltaMap.get(d.id);
        if (delta?.deleted) continue;
        pList.push({
          _id: d.id,
          amount: delta ? delta.nextAmount : Number(d.data().amount ?? 0),
        });
      }
      if (createdPaymentAmount > 0) {
        pList.push({ _id: 'new', amount: createdPaymentAmount });
      }
      const stats = computeLedger(bList, pList);
      if (oldCustSnap.exists()) {
        batch.update(doc(db, 'customers', cleanMobile), {
          name: cleanName,
          village: cleanVillage,
          ...stats,
          updatedAt: nowTs,
        });
      } else {
        batch.set(doc(db, 'customers', cleanMobile), {
          name: cleanName,
          mobile: cleanMobile,
          village: cleanVillage,
          ...stats,
          createdAt: nowTs,
          updatedAt: nowTs,
        });
      }
    } else {
      // Old customer ledger (without this booking & without moved linked payments)
      if (oldCustSnap.exists()) {
        const oldBList = oldCustBookingsSnap.docs
          .filter((d) => d.id !== booking._id)
          .map((d) => mapBookingDoc(d.id, d.data() as Record<string, unknown>));
        const oldPList = oldCustPaymentsSnap.docs
          .filter((d) => !paymentDeltaMap.has(d.id))
          .map((d) => ({ _id: d.id, amount: Number(d.data().amount ?? 0) }));
        const oldStats = computeLedger(oldBList, oldPList);
        batch.update(doc(db, 'customers', oldMobile), {
          ...oldStats,
          updatedAt: nowTs,
        });
      }

      // New customer ledger (with this booking & moved/created payments)
      const newBList = [
        ...(newCustBookingsSnap?.docs ?? [])
          .filter((d) => d.id !== booking._id)
          .map((d) => mapBookingDoc(d.id, d.data() as Record<string, unknown>)),
        updatedBooking,
      ];
      const newPList: Array<{ _id: string; amount: number }> = (newCustPaymentsSnap?.docs ?? [])
        .filter((d) => !paymentDeltaMap.has(d.id))
        .map((d) => ({ _id: d.id, amount: Number(d.data().amount ?? 0) }));
      for (const [pid, delta] of paymentDeltaMap.entries()) {
        if (!delta.deleted && delta.nextAmount > 0) {
          newPList.push({ _id: pid, amount: delta.nextAmount });
        }
      }
      if (createdPaymentAmount > 0) {
        newPList.push({ _id: 'new', amount: createdPaymentAmount });
      }
      const newStats = computeLedger(newBList, newPList);
      if (newCustSnap && newCustSnap.exists()) {
        batch.update(doc(db, 'customers', cleanMobile), {
          name: cleanName,
          village: cleanVillage,
          ...newStats,
          updatedAt: nowTs,
        });
      } else {
        batch.set(doc(db, 'customers', cleanMobile), {
          name: cleanName,
          mobile: cleanMobile,
          village: cleanVillage,
          ...newStats,
          createdAt: nowTs,
          updatedAt: nowTs,
        });
      }
    }

    await batch.commit();
    return updatedBooking;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `bookings/${booking._id}`);
  }
}

function serializeBookingForTrash(b: BookingDoc): Record<string, unknown> {
  return {
    _id: b._id,
    bookingCode: b.bookingCode,
    customerMobile: b.customerMobile,
    customerName: b.customerName,
    customerVillage: b.customerVillage,
    serviceId: b.serviceId,
    serviceName: b.serviceName,
    hourlyRateSnapshot: roundCurrency(b.hourlyRateSnapshot),
    source: b.source,
    bookingDate: b.bookingDate,
    status: b.status,
    workStartTimeMs: Number(b.workStartTimeMs || 0),
    workEndTimeMs: Number(b.workEndTimeMs || 0),
    stopwatchStartTimeMs: 0,
    accumulatedSeconds: Number(b.accumulatedSeconds || 0),
    isTimerRunning: false,
    timerStopped: Boolean(b.timerStopped),
    actualDurationSeconds: Number(b.actualDurationSeconds || 0),
    finalBillableMinutes: Number(b.finalBillableMinutes || 0),
    finalAmount: roundCurrency(b.finalAmount || 0),
    paidAmount: roundCurrency(b.paidAmount || 0),
    paymentStatus: b.paymentStatus,
    createdAtMs: Number(b.createdAtMs || Date.now()),
  };
}

function serializePaymentForTrash(p: PaymentDoc): Record<string, unknown> {
  return {
    _id: p._id,
    customerMobile: p.customerMobile,
    customerName: p.customerName,
    bookingId: p.bookingId || '',
    bookingCode: p.bookingCode || '',
    amount: roundCurrency(p.amount),
    paymentMode: p.paymentMode,
    paymentDate: p.paymentDate,
    collectedByRole: p.collectedByRole,
    collectedByName: (p.collectedByName || 'Staff').slice(0, 100),
    notes: (p.notes || '').slice(0, 300),
    createdAtMs: Number(p.createdAtMs || Date.now()),
  };
}

function mapDeletedRecordDoc(id: string, data: Record<string, unknown>): DeletedRecordDoc {
  const deletedAtMs = toTimestampMs(data.deletedAt);
  const rawType = String(data.entityType ?? 'booking');
  const entityType: DeletedEntityType =
    rawType === 'customer' || rawType === 'payment' ? rawType : 'booking';

  const rawBookings = Array.isArray(data.bookings) ? data.bookings : [];
  const bookings: BookingDoc[] = rawBookings
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => mapBookingDoc(String(item._id ?? makeDocId('bk')), item));

  const rawPayments = Array.isArray(data.payments) ? data.payments : [];
  const payments: PaymentDoc[] = rawPayments
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => mapPaymentDoc(String(item._id ?? makeDocId('pay')), item));

  const rawCust =
    data.customerData && typeof data.customerData === 'object'
      ? (data.customerData as Record<string, unknown>)
      : {};
  const customerData: Partial<DeletedCustomerSnapshot> = rawCust.mobile
    ? {
        name: String(rawCust.name ?? ''),
        mobile: String(rawCust.mobile ?? ''),
        village: String(rawCust.village ?? ''),
        totalHours: Number(rawCust.totalHours ?? 0),
        totalBilled: Number(rawCust.totalBilled ?? 0),
        totalPaid: Number(rawCust.totalPaid ?? 0),
        outstandingBalance: Number(rawCust.outstandingBalance ?? 0),
      }
    : {};

  return {
    _id: id,
    entityType,
    originalId: String(data.originalId ?? ''),
    title: String(data.title ?? ''),
    subtitle: String(data.subtitle ?? ''),
    customerMobile: String(data.customerMobile ?? ''),
    customerName: String(data.customerName ?? ''),
    amount: Number(data.amount ?? 0),
    deletedByRole: data.deletedByRole === 'driver' ? 'driver' : 'owner',
    deletedByName: String(data.deletedByName ?? 'Staff'),
    deletedAtMs,
    deletedAt: toIso(deletedAtMs),
    customerData,
    bookings,
    payments,
  };
}

export async function deleteBookingByStaff(
  booking: BookingDoc,
  actor?: { role: 'owner' | 'driver'; name: string }
): Promise<DeletedRecordDoc> {
  if (booking.isTimerRunning) {
    throw new Error('Pause the live timer first before deleting this booking.');
  }

  try {
    const [publicSnap, linkedPaySnap, custSnap, custBookingsSnap, custPaymentsSnap] =
      await Promise.all([
        getDoc(doc(db, 'public_status', booking.customerMobile, 'bookings', booking._id)),
        getDocs(query(collection(db, 'payments'), where('bookingId', '==', booking._id), limit(50))),
        getDoc(doc(db, 'customers', booking.customerMobile)),
        getDocs(
          query(
            collection(db, 'bookings'),
            where('customerMobile', '==', booking.customerMobile),
            limit(200)
          )
        ),
        getDocs(
          query(
            collection(db, 'payments'),
            where('customerMobile', '==', booking.customerMobile),
            limit(200)
          )
        ),
      ]);

    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    batch.delete(doc(db, 'bookings', booking._id));
    if (publicSnap.exists()) {
      batch.delete(doc(db, 'public_status', booking.customerMobile, 'bookings', booking._id));
    }

    const deletedPaymentIds = new Set<string>();
    const linkedPaymentDocs: PaymentDoc[] = [];
    for (const pDoc of linkedPaySnap.docs) {
      batch.delete(doc(db, 'payments', pDoc.id));
      deletedPaymentIds.add(pDoc.id);
      linkedPaymentDocs.push(mapPaymentDoc(pDoc.id, pDoc.data() as Record<string, unknown>));
    }

    // Save recovery snapshot in Recycle Bin (/deleted_records)
    const trashId = makeDocId('del');
    const deletedByRole: 'owner' | 'driver' = actor?.role === 'driver' ? 'driver' : 'owner';
    const deletedByName = (actor?.name || (deletedByRole === 'driver' ? 'Driver' : 'Owner'))
      .trim()
      .slice(0, 100);
    const title = `${booking.bookingCode} · ${booking.customerName}`.slice(0, 160);
    const subtitle = `${booking.serviceName} · ${booking.bookingDate} · ${booking.customerVillage}`.slice(
      0,
      240
    );
    const recordAmount = roundCurrency(
      booking.status === 'Completed' ? booking.finalAmount : booking.paidAmount || 0
    );

    batch.set(doc(db, 'deleted_records', trashId), {
      entityType: 'booking',
      originalId: booking._id,
      title,
      subtitle,
      customerMobile: booking.customerMobile,
      customerName: booking.customerName.slice(0, 120),
      amount: recordAmount,
      deletedByRole,
      deletedByName,
      deletedAt: nowTs,
      customerData: {},
      bookings: [serializeBookingForTrash(booking)],
      payments: linkedPaymentDocs.slice(0, 150).map(serializePaymentForTrash),
    });

    if (custSnap.exists()) {
      const remainingBookings = custBookingsSnap.docs
        .filter((d) => d.id !== booking._id)
        .map((d) => mapBookingDoc(d.id, d.data() as Record<string, unknown>));
      const remainingCompleted = remainingBookings.filter((b) => b.status === 'Completed');
      const remainingPayments = custPaymentsSnap.docs
        .filter((d) => !deletedPaymentIds.has(d.id))
        .map((d) => Number(d.data().amount ?? 0));

      const totalHours =
        Math.round(
          (remainingCompleted.reduce((s, b) => s + (b.finalBillableMinutes || 0), 0) / 60) * 100
        ) / 100;
      const totalBilled = roundCurrency(
        remainingCompleted.reduce((s, b) => s + (b.finalAmount || 0), 0)
      );
      const totalPaid = roundCurrency(remainingPayments.reduce((s, amt) => s + amt, 0));
      const outstandingBalance = roundCurrency(Math.max(0, totalBilled - totalPaid));

      batch.update(doc(db, 'customers', booking.customerMobile), {
        totalHours,
        totalBilled,
        totalPaid,
        outstandingBalance,
        updatedAt: nowTs,
      });
    }

    await batch.commit();

    const nowMs = Date.now();
    return {
      _id: trashId,
      entityType: 'booking',
      originalId: booking._id,
      title,
      subtitle,
      customerMobile: booking.customerMobile,
      customerName: booking.customerName,
      amount: recordAmount,
      deletedByRole,
      deletedByName,
      deletedAtMs: nowMs,
      deletedAt: toIso(nowMs),
      customerData: {},
      bookings: [booking],
      payments: linkedPaymentDocs,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `bookings/${booking._id}`);
  }
}

export async function editCustomerByOwner(input: {
  oldMobile: string;
  name: string;
  mobile: string;
  village: string;
}): Promise<string> {
  const cleanName = input.name.trim().slice(0, 120);
  const cleanMobile = normalizeIndianMobile(input.mobile);
  const cleanVillage = input.village.trim().slice(0, 120);
  const oldMobile = normalizeIndianMobile(input.oldMobile);

  if (cleanName.length < 2) {
    throw new Error('Customer name must be at least 2 characters.');
  }
  if (!/^\d{10}$/.test(cleanMobile)) {
    throw new Error('Mobile number must be exactly 10 digits.');
  }
  if (cleanVillage.length < 2) {
    throw new Error('Village name must be at least 2 characters.');
  }

  const mobileChanged = cleanMobile !== oldMobile;

  try {
    const [oldCustSnap, targetCustSnap, oldBookingsSnap, oldPaymentsSnap] = await Promise.all([
      getDoc(doc(db, 'customers', oldMobile)),
      mobileChanged ? getDoc(doc(db, 'customers', cleanMobile)) : Promise.resolve(null),
      getDocs(query(collection(db, 'bookings'), where('customerMobile', '==', oldMobile), limit(120))),
      getDocs(query(collection(db, 'payments'), where('customerMobile', '==', oldMobile), limit(120))),
    ]);

    if (mobileChanged && targetCustSnap && targetCustSnap.exists()) {
      throw new Error(`Another customer with mobile ${cleanMobile} already exists.`);
    }

    const publicSnaps = await Promise.all(
      oldBookingsSnap.docs.map((bDoc) =>
        getDoc(doc(db, 'public_status', oldMobile, 'bookings', bDoc.id))
      )
    );

    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    const mappedBookings = oldBookingsSnap.docs.map((d) =>
      mapBookingDoc(d.id, d.data() as Record<string, unknown>)
    );
    const completed = mappedBookings.filter((b) => b.status === 'Completed');
    const totalHours =
      Math.round((completed.reduce((s, b) => s + (b.finalBillableMinutes || 0), 0) / 60) * 100) /
      100;
    const totalBilled = roundCurrency(completed.reduce((s, b) => s + (b.finalAmount || 0), 0));
    const totalPaid = roundCurrency(
      oldPaymentsSnap.docs.reduce((s, d) => s + Number(d.data().amount ?? 0), 0)
    );
    const outstandingBalance = roundCurrency(Math.max(0, totalBilled - totalPaid));

    if (mobileChanged) {
      if (oldCustSnap.exists()) {
        batch.delete(doc(db, 'customers', oldMobile));
      }
      batch.set(doc(db, 'customers', cleanMobile), {
        name: cleanName,
        mobile: cleanMobile,
        village: cleanVillage,
        totalHours,
        totalBilled,
        totalPaid,
        outstandingBalance,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    } else if (oldCustSnap.exists()) {
      batch.update(doc(db, 'customers', cleanMobile), {
        name: cleanName,
        village: cleanVillage,
        totalHours,
        totalBilled,
        totalPaid,
        outstandingBalance,
        updatedAt: nowTs,
      });
    } else {
      batch.set(doc(db, 'customers', cleanMobile), {
        name: cleanName,
        mobile: cleanMobile,
        village: cleanVillage,
        totalHours,
        totalBilled,
        totalPaid,
        outstandingBalance,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    }

    oldBookingsSnap.docs.forEach((bDoc, idx) => {
      const b = mappedBookings[idx];
      batch.update(doc(db, 'bookings', b._id), {
        customerName: cleanName,
        customerMobile: cleanMobile,
        customerVillage: cleanVillage,
        updatedAt: nowTs,
      });

      const pubSnap = publicSnaps[idx];
      if (mobileChanged) {
        if (pubSnap.exists()) {
          batch.delete(doc(db, 'public_status', oldMobile, 'bookings', b._id));
        }
        batch.set(doc(db, 'public_status', cleanMobile, 'bookings', b._id), {
          bookingCode: b.bookingCode,
          mobile: cleanMobile,
          customerName: cleanName,
          customerVillage: cleanVillage,
          serviceName: b.serviceName,
          hourlyRate: b.hourlyRateSnapshot,
          bookingDate: b.bookingDate,
          status: b.status,
          finalBillableMinutes: b.finalBillableMinutes,
          finalAmount: b.finalAmount,
          paidAmount: b.paidAmount,
          paymentStatus: b.paymentStatus,
          createdAt: nowTs,
          updatedAt: nowTs,
        });
      } else if (pubSnap.exists()) {
        batch.update(doc(db, 'public_status', cleanMobile, 'bookings', b._id), {
          customerName: cleanName,
          customerVillage: cleanVillage,
          updatedAt: nowTs,
        });
      }
    });

    for (const pDoc of oldPaymentsSnap.docs) {
      batch.update(doc(db, 'payments', pDoc.id), {
        customerMobile: cleanMobile,
        customerName: cleanName,
      });
    }

    await batch.commit();
    return cleanMobile;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `customers/${oldMobile}`);
  }
}

export async function deleteCustomerByOwner(
  mobileInput: string,
  actor?: { name: string }
): Promise<DeletedRecordDoc> {
  const cleanMobile = normalizeIndianMobile(mobileInput);
  if (!/^\d{10}$/.test(cleanMobile)) {
    throw new Error('Invalid customer mobile number.');
  }

  try {
    const [custSnap, bookingsSnap, paymentsSnap, publicSnap] = await Promise.all([
      getDoc(doc(db, 'customers', cleanMobile)),
      getDocs(query(collection(db, 'bookings'), where('customerMobile', '==', cleanMobile), limit(150))),
      getDocs(query(collection(db, 'payments'), where('customerMobile', '==', cleanMobile), limit(150))),
      getDocs(
        query(
          collection(db, 'public_status', cleanMobile, 'bookings'),
          where('mobile', '==', cleanMobile),
          limit(150)
        )
      ),
    ]);

    const running = bookingsSnap.docs.find((d) => Boolean(d.data().isTimerRunning));
    if (running) {
      throw new Error('Pause or stop the active stopwatch for this customer before deleting.');
    }

    const mappedBookings = bookingsSnap.docs.map((d) =>
      mapBookingDoc(d.id, d.data() as Record<string, unknown>)
    );
    const mappedPayments = paymentsSnap.docs.map((d) =>
      mapPaymentDoc(d.id, d.data() as Record<string, unknown>)
    );

    const custDataObj: DeletedCustomerSnapshot = custSnap.exists()
      ? {
          name: String(custSnap.data().name ?? mappedBookings[0]?.customerName ?? 'Farmer').slice(0, 120),
          mobile: cleanMobile,
          village: String(custSnap.data().village ?? mappedBookings[0]?.customerVillage ?? 'Village').slice(
            0,
            120
          ),
          totalHours: Number(custSnap.data().totalHours ?? 0),
          totalBilled: roundCurrency(Number(custSnap.data().totalBilled ?? 0)),
          totalPaid: roundCurrency(Number(custSnap.data().totalPaid ?? 0)),
          outstandingBalance: roundCurrency(Number(custSnap.data().outstandingBalance ?? 0)),
        }
      : {
          name: (mappedBookings[0]?.customerName ?? 'Farmer').slice(0, 120),
          mobile: cleanMobile,
          village: (mappedBookings[0]?.customerVillage ?? 'Village').slice(0, 120),
          totalHours: 0,
          totalBilled: roundCurrency(
            mappedBookings
              .filter((b) => b.status === 'Completed')
              .reduce((s, b) => s + (b.finalAmount || 0), 0)
          ),
          totalPaid: roundCurrency(mappedPayments.reduce((s, p) => s + (p.amount || 0), 0)),
          outstandingBalance: 0,
        };

    const trashId = makeDocId('del');
    const deletedByName = (actor?.name || 'Owner').trim().slice(0, 100);
    const title = `${custDataObj.name} (${cleanMobile})`.slice(0, 160);
    const subtitle = `${custDataObj.village} · ${mappedBookings.length} bookings · ${mappedPayments.length} payments`.slice(
      0,
      240
    );

    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    batch.set(doc(db, 'deleted_records', trashId), {
      entityType: 'customer',
      originalId: cleanMobile,
      title,
      subtitle,
      customerMobile: cleanMobile,
      customerName: custDataObj.name,
      amount: roundCurrency(Math.max(custDataObj.totalBilled, custDataObj.totalPaid)),
      deletedByRole: 'owner',
      deletedByName,
      deletedAt: nowTs,
      customerData: custDataObj,
      bookings: mappedBookings.slice(0, 150).map(serializeBookingForTrash),
      payments: mappedPayments.slice(0, 150).map(serializePaymentForTrash),
    });

    if (custSnap.exists()) {
      batch.delete(doc(db, 'customers', cleanMobile));
    }
    for (const bDoc of bookingsSnap.docs) {
      batch.delete(doc(db, 'bookings', bDoc.id));
    }
    for (const pDoc of paymentsSnap.docs) {
      batch.delete(doc(db, 'payments', pDoc.id));
    }
    for (const pubDoc of publicSnap.docs) {
      batch.delete(doc(db, 'public_status', cleanMobile, 'bookings', pubDoc.id));
    }

    await batch.commit();

    const nowMs = Date.now();
    return {
      _id: trashId,
      entityType: 'customer',
      originalId: cleanMobile,
      title,
      subtitle,
      customerMobile: cleanMobile,
      customerName: custDataObj.name,
      amount: roundCurrency(Math.max(custDataObj.totalBilled, custDataObj.totalPaid)),
      deletedByRole: 'owner',
      deletedByName,
      deletedAtMs: nowMs,
      deletedAt: toIso(nowMs),
      customerData: custDataObj,
      bookings: mappedBookings,
      payments: mappedPayments,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `customers/${cleanMobile}`);
  }
}

export async function editPaymentByOwner(input: {
  payment: PaymentDoc;
  customer: CustomerDoc;
  customerBookings: BookingDoc[];
  customerPayments: PaymentDoc[];
  amount: number;
  paymentMode: PaymentMode;
  paymentDate: string;
  notes: string;
}): Promise<void> {
  const nextAmount = roundCurrency(input.amount);
  if (!Number.isFinite(nextAmount) || nextAmount <= 0 || nextAmount > 10000000) {
    throw new Error('Payment amount must be greater than ₹0.');
  }
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(input.paymentDate)
    ? input.paymentDate
    : input.payment.paymentDate;
  const cleanNotes = input.notes.trim().slice(0, 300);

  const activeBookings = input.customerBookings.filter((b) => b.status !== 'Cancelled');
  const completedBookings = activeBookings.filter((b) => b.status === 'Completed');
  const nextPaymentsList = input.customerPayments.map((p) =>
    p._id === input.payment._id ? { ...p, amount: nextAmount } : p
  );
  const allocation = reallocateCustomerBookings(activeBookings, nextPaymentsList);

  try {
    const [custSnap, ...publicSnaps] = await Promise.all([
      getDoc(doc(db, 'customers', input.customer.mobile)),
      ...activeBookings.map((b) =>
        getDoc(doc(db, 'public_status', b.customerMobile, 'bookings', b._id))
      ),
    ]);

    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    batch.update(doc(db, 'payments', input.payment._id), {
      amount: nextAmount,
      paymentMode: input.paymentMode,
      paymentDate: cleanDate,
      notes: cleanNotes,
    });

    activeBookings.forEach((b, idx) => {
      const next = allocation.get(b._id);
      if (!next) return;
      if (
        Math.abs(next.paidAmount - (b.paidAmount || 0)) > 0.009 ||
        next.paymentStatus !== b.paymentStatus
      ) {
        batch.update(doc(db, 'bookings', b._id), {
          paidAmount: next.paidAmount,
          paymentStatus: next.paymentStatus,
          updatedAt: nowTs,
        });
        if (publicSnaps[idx]?.exists()) {
          batch.update(doc(db, 'public_status', b.customerMobile, 'bookings', b._id), {
            paidAmount: next.paidAmount,
            paymentStatus: next.paymentStatus,
            updatedAt: nowTs,
          });
        }
      }
    });

    const totalHours =
      Math.round(
        (completedBookings.reduce((s, b) => s + (b.finalBillableMinutes || 0), 0) / 60) * 100
      ) / 100;
    const totalBilled = roundCurrency(
      completedBookings.reduce((s, b) => s + (b.finalAmount || 0), 0)
    );
    const totalPaid = roundCurrency(nextPaymentsList.reduce((s, p) => s + p.amount, 0));
    const outstandingBalance = roundCurrency(Math.max(0, totalBilled - totalPaid));

    if (custSnap.exists()) {
      batch.update(doc(db, 'customers', input.customer.mobile), {
        totalHours,
        totalBilled,
        totalPaid,
        outstandingBalance,
        updatedAt: nowTs,
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `payments/${input.payment._id}`);
  }
}

export async function deletePaymentByOwner(input: {
  payment: PaymentDoc;
  customer: CustomerDoc;
  customerBookings: BookingDoc[];
  customerPayments: PaymentDoc[];
  deletedByName?: string;
}): Promise<DeletedRecordDoc> {
  const activeBookings = input.customerBookings.filter((b) => b.status !== 'Cancelled');
  const completedBookings = activeBookings.filter((b) => b.status === 'Completed');
  const remainingPayments = input.customerPayments.filter((p) => p._id !== input.payment._id);
  const allocation = reallocateCustomerBookings(activeBookings, remainingPayments);

  try {
    const [custSnap, ...publicSnaps] = await Promise.all([
      getDoc(doc(db, 'customers', input.customer.mobile)),
      ...activeBookings.map((b) =>
        getDoc(doc(db, 'public_status', b.customerMobile, 'bookings', b._id))
      ),
    ]);

    const trashId = makeDocId('del');
    const deletedByName = (input.deletedByName || 'Owner').trim().slice(0, 100);
    const title = `₹${input.payment.amount} (${input.payment.paymentMode}) · ${input.customer.name}`.slice(
      0,
      160
    );
    const subtitle = `${input.payment.paymentDate}${input.payment.bookingCode ? ` · ${input.payment.bookingCode}` : ''}${input.payment.notes ? ` · ${input.payment.notes}` : ''}`.slice(
      0,
      240
    );

    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    batch.set(doc(db, 'deleted_records', trashId), {
      entityType: 'payment',
      originalId: input.payment._id,
      title,
      subtitle,
      customerMobile: input.customer.mobile,
      customerName: input.customer.name.slice(0, 120),
      amount: roundCurrency(input.payment.amount),
      deletedByRole: 'owner',
      deletedByName,
      deletedAt: nowTs,
      customerData: {},
      bookings: [],
      payments: [serializePaymentForTrash(input.payment)],
    });

    batch.delete(doc(db, 'payments', input.payment._id));

    activeBookings.forEach((b, idx) => {
      const next = allocation.get(b._id);
      if (!next) return;
      if (
        Math.abs(next.paidAmount - (b.paidAmount || 0)) > 0.009 ||
        next.paymentStatus !== b.paymentStatus
      ) {
        batch.update(doc(db, 'bookings', b._id), {
          paidAmount: next.paidAmount,
          paymentStatus: next.paymentStatus,
          updatedAt: nowTs,
        });
        if (publicSnaps[idx]?.exists()) {
          batch.update(doc(db, 'public_status', b.customerMobile, 'bookings', b._id), {
            paidAmount: next.paidAmount,
            paymentStatus: next.paymentStatus,
            updatedAt: nowTs,
          });
        }
      }
    });

    const totalHours =
      Math.round(
        (completedBookings.reduce((s, b) => s + (b.finalBillableMinutes || 0), 0) / 60) * 100
      ) / 100;
    const totalBilled = roundCurrency(
      completedBookings.reduce((s, b) => s + (b.finalAmount || 0), 0)
    );
    const totalPaid = roundCurrency(remainingPayments.reduce((s, p) => s + p.amount, 0));
    const outstandingBalance = roundCurrency(Math.max(0, totalBilled - totalPaid));

    if (custSnap.exists()) {
      batch.update(doc(db, 'customers', input.customer.mobile), {
        totalHours,
        totalBilled,
        totalPaid,
        outstandingBalance,
        updatedAt: nowTs,
      });
    }

    await batch.commit();

    const nowMs = Date.now();
    return {
      _id: trashId,
      entityType: 'payment',
      originalId: input.payment._id,
      title,
      subtitle,
      customerMobile: input.customer.mobile,
      customerName: input.customer.name,
      amount: roundCurrency(input.payment.amount),
      deletedByRole: 'owner',
      deletedByName,
      deletedAtMs: nowMs,
      deletedAt: toIso(nowMs),
      customerData: {},
      bookings: [],
      payments: [input.payment],
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `payments/${input.payment._id}`);
  }
}

// ============================================================================
// Recycle Bin (Subscribe, Restore, Permanent Clear)
// ============================================================================

export function subscribeDeletedRecords(
  role: 'owner' | 'driver',
  onData: (records: DeletedRecordDoc[]) => void,
  onError: (message: string) => void
): Unsubscribe {
  const path = 'deleted_records';
  const q =
    role === 'owner'
      ? query(collection(db, 'deleted_records'), limit(100))
      : query(collection(db, 'deleted_records'), where('entityType', '==', 'booking'), limit(50));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapDeletedRecordDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.deletedAtMs - a.deletedAtMs);
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped.message : 'Unable to sync Recycle Bin.');
      }
    }
  );
}

export async function restoreDeletedRecord(record: DeletedRecordDoc): Promise<void> {
  const mobile = normalizeIndianMobile(record.customerMobile);
  if (!/^\d{10}$/.test(mobile)) {
    throw new Error('Backup record has an invalid customer mobile number.');
  }

  try {
    const [custSnap, existingBookingsSnap, existingPaymentsSnap] = await Promise.all([
      getDoc(doc(db, 'customers', mobile)),
      getDocs(query(collection(db, 'bookings'), where('customerMobile', '==', mobile), limit(200))),
      getDocs(query(collection(db, 'payments'), where('customerMobile', '==', mobile), limit(200))),
    ]);

    const existingBookings = existingBookingsSnap.docs.map((d) =>
      mapBookingDoc(d.id, d.data() as Record<string, unknown>)
    );
    const existingPayments = existingPaymentsSnap.docs.map((d) =>
      mapPaymentDoc(d.id, d.data() as Record<string, unknown>)
    );
    const existingBookingIds = new Set(existingBookings.map((b) => b._id));
    const existingPaymentIds = new Set(existingPayments.map((p) => p._id));

    const bookingsToRestore = record.bookings.filter((b) => !existingBookingIds.has(b._id));
    const restorePubSnaps = await Promise.all(
      bookingsToRestore.map((b) =>
        getDoc(doc(db, 'public_status', mobile, 'bookings', b._id))
      )
    );

    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    const restoredBookings: BookingDoc[] = [];
    const restoredPayments: PaymentDoc[] = [];

    const validStatuses: BookingStatus[] = [
      'Pending',
      'Approved',
      'In Progress',
      'Completed',
      'Cancelled',
    ];
    const validPayStatuses: PaymentStatus[] = ['Pending', 'Partial', 'Paid'];

    // 1. Recreate bookings & public_status mirrors (for booking or customer restore)
    bookingsToRestore.forEach((b, idx) => {
      const safeName = (b.customerName || record.customerName || 'Farmer').trim();
      const customerName = (safeName.length >= 2 ? safeName : 'Farmer').slice(0, 120);
      const safeVillage = (b.customerVillage || record.customerData.village || 'Village').trim();
      const customerVillage = (safeVillage.length >= 2 ? safeVillage : 'Village').slice(0, 120);
      const safeServiceId =
        b.serviceId && /^[a-zA-Z0-9_-]{1,80}$/.test(b.serviceId) ? b.serviceId : 'ploughing';
      const safeServiceNameRaw = (b.serviceName || 'Ploughing').trim();
      const serviceName = (safeServiceNameRaw.length >= 2 ? safeServiceNameRaw : 'Ploughing').slice(
        0,
        80
      );
      const bookingCode = /^VTS-\d{4}-[0-9A-Z]{4,12}$/.test(b.bookingCode)
        ? b.bookingCode
        : makeBookingCode();
      const bookingDate = /^\d{4}-\d{2}-\d{2}$/.test(b.bookingDate) ? b.bookingDate : getTodayISO();
      const status: BookingStatus = validStatuses.includes(b.status) ? b.status : 'Pending';
      const paymentStatus: PaymentStatus = validPayStatuses.includes(b.paymentStatus)
        ? b.paymentStatus
        : 'Pending';
      const source: BookingSource = b.source === 'FIELD' ? 'FIELD' : 'ONLINE';
      const hourlyRateSnapshot = roundCurrency(
        Math.min(100000, Math.max(1, Number(b.hourlyRateSnapshot) || 1000))
      );
      const accumulatedSeconds = Math.min(360000, Math.max(0, Number(b.accumulatedSeconds) || 0));
      const actualDurationSeconds = Math.min(
        360000,
        Math.max(0, Number(b.actualDurationSeconds) || 0)
      );
      const finalBillableMinutes = Math.min(
        6000,
        Math.max(0, Number(b.finalBillableMinutes) || 0)
      );
      const finalAmount = roundCurrency(
        Math.min(10000000, Math.max(0, Number(b.finalAmount) || 0))
      );
      const paidAmount = roundCurrency(
        Math.min(10000000, Math.max(0, Number(b.paidAmount) || 0))
      );
      const workStartTimeMs = Math.max(0, Number(b.workStartTimeMs) || 0);
      const workEndTimeMs = Math.max(0, Number(b.workEndTimeMs) || 0);

      const cleanBooking: BookingDoc = {
        ...b,
        bookingCode,
        customerMobile: mobile,
        customerName,
        customerVillage,
        serviceId: safeServiceId,
        serviceName,
        hourlyRateSnapshot,
        source,
        bookingDate,
        status,
        workStartTimeMs,
        workEndTimeMs,
        stopwatchStartTimeMs: 0,
        accumulatedSeconds,
        isTimerRunning: false,
        timerStopped: Boolean(b.timerStopped),
        actualDurationSeconds,
        finalBillableMinutes,
        finalAmount,
        paidAmount,
        paymentStatus,
      };
      restoredBookings.push(cleanBooking);

      batch.set(doc(db, 'bookings', cleanBooking._id), {
        bookingCode,
        customerMobile: mobile,
        customerName,
        customerVillage,
        serviceId: safeServiceId,
        serviceName,
        hourlyRateSnapshot,
        source,
        bookingDate,
        status,
        workStartTimeMs,
        workEndTimeMs,
        stopwatchStartTimeMs: 0,
        accumulatedSeconds,
        isTimerRunning: false,
        timerStopped: Boolean(cleanBooking.timerStopped),
        actualDurationSeconds,
        finalBillableMinutes,
        finalAmount,
        paidAmount,
        paymentStatus,
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      const pubRef = doc(db, 'public_status', mobile, 'bookings', cleanBooking._id);
      if (restorePubSnaps[idx]?.exists()) {
        batch.update(pubRef, {
          customerName,
          customerVillage,
          serviceName,
          hourlyRate: hourlyRateSnapshot,
          bookingDate,
          status,
          finalBillableMinutes,
          finalAmount,
          paidAmount,
          paymentStatus,
          updatedAt: nowTs,
        });
      } else {
        batch.set(pubRef, {
          bookingCode,
          mobile,
          customerName,
          customerVillage,
          serviceName,
          hourlyRate: hourlyRateSnapshot,
          bookingDate,
          status,
          finalBillableMinutes,
          finalAmount,
          paidAmount,
          paymentStatus,
          createdAt: nowTs,
          updatedAt: nowTs,
        });
      }
    });

    // 2. Recreate payments (for booking, customer, or payment restore)
    for (const p of record.payments) {
      if (existingPaymentIds.has(p._id)) continue;
      const rawPayName = (p.customerName || record.customerName || 'Farmer').trim();
      const payCustName = (rawPayName.length >= 2 ? rawPayName : 'Farmer').slice(0, 120);
      const payAmount = roundCurrency(Math.min(10000000, Math.max(0.01, Number(p.amount) || 0.01)));
      const payMode: PaymentMode = p.paymentMode === 'UPI' ? 'UPI' : 'Cash';
      const payDate = /^\d{4}-\d{2}-\d{2}$/.test(p.paymentDate) ? p.paymentDate : getTodayISO();
      const payCollectorRole: 'owner' | 'driver' =
        p.collectedByRole === 'driver' ? 'driver' : 'owner';
      const payCollectorName = ((p.collectedByName || 'Staff').trim() || 'Staff').slice(0, 100);
      const payBookingId = String(p.bookingId || '').slice(0, 80);
      const payBookingCode = String(p.bookingCode || '').slice(0, 30);
      const payNotes = String(p.notes || '').slice(0, 300);

      const cleanPayment: PaymentDoc = {
        ...p,
        customerMobile: mobile,
        customerName: payCustName,
        bookingId: payBookingId,
        bookingCode: payBookingCode,
        amount: payAmount,
        paymentMode: payMode,
        paymentDate: payDate,
        collectedByRole: payCollectorRole,
        collectedByName: payCollectorName,
        notes: payNotes,
      };
      restoredPayments.push(cleanPayment);

      batch.set(doc(db, 'payments', cleanPayment._id), {
        customerMobile: mobile,
        customerName: payCustName,
        bookingId: payBookingId,
        bookingCode: payBookingCode,
        amount: payAmount,
        paymentMode: payMode,
        paymentDate: payDate,
        collectedByRole: payCollectorRole,
        collectedByName: payCollectorName,
        notes: payNotes,
        createdAt: nowTs,
      });
    }

    const allBookings = [...existingBookings, ...restoredBookings];
    const allPayments = [...existingPayments, ...restoredPayments];

    // 3. For payment restore, reallocate existing bookings & public_status so paidAmount/advance matches
    if (record.entityType === 'payment' && existingBookings.length > 0) {
      const activeExisting = existingBookings.filter((b) => b.status !== 'Cancelled');
      const allocation = reallocateCustomerBookings(activeExisting, allPayments);
      const pubSnaps = await Promise.all(
        activeExisting.map((b) => getDoc(doc(db, 'public_status', mobile, 'bookings', b._id)))
      );
      activeExisting.forEach((b, idx) => {
        const next = allocation.get(b._id);
        if (!next) return;
        if (
          Math.abs(next.paidAmount - (b.paidAmount || 0)) > 0.009 ||
          next.paymentStatus !== b.paymentStatus
        ) {
          batch.update(doc(db, 'bookings', b._id), {
            paidAmount: next.paidAmount,
            paymentStatus: next.paymentStatus,
            updatedAt: nowTs,
          });
          if (pubSnaps[idx]?.exists()) {
            batch.update(doc(db, 'public_status', mobile, 'bookings', b._id), {
              paidAmount: next.paidAmount,
              paymentStatus: next.paymentStatus,
              updatedAt: nowTs,
            });
          }
        }
      });
    }

    // 4. Recompute & restore customer ledger doc
    const completedAll = allBookings.filter((b) => b.status === 'Completed');
    const totalHours = Math.min(
      100000,
      Math.max(
        0,
        Math.round(
          (completedAll.reduce((s, b) => s + (b.finalBillableMinutes || 0), 0) / 60) * 100
        ) / 100
      )
    );
    const totalBilled = roundCurrency(
      Math.min(100000000, Math.max(0, completedAll.reduce((s, b) => s + (b.finalAmount || 0), 0)))
    );
    const totalPaid = roundCurrency(
      Math.min(100000000, Math.max(0, allPayments.reduce((s, p) => s + (p.amount || 0), 0)))
    );
    const outstandingBalance = roundCurrency(Math.max(0, totalBilled - totalPaid));

    const rawFallbackName = (
      record.customerData.name ||
      record.customerName ||
      restoredBookings[0]?.customerName ||
      existingBookings[0]?.customerName ||
      'Farmer'
    ).trim();
    const fallbackName = (rawFallbackName.length >= 2 ? rawFallbackName : 'Farmer').slice(0, 120);
    const rawFallbackVillage = (
      record.customerData.village ||
      restoredBookings[0]?.customerVillage ||
      existingBookings[0]?.customerVillage ||
      'Village'
    ).trim();
    const fallbackVillage = (rawFallbackVillage.length >= 2 ? rawFallbackVillage : 'Village').slice(
      0,
      120
    );

    if (custSnap.exists()) {
      batch.update(doc(db, 'customers', mobile), {
        totalHours,
        totalBilled,
        totalPaid,
        outstandingBalance,
        updatedAt: nowTs,
      });
    } else {
      batch.set(doc(db, 'customers', mobile), {
        name: fallbackName,
        mobile,
        village: fallbackVillage,
        totalHours,
        totalBilled,
        totalPaid,
        outstandingBalance,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    }

    // 5. Remove restored entry from Recycle Bin
    batch.delete(doc(db, 'deleted_records', record._id));

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `deleted_records/${record._id}`);
  }
}

export async function permanentlyDeleteTrashRecord(recordId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'deleted_records', recordId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `deleted_records/${recordId}`);
  }
}
