import type {
  AcademicSession,
  FeeFrequency,
  FeeObligation,
  FeeStructure,
  PaymentRecord,
  Student,
} from '../types/models';

export interface FeePeriodSpec {
  periodKey: string;
  periodLabel: string;
  dueDate: string;
  monthIndex: number; // 0..11 within academic year (Apr..Mar)
}

const ACADEMIC_MONTHS = [
  { offset: 0, month: 4, name: 'April' },
  { offset: 1, month: 5, name: 'May' },
  { offset: 2, month: 6, name: 'June' },
  { offset: 3, month: 7, name: 'July' },
  { offset: 4, month: 8, name: 'August' },
  { offset: 5, month: 9, name: 'September' },
  { offset: 6, month: 10, name: 'October' },
  { offset: 7, month: 11, name: 'November' },
  { offset: 8, month: 12, name: 'December' },
  { offset: 9, month: 1, name: 'January' },
  { offset: 10, month: 2, name: 'February' },
  { offset: 11, month: 3, name: 'March' },
];

export function parseSessionStartYear(session?: AcademicSession): number {
  if (!session) return new Date().getFullYear();
  const match = session.name.match(/(\d{4})/);
  if (match) return parseInt(match[1], 10);
  const dateMatch = session.startDate.match(/(\d{4})/);
  return dateMatch ? parseInt(dateMatch[1], 10) : new Date().getFullYear();
}

export function getPeriodsForFrequency(
  frequency: FeeFrequency,
  session?: AcademicSession
): FeePeriodSpec[] {
  const startYear = parseSessionStartYear(session);
  const endYear = startYear + 1;

  switch (frequency) {
    case 'monthly':
      return ACADEMIC_MONTHS.map((m) => {
        const yr = m.month >= 4 ? startYear : endYear;
        const mm = String(m.month).padStart(2, '0');
        return {
          periodKey: `${yr}-${mm}`,
          periodLabel: `${m.name} ${yr}`,
          dueDate: `${yr}-${mm}-10`,
          monthIndex: m.offset,
        };
      });
    case 'quarterly':
      return [
        { periodKey: `${startYear}-Q1`, periodLabel: `Q1 (Apr–Jun ${startYear})`, dueDate: `${startYear}-04-15`, monthIndex: 0 },
        { periodKey: `${startYear}-Q2`, periodLabel: `Q2 (Jul–Sep ${startYear})`, dueDate: `${startYear}-07-15`, monthIndex: 3 },
        { periodKey: `${startYear}-Q3`, periodLabel: `Q3 (Oct–Dec ${startYear})`, dueDate: `${startYear}-10-15`, monthIndex: 6 },
        { periodKey: `${endYear}-Q4`, periodLabel: `Q4 (Jan–Mar ${endYear})`, dueDate: `${endYear}-01-15`, monthIndex: 9 },
      ];
    case 'half-yearly':
      return [
        { periodKey: `${startYear}-H1`, periodLabel: `Term 1 (Apr–Sep ${startYear})`, dueDate: `${startYear}-04-20`, monthIndex: 0 },
        { periodKey: `${startYear}-H2`, periodLabel: `Term 2 (Oct ${startYear}–Mar ${endYear})`, dueDate: `${startYear}-10-20`, monthIndex: 6 },
      ];
    case 'yearly':
      return [
        { periodKey: `${startYear}-ANNUAL`, periodLabel: `Annual (${startYear}-${String(endYear).slice(-2)})`, dueDate: `${startYear}-05-15`, monthIndex: 0 },
      ];
    case 'one-time':
      return [
        { periodKey: `${startYear}-ONETIME`, periodLabel: `One-Time (${startYear}-${String(endYear).slice(-2)})`, dueDate: `${startYear}-04-15`, monthIndex: 0 },
      ];
  }
}

export interface ComputedFeeItem {
  obligationId: string;
  isFrozen: boolean;
  feeCategoryId: string;
  feeCategoryName: string;
  feeStructureId?: string;
  frequency: FeeFrequency;
  periodKey: string;
  periodLabel: string;
  dueDate: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: 'unpaid' | 'partial' | 'paid';
}

export interface StudentFeeSummary {
  student: Student;
  items: ComputedFeeItem[];
  totalPayable: number;
  totalPaid: number;
  totalRemaining: number;
  paymentStatus: 'paid' | 'partial' | 'unpaid';
}

/**
 * Deterministic obligation ID so duplicate obligations for the same
 * (student, session, category, period) can never be created across devices.
 */
export function buildObligationId(
  studentId: string,
  sessionId: string,
  feeCategoryId: string,
  periodKey: string
): string {
  const clean = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `obl_${clean(studentId)}_${clean(sessionId)}_${clean(feeCategoryId)}_${clean(periodKey)}`.slice(0, 120);
}

