import type { PaymentRecord, ReceiptRecord } from '../types/models';
import type { StudentFeeSummary } from './feeCalculator';

export interface ReceiptCustomField {
  id: string;
  label: string;
  value: string;
  enabled: boolean;
}

export interface ReceiptTemplateConfig {
  receiptTitle: string;
  showLogo: boolean;
  showSchoolAddress: boolean;
  showSchoolContact: boolean;
  showTransactionId: boolean;
  showFatherName: boolean;
  showItemBalance: boolean;
  // Annual session breakdown (Total Fee, Paid + Installments, Remaining Balance)
  showAnnualTotalFee: boolean;
  annualTotalFeeLabel: string;
  showAnnualPaidWithInstallments: boolean;
  annualPaidLabel: string;
  showAnnualRemainingDue: boolean;
  annualRemainingLabel: string;
  // Footer & signature
  showSignature: boolean;
  signatureLabel: string;
  footerNoteOverride: string;
  // User-defined custom label/value fields
  customFields: ReceiptCustomField[];
}

export interface StudentAnnualSnapshot {
  annualTotalFee: number;
  annualTotalPaid: number;
  annualRemainingDue: number;
  installmentCount: number;
}

export const DEFAULT_RECEIPT_TEMPLATE: ReceiptTemplateConfig = {
  receiptTitle: 'FEE RECEIPT',
  showLogo: true,
  showSchoolAddress: true,
  showSchoolContact: true,
  showTransactionId: true,
  showFatherName: true,
  showItemBalance: true,
  showAnnualTotalFee: true,
  annualTotalFeeLabel: 'Total Annual Fee',
  showAnnualPaidWithInstallments: true,
  annualPaidLabel: 'Total Paid',
  showAnnualRemainingDue: true,
  annualRemainingLabel: 'Total Annual Balance',
  showSignature: true,
  signatureLabel: 'Authorized Signature',
  footerNoteOverride: '',
  customFields: [],
};

const STORAGE_PREFIX = 'scholarledger_receipt_template_v1_';

function storageKey(schoolId?: string): string {
  return `${STORAGE_PREFIX}${schoolId || 'default'}`;
}

export function loadReceiptTemplate(schoolId?: string): ReceiptTemplateConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_RECEIPT_TEMPLATE };
  try {
    const raw = window.localStorage.getItem(storageKey(schoolId));
    if (!raw) return { ...DEFAULT_RECEIPT_TEMPLATE };
    const parsed = JSON.parse(raw) as Partial<ReceiptTemplateConfig>;
    return {
      ...DEFAULT_RECEIPT_TEMPLATE,
      ...parsed,
      customFields: Array.isArray(parsed.customFields)
        ? parsed.customFields
            .filter(
              (f): f is ReceiptCustomField =>
                !!f && typeof f.id === 'string' && typeof f.label === 'string' && typeof f.value === 'string'
            )
            .map((f) => ({
              id: f.id,
              label: f.label.slice(0, 60),
              value: f.value.slice(0, 120),
              enabled: f.enabled !== false,
            }))
        : [],
    };
  } catch {
    return { ...DEFAULT_RECEIPT_TEMPLATE };
  }
}

export function saveReceiptTemplate(schoolId: string | undefined, config: ReceiptTemplateConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(schoolId), JSON.stringify(config));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

export function resetReceiptTemplate(schoolId?: string): ReceiptTemplateConfig {
  const fresh = { ...DEFAULT_RECEIPT_TEMPLATE, customFields: [] };
  saveReceiptTemplate(schoolId, fresh);
  return fresh;
}

/**
 * Computes the student's live full-session annual fee summary & installment count
 * from the active ledger so every receipt automatically displays accurate
 * Total Annual Fee, Total Paid (with installment count), and Annual Remaining Balance.
 */
export function computeStudentAnnualSnapshot(
  receipt: ReceiptRecord,
  studentFeeSummaries: Map<string, StudentFeeSummary>,
  sessionPayments: PaymentRecord[]
): StudentAnnualSnapshot {
  const summary = studentFeeSummaries.get(receipt.studentId);
  const completedPayments = sessionPayments.filter(
    (p) => p.studentId === receipt.studentId && p.status === 'completed'
  );
  const paidFromPayments = completedPayments.reduce((sum, p) => sum + p.amountPaid, 0);

  const annualTotalPaid = summary ? summary.totalPaid : Math.max(paidFromPayments, receipt.amountPaid);
  const annualTotalFee = summary
    ? summary.totalPayable
    : Math.max(annualTotalPaid + receipt.remainingDue, receipt.previousDue);
  const annualRemainingDue = summary
    ? summary.totalRemaining
    : Math.max(0, annualTotalFee - annualTotalPaid);

  const installmentCount = Math.max(
    completedPayments.length,
    receipt.status === 'valid' ? 1 : 0
  );

  return {
    annualTotalFee,
    annualTotalPaid,
    annualRemainingDue,
    installmentCount,
  };
}
