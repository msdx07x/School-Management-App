export type FeeFrequency = 'monthly' | 'quarterly' | 'half-yearly' | 'yearly' | 'one-time';
export type PaymentMethod = 'Cash' | 'UPI' | 'Bank Transfer' | 'Cheque';
export type StudentStatus = 'active' | 'archived';
export type ObligationStatus = 'unpaid' | 'partial' | 'paid';
export type PaymentStatus = 'completed' | 'reversed';
export type ReceiptStatus = 'valid' | 'voided';
export type BackupType = 'daily_auto' | 'manual_cloud' | 'manual_download' | 'restore_point';
export type SyncState = 'synced' | 'syncing' | 'offline' | 'conflict';

export type CollectionName =
  | 'schools'
  | 'users'
  | 'academic_sessions'
  | 'classes'
  | 'sections'
  | 'students'
  | 'fee_categories'
  | 'fee_structures'
  | 'fee_obligations'
  | 'payments'
  | 'receipts'
  | 'backups'
  | 'sync_metadata'
  | 'audit_logs';

export interface BaseRecord {
  id: string;
  schoolId: string;
  createdAt?: string | number | unknown;
  updatedAt?: string | number | unknown;
  _localUpdatedAt?: number;
  _syncStatus?: 'synced' | 'pending' | 'conflict';
}

export interface SchoolSettings extends BaseRecord {
  name: string;
  logoUrl?: string;
  address?: string;
  mobile?: string;
  email?: string;
  activeSessionId: string;
  receiptPrefix?: string;
  receiptFooter?: string;
  admissionPrefix?: string;
  nextAdmissionSeq?: number;
  nextReceiptSeq?: number;
  adminUid: string;
}

export interface AdminUserProfile extends BaseRecord {
  uid: string;
  email: string;
  displayName?: string;
  phone?: string;
  role: 'admin';
}

export interface AcademicSession extends BaseRecord {
  name: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
  isArchived: boolean;
}

export interface SchoolClass extends BaseRecord {
  name: string;
  order: number;
  isActive: boolean;
}

export interface Section extends BaseRecord {
  name: string;
  description?: string;
  isActive: boolean;
}

export interface Student extends BaseRecord {
  academicSessionId: string;
  admissionNumber: string;
  studentName: string;
  fatherName: string;
  motherName?: string;
  classId: string;
  className: string;
  sectionId: string;
  sectionName: string;
  rollNumber?: string;
  dob?: string;
  mobile: string;
  address?: string;
  admissionDate: string;
  photoUrl?: string;
  status: StudentStatus;
  version: number;
}

export interface FeeCategory extends BaseRecord {
  name: string;
  description?: string;
  defaultFrequency: FeeFrequency;
  isActive: boolean;
}

export interface FeeStructure extends BaseRecord {
  academicSessionId: string;
  classId: string;
  feeCategoryId: string;
  feeCategoryName: string;
  amount: number;
  frequency: FeeFrequency;
  effectiveDate: string;
  enabled: boolean;
  version: number;
}

export interface FeeObligation extends BaseRecord {
  academicSessionId: string;
  studentId: string;
  admissionNumber?: string;
  classId: string;
  feeCategoryId: string;
  feeCategoryName: string;
  feeStructureId?: string;
  periodKey: string;
  periodLabel: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: ObligationStatus;
  dueDate?: string;
}

export interface PaymentRecord extends BaseRecord {
  transactionId: string;
  receiptNumber: string;
  academicSessionId: string;
  studentId: string;
  admissionNumber: string;
  studentName: string;
  fatherName: string;
  classId: string;
  className: string;
  sectionName: string;
  obligationId: string;
  feeCategoryId: string;
  feeCategoryName: string;
  periodKey: string;
  periodLabel: string;
  amountPaid: number;
  previousDue: number;
  remainingDue: number;
  paymentMethod: PaymentMethod;
  referenceNumber?: string;
  paymentDate: string;
  notes?: string;
  status: PaymentStatus;
  reversalReason?: string;
  recordedByUid: string;
}

export interface ReceiptRecord extends BaseRecord {
  academicSessionId: string;
  receiptNumber: string;
  transactionId: string;
  paymentId: string;
  studentId: string;
  admissionNumber: string;
  studentName: string;
  fatherName: string;
  className: string;
  sectionName: string;
  paymentDate: string;
  feeCategoryName: string;
  periodLabel: string;
  amountPaid: number;
  previousDue: number;
  remainingDue: number;
  paymentMethod: PaymentMethod;
  schoolNameSnapshot: string;
  schoolAddressSnapshot?: string;
  status: ReceiptStatus;
}

export interface BackupRecord extends BaseRecord {
  backupDate: string;
  backupTime: string;
  backupType: BackupType;
  status: 'completed' | 'failed';
  sizeBytes: number;
  studentCount: number;
  paymentCount: number;
  checksum: string;
  snapshotPayload?: string;
  chunkCount?: number;
  createdByUid: string;
}

export interface BackupChunkRecord extends BaseRecord {
  backupId: string;
  chunkIndex: number;
  chunkCount: number;
  data: string;
  createdByUid: string;
}

export interface SyncMetadataRecord extends BaseRecord {
  deviceId: string;
  deviceLabel: string;
  status: SyncState;
  pendingCount: number;
  conflictCount: number;
  lastSyncIso?: string;
  updatedByUid: string;
}

export interface AuditLogRecord {
  id: string;
  schoolId: string;
  academicSessionId?: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  actorUid: string;
  actorEmail: string;
  createdAt?: string | number | unknown;
}

export interface SyncQueueItem {
  queueId: string;
  collection: CollectionName;
  docId: string;
  operation: 'create' | 'update' | 'delete';
  payload: Record<string, unknown>;
  baseVersion?: number;
  idempotencyKey: string;
  createdAtMs: number;
  attempts: number;
  lastError?: string;
}

export interface SyncConflictItem {
  conflictId: string;
  collection: CollectionName;
  docId: string;
  localPayload: Record<string, unknown>;
  remotePayload: Record<string, unknown>;
  detectedAtIso: string;
  resolved: boolean;
  resolution?: 'keep_local' | 'keep_remote';
}

export interface FullBackupBundle {
  schemaVersion: string;
  exportedAt: string;
  schoolId: string;
  checksum: string;
  data: {
    schools: SchoolSettings[];
    academic_sessions: AcademicSession[];
    classes: SchoolClass[];
    sections: Section[];
    students: Student[];
    fee_categories: FeeCategory[];
    fee_structures: FeeStructure[];
    fee_obligations: FeeObligation[];
    payments: PaymentRecord[];
    receipts: ReceiptRecord[];
  };
}

export const BLUEPRINT_LIMITS = {
  idRegex: /^[a-zA-Z0-9_-]{1,128}$/,
  schoolNameMax: 160,
  addressMax: 400,
  studentNameMax: 120,
  fatherNameMax: 120,
  motherNameMax: 120,
  admissionNumberMax: 40,
  mobileMax: 24,
  feeCategoryNameMax: 80,
  notesMax: 300,
  photoMaxLen: 195000,
} as const;

export function getSchoolIdForUid(uid: string): string {
  return `school_${uid.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

export function getTenantPrefix(uid: string): string {
  return uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10);
}

export const DEFAULT_LOGO_PATH = '/src/assets/images/school_crest_logo_1797144570127.jpg';
export const LOGIN_CAMPUS_BACKDROP = '/src/assets/images/school_campus_backdrop_1797144572295.jpg';