/**
 * Computes a student's complete fee ledger for a given academic session.
 * IMPORTANT RULE:
 * - If a frozen FeeObligation exists in the database (created when paid or generated),
 *   its frozen totalAmount is ALWAYS respected — changing a FeeStructure later NEVER
 *   retroactively modifies old payment calculations or issued receipts.
 * - For unpaid future periods where no obligation exists yet, the active FeeStructure
 *   for the student's class and session supplies the current schedule amount.
 * - Never adds automatic late fines or penalties.
 */
export function computeStudentFeeSummary(
  student: Student,
  session: AcademicSession | undefined,
  feeStructures: FeeStructure[],
  obligations: FeeObligation[],
  payments: PaymentRecord[]
): StudentFeeSummary {
  const sessionId = student.academicSessionId;
  const studentObligations = obligations.filter(
    (o) => o.studentId === student.id && o.academicSessionId === sessionId
  );
  const completedPayments = payments.filter(
    (p) => p.studentId === student.id && p.academicSessionId === sessionId && p.status === 'completed'
  );

  // Index completed payments by obligationId for accuracy reconciliation
  const paidByObligation = new Map<string, number>();
  for (const p of completedPayments) {
    paidByObligation.set(p.obligationId, (paidByObligation.get(p.obligationId) || 0) + p.amountPaid);
  }

  const itemMap = new Map<string, ComputedFeeItem>();

  // 1. Add all existing frozen obligations first (historical integrity preserved)
  for (const obl of studentObligations) {
    const ledgerPaid = paidByObligation.has(obl.id) ? paidByObligation.get(obl.id)! : obl.paidAmount;
    const paidAmount = Math.min(obl.totalAmount, Math.max(0, ledgerPaid));
    const remainingAmount = Math.max(0, obl.totalAmount - paidAmount);
    const status = remainingAmount <= 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';

    itemMap.set(obl.id, {
      obligationId: obl.id,
      isFrozen: true,
      feeCategoryId: obl.feeCategoryId,
      feeCategoryName: obl.feeCategoryName,
      feeStructureId: obl.feeStructureId,
      frequency: 'monthly',
      periodKey: obl.periodKey,
      periodLabel: obl.periodLabel,
      dueDate: obl.dueDate || '',
      totalAmount: obl.totalAmount,
      paidAmount,
      remainingAmount,
      status,
    });
  }

  // 2. Overlay enabled FeeStructures for student's class & session for periods not yet frozen
  const classStructures = feeStructures.filter(
    (fs) =>
      fs.academicSessionId === sessionId &&
      fs.classId === student.classId &&
      fs.enabled &&
      fs.amount > 0
  );

  for (const fs of classStructures) {
    const periods = getPeriodsForFrequency(fs.frequency, session);
    for (const p of periods) {
      const oblId = buildObligationId(student.id, sessionId, fs.feeCategoryId, p.periodKey);
      if (itemMap.has(oblId)) {
        // Already frozen — keep frozen totalAmount, just enrich frequency label
        const existing = itemMap.get(oblId)!;
        existing.frequency = fs.frequency;
        continue;
      }
      itemMap.set(oblId, {
        obligationId: oblId,
        isFrozen: false,
        feeCategoryId: fs.feeCategoryId,
        feeCategoryName: fs.feeCategoryName,
        feeStructureId: fs.id,
        frequency: fs.frequency,
        periodKey: p.periodKey,
        periodLabel: p.periodLabel,
        dueDate: p.dueDate,
        totalAmount: fs.amount,
        paidAmount: 0,
        remainingAmount: fs.amount,
        status: 'unpaid',
      });
    }
  }

  const items = Array.from(itemMap.values()).sort((a, b) => {
    if (a.feeCategoryName !== b.feeCategoryName) return a.feeCategoryName.localeCompare(b.feeCategoryName);
    return a.periodKey.localeCompare(b.periodKey);
  });

  const totalPayable = items.reduce((s, i) => s + i.totalAmount, 0);
  const totalPaid = items.reduce((s, i) => s + i.paidAmount, 0);
  const totalRemaining = items.reduce((s, i) => s + i.remainingAmount, 0);

  let paymentStatus: 'paid' | 'partial' | 'unpaid' = 'unpaid';
  if (totalPayable > 0 && totalRemaining <= 0) {
    paymentStatus = 'paid';
  } else if (totalPaid > 0) {
    paymentStatus = 'partial';
  } else if (totalPayable === 0) {
    paymentStatus = 'paid';
  }

  return {
    student,
    items,
    totalPayable,
    totalPaid,
    totalRemaining,
    paymentStatus,
  };
}
