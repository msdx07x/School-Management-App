import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  addSyncConflict,
  enqueueSyncMutation,
  getSyncQueue,
  idbDelete,
  idbGetAll,
  idbPut,
  removeSyncQueueItem,
  updateSyncQueueItem,
} from './indexedDb';
import {
  computeChecksum,
  generateSafeId,
  getCurrentTimeStr,
  getTodayISO,
} from './validation';
import {
  DEFAULT_LOGO_PATH,
  getSchoolIdForUid,
  getTenantPrefix,
  type AcademicSession,
  type AuditLogRecord,
  type BackupChunkRecord,
  type BackupRecord,
  type BackupType,
  type CollectionName,
  type FeeCategory,
  type FeeObligation,
  type FeeStructure,
  type FullBackupBundle,
  type PaymentRecord,
  type ReceiptRecord,
  type SchoolClass,
  type SchoolSettings,
  type Section,
  type Student,
  type SyncQueueItem,
} from '../types/models';

const DEVICE_ID_KEY = 'scholarledger_device_id';

export function getOrCreateDeviceId(): string {
  try {
    let existing = localStorage.getItem(DEVICE_ID_KEY);
    if (!existing || !/^[a-zA-Z0-9_-]{4,64}$/.test(existing)) {
      existing = generateSafeId('dev');
      localStorage.setItem(DEVICE_ID_KEY, existing);
    }
    return existing;
  } catch {
    return generateSafeId('dev');
  }
}

export function getDeviceLabel(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'Browser';
  let browser = 'Web Browser';
  if (ua.includes('Edg/')) browser = 'Microsoft Edge';
  else if (ua.includes('Chrome/')) browser = 'Google Chrome';
  else if (ua.includes('Firefox/')) browser = 'Mozilla Firefox';
  else if (ua.includes('Safari/')) browser = 'Safari';
  let os = 'Desktop';
  if (ua.includes('Windows')) os = 'Windows';
  else if (ua.includes('Mac OS')) os = 'macOS';
  else if (ua.includes('Linux')) os = 'Linux';
  return `${browser} (${os})`.slice(0, 120);
}

export function normalizeTimestamp(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number') return new Date(val).toISOString();
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate().toISOString();
  }
  return '';
}

function cleanForFirestore(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith('_')) continue;
    if (v === undefined) continue;
    out[k] = v;
  }
  return out;
}

/**
 * Bootstraps initial school settings, active session 2026-27,
 * Nursery..Class 12, Sections A..D, and standard Fee Categories.
 * Never seeds fake student records or fake payments.
 */
