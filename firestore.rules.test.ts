/**
 * Security Rules Verification Suite for ScholarLedger Firestore Rules.
 * Encodes the Dirty Dozen adversarial test cases from security_spec.md.
 * Run with Firebase Emulator Suite (`@firebase/rules-unit-testing`) when an emulator is available.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Student Read',
    operation: 'get',
    path: '/students/stu_001',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-Tenant School Write Attempt',
    operation: 'create',
    path: '/schools/school_owner_a',
    auth: { uid: 'user_b', email: 'userb@gmail.com', email_verified: true },
    payload: { id: 'school_owner_a', schoolId: 'school_owner_a', name: 'Hijacked', adminUid: 'user_b' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified Email Access Blocked',
    operation: 'get',
    path: '/students/stu_001',
    auth: { uid: 'owner_a', email: 'ownera@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Field Injection on Student',
    operation: 'create',
    path: '/students/stu_shadow',
    auth: { uid: 'owner_a', email: 'ownera@gmail.com', email_verified: true },
    payload: { id: 'stu_shadow', schoolId: 'school_owner_a', studentName: 'Test', ghostPrivilege: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'ID Poisoning (>128 chars)',
    operation: 'create',
    path: `/students/${'a'.repeat(300)}`,
    auth: { uid: 'owner_a', email: 'ownera@gmail.com', email_verified: true },
    payload: { id: 'a'.repeat(300), schoolId: 'school_owner_a' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Payment Amount Tampering',
    operation: 'update',
    path: '/payments/pay_001',
    auth: { uid: 'owner_a', email: 'ownera@gmail.com', email_verified: true },
    payload: { amountPaid: 1 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Payment Hard Deletion Blocked',
    operation: 'delete',
    path: '/payments/pay_001',
    auth: { uid: 'owner_a', email: 'ownera@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Terminal State Violation on Reversed Payment',
    operation: 'update',
    path: '/payments/pay_reversed',
    auth: { uid: 'owner_a', email: 'ownera@gmail.com', email_verified: true },
    payload: { status: 'completed' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Audit Log Modification Blocked',
    operation: 'delete',
    path: '/audit_logs/log_001',
    auth: { uid: 'owner_a', email: 'ownera@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Client-Spoofed Timestamp Rejected',
    operation: 'create',
    path: '/classes/cls_spoof',
    auth: { uid: 'owner_a', email: 'ownera@gmail.com', email_verified: true },
    payload: { id: 'cls_spoof', schoolId: 'school_owner_a', name: 'Class X', order: 1, isActive: true, createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Negative Payment Amount Rejected',
    operation: 'create',
    path: '/payments/pay_neg',
    auth: { uid: 'owner_a', email: 'ownera@gmail.com', email_verified: true },
    payload: { schoolId: 'school_owner_a', amountPaid: -500 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Cross-Tenant Blanket List Query Denied',
    operation: 'list',
    path: '/payments',
    auth: { uid: 'user_b', email: 'userb@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];
