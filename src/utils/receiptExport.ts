import type { AppLanguage, TranslationBundle } from '../context/LanguageContext.tsx';
import type {
  PrintableBooking,
  PrintableCustomer,
  PrintablePayment,
} from '../components/PrintableStatement.tsx';
import { formatBillableMinutes, formatDateIN, formatINR, getTodayISO } from './format.ts';

export interface ReceiptExportData {
  mode: 'single-bill' | 'full-statement';
  lang: AppLanguage;
  t: TranslationBundle;
  customer: PrintableCustomer;
  displayBookings: PrintableBooking[];
  payments: PrintablePayment[];
  billedSum: number;
  paidSum: number;
  balanceSum: number;
  advanceSum: number;
  translateServiceName: (name: string) => string;
  translateStatus: (status: string) => string;
  translatePaymentMode: (mode: string) => string;
}

const FONT_SANS = "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif";
const FONT_DISPLAY = "'Outfit', 'Noto Sans Telugu', sans-serif";
const FONT_MONO = "'JetBrains Mono', 'Noto Sans Telugu', monospace";

function sanitizeFileSlug(input: string): string {
  const cleaned = input
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return cleaned || 'Customer';
}

export function buildReceiptFileName(data: ReceiptExportData): string {
  const kind = data.mode === 'single-bill' ? 'Bill' : 'Statement';
  const slug = sanitizeFileSlug(data.customer.name || data.customer.mobile);
  return `VijayTractor_${kind}_${slug}_${getTodayISO()}.png`;
}

