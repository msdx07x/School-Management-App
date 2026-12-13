import { jsPDF } from 'jspdf';
import { DEFAULT_LOGO_PATH, type ReceiptRecord } from '../types/models';
import {
  DEFAULT_RECEIPT_TEMPLATE,
  type ReceiptTemplateConfig,
  type StudentAnnualSnapshot,
} from './receiptTemplate';

export interface ReceiptPdfOptions {
  logoUrl?: string;
  footerText?: string;
  schoolContact?: string;
  sessionName?: string;
  template?: ReceiptTemplateConfig;
  annualSnapshot?: StudentAnnualSnapshot;
  getAnnualSnapshot?: (receipt: ReceiptRecord) => StudentAnnualSnapshot | undefined;
}

/**
 * Formats currency using WinAnsi-safe "Rs." prefix with Indian comma grouping.
 * jsPDF's built-in Helvetica font does not include the Unicode Rupee glyph (U+20B9).
 */
export function formatPdfINR(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const absFormatted = Math.abs(safe).toLocaleString('en-IN');
  return safe < 0 ? `-Rs. ${absFormatted}` : `Rs. ${absFormatted}`;
}

/**
 * Sanitizes text for jsPDF built-in WinAnsi fonts to avoid garbled glyphs.
 */
function sanitizePdfText(value?: string | null): string {
  if (!value) return '';
  return String(value)
    .replace(/₹/g, 'Rs. ')
    .replace(/[•·]/g, ' | ')
    .replace(/[—–]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .trim();
}

/**
 * Truncates text so it fits neatly within `maxWidth` mm in the current jsPDF font.
 */
function fitText(doc: jsPDF, text: string, maxWidth: number): string {
  const clean = sanitizePdfText(text);
  if (!clean) return '';
  if (doc.getTextWidth(clean) <= maxWidth) return clean;
  const ellipsis = '...';
  let out = clean;
  while (out.length > 1 && doc.getTextWidth(out + ellipsis) > maxWidth) {
    out = out.slice(0, -1);
  }
  return out + ellipsis;
}

/**
 * Loads a logo URL or data URI onto a small white-backed offscreen canvas
 * and returns a JPEG data URL suitable for jsPDF `addImage`.
 */
async function loadLogoDataUrl(logoUrl?: string): Promise<string | null> {
  const src = (logoUrl || DEFAULT_LOGO_PATH).trim();
  if (!src || typeof window === 'undefined') return null;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: string | null) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };

    const timer = window.setTimeout(() => finish(null), 2500);
    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, size, size);
        const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
        const drawW = img.naturalWidth * scale;
        const drawH = img.naturalHeight * scale;
        ctx.drawImage(img, (size - drawW) / 2, (size - drawH) / 2, drawW, drawH);
        finish(canvas.toDataURL('image/jpeg', 0.9));
      } catch {
        finish(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      finish(null);
    };

    img.src = src;
  });
}

function safeFileSegment(input: string): string {
  return (input || 'receipt').replace(/[^a-zA-Z0-9_-]/g, '_');
}

