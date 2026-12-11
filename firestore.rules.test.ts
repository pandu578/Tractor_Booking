/**
 * Phase 0 Security Test Specification for Vijay Tractor Service Firestore Rules.
 * Verifies all "Dirty Dozen" adversarial payloads return PERMISSION_DENIED
 * when executed against the Firebase Firestore Rules Emulator.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  actor: 'anonymous' | 'unverified-owner' | 'driver' | 'owner';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unverified Owner email spoof reading financial payments',
    actor: 'unverified-owner',
    operation: 'list',
    path: 'payments',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Shadow field injection on public online booking create',
    actor: 'anonymous',
    operation: 'create',
    path: 'bookings/bk_shadow_1',
    payload: { isAdmin: true, source: 'ONLINE', status: 'Pending' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Public booking pre-paid / rate forgery tampering',
    actor: 'anonymous',
    operation: 'create',
    path: 'bookings/bk_tamper_1',
    payload: { source: 'ONLINE', status: 'Completed', hourlyRateSnapshot: 1, paymentStatus: 'Paid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Orphaned serviceId reference on public booking create',
    actor: 'anonymous',
    operation: 'create',
    path: 'bookings/bk_orphan_svc',
    payload: { source: 'ONLINE', serviceId: 'nonexistent-service', hourlyRateSnapshot: 1000 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Unauthenticated PII scraping via bookings list',
    actor: 'anonymous',
    operation: 'list',
    path: 'bookings',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Unauthenticated PII scraping via customers get/list',
    actor: 'anonymous',
    operation: 'get',
    path: 'customers/9876543210',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Driver escalating to read payments ledger',
    actor: 'driver',
    operation: 'list',
    path: 'payments',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Driver tampering with service hourly rate',
    actor: 'driver',
    operation: 'update',
    path: 'services/ploughing',
    payload: { hourlyRate: 500 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Anonymous user forging Paid status on public_status mirror',
    actor: 'anonymous',
    operation: 'update',
    path: 'public_status/9876543210/bookings/bk_1',
    payload: { paymentStatus: 'Paid', paidAmount: 1000 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Non-atomic orphan public_status create without parent booking',
    actor: 'anonymous',
    operation: 'create',
    path: 'public_status/9876543210/bookings/bk_missing',
    payload: { mobile: '9876543210', status: 'Pending' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Terminal state reversal on Completed booking',
    actor: 'driver',
    operation: 'update',
    path: 'bookings/bk_completed',
    payload: { status: 'In Progress', paidAmount: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'ID poisoning with oversized 200-char document ID',
    actor: 'anonymous',
    operation: 'create',
    path: `bookings/${'a'.repeat(200)}`,
    payload: { source: 'ONLINE', status: 'Pending' },
    expected: 'PERMISSION_DENIED',
  },
];
