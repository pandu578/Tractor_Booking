export function formatINR(amount: number | undefined | null): string {
  const numeric = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: numeric % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(numeric);
}

export function formatStopwatch(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
}

export function formatBillableMinutes(
  totalMinutes: number | undefined | null,
  lang: 'en' | 'te' = 'en'
): string {
  const numeric =
    typeof totalMinutes === 'number' && Number.isFinite(totalMinutes)
      ? Math.max(0, totalMinutes)
      : 0;
  const totalSeconds = Math.round(numeric * 60);
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const uHr = lang === 'te' ? 'గం' : 'hr';
  const uMin = lang === 'te' ? 'ని' : 'min';
  const uSec = lang === 'te' ? 'సె' : 'sec';
  if (hrs === 0 && mins === 0) return `${secs} ${uSec}`;
  if (hrs === 0) return secs > 0 ? `${mins} ${uMin} ${secs} ${uSec}` : `${mins} ${uMin}`;
  if (mins === 0 && secs === 0) return `${hrs} ${uHr}`;
  return secs > 0
    ? `${hrs} ${uHr} ${mins} ${uMin} ${secs} ${uSec}`
    : `${hrs} ${uHr} ${mins} ${uMin}`;
}

export function formatTimeIN(dateValue: string | Date | undefined | null): string {
  if (!dateValue) return '—';
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function formatDateIN(
  dateValue: string | Date | undefined | null,
  lang: 'en' | 'te' = 'en'
): string {
  if (!dateValue) return '—';
  const d =
    typeof dateValue === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateValue)
      ? new Date(`${dateValue}T00:00:00`)
      : new Date(dateValue);
  if (Number.isNaN(d.getTime())) return String(dateValue);
  return d.toLocaleDateString(lang === 'te' ? 'te-IN' : 'en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function getTodayISO(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 10);
}

export function normalizeIndianMobile(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 12 && digits.startsWith('91')) {
    return digits.slice(2, 12);
  }
  if (digits.length >= 11 && digits.startsWith('0')) {
    return digits.slice(1, 11);
  }
  return digits.slice(0, 10);
}

export function getStatusColorClass(status: string): string {
  switch (status) {
    case 'Completed':
    case 'Paid':
      return 'text-success fw-semibold';
    case 'In Progress':
    case 'Approved':
      return 'text-primary fw-semibold';
    case 'Partial':
    case 'Pending':
      return 'text-warning-emphasis fw-semibold';
    case 'Cancelled':
      return 'text-danger fw-semibold';
    default:
      return 'text-secondary fw-semibold';
  }
}