export async function bootstrapSchoolIfNeeded(uid: string, email: string, displayName: string): Promise<void> {
  const schoolId = getSchoolIdForUid(uid);
  const prefix = getTenantPrefix(uid);
  const schoolRef = doc(db, 'schools', schoolId);
  let schoolSnap;
  try {
    schoolSnap = await getDoc(schoolRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `schools/${schoolId}`);
  }

  // Ensure admin marker and user profile exist
  try {
    const adminRef = doc(db, 'admins', uid);
    const adminSnap = await getDoc(adminRef);
    if (!adminSnap.exists()) {
      await setDoc(adminRef, {
        uid,
        email,
        displayName: displayName || 'School Administrator',
        schoolId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-critical if offline or already exists
  }

  try {
    const userRef = doc(db, 'users', uid);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      await setDoc(userRef, {
        id: uid,
        uid,
        schoolId,
        email,
        displayName: displayName || 'School Administrator',
        phone: '',
        role: 'admin',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }

  if (schoolSnap.exists()) {
    return;
  }

  const batch = writeBatch(db);
  const defaultSessionId = `${prefix}_sess_2026_27`;

  batch.set(schoolRef, {
    id: schoolId,
    schoolId,
    name: (displayName ? `${displayName}'s School` : 'My School').slice(0, 150),
    logoUrl: DEFAULT_LOGO_PATH,
    address: 'School Campus Address (Update in Settings)',
    mobile: '+91 00000 00000',
    email,
    activeSessionId: defaultSessionId,
    receiptPrefix: 'RCP',
    receiptFooter: 'Computer-generated fee receipt. Please retain for school records.',
    admissionPrefix: 'ADM',
    nextAdmissionSeq: 1001,
    nextReceiptSeq: 1001,
    adminUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Default academic session 2026-27
  batch.set(doc(db, 'academic_sessions', defaultSessionId), {
    id: defaultSessionId,
    schoolId,
    name: '2026-27',
    startDate: '2026-04-01',
    endDate: '2027-03-31',
    isActive: true,
    isArchived: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Default 15 classes: Nursery, LKG, UKG, Class 1 .. Class 12
  const defaultClasses = [
    'Nursery',
    'LKG',
    'UKG',
    'Class 1',
    'Class 2',
    'Class 3',
    'Class 4',
    'Class 5',
    'Class 6',
    'Class 7',
    'Class 8',
    'Class 9',
    'Class 10',
    'Class 11',
    'Class 12',
  ];
  defaultClasses.forEach((name, idx) => {
    const id = `${prefix}_cls_${name.toLowerCase().replace(/\s+/g, '_')}`;
    batch.set(doc(db, 'classes', id), {
      id,
      schoolId,
      name,
      order: idx + 1,
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  // Default Sections A, B, C, D
  ['A', 'B', 'C', 'D'].forEach((sec) => {
    const id = `${prefix}_sec_${sec.toLowerCase()}`;
    batch.set(doc(db, 'sections', id), {
      id,
      schoolId,
      name: sec,
      description: `Section ${sec}`,
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  // Default Fee Categories
  const defaultCategories: Array<{ slug: string; name: string; desc: string; freq: FeeCategory['defaultFrequency'] }> = [
    { slug: 'cat_admission', name: 'Admission Fee', desc: 'One-time enrollment fee', freq: 'one-time' },
    { slug: 'cat_tuition', name: 'Tuition Fee', desc: 'Monthly academic tuition', freq: 'monthly' },
    { slug: 'cat_annual', name: 'Annual Fee', desc: 'Yearly development & lab charges', freq: 'yearly' },
    { slug: 'cat_transport', name: 'Transport Fee', desc: 'Monthly school bus facility', freq: 'monthly' },
  ];
  for (const cat of defaultCategories) {
    const id = `${prefix}_${cat.slug}`;
    batch.set(doc(db, 'fee_categories', id), {
      id,
      schoolId,
      name: cat.name,
      description: cat.desc,
      defaultFrequency: cat.freq,
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'bootstrap_batch');
  }
}

/**
 * Offline-first write helper:
 * 1. Persists immediately to IndexedDB with `_syncStatus: 'pending'`.
 * 2. If online and authenticated, attempts direct Firestore write.
 * 3. Only marks `_syncStatus: 'synced'` AFTER Firestore confirms.
 * 4. If offline or network fails, enqueues in `sync_queue` for automatic retry upon reconnect.
 */
export async function saveRecordOfflineFirst<T extends { id: string; schoolId: string }>(
  collectionName: CollectionName,
  record: T,
  operation: 'create' | 'update',
  options?: { baseVersion?: number; updateFields?: Record<string, unknown> }
): Promise<{ synced: boolean; conflict?: boolean }> {
  const nowMs = Date.now();
  const localRecord = {
    ...record,
    _localUpdatedAt: nowMs,
    _syncStatus: 'pending' as const,
  };
  await idbPut(collectionName, localRecord);

  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const user = auth.currentUser;

  const queueItem: SyncQueueItem = {
    queueId: generateSafeId('q'),
    collection: collectionName,
    docId: record.id,
    operation,
    payload: options?.updateFields ? { ...options.updateFields } : cleanForFirestore(record as unknown as Record<string, unknown>),
    baseVersion: options?.baseVersion,
    idempotencyKey: `${collectionName}:${record.id}:${operation}:${nowMs}`,
    createdAtMs: nowMs,
    attempts: 0,
  };

  if (!isOnline || !user) {
    await enqueueSyncMutation(queueItem);
    return { synced: false };
  }

  try {
    const res = await executeFirestoreMutation(queueItem);
    if (res.conflict) {
      await idbPut(collectionName, { ...localRecord, _syncStatus: 'conflict' });
      return { synced: false, conflict: true };
    }
    await idbPut(collectionName, { ...localRecord, _syncStatus: 'synced' });
    return { synced: true };
  } catch (err) {
    // Queue for retry if transient/offline; surface permission errors clearly
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('permission') || msg.includes('PERMISSION_DENIED') || msg.includes('Missing or insufficient permissions')) {
      handleFirestoreError(err, operation === 'create' ? OperationType.CREATE : OperationType.UPDATE, `${collectionName}/${record.id}`);
    }
    queueItem.lastError = msg;
    await enqueueSyncMutation(queueItem);
    return { synced: false };
  }
}

export async function deleteRecordOfflineFirst(
  collectionName: CollectionName,
  docId: string
): Promise<{ synced: boolean }> {
  await idbDelete(collectionName, docId);
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const user = auth.currentUser;

  const queueItem: SyncQueueItem = {
    queueId: generateSafeId('q'),
    collection: collectionName,
    docId,
    operation: 'delete',
    payload: {},
    idempotencyKey: `${collectionName}:${docId}:delete`,
    createdAtMs: Date.now(),
    attempts: 0,
  };

  if (!isOnline || !user) {
    await enqueueSyncMutation(queueItem);
    return { synced: false };
  }

  try {
    await deleteDoc(doc(db, collectionName, docId));
    return { synced: true };
  } catch (err) {
    queueItem.lastError = err instanceof Error ? err.message : String(err);
    await enqueueSyncMutation(queueItem);
    return { synced: false };
  }
}

async function executeFirestoreMutation(item: SyncQueueItem): Promise<{ conflict: boolean }> {
  const ref = doc(db, item.collection, item.docId);

  if (item.operation === 'delete') {
    await deleteDoc(ref);
    return { conflict: false };
  }

  const cleaned = cleanForFirestore(item.payload);

  if (item.operation === 'create') {
    // Idempotency guard for financial records: never duplicate an existing payment/receipt
    if (item.collection === 'payments' || item.collection === 'receipts' || item.collection === 'audit_logs') {
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        return { conflict: false };
      }
    }
    const payloadWithTs: Record<string, unknown> =
      item.collection === 'audit_logs'
        ? { ...cleaned, createdAt: serverTimestamp() }
        : { ...cleaned, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    await setDoc(ref, payloadWithTs);
    return { conflict: false };
  }

  // Update path: check version conflict if versioned entity
  if (typeof item.baseVersion === 'number') {
    const remoteSnap = await getDoc(ref);
    if (remoteSnap.exists()) {
      const remoteData = remoteSnap.data() as Record<string, unknown>;
      const remoteVersion = typeof remoteData.version === 'number' ? remoteData.version : 1;
      if (remoteVersion > item.baseVersion) {
        // Conflict detected! Never silently overwrite newer remote data.
        await addSyncConflict({
          conflictId: generateSafeId('conf'),
          collection: item.collection,
          docId: item.docId,
          localPayload: cleaned,
          remotePayload: {
            ...remoteData,
            createdAt: normalizeTimestamp(remoteData.createdAt),
            updatedAt: normalizeTimestamp(remoteData.updatedAt),
          },
          detectedAtIso: new Date().toISOString(),
          resolved: false,
        });
        return { conflict: true };
      }
    }
  }

  // Strip immutable fields if accidentally passed in update map
  delete cleaned.createdAt;
  delete cleaned.id;
  delete cleaned.schoolId;
  delete cleaned.academicSessionId;
  delete cleaned.adminUid;
  delete cleaned.uid;
  delete cleaned.role;

  await updateDoc(ref, {
    ...cleaned,
    updatedAt: serverTimestamp(),
  });
  return { conflict: false };
}

/**
 * Atomically reserves the next sequential Admission Number on Firestore so two tabs/browsers
 * admitting students at the exact same moment never collide on an auto-generated number.
 */
export async function reserveNextAdmissionNumber(
  schoolId: string,
  prefix: string,
  yearShort: string
): Promise<{ admissionNumber: string; nextSeq: number } | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  if (!auth.currentUser) return null;
  try {
    let assignedNumber = '';
    let assignedNextSeq = 1002;
    const schoolRef = doc(db, 'schools', schoolId);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(schoolRef);
      const currentSeq =
        snap.exists() && typeof snap.data()?.nextAdmissionSeq === 'number'
          ? (snap.data()!.nextAdmissionSeq as number)
          : 1001;
      assignedNumber = `${prefix}-${yearShort}-${currentSeq}`;
      assignedNextSeq = currentSeq + 1;
      if (snap.exists()) {
        tx.update(schoolRef, {
          nextAdmissionSeq: assignedNextSeq,
          updatedAt: serverTimestamp(),
        });
      }
    });
    return { admissionNumber: assignedNumber, nextSeq: assignedNextSeq };
  } catch {
    return null;
  }
}

/**
 * Atomic idempotent fee payment recording with authoritative server-side receipt numbering.
 * Works both online (via Firestore runTransaction) and offline (IndexedDB + sync queue).
 */
export async function recordFeePaymentAtomic(params: {
  obligation: FeeObligation;
  obligationExisted: boolean;
  payment: PaymentRecord;
  receipt: ReceiptRecord;
  auditLog: AuditLogRecord;
  nextReceiptSeq: number;
  receiptPrefix?: string;
  sessionShort?: string;
}): Promise<{
  synced: boolean;
  duplicatePrevented?: boolean;
  finalReceiptNumber?: string;
  finalNextReceiptSeq?: number;
}> {
  const {
    obligation,
    obligationExisted,
    payment,
    receipt,
    auditLog,
    nextReceiptSeq,
    receiptPrefix = 'RCP',
    sessionShort = '26-27',
  } = params;

  // 1. Check local IndexedDB first for duplicate transactionId
  const existingLocalPayments = await idbGetAll<PaymentRecord>('payments');
  if (
    existingLocalPayments.some(
      (p) => p.schoolId === payment.schoolId && (p.transactionId === payment.transactionId || p.id === payment.id)
    )
  ) {
    return { synced: false, duplicatePrevented: true };
  }

  // 2. Persist immediately to IndexedDB as pending
  await idbPut('fee_obligations', { ...obligation, _syncStatus: 'pending', _localUpdatedAt: Date.now() });
  await idbPut('payments', { ...payment, _syncStatus: 'pending', _localUpdatedAt: Date.now() });
  await idbPut('receipts', { ...receipt, _syncStatus: 'pending', _localUpdatedAt: Date.now() });
  await idbPut('audit_logs', auditLog);

  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const user = auth.currentUser;

  if (!isOnline || !user) {
    // Queue all atomic steps in strict causal order
    const now = Date.now();
    await enqueueSyncMutation({
      queueId: generateSafeId('q'),
      collection: 'fee_obligations',
      docId: obligation.id,
      operation: obligationExisted ? 'update' : 'create',
      payload: obligationExisted
        ? {
            paidAmount: obligation.paidAmount,
            remainingAmount: obligation.remainingAmount,
            status: obligation.status,
            dueDate: obligation.dueDate || '',
          }
        : cleanForFirestore(obligation as unknown as Record<string, unknown>),
      idempotencyKey: `fee_obligations:${obligation.id}:${payment.transactionId}`,
      createdAtMs: now,
      attempts: 0,
    });
    await enqueueSyncMutation({
      queueId: generateSafeId('q'),
      collection: 'payments',
      docId: payment.id,
      operation: 'create',
      payload: cleanForFirestore(payment as unknown as Record<string, unknown>),
      idempotencyKey: `payments:${payment.transactionId}`,
      createdAtMs: now + 1,
      attempts: 0,
    });
    await enqueueSyncMutation({
      queueId: generateSafeId('q'),
      collection: 'receipts',
      docId: receipt.id,
      operation: 'create',
      payload: cleanForFirestore(receipt as unknown as Record<string, unknown>),
      idempotencyKey: `receipts:${receipt.id}`,
      createdAtMs: now + 2,
      attempts: 0,
    });
    await enqueueSyncMutation({
      queueId: generateSafeId('q'),
      collection: 'audit_logs',
      docId: auditLog.id,
      operation: 'create',
      payload: cleanForFirestore(auditLog as unknown as Record<string, unknown>),
      idempotencyKey: `audit_logs:${auditLog.id}`,
      createdAtMs: now + 3,
      attempts: 0,
    });
    return { synced: false, finalReceiptNumber: receipt.receiptNumber, finalNextReceiptSeq: nextReceiptSeq };
  }

  // 3. Execute atomic Firestore transaction when online (reads fresh server nextReceiptSeq inside tx!)
  try {
    let wasDuplicate = false;
    let finalReceiptNumber = receipt.receiptNumber;
    let finalNextReceiptSeq = nextReceiptSeq;

    await runTransaction(db, async (tx) => {
      const paymentRef = doc(db, 'payments', payment.id);
      const oblRef = doc(db, 'fee_obligations', obligation.id);
      const schoolRef = doc(db, 'schools', payment.schoolId);

      // All reads MUST precede writes in Firestore transactions
      const [existingPay, existingObl, schoolSnap] = await Promise.all([
        tx.get(paymentRef),
        tx.get(oblRef),
        tx.get(schoolRef),
      ]);

      if (existingPay.exists()) {
        wasDuplicate = true;
        return;
      }

      const serverSeq =
        schoolSnap.exists() && typeof schoolSnap.data()?.nextReceiptSeq === 'number'
          ? (schoolSnap.data()!.nextReceiptSeq as number)
          : Math.max(1001, nextReceiptSeq - 1);

      finalReceiptNumber = `${receiptPrefix}-${sessionShort}-${String(serverSeq).padStart(4, '0')}`;
      finalNextReceiptSeq = serverSeq + 1;

      const authoritativePayment = { ...payment, receiptNumber: finalReceiptNumber };
      const authoritativeReceipt = { ...receipt, receiptNumber: finalReceiptNumber };
      const authoritativeAudit = {
        ...auditLog,
        summary: auditLog.summary.replace(receipt.receiptNumber, finalReceiptNumber),
      };

      if (existingObl.exists()) {
        tx.update(oblRef, {
          paidAmount: obligation.paidAmount,
          remainingAmount: obligation.remainingAmount,
          status: obligation.status,
          dueDate: obligation.dueDate || '',
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(oblRef, {
          ...cleanForFirestore(obligation as unknown as Record<string, unknown>),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(paymentRef, {
        ...cleanForFirestore(authoritativePayment as unknown as Record<string, unknown>),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'receipts', receipt.id), {
        ...cleanForFirestore(authoritativeReceipt as unknown as Record<string, unknown>),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (schoolSnap.exists()) {
        tx.update(schoolRef, {
          nextReceiptSeq: finalNextReceiptSeq,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(doc(db, 'audit_logs', auditLog.id), {
        ...cleanForFirestore(authoritativeAudit as unknown as Record<string, unknown>),
        createdAt: serverTimestamp(),
      });
    });

    if (wasDuplicate) {
      return { synced: true, duplicatePrevented: true };
    }

    // Confirmed by server -> persist authoritative receipt number & mark synced in IndexedDB
    await idbPut('fee_obligations', { ...obligation, _syncStatus: 'synced' });
    await idbPut('payments', { ...payment, receiptNumber: finalReceiptNumber, _syncStatus: 'synced' });
    await idbPut('receipts', { ...receipt, receiptNumber: finalReceiptNumber, _syncStatus: 'synced' });
    await idbPut('audit_logs', {
      ...auditLog,
      summary: auditLog.summary.replace(receipt.receiptNumber, finalReceiptNumber),
    });
    return { synced: true, finalReceiptNumber, finalNextReceiptSeq };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('permission') || msg.includes('PERMISSION_DENIED') || msg.includes('Missing or insufficient permissions')) {
      handleFirestoreError(err, OperationType.WRITE, `payments/${payment.id}`);
    }
    // Network drop mid-flight -> enqueue so zero transactions are ever lost
    const now = Date.now();
    await enqueueSyncMutation({
      queueId: generateSafeId('q'),
      collection: 'fee_obligations',
      docId: obligation.id,
      operation: obligationExisted ? 'update' : 'create',
      payload: obligationExisted
        ? {
            paidAmount: obligation.paidAmount,
            remainingAmount: obligation.remainingAmount,
            status: obligation.status,
            dueDate: obligation.dueDate || '',
          }
        : cleanForFirestore(obligation as unknown as Record<string, unknown>),
      idempotencyKey: `fee_obligations:${obligation.id}:${payment.transactionId}`,
      createdAtMs: now,
      attempts: 1,
      lastError: msg,
    });
    await enqueueSyncMutation({
      queueId: generateSafeId('q'),
      collection: 'payments',
      docId: payment.id,
      operation: 'create',
      payload: cleanForFirestore(payment as unknown as Record<string, unknown>),
      idempotencyKey: `payments:${payment.transactionId}`,
      createdAtMs: now + 1,
      attempts: 1,
      lastError: msg,
    });
    await enqueueSyncMutation({
      queueId: generateSafeId('q'),
      collection: 'receipts',
      docId: receipt.id,
      operation: 'create',
      payload: cleanForFirestore(receipt as unknown as Record<string, unknown>),
      idempotencyKey: `receipts:${receipt.id}`,
      createdAtMs: now + 2,
      attempts: 1,
      lastError: msg,
    });
    return { synced: false, finalReceiptNumber: receipt.receiptNumber, finalNextReceiptSeq: nextReceiptSeq };
  }
}

/**
 * Flush pending offline mutations to Firestore with retry & conflict detection.
 */
export async function flushSyncQueue(): Promise<{
  pushed: number;
  conflicts: number;
  failed: number;
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { pushed: 0, conflicts: 0, failed: 0 };
  }
  const user = auth.currentUser;
  if (!user) return { pushed: 0, conflicts: 0, failed: 0 };

  const queue = await getSyncQueue();
  let pushed = 0;
  let conflicts = 0;
  let failed = 0;

  for (const item of queue) {
    try {
      const res = await executeFirestoreMutation(item);
      if (res.conflict) {
        conflicts++;
        await removeSyncQueueItem(item.queueId);
      } else {
        pushed++;
        await removeSyncQueueItem(item.queueId);
        // Mark local IndexedDB doc as synced if still present
        if (item.operation !== 'delete') {
          const allLocal = await idbGetAll<Record<string, unknown> & { id: string }>(item.collection);
          const found = allLocal.find((r) => r.id === item.docId);
          if (found) {
            await idbPut(item.collection, { ...found, _syncStatus: 'synced' });
          }
        }
      }
    } catch (err) {
      failed++;
      await updateSyncQueueItem({
        ...item,
        attempts: item.attempts + 1,
        lastError: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Update sync_metadata heartbeat in Firestore (scoped per user workspace)
  try {
    const schoolId = getSchoolIdForUid(user.uid);
    const deviceId = getOrCreateDeviceId();
    const metaDocId = `${getTenantPrefix(user.uid)}_${deviceId}`;
    const metaRef = doc(db, 'sync_metadata', metaDocId);
    const remainingQueue = await getSyncQueue();
    const snap = await getDoc(metaRef);
    const metaFields = {
      deviceLabel: getDeviceLabel(),
      status: conflicts > 0 ? 'conflict' : remainingQueue.length > 0 ? 'syncing' : 'synced',
      pendingCount: remainingQueue.length,
      conflictCount: conflicts,
      lastSyncIso: new Date().toISOString(),
      updatedByUid: user.uid,
    };
    if (snap.exists()) {
      await updateDoc(metaRef, { ...metaFields, updatedAt: serverTimestamp() });
    } else {
      await setDoc(metaRef, {
        id: metaDocId,
        schoolId,
        deviceId,
        ...metaFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-critical telemetry update
  }

  return { pushed, conflicts, failed };
}

const BACKUP_CHUNK_CHAR_LIMIT = 450_000;

async function fetchAllSchoolDocs<T extends { id: string; schoolId: string }>(
  colName: CollectionName,
  schoolId: string
): Promise<T[]> {
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  if (isOnline && auth.currentUser) {
    try {
      const snap = await getDocs(query(collection(db, colName), where('schoolId', '==', schoolId)));
      return snap.docs.map((d) => {
        const raw = d.data();
        return cleanForFirestore({
          ...raw,
          id: d.id,
          createdAt: normalizeTimestamp(raw.createdAt),
          updatedAt: normalizeTimestamp(raw.updatedAt),
        }) as unknown as T;
      });
    } catch {
      // Fallback cleanly to IndexedDB cache if offline/network drops
    }
  }
  const local = await idbGetAll<T>(colName);
  return local
    .filter((item) => item.schoolId === schoolId)
    .map((item) => cleanForFirestore(item as unknown as Record<string, unknown>) as unknown as T);
}

/**
 * Builds a complete FullBackupBundle across ALL academic sessions for this school
 * (pulling directly from Firestore when online, or IndexedDB when offline)
 * with a verified SHA-256 checksum.
 */
export async function createBackupBundle(schoolId: string): Promise<FullBackupBundle> {
  const [
    schools,
    academic_sessions,
    classes,
    sections,
    students,
    fee_categories,
    fee_structures,
    fee_obligations,
    payments,
    receipts,
  ] = await Promise.all([
    fetchAllSchoolDocs<SchoolSettings>('schools', schoolId),
    fetchAllSchoolDocs<AcademicSession>('academic_sessions', schoolId),
    fetchAllSchoolDocs<SchoolClass>('classes', schoolId),
    fetchAllSchoolDocs<Section>('sections', schoolId),
    fetchAllSchoolDocs<Student>('students', schoolId),
    fetchAllSchoolDocs<FeeCategory>('fee_categories', schoolId),
    fetchAllSchoolDocs<FeeStructure>('fee_structures', schoolId),
    fetchAllSchoolDocs<FeeObligation>('fee_obligations', schoolId),
    fetchAllSchoolDocs<PaymentRecord>('payments', schoolId),
    fetchAllSchoolDocs<ReceiptRecord>('receipts', schoolId),
  ]);

  const data = {
    schools,
    academic_sessions,
    classes,
    sections,
    students,
    fee_categories,
    fee_structures,
    fee_obligations,
    payments,
    receipts,
  };

  const checksum = await computeChecksum(JSON.stringify(data));
  return {
    schemaVersion: '1.0',
    exportedAt: new Date().toISOString(),
    schoolId,
    checksum,
    data,
  };
}

/**
 * Creates a cloud backup snapshot in Firestore `/backups`.
 * Automatically splits large school databases (>450KB) into immutable 450KB slices in `/backup_chunks`
 * so multi-megabyte big-school databases can always be backed up & restored cleanly from cloud.
 * Retains the latest 30 `daily_auto` backups (and cleans up pruned chunks).
 */
export async function saveCloudBackupSnapshot(
  backupType: BackupType,
  uid: string,
  schoolId: string
): Promise<BackupRecord> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Cannot create a cloud backup while offline. Please reconnect or download a local JSON backup.');
  }

  const bundle = await createBackupBundle(schoolId);
  const rawJson = JSON.stringify(bundle);
  const sizeBytes = new Blob([rawJson]).size;
  const backupDate = getTodayISO();
  const backupTime = getCurrentTimeStr();
  const prefix = getTenantPrefix(uid);
  const id =
    backupType === 'daily_auto'
      ? `${prefix}_bkp_daily_${backupDate.replace(/-/g, '')}`
      : generateSafeId(`${prefix}_bkp`);

  const ref = doc(db, 'backups', id);
  try {
    const existing = await getDoc(ref);
    if (existing.exists() && backupType === 'daily_auto') {
      return existing.data() as BackupRecord;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `backups/${id}`);
  }

  const useChunkedStorage = rawJson.length > BACKUP_CHUNK_CHAR_LIMIT;
  let chunkCount = 0;

  if (useChunkedStorage) {
    const chunks: string[] = [];
    for (let offset = 0; offset < rawJson.length; offset += BACKUP_CHUNK_CHAR_LIMIT) {
      chunks.push(rawJson.slice(offset, offset + BACKUP_CHUNK_CHAR_LIMIT));
    }
    chunkCount = chunks.length;

    // Upload immutable backup chunks in small batches of 5 to stay well under request limits
    for (let i = 0; i < chunks.length; i += 5) {
      const batch = writeBatch(db);
      const slice = chunks.slice(i, i + 5);
      slice.forEach((chunkData, offsetIdx) => {
        const chunkIndex = i + offsetIdx;
        const chunkId = `${id}_c${chunkIndex}`;
        const chunkDoc: BackupChunkRecord = {
          id: chunkId,
          schoolId,
          backupId: id,
          chunkIndex,
          chunkCount,
          data: chunkData,
          createdByUid: uid,
        };
        batch.set(doc(db, 'backup_chunks', chunkId), {
          ...chunkDoc,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `backup_chunks/${id}`);
      }
    }
  }

  const record: BackupRecord = {
    id,
    schoolId,
    backupDate,
    backupTime,
    backupType,
    status: 'completed',
    sizeBytes,
    studentCount: bundle.data.students.length,
    paymentCount: bundle.data.payments.length,
    checksum: bundle.checksum,
    snapshotPayload: useChunkedStorage ? '' : rawJson,
    chunkCount,
    createdByUid: uid,
  };

  try {
    await setDoc(ref, {
      ...record,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `backups/${id}`);
  }

  await idbPut('backups', { ...record, _syncStatus: 'synced' });

  // Retain latest 30 daily_auto backups and prune expired manifests + chunks
  if (backupType === 'daily_auto') {
    try {
      const q = query(
        collection(db, 'backups'),
        where('schoolId', '==', schoolId),
        limit(60)
      );
      const snap = await getDocs(q);
      const dailyDocs = snap.docs
        .map((d) => d.data() as BackupRecord)
        .filter((b) => b.backupType === 'daily_auto')
        .sort((a, b) => b.backupDate.localeCompare(a.backupDate));
      if (dailyDocs.length > 30) {
        const toPrune = dailyDocs.slice(30);
        for (const old of toPrune) {
          if (old.chunkCount && old.chunkCount > 0) {
            const chunkSnap = await getDocs(
              query(
                collection(db, 'backup_chunks'),
                where('schoolId', '==', schoolId),
                where('backupId', '==', old.id)
              )
            );
            for (const c of chunkSnap.docs) {
              await deleteDoc(c.ref);
            }
          }
          await deleteDoc(doc(db, 'backups', old.id));
          await idbDelete('backups', old.id);
        }
      }
    } catch {
      // Pruning failure does not invalidate confirmed backup
    }
  }

  return record;
}

/**
 * Loads the full raw JSON string of any cloud backup snapshot (both single-doc and multi-chunk).
 */
export async function loadCloudBackupPayload(record: BackupRecord, schoolId: string): Promise<string> {
  if (record.snapshotPayload && record.snapshotPayload.length > 0) {
    return record.snapshotPayload;
  }
  if (!record.chunkCount || record.chunkCount <= 0) {
    throw new Error('This older cloud backup does not contain stored payload chunks. Please restore from a downloaded .json file.');
  }
  const chunkSnap = await getDocs(
    query(
      collection(db, 'backup_chunks'),
      where('schoolId', '==', schoolId),
      where('backupId', '==', record.id)
    )
  );
  const chunks = chunkSnap.docs
    .map((d) => d.data() as BackupChunkRecord)
    .sort((a, b) => a.chunkIndex - b.chunkIndex);

  if (chunks.length !== record.chunkCount) {
    throw new Error(`Incomplete cloud backup: expected ${record.chunkCount} chunks, found ${chunks.length}.`);
  }

  return chunks.map((c) => c.data).join('');
}

/**
 * Validates an uploaded JSON backup bundle (structure + SHA-256 checksum).
 */
export async function validateBackupBundle(rawText: string): Promise<{
  valid: boolean;
  bundle?: FullBackupBundle;
  error?: string;
}> {
  try {
    const parsed = JSON.parse(rawText) as FullBackupBundle;
    if (!parsed || typeof parsed !== 'object' || !parsed.data || !parsed.schemaVersion) {
      return { valid: false, error: 'Invalid backup format: missing schemaVersion or data.' };
    }
    const requiredArrays: Array<keyof FullBackupBundle['data']> = [
      'schools',
      'academic_sessions',
      'classes',
      'sections',
      'students',
      'fee_categories',
      'fee_structures',
      'fee_obligations',
      'payments',
      'receipts',
    ];
    for (const key of requiredArrays) {
      if (!Array.isArray(parsed.data[key])) {
        return { valid: false, error: `Invalid backup file: collection "${key}" is missing or malformed.` };
      }
    }
    const expectedChecksum = await computeChecksum(JSON.stringify(parsed.data));
    if (parsed.checksum && parsed.checksum !== expectedChecksum) {
      return { valid: false, error: 'Backup integrity check failed: checksum mismatch. File may be tampered or corrupted.' };
    }
    return { valid: true, bundle: parsed };
  } catch (err) {
    return { valid: false, error: err instanceof Error ? err.message : 'Unable to parse backup JSON.' };
  }
}

/**
 * Restores a validated backup bundle safely into both Firestore and IndexedDB.
 * Preserves immutable existing payments/receipts and creates missing records cleanly.
 */
export async function restoreFromBackupBundle(
  bundle: FullBackupBundle,
  uid: string,
  email: string,
  schoolId: string
): Promise<{ restoredCount: number }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Restore requires an active internet connection so cloud and offline records stay consistent.');
  }

  if (bundle.schoolId && bundle.schoolId !== schoolId) {
    throw new Error('This backup file belongs to a different Gmail school account and cannot be restored into this workspace.');
  }

  // Create a safety restore_point before mutating data
  await saveCloudBackupSnapshot('restore_point', uid, schoolId);

  let restoredCount = 0;

  const upsertCollection = async (
    colName: CollectionName,
    records: Array<Record<string, unknown> & { id: string }>,
    immutableOnlyCreate: boolean
  ) => {
    for (const rec of records) {
      const ref = doc(db, colName, rec.id);
      const cleaned = cleanForFirestore(rec);
      cleaned.schoolId = schoolId;
      delete cleaned.createdAt;
      delete cleaned.updatedAt;

      const existing = await getDoc(ref);
      if (existing.exists()) {
        if (immutableOnlyCreate) {
          // Never overwrite immutable financial history
          await idbPut(colName, { ...rec, schoolId, _syncStatus: 'synced' });
          continue;
        }
        const updateCopy = { ...cleaned };
        delete updateCopy.id;
        delete updateCopy.schoolId;
        delete updateCopy.academicSessionId;
        delete updateCopy.adminUid;
        delete updateCopy.studentId;
        delete updateCopy.totalAmount;
        if (Object.keys(updateCopy).length > 0) {
          await updateDoc(ref, { ...updateCopy, updatedAt: serverTimestamp() });
        }
      } else {
        await setDoc(ref, {
          ...cleaned,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await idbPut(colName, { ...rec, schoolId, _syncStatus: 'synced' });
      restoredCount++;
    }
  };

  await upsertCollection('schools', bundle.data.schools as unknown as Array<Record<string, unknown> & { id: string }>, false);
  await upsertCollection('academic_sessions', bundle.data.academic_sessions as unknown as Array<Record<string, unknown> & { id: string }>, false);
  await upsertCollection('classes', bundle.data.classes as unknown as Array<Record<string, unknown> & { id: string }>, false);
  await upsertCollection('sections', bundle.data.sections as unknown as Array<Record<string, unknown> & { id: string }>, false);
  await upsertCollection('fee_categories', bundle.data.fee_categories as unknown as Array<Record<string, unknown> & { id: string }>, false);
  await upsertCollection('fee_structures', bundle.data.fee_structures as unknown as Array<Record<string, unknown> & { id: string }>, false);
  await upsertCollection('students', bundle.data.students as unknown as Array<Record<string, unknown> & { id: string }>, false);
  await upsertCollection('fee_obligations', bundle.data.fee_obligations as unknown as Array<Record<string, unknown> & { id: string }>, false);
  await upsertCollection('payments', bundle.data.payments as unknown as Array<Record<string, unknown> & { id: string }>, true);
  await upsertCollection('receipts', bundle.data.receipts as unknown as Array<Record<string, unknown> & { id: string }>, true);

  // Record audit trail for restore
  const logId = generateSafeId('aud');
  await setDoc(doc(db, 'audit_logs', logId), {
    id: logId,
    schoolId,
    action: 'BACKUP_RESTORED',
    entityType: 'backups',
    entityId: bundle.checksum,
    summary: `Restored ${restoredCount} records from backup exported on ${bundle.exportedAt}.`,
    actorUid: uid,
    actorEmail: email,
    createdAt: serverTimestamp(),
  });

  return { restoredCount };
}