function getTodayDateSlug(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

interface DrawBoxConfig {
  x: number;
  y: number;
  w: number;
  h: number;
  logoDataUrl: string | null;
  footerText: string;
  schoolContact?: string;
  sessionName?: string;
  template: ReceiptTemplateConfig;
  annualSnapshot?: StudentAnnualSnapshot;
  variant: 'single' | 'quad';
}

/**
 * Renders one complete official School Fee Receipt inside the specified bounding box,
 * honoring every user customization (Annual Fee Summary, Installment Count, Custom Fields, toggles).
 */
function drawReceiptBox(doc: jsPDF, receipt: ReceiptRecord, cfg: DrawBoxConfig): void {
  const {
    x,
    y,
    w,
    h,
    logoDataUrl,
    footerText,
    schoolContact,
    sessionName,
    template,
    annualSnapshot,
    variant,
  } = cfg;
  const isSingle = variant === 'single';

  const pad = isSingle ? 5.5 : 3.2;
  const innerX = x + pad;
  const innerW = w - pad * 2;
  const rightX = x + w - pad;

  // Outer receipt border
  doc.setDrawColor(196, 206, 218);
  doc.setLineWidth(isSingle ? 0.4 : 0.3);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(x, y, w, h, isSingle ? 2 : 1.2, isSingle ? 2 : 1.2, 'FD');

  // Top Navy Accent Strip
  const accentH = isSingle ? 2.2 : 1.4;
  doc.setFillColor(15, 37, 68);
  doc.rect(x, y, w, accentH, 'F');

  let curY = y + accentH + (isSingle ? 3.8 : 2.4);

  // Header: Optional Logo + School Name/Address/Contact + Customizable Receipt Title Badge
  const showLogo = template.showLogo && !!logoDataUrl;
  const logoSize = isSingle ? 13 : 9;
  const headerTextX = showLogo ? innerX + logoSize + (isSingle ? 3.2 : 2) : innerX;
  const badgeW = isSingle ? 36 : 23;
  const schoolTextMaxW = innerW - (showLogo ? logoSize + (isSingle ? 3.2 : 2) : 0) - badgeW - 2;

  if (showLogo && logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'JPEG', innerX, curY, logoSize, logoSize);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.rect(innerX, curY, logoSize, logoSize);
    } catch {
      // Ignore image placement issues
    }
  }

  // School Name
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isSingle ? 12.8 : 9.2);
  doc.setTextColor(15, 37, 68);
  doc.text(
    fitText(doc, receipt.schoolNameSnapshot || 'School Fee Receipt', schoolTextMaxW),
    headerTextX,
    curY + (isSingle ? 4.4 : 3.2)
  );

  let subY = curY + (isSingle ? 8.2 : 6.1);
  if (template.showSchoolAddress) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isSingle ? 8 : 6.3);
    doc.setTextColor(71, 85, 105);
    const addr = sanitizePdfText(receipt.schoolAddressSnapshot || 'Official Fee Payment Receipt');
    const addrLines = doc.splitTextToSize(addr, schoolTextMaxW).slice(0, 1) as string[];
    doc.text(addrLines, headerTextX, subY);
    subY += isSingle ? 3.6 : 2.7;
  }

  if (template.showSchoolContact && schoolContact) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isSingle ? 7.4 : 5.8);
    doc.setTextColor(100, 116, 139);
    doc.text(fitText(doc, schoolContact, schoolTextMaxW), headerTextX, subY);
  }

  // Right Badge: Custom Receipt Title (+ VOIDED or Session)
  const headingText = sanitizePdfText(template.receiptTitle || 'FEE RECEIPT').toUpperCase();
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.roundedRect(rightX - badgeW, curY, badgeW, isSingle ? 6.6 : 5, 1, 1, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isSingle ? 8 : 6.2);
  doc.setTextColor(15, 37, 68);
  doc.text(
    fitText(doc, headingText, badgeW - 2),
    rightX - badgeW / 2,
    curY + (isSingle ? 4.3 : 3.3),
    { align: 'center' }
  );

  if (receipt.status === 'voided') {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isSingle ? 8 : 6.5);
    doc.setTextColor(220, 38, 38);
    doc.text('VOIDED', rightX - badgeW / 2, curY + (isSingle ? 10.6 : 8), { align: 'center' });
  } else if (sessionName) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isSingle ? 7.2 : 5.8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      fitText(doc, `Session ${sessionName}`, badgeW + 4),
      rightX,
      curY + (isSingle ? 10.4 : 7.8),
      { align: 'right' }
    );
  }

  curY += Math.max(showLogo ? logoSize : 11, isSingle ? 13 : 9.8) + (isSingle ? 2 : 1.5);

  // Header Divider
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.line(innerX, curY, rightX, curY);
  curY += isSingle ? 2.6 : 1.8;

  // Metadata Box (Receipt #, Date, optional Transaction ID)
  const metaH = template.showTransactionId ? (isSingle ? 12.2 : 9.5) : (isSingle ? 7.2 : 5.8);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.2);
  doc.roundedRect(innerX, curY, innerW, metaH, 1, 1, 'FD');

  const metaPadX = isSingle ? 2.8 : 1.8;
  const metaRow1Y = curY + (isSingle ? 4.8 : 3.8);
  const metaRow2Y = curY + (isSingle ? 9.8 : 7.6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isSingle ? 8.3 : 6.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Receipt #:', innerX + metaPadX, metaRow1Y);
  const rcpLabelW = doc.getTextWidth('Receipt #: ');
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(
    fitText(doc, receipt.receiptNumber, innerW * 0.56 - rcpLabelW),
    innerX + metaPadX + rcpLabelW,
    metaRow1Y
  );

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  const dateText = sanitizePdfText(receipt.paymentDate);
  doc.text(dateText, rightX - metaPadX, metaRow1Y, { align: 'right' });
  const dateValW = doc.getTextWidth(dateText);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text('Date: ', rightX - metaPadX - dateValW, metaRow1Y, { align: 'right' });

  if (template.showTransactionId) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isSingle ? 7.6 : 5.9);
    doc.setTextColor(100, 116, 139);
    doc.text('Txn ID:', innerX + metaPadX, metaRow2Y);
    const txnLabelW = doc.getTextWidth('Txn ID: ');
    doc.setFont('courier', 'normal');
    doc.setTextColor(51, 65, 85);
    doc.text(
      fitText(doc, receipt.transactionId, innerW - metaPadX * 2 - txnLabelW),
      innerX + metaPadX + txnLabelW,
      metaRow2Y
    );
  }

  curY += metaH + (isSingle ? 3.8 : 2.5);

  // Student Details (2-column grid)
  const colMidX = innerX + innerW * 0.55;
  const leftColMax = innerW * 0.52;
  const rightColMax = innerW * 0.43;
  const rowGap = isSingle ? 5.1 : 3.9;

  const drawLabelValue = (
    lx: number,
    ly: number,
    label: string,
    value: string,
    maxW: number,
    boldVal = true
  ) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isSingle ? 8.6 : 6.7);
    doc.setTextColor(100, 116, 139);
    doc.text(label, lx, ly);
    const lw = doc.getTextWidth(label + ' ');
    doc.setFont('helvetica', boldVal ? 'bold' : 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(fitText(doc, value, Math.max(10, maxW - lw)), lx + lw, ly);
  };

  drawLabelValue(innerX, curY, 'Student:', receipt.studentName, leftColMax, true);
  drawLabelValue(colMidX, curY, 'Adm #:', receipt.admissionNumber, rightColMax, true);
  curY += rowGap;

  if (template.showFatherName) {
    drawLabelValue(innerX, curY, 'Father:', receipt.fatherName || '-', leftColMax, false);
    drawLabelValue(
      colMidX,
      curY,
      'Class:',
      `${receipt.className} - ${receipt.sectionName}`,
      rightColMax,
      true
    );
  } else {
    drawLabelValue(
      innerX,
      curY,
      'Class:',
      `${receipt.className} - ${receipt.sectionName}`,
      leftColMax,
      true
    );
  }

  curY += isSingle ? 3.8 : 2.8;

  // Fee Line Item Table
  const thH = isSingle ? 6.5 : 5.1;
  const tdH = isSingle ? 7.6 : 6;
  const col1W = innerW * 0.46;
  const col2W = innerW * 0.28;
  const col3W = innerW - col1W - col2W;
  const cellPad = isSingle ? 2.4 : 1.6;

  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.25);
  doc.rect(innerX, curY, innerW, thH, 'FD');
  doc.line(innerX + col1W, curY, innerX + col1W, curY + thH + tdH);
  doc.line(innerX + col1W + col2W, curY, innerX + col1W + col2W, curY + thH + tdH);

  doc.setFillColor(255, 255, 255);
  doc.rect(innerX, curY + thH, innerW, tdH, 'D');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isSingle ? 8.2 : 6.5);
  doc.setTextColor(51, 65, 85);
  const thTextY = curY + thH * 0.68;
  doc.text('Fee Category', innerX + cellPad, thTextY);
  doc.text('Period', innerX + col1W + cellPad, thTextY);
  doc.text('Amount', rightX - cellPad, thTextY, { align: 'right' });

  const tdTextY = curY + thH + tdH * 0.67;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isSingle ? 8.8 : 6.8);
  doc.setTextColor(15, 23, 42);
  doc.text(fitText(doc, receipt.feeCategoryName, col1W - cellPad * 2), innerX + cellPad, tdTextY);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(51, 65, 85);
  doc.text(
    fitText(doc, receipt.periodLabel, col2W - cellPad * 2),
    innerX + col1W + cellPad,
    tdTextY
  );

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(
    fitText(doc, formatPdfINR(receipt.amountPaid), col3W - cellPad * 2),
    rightX - cellPad,
    tdTextY,
    { align: 'right' }
  );

  curY += thH + tdH + (isSingle ? 3.2 : 2.4);

  // Payment & Item Balance Summary Box
  const sumBoxH = template.showItemBalance ? (isSingle ? 13 : 10.2) : (isSingle ? 7.6 : 6.2);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.2);
  doc.roundedRect(innerX, curY, innerW, sumBoxH, 1, 1, 'FD');

  const sRow1Y = curY + (isSingle ? 4.9 : 3.9);
  const sRow2Y = curY + (isSingle ? 10.4 : 8.2);

  drawLabelValue(
    innerX + metaPadX,
    sRow1Y,
    'Payment Mode:',
    receipt.paymentMethod,
    innerW * 0.48,
    true
  );

  const drawRightKV = (ry: number, label: string, val: string, boldVal: boolean) => {
    doc.setFont('helvetica', boldVal ? 'bold' : 'normal');
    doc.setFontSize(isSingle ? 8.4 : 6.5);
    doc.setTextColor(15, 23, 42);
    doc.text(val, rightX - metaPadX, ry, { align: 'right' });
    const vw = doc.getTextWidth(val);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(label + ' ', rightX - metaPadX - vw, ry, { align: 'right' });
  };

  if (template.showItemBalance) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isSingle ? 8.4 : 6.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Amount Paid:', innerX + metaPadX, sRow2Y);
    const paidLblW = doc.getTextWidth('Amount Paid: ');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isSingle ? 9.2 : 7);
    doc.setTextColor(6, 95, 70);
    doc.text(formatPdfINR(receipt.amountPaid), innerX + metaPadX + paidLblW, sRow2Y);

    drawRightKV(sRow1Y, 'Previous Due:', formatPdfINR(receipt.previousDue), false);
    drawRightKV(sRow2Y, 'Item Balance:', formatPdfINR(receipt.remainingDue), true);
  } else {
    drawRightKV(sRow1Y, 'Amount Paid:', formatPdfINR(receipt.amountPaid), true);
  }

  curY += sumBoxH + (isSingle ? 2.8 : 2.2);

  // Annual Session Summary Strip (Total Annual Fee | Total Paid + Installments | Total Annual Balance)
  const annualCols: Array<{ label: string; value: string; accent: [number, number, number] }> = [];
  if (annualSnapshot) {
    if (template.showAnnualTotalFee) {
      annualCols.push({
        label: sanitizePdfText(template.annualTotalFeeLabel || 'Total Annual Fee'),
        value: formatPdfINR(annualSnapshot.annualTotalFee),
        accent: [15, 37, 68],
      });
    }
    if (template.showAnnualPaidWithInstallments) {
      const instUnit = annualSnapshot.installmentCount === 1 ? 'inst.' : 'inst.';
      annualCols.push({
        label: sanitizePdfText(template.annualPaidLabel || 'Total Paid'),
        value: `${formatPdfINR(annualSnapshot.annualTotalPaid)} (${annualSnapshot.installmentCount} ${instUnit})`,
        accent: [6, 95, 70],
      });
    }
    if (template.showAnnualRemainingDue) {
      annualCols.push({
        label: sanitizePdfText(template.annualRemainingLabel || 'Total Annual Balance'),
        value: formatPdfINR(annualSnapshot.annualRemainingDue),
        accent: annualSnapshot.annualRemainingDue > 0 ? [180, 83, 9] : [6, 95, 70],
      });
    }
  }

  const footerTopY = y + h - (isSingle ? 15 : 12);

  if (annualCols.length > 0 && curY + (isSingle ? 12 : 9.5) < footerTopY) {
    const annH = isSingle ? 12 : 9.6;
    doc.setFillColor(240, 246, 255); // soft navy tint
    doc.setDrawColor(191, 211, 236);
    doc.setLineWidth(0.22);
    doc.roundedRect(innerX, curY, innerW, annH, 1, 1, 'FD');

    const colW = innerW / annualCols.length;
    annualCols.forEach((col, i) => {
      const cx = innerX + colW * i;
      if (i > 0) {
        doc.setDrawColor(203, 213, 225);
        doc.line(cx, curY + 1.4, cx, curY + annH - 1.4);
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(isSingle ? 7 : 5.5);
      doc.setTextColor(71, 85, 105);
      doc.text(
        fitText(doc, col.label, colW - 3),
        cx + colW / 2,
        curY + (isSingle ? 4.4 : 3.4),
        { align: 'center' }
      );
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(isSingle ? 8.6 : 6.4);
      doc.setTextColor(col.accent[0], col.accent[1], col.accent[2]);
      doc.text(
        fitText(doc, col.value, colW - 2.5),
        cx + colW / 2,
        curY + (isSingle ? 9.6 : 7.6),
        { align: 'center' }
      );
    });

    curY += annH + (isSingle ? 2.6 : 2);
  }

  // Custom User-Defined Fields (2-column grid, auto-clipped safely above footer)
  const activeCustomFields = (template.customFields || []).filter(
    (f) => f.enabled && f.label.trim().length > 0
  );
  if (activeCustomFields.length > 0 && curY + 5 < footerTopY) {
    const cfRowH = isSingle ? 4.6 : 3.6;
    const maxRows = Math.max(0, Math.floor((footerTopY - curY - 1.5) / cfRowH));
    const maxItems = Math.min(activeCustomFields.length, maxRows * 2);
    const halfW = (innerW - 4) / 2;

    for (let i = 0; i < maxItems; i++) {
      const cf = activeCustomFields[i];
      const rowIdx = Math.floor(i / 2);
      const isRight = i % 2 === 1;
      const fx = isRight ? innerX + halfW + 4 : innerX;
      const fy = curY + 3 + rowIdx * cfRowH;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(isSingle ? 7.6 : 5.9);
      doc.setTextColor(71, 85, 105);
      const lbl = sanitizePdfText(cf.label) + ':';
      doc.text(lbl, fx, fy);
      const lw = doc.getTextWidth(lbl + ' ');

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      doc.text(fitText(doc, cf.value || '-', Math.max(8, halfW - lw)), fx + lw, fy);
    }
    curY += Math.ceil(maxItems / 2) * cfRowH + 2;
  }

  // Void Watermark if voided
  if (receipt.status === 'voided' && curY + 4 < footerTopY) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isSingle ? 16 : 11);
    doc.setTextColor(239, 68, 68);
    doc.text('VOIDED RECEIPT', x + w / 2, Math.min(curY + 5, footerTopY - 2), {
      align: 'center',
    });
  }

  // Footer & Authorized Signature anchored cleanly to bottom of box
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.2);
  doc.line(innerX, footerTopY, rightX, footerTopY);

  const effectiveFooter = template.footerNoteOverride?.trim() || footerText;
  const noteText = sanitizePdfText(
    effectiveFooter || 'Retain this receipt for school records. Computer-generated fee receipt.'
  );
  const sigW = template.showSignature ? (isSingle ? 46 : 29) : 0;
  const noteMaxW = template.showSignature ? innerW - sigW - 6 : innerW;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isSingle ? 7.5 : 5.7);
  doc.setTextColor(100, 116, 139);
  const noteLines = doc.splitTextToSize(noteText, noteMaxW).slice(0, 2) as string[];
  doc.text(noteLines, innerX, footerTopY + (isSingle ? 4.8 : 3.6), { lineHeightFactor: 1.25 });

  if (template.showSignature) {
    const sigLineY = y + h - (isSingle ? 6.4 : 5);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.25);
    doc.line(rightX - sigW, sigLineY, rightX, sigLineY);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isSingle ? 7.5 : 5.9);
    doc.setTextColor(71, 85, 105);
    doc.text(
      fitText(doc, template.signatureLabel || 'Authorized Signature', sigW + 2),
      rightX - sigW / 2,
      sigLineY + (isSingle ? 3.2 : 2.6),
      { align: 'center' }
    );
  }
}

