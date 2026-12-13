import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  AcademicSession,
  AdminUserProfile,
  AuditLogRecord,
  BackupRecord,
  CollectionName,
  FeeCategory,
  FeeObligation,
  FeeStructure,
  PaymentRecord,
  ReceiptRecord,
  SchoolClass,
  SchoolSettings,
  Section,
  Student,
  SyncConflictItem,
  SyncMetadataRecord,
  SyncQueueItem,
} from '../types/models';

interface ScholarLedgerDB extends DBSchema {
  schools: { key: string; value: SchoolSettings };
  users: { key: string; value: AdminUserProfile };
  academic_sessions: { key: string; value: AcademicSession };
  classes: { key: string; value: SchoolClass };
  sections: { key: string; value: Section };
  students: { key: string; value: Student; indexes: { 'by-session': string; 'by-admission': string } };
  fee_categories: { key: string; value: FeeCategory };
  fee_structures: { key: string; value: FeeStructure; indexes: { 'by-session': string } };
  fee_obligations: { key: string; value: FeeObligation; indexes: { 'by-session': string; 'by-student': string } };
  payments: { key: string; value: PaymentRecord; indexes: { 'by-session': string; 'by-student': string; 'by-txn': string } };
  receipts: { key: string; value: ReceiptRecord; indexes: { 'by-session': string; 'by-number': string } };
  backups: { key: string; value: BackupRecord };
  sync_metadata: { key: string; value: SyncMetadataRecord };
  audit_logs: { key: string; value: AuditLogRecord };
  sync_queue: { key: string; value: SyncQueueItem; indexes: { 'by-created': number } };
  sync_conflicts: { key: string; value: SyncConflictItem };
}

const DB_NAME = 'scholar_ledger_offline_db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<ScholarLedgerDB>> | null = null;

export function getOfflineDb(): Promise<IDBPDatabase<ScholarLedgerDB>> {
  if (!dbPromise) {
    dbPromise = openDB<ScholarLedgerDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('schools')) db.createObjectStore('schools', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('users')) db.createObjectStore('users', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('academic_sessions')) db.createObjectStore('academic_sessions', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('classes')) db.createObjectStore('classes', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('sections')) db.createObjectStore('sections', { keyPath: 'id' });

        if (!db.objectStoreNames.contains('students')) {
          const store = db.createObjectStore('students', { keyPath: 'id' });
          store.createIndex('by-session', 'academicSessionId');
          store.createIndex('by-admission', 'admissionNumber');
        }
        if (!db.objectStoreNames.contains('fee_categories')) db.createObjectStore('fee_categories', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('fee_structures')) {
          const store = db.createObjectStore('fee_structures', { keyPath: 'id' });
          store.createIndex('by-session', 'academicSessionId');
        }
        if (!db.objectStoreNames.contains('fee_obligations')) {
          const store = db.createObjectStore('fee_obligations', { keyPath: 'id' });
          store.createIndex('by-session', 'academicSessionId');
          store.createIndex('by-student', 'studentId');
        }
        if (!db.objectStoreNames.contains('payments')) {
          const store = db.createObjectStore('payments', { keyPath: 'id' });
          store.createIndex('by-session', 'academicSessionId');
          store.createIndex('by-student', 'studentId');
          store.createIndex('by-txn', 'transactionId');
        }
        if (!db.objectStoreNames.contains('receipts')) {
          const store = db.createObjectStore('receipts', { keyPath: 'id' });
          store.createIndex('by-session', 'academicSessionId');
          store.createIndex('by-number', 'receiptNumber');
        }
        if (!db.objectStoreNames.contains('backups')) db.createObjectStore('backups', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('sync_metadata')) db.createObjectStore('sync_metadata', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('audit_logs')) db.createObjectStore('audit_logs', { keyPath: 'id' });

        if (!db.objectStoreNames.contains('sync_queue')) {
          const store = db.createObjectStore('sync_queue', { keyPath: 'queueId' });
          store.createIndex('by-created', 'createdAtMs');
        }
        if (!db.objectStoreNames.contains('sync_conflicts')) {
          db.createObjectStore('sync_conflicts', { keyPath: 'conflictId' });
        }
      },
    });
  }
  return dbPromise;
}

export async function idbGetAll<T>(storeName: CollectionName): Promise<T[]> {
  const db = await getOfflineDb();
  return (await db.getAll(storeName)) as unknown as T[];
}

export async function idbGet<T>(storeName: CollectionName, id: string): Promise<T | undefined> {
  const db = await getOfflineDb();
  return (await db.get(storeName, id)) as unknown as T | undefined;
}

export async function idbPut<T extends { id: string }>(storeName: CollectionName, record: T): Promise<void> {
  const db = await getOfflineDb();
  await db.put(storeName, record as never);
}

export async function idbPutMany<T extends { id: string }>(storeName: CollectionName, records: T[]): Promise<void> {
  if (records.length === 0) return;
  const db = await getOfflineDb();
  const tx = db.transaction(storeName, 'readwrite');
  for (const r of records) {
    await tx.store.put(r as never);
  }
  await tx.done;
}

export async function idbDelete(storeName: CollectionName, id: string): Promise<void> {
  const db = await getOfflineDb();
  await db.delete(storeName, id);
}

export async function idbReplaceStore<T extends { id: string }>(storeName: CollectionName, records: T[]): Promise<void> {
  const db = await getOfflineDb();
  const tx = db.transaction(storeName, 'readwrite');
  await tx.store.clear();
  for (const r of records) {
    await tx.store.put(r as never);
  }
  await tx.done;
}

// ==================== SYNC QUEUE OPERATIONS ====================

export async function enqueueSyncMutation(item: SyncQueueItem): Promise<void> {
  const db = await getOfflineDb();
  // Prevent duplicate idempotency entries
  const existing = await db.getAll('sync_queue');
  const dup = existing.find((q) => q.idempotencyKey === item.idempotencyKey);
  if (dup) {
    await db.put('sync_queue', { ...dup, payload: item.payload, operation: item.operation });
    return;
  }
  await db.put('sync_queue', item);
}

export async function getSyncQueue(): Promise<SyncQueueItem[]> {
  const db = await getOfflineDb();
  return db.getAllFromIndex('sync_queue', 'by-created');
}

export async function removeSyncQueueItem(queueId: string): Promise<void> {
  const db = await getOfflineDb();
  await db.delete('sync_queue', queueId);
}

export async function updateSyncQueueItem(item: SyncQueueItem): Promise<void> {
  const db = await getOfflineDb();
  await db.put('sync_queue', item);
}

// ==================== CONFLICT OPERATIONS ====================

export async function addSyncConflict(conflict: SyncConflictItem): Promise<void> {
  const db = await getOfflineDb();
  await db.put('sync_conflicts', conflict);
}

export async function getSyncConflicts(): Promise<SyncConflictItem[]> {
  const db = await getOfflineDb();
  return db.getAll('sync_conflicts');
}

export async function resolveSyncConflictRecord(
  conflictId: string,
  resolution: 'keep_local' | 'keep_remote'
): Promise<void> {
  const db = await getOfflineDb();
  const existing = await db.get('sync_conflicts', conflictId);
  if (existing) {
    await db.put('sync_conflicts', { ...existing, resolved: true, resolution });
  }
}

export async function clearResolvedConflicts(): Promise<void> {
  const db = await getOfflineDb();
  const all = await db.getAll('sync_conflicts');
  const tx = db.transaction('sync_conflicts', 'readwrite');
  for (const c of all) {
    if (c.resolved) await tx.store.delete(c.conflictId);
  }
  await tx.done;
}
