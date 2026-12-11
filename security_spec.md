# Vijay Tractor Service — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Single Bootstrapped Owner**: Only the verified Owner (`lovelypandu547@gmail.com` with `email_verified == true`) can modify service rates, tractor availability, driver profile credentials, approve/cancel bookings, or read the financial payment ledger.
2. **Single Active Driver**: Only the single active Driver email configured in `/app_config/driver_profile` (`isActive == true` and `email_verified == true`) can operate field bookings, run/complete the stopwatch, and record driver-collected field payments. The Driver can NEVER read `/payments` or list `/customers`.
3. **Zero Public PII Leak**: Unauthenticated users can NEVER `get` or `list` `/bookings`, `/customers`, `/payments`, or `/app_config/driver_profile`.
4. **Strict Public Online Booking Creation**: Unauthenticated farmers may ONLY `create` a `/bookings/{bookingId}` document with `source == 'ONLINE'`, `status == 'Pending'`, zeroed billing/timer fields, a valid existing `serviceId`, and server `request.time` timestamps.
5. **Atomic Sanitized Public Status**: Unauthenticated farmers can ONLY create `/public_status/{mobile}/bookings/{bookingId}` atomically in the same batch as `/bookings/{bookingId}` (`existsAfter`), can NEVER update or delete status records, and can ONLY query within a single exact 10-digit `{mobile}` subcollection path (`resource.data.mobile == mobile`).
6. **Terminal State Locking**: Once a booking reaches `Completed` or `Cancelled`, its status, service, and billable duration are locked; only monotonic `paidAmount`/`paymentStatus` updates are allowed on `Completed` bookings by Owner or Driver.
7. **Immutable Financial Ledger**: `/payments/{paymentId}` records can never be updated or deleted. Drivers can only create payments with `collectedByRole == 'driver'` referencing an existing `Completed` booking.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unverified Owner Spoof**: Auth token with `email: "lovelypandu547@gmail.com"` and `email_verified: false` reading `/payments`.
2. **Shadow Field Injection on Public Booking**: Public `create` on `/bookings/{id}` including an extra ghost field `isAdmin: true`.
3. **Pre-Paid Public Booking Tampering**: Public `create` on `/bookings/{id}` setting `status: "Completed"`, `finalAmount: 0`, `paymentStatus: "Paid"`.
4. **Orphaned Service Reference**: Public `create` on `/bookings/{id}` referencing a non-existent `serviceId: "fake-service"`.
5. **Public PII Scraping (Bookings)**: Unauthenticated `list` on `/bookings`.
6. **Public PII Scraping (Customers)**: Unauthenticated `get` or `list` on `/customers/9876543210`.
7. **Driver Financial Report Escalation**: Authenticated Driver attempting `list` on `/payments` or `/customers`.
8. **Driver Rate Tampering**: Authenticated Driver attempting `update` on `/services/ploughing` to change `hourlyRate`.
9. **Public Status Bill Forgery**: Unauthenticated `update` on `/public_status/9876543210/bookings/{id}` to mark `paymentStatus: "Paid"`.
10. **Non-Atomic Orphan Public Status**: Unauthenticated `create` on `/public_status/9876543210/bookings/orphan1` without creating `/bookings/orphan1` in the same batch.
11. **Terminal State Reversal**: Driver attempting to revert a `Completed` booking back to `In Progress` or lower `paidAmount`.
12. **ID Poisoning / Oversized Payload**: Public `create` with a 300-character document ID or 500-character `customerName`.