/**
 * Generates and directly downloads a single receipt PDF in exact Quarter-A4 Portrait size
 * (105mm x 148.5mm — matching 1/4th of an A4 sheet, identical to each slot in 4-up A4 printing).
 */
export async function downloadSingleReceiptPdf(
  receipt: ReceiptRecord,
  options: ReceiptPdfOptions = {}
): Promise<void> {
  const template = options.template || DEFAULT_RECEIPT_TEMPLATE;
  const logoDataUrl = template.showLogo ? await loadLogoDataUrl(options.logoUrl) : null;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [105, 148.5],
    compress: true,
  });

  drawReceiptBox(doc, receipt, {
    x: 4.5,
    y: 4.5,
    w: 96,
    h: 139.5,
    logoDataUrl,
    footerText: options.footerText || '',
    schoolContact: options.schoolContact,
    sessionName: options.sessionName,
    template,
    annualSnapshot: options.annualSnapshot ?? options.getAnnualSnapshot?.(receipt),
    variant: 'quad',
  });

  const fileName = `receipt-${safeFileSegment(receipt.receiptNumber)}.pdf`;
  doc.save(fileName);
}

/**
 * Generates and directly downloads a 4-Up A4 Sheet PDF (210mm x 297mm)
 * placing 4 equal-sized distinct receipts per A4 page with dashed cutting guides.
 */
