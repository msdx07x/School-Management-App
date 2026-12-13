import React, { useEffect, useMemo, useState } from 'react';
import {
  Printer,
  Search,
  CheckSquare,
  Square,
  FileDown,
  Layers,
  X,
  Download,
  SlidersHorizontal,
  Plus,
  Trash2,
  RotateCcw,
} from 'lucide-react';
import { useSchoolData } from '../context/SchoolDataContext';
import { formatINR } from '../lib/validation';
import { downloadFourUpReceiptsPdf, downloadSingleReceiptPdf } from '../lib/receiptPdf';
import {
  computeStudentAnnualSnapshot,
  loadReceiptTemplate,
  resetReceiptTemplate,
  saveReceiptTemplate,
  type ReceiptCustomField,
  type ReceiptTemplateConfig,
  type StudentAnnualSnapshot,
} from '../lib/receiptTemplate';
import { DEFAULT_LOGO_PATH, type ReceiptRecord } from '../types/models';
import { PaginationBar } from '../components/PaginationBar';

interface ReceiptsPageProps {
  focusedReceiptId: string | null;
  onClearFocusedReceipt: () => void;
}

const CUSTOM_FIELD_PRESETS: Array<{ label: string; value: string }> = [
  { label: 'Next Due Date', value: '10th of next month' },
  { label: 'Cashier', value: 'School Accounts Office' },
  { label: 'Remarks', value: 'Thank you for timely payment' },
  { label: 'Bus / Transport', value: 'Included' },
];

/**
 * Single Receipt Slot Component — calibrated to fit exactly 4 equal slots
 * (2 columns x 2 rows) on a single A4 sheet (210mm x 297mm) with zero overflow,
 * reflecting all live customizations (Annual Fee Summary, Installments, Custom Fields).
 */