export function buildReceiptShareText(data: ReceiptExportData): string {
  const { t, lang, customer, displayBookings, billedSum, paidSum, balanceSum, advanceSum } = data;
  const s = t.statement;
  const docTitle = data.mode === 'single-bill' ? s.docSingle : s.docFull;
  const lines: string[] = [
    `*${t.brand}* — ${docTitle}`,
    `${s.dateIssued}: ${formatDateIN(new Date(), lang)}`,
    ``,
    `${s.billedTo}: *${customer.name}*`,
    `${s.village}: ${customer.village}`,
    `${s.mobile}: ${customer.mobile}`,
    ``,
    `${s.totalBilled}: ${formatINR(billedSum)}`,
    `${s.totalPaid}: ${formatINR(paidSum)}`,
    advanceSum > 0.009
      ? `${s.advanceCredit}: +${formatINR(advanceSum)}`
      : `${s.balanceDue}: ${formatINR(balanceSum)}`,
  ];

  if (displayBookings.length > 0) {
    lines.push(``, `*${s.workHeading}:*`);
    for (const b of displayBookings.slice(0, 12)) {
      const svc = data.translateServiceName(b.serviceName);
      const timeStr = formatBillableMinutes(b.finalBillableMinutes, lang);
      const dateStr = formatDateIN(b.bookingDate, lang);
      lines.push(
        `• ${b.bookingCode} (${dateStr}) · ${svc} · ${timeStr} · ${formatINR(b.finalAmount)} (${s.colPaid}: ${formatINR(b.paidAmount)})`
      );
    }
    if (displayBookings.length > 12) {
      lines.push(`... +${displayBookings.length - 12}`);
    }
  }

  lines.push(``, s.thankYou);
  return lines.join('\n');
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (!text) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export async function renderReceiptPngBlob(data: ReceiptExportData): Promise<Blob> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with available fonts
    }
  }

  const { t, lang, customer, displayBookings, payments, billedSum, paidSum, balanceSum, advanceSum } =
    data;
  const s = t.statement;
  const showPayments = data.mode === 'full-statement' && payments.length > 0;

  const W = 1080;
  const PAD = 56;
  const CONTENT_W = W - PAD * 2;
  const ROW_H = 48;
  const HDR_H = 44;

  const bookingRowsCount = Math.max(1, displayBookings.length);
  const bookingTableH = 40 + HDR_H + bookingRowsCount * ROW_H;
  const paymentTableH = showPayments ? 54 + HDR_H + payments.length * ROW_H : 0;

  // Dynamic total height
  const totalH =
    14 + // top bar
    44 + // top pad
    88 + // header
    24 + // gap
    132 + // customer + summary box
    36 + // gap
    bookingTableH +
    (showPayments ? 28 + paymentTableH : 0) +
    40 + // gap before footer
    96 + // footer + signature
    36; // bottom pad

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = totalH * scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize canvas for receipt download.');
  }

  ctx.scale(scale, scale);
  ctx.textBaseline = 'middle';

  // White background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, totalH);

  // Subtle outer frame
  ctx.strokeStyle = '#dce5de';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, W - 2, totalH - 2);

  // Forest-green top accent stripe
  ctx.fillStyle = '#166534';
  ctx.fillRect(0, 0, W, 12);

  let y = 52;

  // Header: Left (Brand + Subtitle)
  ctx.fillStyle = '#0f3d21';
  ctx.font = `700 32px ${FONT_DISPLAY}`;
  ctx.textAlign = 'left';
  ctx.fillText(fitText(ctx, t.brand, 600), PAD, y + 18);

  ctx.fillStyle = '#4b5c51';
  ctx.font = `500 16px ${FONT_SANS}`;
  ctx.fillText(fitText(ctx, s.subtitle, 620), PAD, y + 54);

  // Header: Right (Doc Title + Date)
  ctx.fillStyle = '#111c15';
  ctx.font = `700 24px ${FONT_DISPLAY}`;
  ctx.textAlign = 'right';
  ctx.fillText(
    data.mode === 'single-bill' ? s.docSingle : s.docFull,
    W - PAD,
    y + 18
  );

  ctx.fillStyle = '#4b5c51';
  ctx.font = `500 15px ${FONT_SANS}`;
  ctx.fillText(
    `${s.dateIssued}: ${formatDateIN(new Date(), lang)}`,
    W - PAD,
    y + 52
  );

  y += 88;
  ctx.strokeStyle = '#dce5de';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();

  y += 26;

  // Customer & Summary Section
  const leftX = PAD;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#4b5c51';
  ctx.font = `600 14px ${FONT_SANS}`;
  ctx.fillText(s.billedTo, leftX, y + 10);

  ctx.fillStyle = '#111c15';
  ctx.font = `700 24px ${FONT_DISPLAY}`;
  ctx.fillText(fitText(ctx, customer.name, 400), leftX, y + 42);

  ctx.fillStyle = '#4b5c51';
  ctx.font = `500 16px ${FONT_SANS}`;
  ctx.fillText(fitText(ctx, `${s.village}: ${customer.village}`, 400), leftX, y + 74);

  ctx.font = `600 16px ${FONT_MONO}`;
  ctx.fillText(`${s.mobile}: ${customer.mobile}`, leftX, y + 102);

  // Summary metric cards on right (3 cards)
  const cardW = 166;
  const cardH = 98;
  const cardGap = 14;
  const totalCardsW = cardW * 3 + cardGap * 2;
  const cardsStartX = W - PAD - totalCardsW;
  const cardY = y + 12;

  const isAdvance = advanceSum > 0.009;
  const summaryCards = [
    {
      label: s.totalBilled,
      value: formatINR(billedSum),
      color: '#111c15',
      bg: '#f8faf8',
    },
    {
      label: s.totalPaid,
      value: formatINR(paidSum),
      color: '#15803d',
      bg: '#f4f9f5',
    },
    {
      label: isAdvance ? s.advanceCredit : s.balanceDue,
      value: isAdvance ? `+${formatINR(advanceSum)}` : formatINR(balanceSum),
      color: isAdvance ? '#15803d' : balanceSum > 0 ? '#dc2626' : '#15803d',
      bg: isAdvance ? '#eaf4ee' : balanceSum > 0 ? '#fef2f2' : '#f4f9f5',
    },
  ];

  summaryCards.forEach((card, i) => {
    const cx = cardsStartX + i * (cardW + cardGap);
    drawRoundedRect(ctx, cx, cardY, cardW, cardH, 10);
    ctx.fillStyle = card.bg;
    ctx.fill();
    ctx.strokeStyle = '#dce5de';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.fillStyle = '#4b5c51';
    ctx.font = `600 13px ${FONT_SANS}`;
    ctx.fillText(fitText(ctx, card.label, cardW - 24), cx + cardW - 14, cardY + 30);

    ctx.fillStyle = card.color;
    ctx.font = `700 22px ${FONT_MONO}`;
    ctx.fillText(fitText(ctx, card.value, cardW - 24), cx + cardW - 14, cardY + 66);
  });

  y += 130;
  ctx.strokeStyle = '#dce5de';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();

  y += 32;

  // Work & Billing Details Table
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f3d21';
  ctx.font = `700 20px ${FONT_DISPLAY}`;
  ctx.fillText(s.workHeading, PAD, y + 12);
  y += 36;

  // Columns sum to CONTENT_W = 968
  const bCols = [
    { label: s.colBookingId, width: 158, align: 'left' as const },
    { label: s.colDate, width: 112, align: 'left' as const },
    { label: s.colService, width: 152, align: 'left' as const },
    { label: s.colTime, width: 116, align: 'right' as const },
    { label: s.colRate, width: 102, align: 'right' as const },
    { label: s.colTotal, width: 108, align: 'right' as const },
    { label: s.colPaid, width: 108, align: 'right' as const },
    { label: s.colStatus, width: 112, align: 'right' as const },
  ];

  // Table header background
  ctx.fillStyle = '#f4f9f5';
  ctx.fillRect(PAD, y, CONTENT_W, HDR_H);
  ctx.strokeStyle = '#dce5de';
  ctx.lineWidth = 1;
  ctx.strokeRect(PAD, y, CONTENT_W, HDR_H);

  let colX = PAD;
  ctx.fillStyle = '#3b4b41';
  ctx.font = `700 13px ${FONT_SANS}`;
  for (const col of bCols) {
    ctx.textAlign = col.align;
    const tx = col.align === 'left' ? colX + 10 : colX + col.width - 10;
    ctx.fillText(fitText(ctx, col.label, col.width - 18), tx, y + HDR_H / 2);
    colX += col.width;
  }
  y += HDR_H;

  if (displayBookings.length === 0) {
    ctx.strokeStyle = '#dce5de';
    ctx.strokeRect(PAD, y, CONTENT_W, ROW_H);
    ctx.fillStyle = '#4b5c51';
    ctx.font = `500 15px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.fillText(s.noCompleted, PAD + CONTENT_W / 2, y + ROW_H / 2);
    y += ROW_H;
  } else {
    for (const b of displayBookings) {
      ctx.strokeStyle = '#dce5de';
      ctx.strokeRect(PAD, y, CONTENT_W, ROW_H);

      const cells = [
        { text: b.bookingCode, font: `600 13px ${FONT_MONO}`, color: '#111c15' },
        { text: formatDateIN(b.bookingDate, lang), font: `500 13px ${FONT_SANS}`, color: '#111c15' },
        {
          text: data.translateServiceName(b.serviceName),
          font: `500 13px ${FONT_SANS}`,
          color: '#111c15',
        },
        {
          text: formatBillableMinutes(b.finalBillableMinutes, lang),
          font: `500 13px ${FONT_SANS}`,
          color: '#111c15',
        },
        {
          text: formatINR(b.hourlyRateSnapshot),
          font: `500 13px ${FONT_MONO}`,
          color: '#4b5c51',
        },
        { text: formatINR(b.finalAmount), font: `700 14px ${FONT_MONO}`, color: '#111c15' },
        { text: formatINR(b.paidAmount), font: `600 14px ${FONT_MONO}`, color: '#15803d' },
        {
          text: data.translateStatus(b.paymentStatus),
          font: `600 13px ${FONT_SANS}`,
          color: b.paymentStatus === 'Paid' ? '#15803d' : '#b45309',
        },
      ];

      colX = PAD;
      bCols.forEach((col, i) => {
        const cell = cells[i];
        ctx.fillStyle = cell.color;
        ctx.font = cell.font;
        ctx.textAlign = col.align;
        const tx = col.align === 'left' ? colX + 10 : colX + col.width - 10;
        ctx.fillText(fitText(ctx, cell.text, col.width - 18), tx, y + ROW_H / 2);
        colX += col.width;
      });
      y += ROW_H;
    }
  }

  // Payment Ledger Table (full statement)
  if (showPayments) {
    y += 32;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f3d21';
    ctx.font = `700 20px ${FONT_DISPLAY}`;
    ctx.fillText(s.paymentHeading, PAD, y + 12);
    y += 36;

    // Columns sum to 968
    const pCols = [
      { label: s.colDate, width: 128, align: 'left' as const },
      { label: s.colMode, width: 112, align: 'left' as const },
      { label: s.colCollectedBy, width: 186, align: 'left' as const },
      { label: s.colAppliedTo, width: 164, align: 'left' as const },
      { label: s.colNotes, width: 244, align: 'left' as const },
      { label: s.colAmount, width: 134, align: 'right' as const },
    ];

    ctx.fillStyle = '#f4f9f5';
    ctx.fillRect(PAD, y, CONTENT_W, HDR_H);
    ctx.strokeStyle = '#dce5de';
    ctx.strokeRect(PAD, y, CONTENT_W, HDR_H);

    colX = PAD;
    ctx.fillStyle = '#3b4b41';
    ctx.font = `700 13px ${FONT_SANS}`;
    for (const col of pCols) {
      ctx.textAlign = col.align;
      const tx = col.align === 'left' ? colX + 10 : colX + col.width - 10;
      ctx.fillText(fitText(ctx, col.label, col.width - 18), tx, y + HDR_H / 2);
      colX += col.width;
    }
    y += HDR_H;

    for (const p of payments) {
      ctx.strokeStyle = '#dce5de';
      ctx.strokeRect(PAD, y, CONTENT_W, ROW_H);

      const collector =
        p.collectedByRole === 'driver'
          ? `${t.owner.driverLabel} (${p.collectedByName || s.driverField})`
          : t.owner.ownerLabel;

      const cells = [
        { text: formatDateIN(p.paymentDate, lang), font: `500 13px ${FONT_SANS}`, color: '#111c15' },
        {
          text: data.translatePaymentMode(p.paymentMode),
          font: `500 13px ${FONT_SANS}`,
          color: '#111c15',
        },
        { text: collector, font: `500 13px ${FONT_SANS}`, color: '#111c15' },
        {
          text: p.bookingId?.bookingCode ? p.bookingId.bookingCode : s.accountPayment,
          font: `500 13px ${FONT_MONO}`,
          color: '#4b5c51',
        },
        { text: p.notes || '—', font: `500 13px ${FONT_SANS}`, color: '#4b5c51' },
        { text: formatINR(p.amount), font: `700 14px ${FONT_MONO}`, color: '#15803d' },
      ];

      colX = PAD;
      pCols.forEach((col, i) => {
        const cell = cells[i];
        ctx.fillStyle = cell.color;
        ctx.font = cell.font;
        ctx.textAlign = col.align;
        const tx = col.align === 'left' ? colX + 10 : colX + col.width - 10;
        ctx.fillText(fitText(ctx, cell.text, col.width - 18), tx, y + ROW_H / 2);
        colX += col.width;
      });
      y += ROW_H;
    }
  }

  // Footer
  y += 38;
  ctx.strokeStyle = '#dce5de';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();

  y += 32;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#4b5c51';
  ctx.font = `500 15px ${FONT_SANS}`;
  ctx.fillText(fitText(ctx, s.thankYou, 560), PAD, y + 40);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#4b5c51';
  ctx.font = `500 14px ${FONT_SANS}`;
  ctx.fillText(s.signature, W - PAD, y + 8);

  ctx.fillStyle = '#111c15';
  ctx.font = `700 16px ${FONT_DISPLAY}`;
  ctx.fillText(t.brand, W - PAD, y + 48);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Could not generate receipt PNG image.'));
        }
      },
      'image/png',
      1
    );
  });
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