export async function downloadFourUpReceiptsPdf(
  receipts: ReceiptRecord[],
  options: ReceiptPdfOptions = {}
): Promise<void> {
  if (receipts.length === 0) return;

  const template = options.template || DEFAULT_RECEIPT_TEMPLATE;
  const logoDataUrl = template.showLogo ? await loadLogoDataUrl(options.logoUrl) : null;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const slots = [
    { x: 5, y: 5, w: 96, h: 139.5 },
    { x: 109, y: 5, w: 96, h: 139.5 },
    { x: 5, y: 152.5, w: 96, h: 139.5 },
    { x: 109, y: 152.5, w: 96, h: 139.5 },
  ];

  const totalPages = Math.ceil(receipts.length / 4);

  for (let p = 0; p < totalPages; p++) {
    if (p > 0) doc.addPage('a4', 'portrait');

    // Subtle dashed cutting guides in center of A4 sheet
    doc.setDrawColor(180, 190, 204);
    doc.setLineWidth(0.25);
    doc.setLineDashPattern([2, 2], 0);
    doc.line(105, 3, 105, 294);
    doc.line(3, 148.5, 207, 148.5);
    doc.setLineDashPattern([], 0);

    const pageReceipts = receipts.slice(p * 4, p * 4 + 4);
    pageReceipts.forEach((rcp, idx) => {
      const slot = slots[idx];
      drawReceiptBox(doc, rcp, {
        x: slot.x,
        y: slot.y,
        w: slot.w,
        h: slot.h,
        logoDataUrl,
        footerText: options.footerText || '',
        schoolContact: options.schoolContact,
        sessionName: options.sessionName,
        template,
        annualSnapshot: options.getAnnualSnapshot?.(rcp) ?? options.annualSnapshot,
        variant: 'quad',
      });
    });
  }

  const fileName =
    receipts.length === 1
      ? `receipt-A4-${safeFileSegment(receipts[0].receiptNumber)}.pdf`
      : `fee-receipts-A4-${getTodayDateSlug()}-${receipts.length}pcs.pdf`;
  doc.save(fileName);
}