const ReceiptCardSlot: React.FC<{
  receipt: ReceiptRecord | null;
  logoUrl: string;
  schoolContact: string;
  footerText: string;
  sessionName?: string;
  template: ReceiptTemplateConfig;
  annualSnapshot?: StudentAnnualSnapshot;
  slotIndex: number;
}> = ({
  receipt,
  logoUrl,
  schoolContact,
  footerText,
  sessionName,
  template,
  annualSnapshot,
  slotIndex,
}) => {
  if (!receipt) {
    return (
      <div className="a4-receipt-slot flex items-center justify-center text-center">
        <div className="no-print border border-dashed border-slate-200 rounded-lg p-6 w-full h-full flex flex-col items-center justify-center text-slate-400">
          <p className="text-xs font-medium">Empty Slot {slotIndex + 1}</p>
          <p className="text-[11px] mt-1">Select another receipt to fill this A4 quadrant</p>
        </div>
      </div>
    );
  }

  const showAnnualStrip =
    !!annualSnapshot &&
    (template.showAnnualTotalFee ||
      template.showAnnualPaidWithInstallments ||
      template.showAnnualRemainingDue);

  const activeCustomFields = template.customFields.filter(
    (f) => f.enabled && f.label.trim().length > 0
  );

  const effectiveFooter =
    template.footerNoteOverride.trim() || footerText || 'Retain this receipt for school records.';

  return (
    <div className="a4-receipt-slot text-slate-900 text-[9.5px] leading-tight">
      <div>
        {/* Top School Header */}
        <div className="flex items-start gap-2 pb-1.5 border-b border-slate-300">
          {template.showLogo && (
            <img
              src={logoUrl || DEFAULT_LOGO_PATH}
              alt="School Emblem"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-md object-cover border border-slate-200 shrink-0"
            />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] font-bold text-[#0F2544] leading-snug truncate font-display">
              {receipt.schoolNameSnapshot}
            </p>
            {template.showSchoolAddress && (
              <p className="text-[8px] text-slate-600 truncate leading-tight">
                {receipt.schoolAddressSnapshot || 'Official Fee Payment Receipt'}
              </p>
            )}
            {template.showSchoolContact && schoolContact && (
              <p className="text-[7.5px] text-slate-500 truncate leading-tight">{schoolContact}</p>
            )}
          </div>
          <div className="text-right shrink-0">
            <p className="text-[8.5px] font-bold uppercase tracking-wider text-[#0F2544] bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
              {template.receiptTitle || 'FEE RECEIPT'}
            </p>
            {receipt.status === 'voided' ? (
              <p className="text-[8px] font-bold text-red-600 uppercase mt-0.5">VOIDED</p>
            ) : (
              sessionName && <p className="text-[7.5px] text-slate-500 mt-0.5">Session {sessionName}</p>
            )}
          </div>
        </div>

        {/* Receipt & Transaction Metadata */}
        <div className="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[9px] bg-slate-50 px-2 py-1 rounded border border-slate-200">
          <div className="truncate">
            <span className="text-slate-500">Receipt #: </span>
            <span className="font-mono font-semibold text-slate-900">{receipt.receiptNumber}</span>
          </div>
          <div className="text-right truncate">
            <span className="text-slate-500">Date: </span>
            <span className="font-mono font-medium text-slate-900">{receipt.paymentDate}</span>
          </div>
          {template.showTransactionId && (
            <div className="col-span-2 truncate">
              <span className="text-slate-500">Txn ID: </span>
              <span className="font-mono text-[8px] text-slate-700">{receipt.transactionId}</span>
            </div>
          )}
        </div>

        {/* Student Details */}
        <div className="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[9px]">
          <div className="truncate">
            <span className="text-slate-500">Student: </span>
            <span className="font-semibold text-slate-900">{receipt.studentName}</span>
          </div>
          <div className="text-right truncate">
            <span className="text-slate-500">Adm #: </span>
            <span className="font-mono font-semibold text-slate-900">{receipt.admissionNumber}</span>
          </div>
          {template.showFatherName ? (
            <>
              <div className="truncate">
                <span className="text-slate-500">Father: </span>
                <span className="text-slate-800">{receipt.fatherName}</span>
              </div>
              <div className="text-right truncate">
                <span className="text-slate-500">Class: </span>
                <span className="font-medium text-slate-900">
                  {receipt.className} - {receipt.sectionName}
                </span>
              </div>
            </>
          ) : (
            <div className="col-span-2 truncate">
              <span className="text-slate-500">Class: </span>
              <span className="font-medium text-slate-900">
                {receipt.className} - {receipt.sectionName}
              </span>
            </div>
          )}
        </div>

        {/* Fee Line Item Table */}
        <table className="mt-1.5 w-full border-collapse border border-slate-300 text-[9px]">
          <thead>
            <tr className="bg-slate-100 text-slate-700">
              <th className="border border-slate-300 px-1.5 py-0.5 text-left font-semibold">Fee Category</th>
              <th className="border border-slate-300 px-1.5 py-0.5 text-left font-semibold">Period</th>
              <th className="border border-slate-300 px-1.5 py-0.5 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-slate-300 px-1.5 py-1 font-medium text-slate-900">
                {receipt.feeCategoryName}
              </td>
              <td className="border border-slate-300 px-1.5 py-1 text-slate-700">
                {receipt.periodLabel}
              </td>
              <td className="border border-slate-300 px-1.5 py-1 text-right font-mono font-bold text-slate-900 tabular-nums">
                {formatINR(receipt.amountPaid)}
              </td>
            </tr>
          </tbody>
        </table>

        {/* Payment Mode & Current Item Balance */}
        <div className="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[9px] bg-slate-50/70 px-1.5 py-1 rounded border border-slate-200/80">
          <div>
            <span className="text-slate-500">Mode: </span>
            <span className="font-semibold text-slate-900">{receipt.paymentMethod}</span>
          </div>
          {template.showItemBalance ? (
            <>
              <div className="text-right font-mono tabular-nums">
                <span className="text-slate-500 font-sans">Prev Due: </span>
                <span>{formatINR(receipt.previousDue)}</span>
              </div>
              <div>
                <span className="text-slate-500">Paid Now: </span>
                <span className="font-mono font-bold text-emerald-800 tabular-nums">
                  {formatINR(receipt.amountPaid)}
                </span>
              </div>
              <div className="text-right font-mono tabular-nums">
                <span className="text-slate-500 font-sans">Item Bal: </span>
                <span className="font-semibold text-slate-900">{formatINR(receipt.remainingDue)}</span>
              </div>
            </>
          ) : (
            <div className="text-right font-mono tabular-nums">
              <span className="text-slate-500 font-sans">Paid Now: </span>
              <span className="font-bold text-emerald-800">{formatINR(receipt.amountPaid)}</span>
            </div>
          )}
        </div>

        {/* Annual Session Summary (Total Fee, Paid + Installments, Annual Balance) */}
        {showAnnualStrip && annualSnapshot && (
          <div className="mt-1.5 grid grid-flow-col auto-cols-fr divide-x divide-slate-300/80 bg-[#F0F6FF] border border-[#BFD3EC] rounded px-1 py-1 text-center">
            {template.showAnnualTotalFee && (
              <div className="px-1 min-w-0">
                <p className="text-[7.5px] text-slate-600 truncate">
                  {template.annualTotalFeeLabel || 'Total Annual Fee'}
                </p>
                <p className="font-mono tabular-nums text-[8.5px] font-bold text-[#0F2544] truncate">
                  {formatINR(annualSnapshot.annualTotalFee)}
                </p>
              </div>
            )}
            {template.showAnnualPaidWithInstallments && (
              <div className="px-1 min-w-0">
                <p className="text-[7.5px] text-slate-600 truncate">
                  {template.annualPaidLabel || 'Total Paid'}
                </p>
                <p className="font-mono tabular-nums text-[8.5px] font-bold text-emerald-800 truncate">
                  {formatINR(annualSnapshot.annualTotalPaid)} ({annualSnapshot.installmentCount} inst.)
                </p>
              </div>
            )}
            {template.showAnnualRemainingDue && (
              <div className="px-1 min-w-0">
                <p className="text-[7.5px] text-slate-600 truncate">
                  {template.annualRemainingLabel || 'Total Annual Balance'}
                </p>
                <p
                  className={`font-mono tabular-nums text-[8.5px] font-bold truncate ${
                    annualSnapshot.annualRemainingDue > 0 ? 'text-amber-700' : 'text-emerald-800'
                  }`}
                >
                  {formatINR(annualSnapshot.annualRemainingDue)}
                </p>
              </div>
            )}
          </div>
        )}

        {/* User Custom Fields */}
        {activeCustomFields.length > 0 && (
          <div className="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[8.2px]">
            {activeCustomFields.slice(0, 6).map((cf) => (
              <div key={cf.id} className="truncate">
                <span className="font-semibold text-slate-600">{cf.label}: </span>
                <span className="text-slate-900">{cf.value || '-'}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer & Authorized Signature */}
      <div className="pt-1.5 border-t border-slate-200 flex items-end justify-between gap-2">
        <p className="text-[7.5px] text-slate-500 max-w-[62%] leading-snug line-clamp-2">
          {effectiveFooter}
        </p>
        {template.showSignature && (
          <div className="text-center w-28 shrink-0">
            <div className="h-5 border-b border-slate-400" />
            <p className="text-[7.5px] text-slate-600 mt-0.5 font-medium truncate">
              {template.signatureLabel || 'Authorized Signature'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export const ReceiptsPage: React.FC<ReceiptsPageProps> = ({
  focusedReceiptId,
  onClearFocusedReceipt,
}) => {
  const {
    school,
    activeSession,
    sessionReceipts,
    sessionPayments,
    studentFeeSummaries,
    pushToast,
  } = useSchoolData();

  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [downloadingBatch, setDownloadingBatch] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Receipt Template Customization state
  const [template, setTemplate] = useState<ReceiptTemplateConfig>(() =>
    loadReceiptTemplate(school?.id)
  );
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldValue, setNewFieldValue] = useState('');

  useEffect(() => {
    setTemplate(loadReceiptTemplate(school?.id));
  }, [school?.id]);

  const updateTemplate = (patch: Partial<ReceiptTemplateConfig>) => {
    setTemplate((prev) => {
      const next = { ...prev, ...patch };
      saveReceiptTemplate(school?.id, next);
      return next;
    });
  };

  const handleAddCustomField = (labelInput?: string, valueInput?: string) => {
    const label = (labelInput ?? newFieldLabel).trim().slice(0, 60);
    const value = (valueInput ?? newFieldValue).trim().slice(0, 120);
    if (!label) {
      pushToast('error', 'Label Required', 'Enter a field name (e.g. Next Due Date or Remarks).');
      return;
    }
    const field: ReceiptCustomField = {
      id: `cf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label,
      value: value || '-',
      enabled: true,
    };
    updateTemplate({ customFields: [...template.customFields, field] });
    if (labelInput === undefined) {
      setNewFieldLabel('');
      setNewFieldValue('');
    }
  };

  const handleUpdateCustomField = (id: string, patch: Partial<ReceiptCustomField>) => {
    updateTemplate({
      customFields: template.customFields.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    });
  };

  const handleDeleteCustomField = (id: string) => {
    updateTemplate({
      customFields: template.customFields.filter((f) => f.id !== id),
    });
  };

  const handleResetTemplate = () => {
    const fresh = resetReceiptTemplate(school?.id);
    setTemplate(fresh);
    pushToast('info', 'Receipt Layout Reset', 'Restored default receipt template settings.');
  };

  useEffect(() => {
    if (focusedReceiptId) {
      setSelectedIds((prev) =>
        prev.includes(focusedReceiptId) ? prev : [focusedReceiptId, ...prev]
      );
      onClearFocusedReceipt();
    }
  }, [focusedReceiptId, onClearFocusedReceipt]);

  const schoolContact = useMemo(() => {
    const parts = [school?.mobile, school?.email].filter(Boolean);
    return parts.join(' | ');
  }, [school?.mobile, school?.email]);

  const getAnnualSnapshot = useMemo(() => {
    return (receipt: ReceiptRecord) =>
      computeStudentAnnualSnapshot(receipt, studentFeeSummaries, sessionPayments);
  }, [studentFeeSummaries, sessionPayments]);

  const filteredReceipts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sessionReceipts;
    return sessionReceipts.filter(
      (r) =>
        r.receiptNumber.toLowerCase().includes(q) ||
        r.transactionId.toLowerCase().includes(q) ||
        r.studentName.toLowerCase().includes(q) ||
        r.admissionNumber.toLowerCase().includes(q) ||
        r.paymentDate.includes(q)
    );
  }, [sessionReceipts, search]);

  const totalPages = Math.max(1, Math.ceil(filteredReceipts.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedReceipts = useMemo(
    () => filteredReceipts.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredReceipts, safePage, pageSize]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectLatestFour = () => {
    const latestFour = filteredReceipts.slice(0, 4).map((r) => r.id);
    setSelectedIds(latestFour);
  };

  const selectedReceipts = useMemo(() => {
    const byId = new Map(sessionReceipts.map((r) => [r.id, r]));
    return selectedIds.map((id) => byId.get(id)).filter((r): r is ReceiptRecord => !!r);
  }, [selectedIds, sessionReceipts]);

  const a4Pages = useMemo(() => {
    if (selectedReceipts.length === 0) return [];
    const pages: Array<Array<ReceiptRecord | null>> = [];
    for (let i = 0; i < selectedReceipts.length; i += 4) {
      const slice: Array<ReceiptRecord | null> = selectedReceipts.slice(i, i + 4);
      while (slice.length < 4) slice.push(null);
      pages.push(slice);
    }
    return pages;
  }, [selectedReceipts]);

  const handlePrintA4 = () => {
    window.print();
  };

  const handleDownloadA4Pdf = async () => {
    if (selectedReceipts.length === 0 || downloadingBatch) return;
    setDownloadingBatch(true);
    try {
      await downloadFourUpReceiptsPdf(selectedReceipts, {
        logoUrl: school?.logoUrl || DEFAULT_LOGO_PATH,
        schoolContact,
        footerText: school?.receiptFooter || '',
        sessionName: activeSession?.name,
        template,
        getAnnualSnapshot,
      });
      pushToast(
        'success',
        'A4 PDF Downloaded',
        `Saved ${selectedReceipts.length} receipt(s) across ${a4Pages.length} A4 sheet(s).`
      );
    } catch (err) {
      pushToast(
        'error',
        'PDF Export Failed',
        err instanceof Error ? err.message : 'Unable to generate PDF.'
      );
    } finally {
      setDownloadingBatch(false);
    }
  };

  const handleDownloadSinglePdf = async (e: React.MouseEvent, receipt: ReceiptRecord) => {
    e.stopPropagation();
    if (downloadingId) return;
    setDownloadingId(receipt.id);
    try {
      await downloadSingleReceiptPdf(receipt, {
        logoUrl: school?.logoUrl || DEFAULT_LOGO_PATH,
        schoolContact,
        footerText: school?.receiptFooter || '',
        sessionName: activeSession?.name,
        template,
        annualSnapshot: getAnnualSnapshot(receipt),
      });
      pushToast('success', 'Receipt PDF Downloaded', `Saved ${receipt.receiptNumber}.pdf`);
    } catch (err) {
      pushToast(
        'error',
        'PDF Export Failed',
        err instanceof Error ? err.message : 'Unable to generate receipt PDF.'
      );
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Screen-only Controls */}
      <div className="no-print space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">Fee Receipts & 4-Up A4 Printing</h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Customize receipt fields (annual fee total, paid installments, remaining balance & custom fields), download PDF, or print 4-up A4 sheets.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setCustomizerOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                customizerOpen
                  ? 'bg-sky-50 border-sky-300 text-sky-900'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {customizerOpen ? 'Hide Customizer' : 'Customize Receipt'}
            </button>
            <button
              type="button"
              onClick={selectLatestFour}
              disabled={filteredReceipts.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" />
              Select Latest 4
            </button>
            <button
              type="button"
              onClick={handleDownloadA4Pdf}
              disabled={selectedReceipts.length === 0 || downloadingBatch}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-40 whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" />
              {downloadingBatch ? 'Generating PDF...' : `Download A4 PDF (${selectedReceipts.length})`}
            </button>
            <button
              type="button"
              onClick={handlePrintA4}
              disabled={selectedReceipts.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg disabled:opacity-40 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print A4 ({selectedReceipts.length})
            </button>
          </div>
        </div>

        {/* Receipt Customizer Drawer Panel */}
        {customizerOpen && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5 shadow-[0_1px_3px_rgba(15,23,42,0.05)]">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Receipt Layout & Custom Fields
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  All changes update your live A4 preview and PDF downloads immediately and save automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={handleResetTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Default
              </button>
            </div>

            {/* Section 1: Annual Fee Summary (Total Annual Fee, Paid + Installments, Balance) */}
            <div className="space-y-3">
              <p className="text-xs font-semibold text-[#0F2544]">
                Annual Session Fee Summary (Auto-Calculated per Student)
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="border border-slate-200 rounded-lg p-3 space-y-2 bg-slate-50/50">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={template.showAnnualTotalFee}
                      onChange={(e) => updateTemplate({ showAnnualTotalFee: e.target.checked })}
                      className="rounded border-slate-300 text-[#0F2544] focus:ring-[#0F2544]"
                    />
                    Show Total Annual Fee
                  </label>
                  <input
                    type="text"
                    value={template.annualTotalFeeLabel}
                    onChange={(e) => updateTemplate({ annualTotalFeeLabel: e.target.value })}
                    placeholder="Label (e.g. Total Annual Fee)"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0F2544]"
                  />
                </div>

                <div className="border border-slate-200 rounded-lg p-3 space-y-2 bg-slate-50/50">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={template.showAnnualPaidWithInstallments}
                      onChange={(e) =>
                        updateTemplate({ showAnnualPaidWithInstallments: e.target.checked })
                      }
                      className="rounded border-slate-300 text-[#0F2544] focus:ring-[#0F2544]"
                    />
                    Show Total Paid & Installments
                  </label>
                  <input
                    type="text"
                    value={template.annualPaidLabel}
                    onChange={(e) => updateTemplate({ annualPaidLabel: e.target.value })}
                    placeholder="Label (e.g. Total Paid)"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0F2544]"
                  />
                </div>

                <div className="border border-slate-200 rounded-lg p-3 space-y-2 bg-slate-50/50">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={template.showAnnualRemainingDue}
                      onChange={(e) => updateTemplate({ showAnnualRemainingDue: e.target.checked })}
                      className="rounded border-slate-300 text-[#0F2544] focus:ring-[#0F2544]"
                    />
                    Show Total Annual Balance
                  </label>
                  <input
                    type="text"
                    value={template.annualRemainingLabel}
                    onChange={(e) => updateTemplate({ annualRemainingLabel: e.target.value })}
                    placeholder="Label (e.g. Total Annual Balance)"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0F2544]"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Standard Details & Labels */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2 border-t border-slate-100">
              <div className="lg:col-span-6 space-y-3">
                <p className="text-xs font-semibold text-[#0F2544]">Receipt Heading, Signature & Footer</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Receipt Title
                    </label>
                    <input
                      type="text"
                      value={template.receiptTitle}
                      onChange={(e) => updateTemplate({ receiptTitle: e.target.value })}
                      placeholder="FEE RECEIPT"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-[#0F2544]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Signature Label
                    </label>
                    <input
                      type="text"
                      value={template.signatureLabel}
                      onChange={(e) => updateTemplate({ signatureLabel: e.target.value })}
                      placeholder="Authorized Signature"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-[#0F2544]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Custom Footer Note (leave blank to use School Settings footer)
                  </label>
                  <input
                    type="text"
                    value={template.footerNoteOverride}
                    onChange={(e) => updateTemplate({ footerNoteOverride: e.target.value })}
                    placeholder={school?.receiptFooter || 'Retain this receipt for school records.'}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-[#0F2544]"
                  />
                </div>

                {/* Visibility Toggles */}
                <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1">
                  {[
                    { key: 'showLogo', label: 'School Logo' },
                    { key: 'showSchoolAddress', label: 'Address' },
                    { key: 'showSchoolContact', label: 'Phone/Email' },
                    { key: 'showFatherName', label: "Father's Name" },
                    { key: 'showTransactionId', label: 'Transaction ID' },
                    { key: 'showItemBalance', label: 'Prev/Item Balance' },
                    { key: 'showSignature', label: 'Signature Line' },
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(template[item.key as keyof ReceiptTemplateConfig])}
                        onChange={(e) =>
                          updateTemplate({ [item.key]: e.target.checked } as Partial<ReceiptTemplateConfig>)
                        }
                        className="rounded border-slate-300 text-[#0F2544] focus:ring-[#0F2544]"
                      />
                      {item.label}
                    </label>
                  ))}
                </div>
              </div>

              {/* Section 3: Custom User-Defined Fields */}
              <div className="lg:col-span-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#0F2544]">
                    Add Custom Fields (Any Extra Info on Receipt)
                  </p>
                  <span className="text-[11px] text-slate-400">
                    {template.customFields.length} added
                  </span>
                </div>

                {/* Quick Preset Buttons */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 mr-1">Quick add:</span>
                  {CUSTOM_FIELD_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => handleAddCustomField(preset.label, preset.value)}
                      className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                    >
                      + {preset.label}
                    </button>
                  ))}
                </div>

                {/* Add New Custom Field Form */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newFieldLabel}
                    onChange={(e) => setNewFieldLabel(e.target.value)}
                    placeholder="Field Label (e.g. Next Due Date)"
                    className="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-[#0F2544]"
                  />
                  <input
                    type="text"
                    value={newFieldValue}
                    onChange={(e) => setNewFieldValue(e.target.value)}
                    placeholder="Value (e.g. 15 May 2026)"
                    className="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-[#0F2544]"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddCustomField()}
                    className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-md whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>

                {/* Existing Custom Fields List */}
                {template.customFields.length > 0 && (
                  <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                    {template.customFields.map((cf) => (
                      <div
                        key={cf.id}
                        className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-md px-2 py-1.5"
                      >
                        <input
                          type="checkbox"
                          checked={cf.enabled}
                          onChange={(e) =>
                            handleUpdateCustomField(cf.id, { enabled: e.target.checked })
                          }
                          className="rounded border-slate-300 text-[#0F2544]"
                        />
                        <input
                          type="text"
                          value={cf.label}
                          onChange={(e) =>
                            handleUpdateCustomField(cf.id, { label: e.target.value })
                          }
                          className="w-1/3 px-2 py-1 text-xs font-medium bg-white border border-slate-200 rounded"
                        />
                        <input
                          type="text"
                          value={cf.value}
                          onChange={(e) =>
                            handleUpdateCustomField(cf.id, { value: e.target.value })
                          }
                          className="flex-1 px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                        />
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomField(cf.id)}
                          title="Remove field"
                          className="p-1 text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Receipt Search & Selection Queue */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by receipt #, transaction ID, student name, admission #..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F2544]"
              />
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-600">
              <span>
                Print Queue: <strong className="font-mono text-slate-900">{selectedReceipts.length}</strong> receipt(s) ·{' '}
                <strong className="font-mono text-slate-900">{a4Pages.length}</strong> A4 sheet(s)
              </span>
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="inline-flex items-center gap-1 text-red-600 hover:text-red-800 font-medium"
                >
                  <X className="w-3.5 h-3.5" />
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 w-10">Pick</th>
                  <th className="px-4 py-2.5">Receipt #</th>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Fee & Period</th>
                  <th className="px-4 py-2.5">Mode</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5 text-right">PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredReceipts.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-xs text-slate-500">
                      No receipts generated yet in session {activeSession?.name}. Collect a fee payment to issue a receipt.
                    </td>
                  </tr>
                ) : (
                  paginatedReceipts.map((r) => {
                    const checked = selectedIds.includes(r.id);
                    const isDownloadingRow = downloadingId === r.id;
                    return (
                      <tr
                        key={r.id}
                        onClick={() => toggleSelect(r.id)}
                        className={`cursor-pointer transition-colors ${
                          checked ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-4 py-2.5 text-[#0F2544]">
                          {checked ? (
                            <CheckSquare className="w-4 h-4" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-300" />
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs font-semibold text-[#0F2544]">
                          {r.receiptNumber}
                          {r.status === 'voided' && (
                            <span className="ml-1.5 text-red-600">(Voided)</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs text-slate-600">
                          {r.paymentDate}
                        </td>
                        <td className="px-4 py-2.5 text-slate-900 font-medium">
                          {r.studentName}{' '}
                          <span className="text-xs text-slate-500 font-normal">
                            ({r.admissionNumber} · {r.className}-{r.sectionName})
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-600">
                          {r.feeCategoryName} · {r.periodLabel}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-600">{r.paymentMethod}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatINR(r.amountPaid)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            disabled={isDownloadingRow}
                            onClick={(e) => handleDownloadSinglePdf(e, r)}
                            title={`Download ${r.receiptNumber}.pdf`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md disabled:opacity-50 whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {isDownloadingRow ? '...' : 'PDF'}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <PaginationBar
            totalItems={filteredReceipts.length}
            page={safePage}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>

        {/* Quick Direct PDF Download Bar */}
        {selectedReceipts.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 px-1">
            <span>
              Click <strong>Download A4 PDF</strong> for a ready-to-print 4-up A4 PDF file with cutting guides, or click <strong>Customize Receipt</strong> above to add/edit fields.
            </span>
            <button
              type="button"
              disabled={downloadingBatch}
              onClick={handleDownloadA4Pdf}
              className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 font-medium whitespace-nowrap disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              {downloadingBatch ? 'Generating A4 PDF...' : 'Download 4-Up A4 PDF'}
            </button>
          </div>
        )}
      </div>

      {/* Exact 4-Up A4 Sheet Print Container */}
      <div className="print-only-root space-y-8 overflow-x-auto pb-6">
        {a4Pages.length === 0 ? (
          <div className="no-print bg-white border border-slate-200 rounded-xl p-12 text-center">
            <Printer className="w-8 h-8 text-slate-300 mx-auto mb-3" />
            <h3 className="text-base font-semibold text-slate-800">A4 Print Preview Empty</h3>
            <p className="text-sm text-slate-500 mt-1">
              Select 1 to 4 distinct receipts from the table above (or click &ldquo;Select Latest 4&rdquo;) to preview, customize, download PDF, or print on a single A4 page.
            </p>
          </div>
        ) : (
          a4Pages.map((slots, pageIdx) => (
            <div key={pageIdx} className="a4-sheet-preview">
              <div className="a4-receipt-grid">
                {slots.map((rcp, idx) => (
                  <ReceiptCardSlot
                    key={rcp ? rcp.id : `empty_${pageIdx}_${idx}`}
                    receipt={rcp}
                    logoUrl={school?.logoUrl || DEFAULT_LOGO_PATH}
                    schoolContact={schoolContact}
                    footerText={school?.receiptFooter || ''}
                    sessionName={activeSession?.name}
                    template={template}
                    annualSnapshot={rcp ? getAnnualSnapshot(rcp) : undefined}
                    slotIndex={idx}
                  />
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
