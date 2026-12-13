import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  IndianRupee,
  CheckCircle2,
  Printer,
  FileDown,
  RotateCcw,
  AlertCircle,
} from 'lucide-react';
import { useSchoolData } from '../context/SchoolDataContext';
import { formatINR, getTodayISO } from '../lib/validation';
import { downloadSingleReceiptPdf } from '../lib/receiptPdf';
import { computeStudentAnnualSnapshot, loadReceiptTemplate } from '../lib/receiptTemplate';
import { DEFAULT_LOGO_PATH, type PaymentMethod, type PaymentRecord, type ReceiptRecord } from '../types/models';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface FeeCollectionPageProps {
  preselectedStudentId: string | null;
  onClearPreselected: () => void;
  onOpenReceiptPrint: (receiptId: string) => void;
}

const PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'UPI', 'Bank Transfer', 'Cheque'];

export const FeeCollectionPage: React.FC<FeeCollectionPageProps> = ({
  preselectedStudentId,
  onClearPreselected,
  onOpenReceiptPrint,
}) => {
  const {
    school,
    activeSession,
    sessionStudents,
    studentFeeSummaries,
    sessionPayments,
    sessionReceipts,
    collectFee,
    reversePayment,
    pushToast,
  } = useSchoolData();

  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(preselectedStudentId || '');
  const [selectedObligationId, setSelectedObligationId] = useState<string>('');
  const [amountInput, setAmountInput] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [paymentDate, setPaymentDate] = useState(getTodayISO());
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<ReceiptRecord | null>(null);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);

  // Reversal modal state
  const [reverseTarget, setReverseTarget] = useState<PaymentRecord | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reversing, setReversing] = useState(false);

  useEffect(() => {
    if (preselectedStudentId) {
      setSelectedStudentId(preselectedStudentId);
      onClearPreselected();
    }
  }, [preselectedStudentId, onClearPreselected]);

  const activeStudents = useMemo(
    () => sessionStudents.filter((s) => s.status === 'active'),
    [sessionStudents]
  );

  const searchMatches = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return activeStudents.slice(0, 12);
    return activeStudents
      .filter(
        (s) =>
          s.studentName.toLowerCase().includes(q) ||
          s.admissionNumber.toLowerCase().includes(q) ||
          s.fatherName.toLowerCase().includes(q) ||
          s.mobile.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [activeStudents, studentSearch]);

  const selectedStudent = useMemo(
    () => sessionStudents.find((s) => s.id === selectedStudentId) || null,
    [sessionStudents, selectedStudentId]
  );

  const selectedSummary = selectedStudent ? studentFeeSummaries.get(selectedStudent.id) : undefined;
  const pendingItems = useMemo(
    () => (selectedSummary ? selectedSummary.items.filter((i) => i.remainingAmount > 0) : []),
    [selectedSummary]
  );

  const selectedItem = useMemo(
    () => pendingItems.find((i) => i.obligationId === selectedObligationId) || pendingItems[0] || null,
    [pendingItems, selectedObligationId]
  );

  // Sync default amount when switching fee obligation
  useEffect(() => {
    if (selectedItem) {
      setSelectedObligationId(selectedItem.obligationId);
      setAmountInput(String(selectedItem.remainingAmount));
    } else {
      setAmountInput('');
    }
  }, [selectedItem?.obligationId, selectedItem?.remainingAmount]);

  const studentPayments = useMemo(
    () => (selectedStudent ? sessionPayments.filter((p) => p.studentId === selectedStudent.id) : []),
    [sessionPayments, selectedStudent]
  );

  const handleCollectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return; // Strict duplicate-click guard
    setFormError(null);

    if (!selectedStudent || !selectedItem) {
      setFormError('Select a student and a pending fee period.');
      return;
    }

    const amt = Number(amountInput);
    if (!Number.isFinite(amt) || amt <= 0) {
      setFormError('Enter a valid payment amount greater than ₹0.');
      return;
    }
    if (amt > selectedItem.remainingAmount) {
      setFormError(
        `Amount ₹${amt} exceeds the remaining balance of ${formatINR(selectedItem.remainingAmount)} for ${selectedItem.feeCategoryName} (${selectedItem.periodLabel}).`
      );
      return;
    }

    setSubmitting(true);
    try {
      const { receipt } = await collectFee({
        studentId: selectedStudent.id,
        feeCategoryId: selectedItem.feeCategoryId,
        feeCategoryName: selectedItem.feeCategoryName,
        feeStructureId: selectedItem.feeStructureId,
        periodKey: selectedItem.periodKey,
        periodLabel: selectedItem.periodLabel,
        dueDate: selectedItem.dueDate,
        totalObligationAmount: selectedItem.totalAmount,
        amountPaid: amt,
        paymentMethod,
        referenceNumber,
        paymentDate,
        notes,
      });
      setLastReceipt(receipt);
      setReferenceNumber('');
      setNotes('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Payment recording failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReverse = async () => {
    if (!reverseTarget) return;
    if (reverseReason.trim().length < 3) {
      pushToast('error', 'Reason Required', 'Please enter a reversal reason (at least 3 characters).');
      return;
    }
    setReversing(true);
    try {
      await reversePayment(reverseTarget.id, reverseReason);
      setReverseTarget(null);
      setReverseReason('');
    } catch (err) {
      pushToast('error', 'Reversal Failed', err instanceof Error ? err.message : 'Unable to reverse payment.');
    } finally {
      setReversing(false);
    }
  };

  const handleDownloadReceiptPdf = async (receipt: ReceiptRecord) => {
    if (downloadingPdfId) return;
    setDownloadingPdfId(receipt.id);
    try {
      const template = loadReceiptTemplate(school?.id);
      const schoolContact = [school?.mobile, school?.email].filter(Boolean).join(' | ');
      const annualSnapshot = computeStudentAnnualSnapshot(
        receipt,
        studentFeeSummaries,
        sessionPayments
      );
      await downloadSingleReceiptPdf(receipt, {
        logoUrl: school?.logoUrl || DEFAULT_LOGO_PATH,
        schoolContact,
        footerText: school?.receiptFooter || '',
        sessionName: activeSession?.name,
        template,
        annualSnapshot,
      });
      pushToast('success', 'Receipt PDF Downloaded', `Saved ${receipt.receiptNumber}.pdf`);
    } catch (err) {
      pushToast(
        'error',
        'PDF Export Failed',
        err instanceof Error ? err.message : 'Unable to generate receipt PDF.'
      );
    } finally {
      setDownloadingPdfId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Fee Collection</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Record full or partial fee payments for Session {activeSession?.name}. Each payment generates a unique transaction ID and downloadable PDF receipt.
        </p>
      </div>

      {/* Instant Receipt Banner after Successful Payment */}
      {lastReceipt && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-emerald-900">
                Payment Recorded — Receipt {lastReceipt.receiptNumber}
              </p>
              <p className="text-xs text-emerald-800 mt-0.5">
                {lastReceipt.studentName} ({lastReceipt.admissionNumber}) · {lastReceipt.feeCategoryName} ({lastReceipt.periodLabel}) ·{' '}
                <strong className="font-mono">{formatINR(lastReceipt.amountPaid)}</strong> via {lastReceipt.paymentMethod} · Remaining due:{' '}
                <strong className="font-mono">{formatINR(lastReceipt.remainingDue)}</strong>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={downloadingPdfId === lastReceipt.id}
              onClick={() => handleDownloadReceiptPdf(lastReceipt)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50 whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" />
              {downloadingPdfId === lastReceipt.id ? 'Generating...' : 'Download PDF'}
            </button>
            <button
              type="button"
              onClick={() => onOpenReceiptPrint(lastReceipt.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Receipt (A4)
            </button>
            <button
              type="button"
              onClick={() => setLastReceipt(null)}
              className="px-3 py-2 text-xs font-medium text-emerald-900 hover:bg-emerald-100 rounded-lg"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Left: Student Selector */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200">
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              1. Search & Select Student
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="Name, Adm #, Father, Mobile..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F2544]"
              />
            </div>
          </div>

          <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
            {searchMatches.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No active students match your search in session {activeSession?.name}.
              </div>
            ) : (
              searchMatches.map((stu) => {
                const sum = studentFeeSummaries.get(stu.id);
                const isSelected = stu.id === selectedStudentId;
                return (
                  <button
                    key={stu.id}
                    type="button"
                    onClick={() => {
                      setSelectedStudentId(stu.id);
                      setSelectedObligationId('');
                      setFormError(null);
                    }}
                    className={`w-full px-4 py-3 text-left transition-colors flex items-center justify-between gap-2 ${
                      isSelected ? 'bg-[#0F2544] text-white' : 'hover:bg-slate-50 text-slate-900'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{stu.studentName}</p>
                      <p className={`text-xs truncate ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}>
                        {stu.admissionNumber} · {stu.className}-{stu.sectionName}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`text-xs font-mono tabular-nums font-semibold ${isSelected ? 'text-amber-300' : 'text-amber-700'}`}>
                        {formatINR(sum?.totalRemaining || 0)}
                      </p>
                      <p className={`text-[10px] ${isSelected ? 'text-slate-300' : 'text-slate-400'}`}>due</p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Payment Form + Ledger */}
        <div className="lg:col-span-8 space-y-6">
          {!selectedStudent ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
              <IndianRupee className="w-8 h-8 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-semibold text-slate-800">Select a student to collect fees</h3>
              <p className="text-sm text-slate-500 mt-1">
                Choose a student from the left list to view their fee obligations, pending dues, and payment history.
              </p>
            </div>
          ) : (
            <>
              {/* Student Fee Summary Strip */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">{selectedStudent.studentName}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Adm <span className="font-mono font-semibold text-slate-700">{selectedStudent.admissionNumber}</span> · Father: {selectedStudent.fatherName} · {selectedStudent.className}-{selectedStudent.sectionName}
                  </p>
                </div>
                <div className="flex items-center gap-6">
                  <div>
                    <p className="text-[11px] text-slate-500">Total Payable</p>
                    <p className="text-sm font-mono font-semibold tabular-nums text-slate-900">
                      {formatINR(selectedSummary?.totalPayable || 0)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Paid</p>
                    <p className="text-sm font-mono font-semibold tabular-nums text-emerald-700">
                      {formatINR(selectedSummary?.totalPaid || 0)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Pending</p>
                    <p className="text-sm font-mono font-semibold tabular-nums text-amber-700">
                      {formatINR(selectedSummary?.totalRemaining || 0)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Payment Collection Form */}
              <div className="bg-white border border-slate-200 rounded-xl p-6">
                <h4 className="text-sm font-semibold text-slate-900 mb-4">2. Record Fee Payment</h4>

                {pendingItems.length === 0 ? (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                    All configured fees for {selectedStudent.studentName} in session {activeSession?.name} are settled, or no fee structure has been configured for {selectedStudent.className} yet.
                  </div>
                ) : (
                  <form onSubmit={handleCollectSubmit} className="space-y-4">
                    {formError && (
                      <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{formError}</span>
                      </div>
                    )}

                    <div className="grid sm:grid-cols-2 gap-4">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          Fee Category & Period *
                        </label>
                        <select
                          value={selectedItem?.obligationId || ''}
                          onChange={(e) => setSelectedObligationId(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0F2544]"
                        >
                          {pendingItems.map((item) => (
                            <option key={item.obligationId} value={item.obligationId}>
                              {item.feeCategoryName} — {item.periodLabel} (Due: {formatINR(item.remainingAmount)} of {formatINR(item.totalAmount)})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          Amount Received (₹) * <span className="text-slate-400 font-normal">(Partial allowed)</span>
                        </label>
                        <input
                          type="number"
                          required
                          min={1}
                          max={selectedItem?.remainingAmount || 10000000}
                          step={1}
                          value={amountInput}
                          onChange={(e) => setAmountInput(e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono tabular-nums font-semibold border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                        />
                        {selectedItem && (
                          <p className="text-[11px] text-slate-500 mt-1">
                            Previous Due: <span className="font-mono">{formatINR(selectedItem.remainingAmount)}</span> · Remaining After Payment:{' '}
                            <span className="font-mono font-semibold text-slate-800">
                              {formatINR(Math.max(0, selectedItem.remainingAmount - (Number(amountInput) || 0)))}
                            </span>
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">Payment Date *</label>
                        <input
                          type="date"
                          required
                          value={paymentDate}
                          onChange={(e) => setPaymentDate(e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">Payment Method *</label>
                        <div className="grid grid-cols-2 gap-2">
                          {PAYMENT_METHODS.map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setPaymentMethod(m)}
                              className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                                paymentMethod === m
                                  ? 'border-[#0F2544] bg-[#0F2544] text-white'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {m}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1.5">
                            UPI / Bank Ref / Cheque #
                          </label>
                          <input
                            type="text"
                            value={referenceNumber}
                            onChange={(e) => setReferenceNumber(e.target.value)}
                            placeholder="Optional reference number"
                            className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1.5">Remarks</label>
                          <input
                            type="text"
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Optional note"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-3">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
                      >
                        <IndianRupee className="w-4 h-4" />
                        {submitting ? 'Saving Transaction...' : 'Save Payment & Generate Receipt'}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Student Payment History */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-slate-900">
                    Previous Payments — {selectedStudent.studentName} ({studentPayments.length})
                  </h4>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                        <th className="px-4 py-2.5">Date</th>
                        <th className="px-4 py-2.5">Receipt #</th>
                        <th className="px-4 py-2.5">Fee & Period</th>
                        <th className="px-4 py-2.5">Mode</th>
                        <th className="px-4 py-2.5 text-right">Paid</th>
                        <th className="px-4 py-2.5 text-right">Rem. Due</th>
                        <th className="px-4 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {studentPayments.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-4 py-6 text-center text-xs text-slate-500">
                            No payments recorded for this student in {activeSession?.name}.
                          </td>
                        </tr>
                      ) : (
                        studentPayments.map((p) => {
                          const rcp = sessionReceipts.find((r) => r.paymentId === p.id);
                          return (
                          <tr key={p.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{p.paymentDate}</td>
                            <td className="px-4 py-2.5 font-mono text-xs font-semibold text-[#0F2544]">
                              {p.receiptNumber}
                              {p._syncStatus === 'pending' && (
                                <span className="block text-[10px] text-amber-600 font-sans font-normal">Pending sync</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-xs text-slate-800">
                              {p.feeCategoryName} · {p.periodLabel}
                              {p.status === 'reversed' && (
                                <span className="block text-[11px] text-red-600">Reversed: {p.reversalReason}</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-xs text-slate-600">{p.paymentMethod}</td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {formatINR(p.amountPaid)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-slate-600">
                              {formatINR(p.remainingDue)}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <div className="inline-flex items-center justify-end gap-3">
                                {rcp && (
                                  <button
                                    type="button"
                                    disabled={downloadingPdfId === rcp.id}
                                    onClick={() => handleDownloadReceiptPdf(rcp)}
                                    title={`Download ${rcp.receiptNumber}.pdf`}
                                    className="inline-flex items-center gap-1 text-xs text-emerald-700 hover:text-emerald-900 font-medium disabled:opacity-50"
                                  >
                                    <FileDown className="w-3.5 h-3.5" />
                                    {downloadingPdfId === rcp.id ? '...' : 'PDF'}
                                  </button>
                                )}
                                {p.status === 'completed' ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReverseTarget(p);
                                      setReverseReason('');
                                    }}
                                    className="inline-flex items-center gap-1 text-xs text-red-600 hover:text-red-800 font-medium"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    Reverse
                                  </button>
                                ) : (
                                  <span className="text-xs text-slate-400">Voided</span>
                                )}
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
            </>
          )}
        </div>
      </div>

      {/* Authorized Payment Reversal Dialog */}
      {reverseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-md w-full p-6">
            <h3 className="text-base font-semibold text-slate-900">Reverse Payment {reverseTarget.receiptNumber}?</h3>
            <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
              Financial records are immutable and never deleted. Reversing marks transaction{' '}
              <span className="font-mono font-semibold">{reverseTarget.transactionId}</span> ({formatINR(reverseTarget.amountPaid)}) as reversed, voids the receipt, restores the pending fee balance, and logs an audit entry.
            </p>
            <div className="mt-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">Reversal Reason *</label>
              <input
                type="text"
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                placeholder="e.g. Cheque bounced / Entered under wrong period"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
              />
            </div>
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setReverseTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={reversing}
                onClick={handleConfirmReverse}
                className="px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50"
              >
                {reversing ? 'Reversing...' : 'Confirm Reversal'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Keep ConfirmDialog import active if needed */}
      <ConfirmDialog
        open={false}
        title=""
        description=""
        onConfirm={() => {}}
        onCancel={() => {}}
      />
    </div>
  );
};
