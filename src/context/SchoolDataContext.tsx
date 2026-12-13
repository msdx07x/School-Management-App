import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType, testConnection } from '../lib/firebase';
import {
  clearResolvedConflicts,
  getSyncConflicts,
  getSyncQueue,
  idbGetAll,
  idbPut,
  idbPutMany,
  resolveSyncConflictRecord,
} from '../lib/indexedDb';
import {
  bootstrapSchoolIfNeeded,
  deleteRecordOfflineFirst,
  flushSyncQueue,
  normalizeTimestamp,
  recordFeePaymentAtomic,
  reserveNextAdmissionNumber,
  restoreFromBackupBundle,
  saveCloudBackupSnapshot,
  saveRecordOfflineFirst,
} from '../lib/syncEngine';
import { buildObligationId, computeStudentFeeSummary, type StudentFeeSummary } from '../lib/feeCalculator';
import { generateSafeId, getTodayISO, sanitizeText } from '../lib/validation';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  BLUEPRINT_LIMITS,
  getSchoolIdForUid,
  getTenantPrefix,
  type AcademicSession,
  type AuditLogRecord,
  type BackupRecord,
  type BackupType,
  type CollectionName,
  type FeeCategory,
  type FeeObligation,
  type FeeStructure,
  type FullBackupBundle,
  type PaymentMethod,
  type PaymentRecord,
  type ReceiptRecord,
  type SchoolClass,
  type SchoolSettings,
  type Section,
  type Student,
  type SyncConflictItem,
  type SyncMetadataRecord,
  type SyncState,
} from '../types/models';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

interface SchoolDataContextValue {
  // Auth
  authReady: boolean;
  user: User | null;
  schoolId: string;
  isAuthorizedAdmin: boolean;
  authDenialReason: string | null;

  // Connectivity & Sync
  isOnline: boolean;
  syncState: SyncState;
  pendingSyncCount: number;
  conflicts: SyncConflictItem[];
  lastSyncAt: string | null;
  syncNow: () => Promise<void>;
  resolveConflict: (conflictId: string, resolution: 'keep_local' | 'keep_remote') => Promise<void>;

  // Core Data
  loadingData: boolean;
  school: SchoolSettings | null;
  sessions: AcademicSession[];
  activeSessionId: string;
  activeSession: AcademicSession | undefined;
  setActiveSessionView: (sessionId: string) => void;
  classes: SchoolClass[];
  sections: Section[];
  allStudents: Student[];
  sessionStudents: Student[];
  feeCategories: FeeCategory[];
  feeStructures: FeeStructure[];
  sessionFeeStructures: FeeStructure[];
  feeObligations: FeeObligation[];
  sessionObligations: FeeObligation[];
  payments: PaymentRecord[];
  sessionPayments: PaymentRecord[];
  receipts: ReceiptRecord[];
  sessionReceipts: ReceiptRecord[];
  backups: BackupRecord[];
  syncDevices: SyncMetadataRecord[];
  auditLogs: AuditLogRecord[];

  // Computed Summaries
  studentFeeSummaries: Map<string, StudentFeeSummary>;

  // Actions
  updateSchoolSettings: (patch: Partial<SchoolSettings>) => Promise<void>;
  createAcademicSession: (input: { name: string; startDate: string; endDate: string; makeActive?: boolean }) => Promise<void>;
  setDefaultActiveSession: (sessionId: string) => Promise<void>;
  saveClass: (input: { id?: string; name: string; order: number; isActive?: boolean }) => Promise<void>;
  removeClass: (classId: string) => Promise<void>;
  saveSection: (input: { id?: string; name: string; description?: string; isActive?: boolean }) => Promise<void>;
  removeSection: (sectionId: string) => Promise<void>;
  saveFeeCategory: (input: { id?: string; name: string; description?: string; defaultFrequency: FeeCategory['defaultFrequency']; isActive?: boolean }) => Promise<void>;
  removeFeeCategory: (categoryId: string) => Promise<void>;
  saveFeeStructure: (input: {
    id?: string;
    classId: string;
    feeCategoryId: string;
    amount: number;
    frequency: FeeStructure['frequency'];
    effectiveDate: string;
    enabled: boolean;
  }) => Promise<void>;
  admitOrUpdateStudent: (input: Omit<Student, 'id' | 'schoolId' | 'academicSessionId' | 'className' | 'sectionName' | 'status' | 'version'> & { id?: string }) => Promise<Student>;
  archiveOrDeleteStudent: (studentId: string) => Promise<'archived' | 'deleted'>;
  collectFee: (input: {
    studentId: string;
    feeCategoryId: string;
    feeCategoryName: string;
    feeStructureId?: string;
    periodKey: string;
    periodLabel: string;
    dueDate?: string;
    totalObligationAmount: number;
    amountPaid: number;
    paymentMethod: PaymentMethod;
    referenceNumber?: string;
    paymentDate: string;
    notes?: string;
  }) => Promise<{ payment: PaymentRecord; receipt: ReceiptRecord; synced: boolean }>;
  reversePayment: (paymentId: string, reason: string) => Promise<void>;
  triggerCloudBackup: (type: BackupType) => Promise<BackupRecord>;
  performRestore: (bundle: FullBackupBundle) => Promise<number>;

  // Toasts
  toasts: ToastMessage[];
  pushToast: (type: ToastMessage['type'], title: string, description?: string) => void;
  dismissToast: (id: string) => void;
}

const SchoolDataContext = createContext<SchoolDataContextValue | null>(null);

export const SchoolDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isOnline = useOnlineStatus();
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAuthorizedAdmin, setIsAuthorizedAdmin] = useState(false);
  const [authDenialReason, setAuthDenialReason] = useState<string | null>(null);

  const [loadingData, setLoadingData] = useState(true);
  const [syncState, setSyncState] = useState<SyncState>('synced');
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [conflicts, setConflicts] = useState<SyncConflictItem[]>([]);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);

  const [school, setSchool] = useState<SchoolSettings | null>(null);
  const [sessions, setSessions] = useState<AcademicSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [sections, setSections] = useState<Section[]>([]);
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [feeCategories, setFeeCategories] = useState<FeeCategory[]>([]);
  const [feeStructures, setFeeStructures] = useState<FeeStructure[]>([]);
  const [feeObligations, setFeeObligations] = useState<FeeObligation[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [receipts, setReceipts] = useState<ReceiptRecord[]>([]);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [syncDevices, setSyncDevices] = useState<SyncMetadataRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const dailyBackupCheckedRef = useRef<string | null>(null);

  const currentSchoolId = useMemo(() => (user ? getSchoolIdForUid(user.uid) : ''), [user]);
  const tenantPrefix = useMemo(() => (user ? getTenantPrefix(user.uid) : ''), [user]);

  const pushToast = useCallback((type: ToastMessage['type'], title: string, description?: string) => {
    const id = generateSafeId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, type, title, description }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Run startup Firestore connection test once
  useEffect(() => {
    testConnection();
  }, []);

  // Refresh pending sync queue & conflicts count
  const refreshSyncQueueStats = useCallback(async () => {
    const [q, c] = await Promise.all([getSyncQueue(), getSyncConflicts()]);
    const unresolved = c.filter((item) => !item.resolved);
    setPendingSyncCount(q.length);
    setConflicts(unresolved);
    if (!navigator.onLine) {
      setSyncState('offline');
    } else if (unresolved.length > 0) {
      setSyncState('conflict');
    } else if (q.length > 0) {
      setSyncState('syncing');
    } else {
      setSyncState('synced');
    }
  }, []);

  // Load cached data from IndexedDB scoped strictly to the signed-in user's schoolId
  const hydrateFromIndexedDb = useCallback(
    async (targetSchoolId: string) => {
      if (!targetSchoolId) return;
      const [
        cachedSchools,
        cachedSessions,
        cachedClasses,
        cachedSections,
        cachedStudents,
        cachedCategories,
        cachedStructures,
        cachedObligations,
        cachedPayments,
        cachedReceipts,
        cachedBackups,
        cachedDevices,
        cachedLogs,
      ] = await Promise.all([
        idbGetAll<SchoolSettings>('schools'),
        idbGetAll<AcademicSession>('academic_sessions'),
        idbGetAll<SchoolClass>('classes'),
        idbGetAll<Section>('sections'),
        idbGetAll<Student>('students'),
        idbGetAll<FeeCategory>('fee_categories'),
        idbGetAll<FeeStructure>('fee_structures'),
        idbGetAll<FeeObligation>('fee_obligations'),
        idbGetAll<PaymentRecord>('payments'),
        idbGetAll<ReceiptRecord>('receipts'),
        idbGetAll<BackupRecord>('backups'),
        idbGetAll<SyncMetadataRecord>('sync_metadata'),
        idbGetAll<AuditLogRecord>('audit_logs'),
      ]);

      const ownSchools = cachedSchools.filter((x) => x.schoolId === targetSchoolId);
      const ownSessions = cachedSessions.filter((x) => x.schoolId === targetSchoolId);
      const ownClasses = cachedClasses.filter((x) => x.schoolId === targetSchoolId);
      const ownSections = cachedSections.filter((x) => x.schoolId === targetSchoolId);
      const ownStudents = cachedStudents.filter((x) => x.schoolId === targetSchoolId);
      const ownCategories = cachedCategories.filter((x) => x.schoolId === targetSchoolId);
      const ownStructures = cachedStructures.filter((x) => x.schoolId === targetSchoolId);
      const ownObligations = cachedObligations.filter((x) => x.schoolId === targetSchoolId);
      const ownPayments = cachedPayments.filter((x) => x.schoolId === targetSchoolId);
      const ownReceipts = cachedReceipts.filter((x) => x.schoolId === targetSchoolId);
      const ownBackups = cachedBackups.filter((x) => x.schoolId === targetSchoolId);
      const ownDevices = cachedDevices.filter((x) => x.schoolId === targetSchoolId);
      const ownLogs = cachedLogs.filter((x) => x.schoolId === targetSchoolId);

      const s = ownSchools.find((x) => x.id === targetSchoolId) || ownSchools[0] || null;
      setSchool(s);
      setSelectedSessionId(s?.activeSessionId || ownSessions[0]?.id || '');
      setSessions(ownSessions.sort((a, b) => b.name.localeCompare(a.name)));
      setClasses(ownClasses.sort((a, b) => a.order - b.order));
      setSections(ownSections.sort((a, b) => a.name.localeCompare(b.name)));
      setAllStudents(ownStudents);
      setFeeCategories(ownCategories);
      setFeeStructures(ownStructures);
      setFeeObligations(ownObligations);
      setPayments(ownPayments.sort((a, b) => b.paymentDate.localeCompare(a.paymentDate)));
      setReceipts(ownReceipts.sort((a, b) => b.paymentDate.localeCompare(a.paymentDate)));
      setBackups(
        ownBackups.sort((a, b) => `${b.backupDate} ${b.backupTime}`.localeCompare(`${a.backupDate} ${a.backupTime}`))
      );
      setSyncDevices(ownDevices);
      setAuditLogs(ownLogs);
      await refreshSyncQueueStats();
    },
    [refreshSyncQueueStats]
  );

  // Listen to Firebase Auth state — any verified Gmail / Google account gets its own isolated school workspace
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthDenialReason(null);

      if (!firebaseUser) {
        setIsAuthorizedAdmin(false);
        setSchool(null);
        setSessions([]);
        setSelectedSessionId('');
        setClasses([]);
        setSections([]);
        setAllStudents([]);
        setFeeCategories([]);
        setFeeStructures([]);
        setFeeObligations([]);
        setPayments([]);
        setReceipts([]);
        setBackups([]);
        setSyncDevices([]);
        setAuditLogs([]);
        dailyBackupCheckedRef.current = null;
        setAuthReady(true);
        setLoadingData(false);
        return;
      }

      if (!firebaseUser.emailVerified) {
        setIsAuthorizedAdmin(false);
        setAuthDenialReason(
          'Your email address is not verified. Please sign in with Google (Gmail) or verify your email address first.'
        );
        setAuthReady(true);
        setLoadingData(false);
        return;
      }

      const userSchoolId = getSchoolIdForUid(firebaseUser.uid);
      setIsAuthorizedAdmin(true);
      setAuthReady(true);
      setLoadingData(true);

      // Hydrate offline IndexedDB for this account immediately
      await hydrateFromIndexedDb(userSchoolId);

      if (navigator.onLine) {
        try {
          await bootstrapSchoolIfNeeded(
            firebaseUser.uid,
            firebaseUser.email || '',
            firebaseUser.displayName || 'School Administrator'
          );
          await flushSyncQueue();
          setLastSyncAt(new Date().toISOString());
        } catch (err) {
          console.error('Bootstrap/sync warning:', err);
        }
      }

      await refreshSyncQueueStats();
      setLoadingData(false);
    });

    return () => unsub();
  }, [hydrateFromIndexedDb, refreshSyncQueueStats]);

  // Active academic session scoping (never mix financial records across sessions!)
  const activeSessionId =
    selectedSessionId || school?.activeSessionId || sessions[0]?.id || (tenantPrefix ? `${tenantPrefix}_sess_2026_27` : '');
  const activeSession = useMemo(() => sessions.find((s) => s.id === activeSessionId), [sessions, activeSessionId]);

  // 1. Attach live Firestore listeners for school-level configuration & metadata
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid || !isAuthorizedAdmin || !currentSchoolId) return;

    const unsubscribers: Array<() => void> = [];

    const subscribeGlobalCol = <T extends { id: string; schoolId?: string }>(
      colName: CollectionName,
      maxDocs: number | null,
      onData: (rows: T[]) => void
    ) => {
      const q = maxDocs
        ? query(collection(db, colName), where('schoolId', '==', currentSchoolId), limit(maxDocs))
        : query(collection(db, colName), where('schoolId', '==', currentSchoolId));

      const unsub = onSnapshot(
        q,
        async (snap) => {
          const remoteRows = snap.docs.map((d) => {
            const raw = d.data();
            return {
              ...raw,
              id: d.id,
              createdAt: normalizeTimestamp(raw.createdAt),
              updatedAt: normalizeTimestamp(raw.updatedAt),
              _syncStatus: 'synced',
            } as unknown as T;
          });

          const pendingQueue = await getSyncQueue();
          const pendingIds = new Set(
            pendingQueue.filter((item) => item.collection === colName).map((item) => item.docId)
          );

          const existingLocal = await idbGetAll<T>(colName);
          const mergedMap = new Map<string, T>();
          for (const r of remoteRows) {
            mergedMap.set(r.id, r);
          }
          for (const l of existingLocal) {
            if (l.schoolId === currentSchoolId && pendingIds.has(l.id)) {
              mergedMap.set(l.id, l);
            }
          }

          const merged = Array.from(mergedMap.values());
          await idbPutMany(colName, remoteRows);
          onData(merged);
          setLastSyncAt(new Date().toISOString());
        },
        (error) => {
          if (navigator.onLine) {
            handleFirestoreError(error, OperationType.LIST, colName);
          }
        }
      );
      unsubscribers.push(unsub);
    };

    subscribeGlobalCol<SchoolSettings>('schools', 5, (rows) => {
      const s = rows.find((x) => x.id === currentSchoolId) || rows[0] || null;
      if (s) {
        setSchool(s);
        setSelectedSessionId((prev) => prev || s.activeSessionId);
      }
    });
    subscribeGlobalCol<AcademicSession>('academic_sessions', 100, (rows) => {
      setSessions([...rows].sort((a, b) => b.name.localeCompare(a.name)));
    });
    subscribeGlobalCol<SchoolClass>('classes', 200, (rows) => {
      setClasses([...rows].sort((a, b) => a.order - b.order));
    });
    subscribeGlobalCol<Section>('sections', 100, (rows) => {
      setSections([...rows].sort((a, b) => a.name.localeCompare(b.name)));
    });
    subscribeGlobalCol<FeeCategory>('fee_categories', 200, (rows) => {
      setFeeCategories([...rows].sort((a, b) => a.name.localeCompare(b.name)));
    });
    subscribeGlobalCol<BackupRecord>('backups', 100, (rows) => {
      setBackups(
        [...rows].sort((a, b) => `${b.backupDate} ${b.backupTime}`.localeCompare(`${a.backupDate} ${a.backupTime}`))
      );
    });
    subscribeGlobalCol<SyncMetadataRecord>('sync_metadata', 50, (rows) => {
      setSyncDevices(rows);
    });
    subscribeGlobalCol<AuditLogRecord>('audit_logs', 300, (rows) => {
      setAuditLogs([...rows].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))));
    });

    return () => {
      unsubscribers.forEach((fn) => fn());
    };
  }, [authReady, uid, isAuthorizedAdmin, currentSchoolId]);

  // 2. Attach UNLIMITED session-scoped Firestore listeners for high-volume operational collections
  // Only downloads the active academic session so big schools (5,000+ students / 50,000+ payments)
  // never hit silent row caps and never waste read quota loading archived academic years!
  useEffect(() => {
    if (!authReady || !uid || !isAuthorizedAdmin || !currentSchoolId || !activeSessionId) return;

    const unsubscribers: Array<() => void> = [];

    const subscribeSessionCol = <T extends { id: string; schoolId?: string; academicSessionId?: string }>(
      colName: CollectionName,
      onData: (rows: T[]) => void
    ) => {
      const q = query(
        collection(db, colName),
        where('schoolId', '==', currentSchoolId),
        where('academicSessionId', '==', activeSessionId)
      );

      const unsub = onSnapshot(
        q,
        async (snap) => {
          const remoteRows = snap.docs.map((d) => {
            const raw = d.data();
            return {
              ...raw,
              id: d.id,
              createdAt: normalizeTimestamp(raw.createdAt),
              updatedAt: normalizeTimestamp(raw.updatedAt),
              _syncStatus: 'synced',
            } as unknown as T;
          });

          const pendingQueue = await getSyncQueue();
          const pendingIds = new Set(
            pendingQueue.filter((item) => item.collection === colName).map((item) => item.docId)
          );

          const existingLocal = await idbGetAll<T>(colName);
          const mergedMap = new Map<string, T>();
          for (const r of remoteRows) {
            mergedMap.set(r.id, r);
          }
          for (const l of existingLocal) {
            if (
              l.schoolId === currentSchoolId &&
              l.academicSessionId === activeSessionId &&
              pendingIds.has(l.id)
            ) {
              mergedMap.set(l.id, l);
            }
          }

          const merged = Array.from(mergedMap.values());
          await idbPutMany(colName, remoteRows);
          onData(merged);
          setLastSyncAt(new Date().toISOString());
        },
        (error) => {
          if (navigator.onLine) {
            handleFirestoreError(error, OperationType.LIST, colName);
          }
        }
      );
      unsubscribers.push(unsub);
    };

    subscribeSessionCol<Student>('students', (rows) => {
      setAllStudents([...rows].sort((a, b) => b.admissionNumber.localeCompare(a.admissionNumber)));
    });
    subscribeSessionCol<FeeStructure>('fee_structures', (rows) => {
      setFeeStructures(rows);
    });
    subscribeSessionCol<FeeObligation>('fee_obligations', (rows) => {
      setFeeObligations(rows);
    });
    subscribeSessionCol<PaymentRecord>('payments', (rows) => {
      setPayments(
        [...rows].sort((a, b) => {
          const cmp = b.paymentDate.localeCompare(a.paymentDate);
          if (cmp !== 0) return cmp;
          return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
        })
      );
    });
    subscribeSessionCol<ReceiptRecord>('receipts', (rows) => {
      setReceipts(
        [...rows].sort((a, b) => {
          const cmp = b.paymentDate.localeCompare(a.paymentDate);
          if (cmp !== 0) return cmp;
          return b.receiptNumber.localeCompare(a.receiptNumber);
        })
      );
    });

    return () => {
      unsubscribers.forEach((fn) => fn());
    };
  }, [authReady, uid, isAuthorizedAdmin, currentSchoolId, activeSessionId]);

  // Auto-flush offline sync queue whenever connectivity returns
  const syncNow = useCallback(async () => {
    if (!navigator.onLine) {
      setSyncState('offline');
      pushToast('info', 'Offline Mode', 'Changes are stored safely in IndexedDB and will sync automatically when reconnected.');
      return;
    }
    if (!user || !isAuthorizedAdmin) return;
    setSyncState('syncing');
    const result = await flushSyncQueue();
    await refreshSyncQueueStats();
    setLastSyncAt(new Date().toISOString());
    if (result.conflicts > 0) {
      pushToast('error', 'Sync Conflict Detected', `${result.conflicts} record(s) edited on another device require your review in Settings > Sync.`);
    } else if (result.pushed > 0) {
      pushToast('success', 'Cloud Sync Complete', `Uploaded ${result.pushed} pending offline change(s) to Firestore.`);
    }
  }, [user, isAuthorizedAdmin, refreshSyncQueueStats, pushToast]);

  useEffect(() => {
    if (isOnline && authReady && isAuthorizedAdmin) {
      syncNow();
    } else if (!isOnline) {
      setSyncState('offline');
    }
  }, [isOnline, authReady, isAuthorizedAdmin, syncNow]);

  // Automatic Daily Cloud Backup check (creates 1 confirmed daily_auto snapshot per calendar day)
  useEffect(() => {
    if (!isOnline || !authReady || !isAuthorizedAdmin || !user || !school || !currentSchoolId) return;
    const today = getTodayISO();
    if (dailyBackupCheckedRef.current === `${currentSchoolId}:${today}`) return;
    const hasTodayBackup = backups.some((b) => b.backupType === 'daily_auto' && b.backupDate === today && b.status === 'completed');
    if (hasTodayBackup) {
      dailyBackupCheckedRef.current = `${currentSchoolId}:${today}`;
      return;
    }
    dailyBackupCheckedRef.current = `${currentSchoolId}:${today}`;
    saveCloudBackupSnapshot('daily_auto', user.uid, currentSchoolId).catch((err) => {
      console.warn('Daily automatic backup deferred:', err);
      dailyBackupCheckedRef.current = null;
    });
  }, [isOnline, authReady, isAuthorizedAdmin, user, school, currentSchoolId, backups]);

  // Active session scoped slices (already scoped at Firestore query level; also guards offline cache)

  const sessionStudents = useMemo(
    () => allStudents.filter((s) => s.academicSessionId === activeSessionId),
    [allStudents, activeSessionId]
  );
  const sessionFeeStructures = useMemo(
    () => feeStructures.filter((fs) => fs.academicSessionId === activeSessionId),
    [feeStructures, activeSessionId]
  );
  const sessionObligations = useMemo(
    () => feeObligations.filter((o) => o.academicSessionId === activeSessionId),
    [feeObligations, activeSessionId]
  );
  const sessionPayments = useMemo(
    () => payments.filter((p) => p.academicSessionId === activeSessionId),
    [payments, activeSessionId]
  );
  const sessionReceipts = useMemo(
    () => receipts.filter((r) => r.academicSessionId === activeSessionId),
    [receipts, activeSessionId]
  );

  // Precompute accurate fee summaries for every student in active session
  const studentFeeSummaries = useMemo(() => {
    const map = new Map<string, StudentFeeSummary>();
    for (const stu of sessionStudents) {
      map.set(
        stu.id,
        computeStudentFeeSummary(stu, activeSession, sessionFeeStructures, sessionObligations, sessionPayments)
      );
    }
    return map;
  }, [sessionStudents, activeSession, sessionFeeStructures, sessionObligations, sessionPayments]);

  // ==================== MUTATION ACTIONS ====================

  const appendAudit = useCallback(
    async (action: string, entityType: string, entityId: string, summary: string) => {
      if (!user || !currentSchoolId) return;
      const log: AuditLogRecord = {
        id: generateSafeId('aud'),
        schoolId: currentSchoolId,
        academicSessionId: activeSessionId,
        action: sanitizeText(action, 60),
        entityType: sanitizeText(entityType, 60),
        entityId: sanitizeText(entityId, 128),
        summary: sanitizeText(summary, 400),
        actorUid: user.uid,
        actorEmail: user.email || 'admin@school.local',
      };
      setAuditLogs((prev) => [log, ...prev.filter((x) => x.id !== log.id)]);
      await saveRecordOfflineFirst('audit_logs', log, 'create');
    },
    [user, currentSchoolId, activeSessionId]
  );

  const updateSchoolSettings = useCallback(
    async (patch: Partial<SchoolSettings>) => {
      if (!school) return;
      const updated: SchoolSettings = {
        ...school,
        name: patch.name !== undefined ? sanitizeText(patch.name, BLUEPRINT_LIMITS.schoolNameMax) : school.name,
        logoUrl: patch.logoUrl !== undefined ? patch.logoUrl.slice(0, BLUEPRINT_LIMITS.photoMaxLen) : school.logoUrl,
        address: patch.address !== undefined ? sanitizeText(patch.address, BLUEPRINT_LIMITS.addressMax) : school.address,
        mobile: patch.mobile !== undefined ? sanitizeText(patch.mobile, 30) : school.mobile,
        email: patch.email !== undefined ? sanitizeText(patch.email, 200) : school.email,
        receiptPrefix: patch.receiptPrefix !== undefined ? sanitizeText(patch.receiptPrefix, 20) : school.receiptPrefix,
        receiptFooter: patch.receiptFooter !== undefined ? sanitizeText(patch.receiptFooter, 240) : school.receiptFooter,
        admissionPrefix: patch.admissionPrefix !== undefined ? sanitizeText(patch.admissionPrefix, 20) : school.admissionPrefix,
        activeSessionId: patch.activeSessionId !== undefined ? patch.activeSessionId : school.activeSessionId,
      };
      setSchool(updated);
      const res = await saveRecordOfflineFirst('schools', updated, 'update', {
        updateFields: {
          name: updated.name,
          logoUrl: updated.logoUrl || '',
          address: updated.address || '',
          mobile: updated.mobile || '',
          email: updated.email || '',
          receiptPrefix: updated.receiptPrefix || 'RCP',
          receiptFooter: updated.receiptFooter || '',
          admissionPrefix: updated.admissionPrefix || 'ADM',
          activeSessionId: updated.activeSessionId,
        },
      });
      await refreshSyncQueueStats();
      pushToast(
        'success',
        'School Settings Saved',
        res.synced ? 'Synchronized to cloud.' : 'Saved locally; queued for cloud sync.'
      );
    },
    [school, refreshSyncQueueStats, pushToast]
  );

  const createAcademicSession = useCallback(
    async (input: { name: string; startDate: string; endDate: string; makeActive?: boolean }) => {
      if (!currentSchoolId) throw new Error('Active school workspace required.');
      const cleanName = sanitizeText(input.name, 32);
      if (sessions.some((s) => s.name.toLowerCase() === cleanName.toLowerCase())) {
        throw new Error(`Academic session "${cleanName}" already exists.`);
      }
      const id = `${tenantPrefix}_sess_${cleanName.replace(/[^a-zA-Z0-9]/g, '_')}`;
      const newSession: AcademicSession = {
        id,
        schoolId: currentSchoolId,
        name: cleanName,
        startDate: input.startDate,
        endDate: input.endDate,
        isActive: !!input.makeActive,
        isArchived: false,
      };
      setSessions((prev) =>
        [newSession, ...prev.filter((x) => x.id !== newSession.id)].sort((a, b) =>
          b.name.localeCompare(a.name)
        )
      );
      await saveRecordOfflineFirst('academic_sessions', newSession, 'create');

      if (input.makeActive && school) {
        // Demote previous active sessions while preserving all records
        for (const s of sessions) {
          if (s.isActive) {
            const demoted = { ...s, isActive: false };
            await saveRecordOfflineFirst('academic_sessions', demoted, 'update', {
              updateFields: { isActive: false },
            });
          }
        }
        await updateSchoolSettings({ activeSessionId: id });
        setSelectedSessionId(id);
      }

      await appendAudit('SESSION_CREATED', 'academic_sessions', id, `Created academic session ${cleanName}`);
      await refreshSyncQueueStats();
      pushToast('success', 'Academic Session Created', `Session ${cleanName} is ready.`);
    },
    [currentSchoolId, tenantPrefix, sessions, school, updateSchoolSettings, appendAudit, refreshSyncQueueStats, pushToast]
  );

  const setDefaultActiveSession = useCallback(
    async (sessionId: string) => {
      for (const s of sessions) {
        const shouldBeActive = s.id === sessionId;
        if (s.isActive !== shouldBeActive) {
          await saveRecordOfflineFirst('academic_sessions', { ...s, isActive: shouldBeActive }, 'update', {
            updateFields: { isActive: shouldBeActive },
          });
        }
      }
      setSessions((prev) => prev.map((s) => ({ ...s, isActive: s.id === sessionId })));
      await updateSchoolSettings({ activeSessionId: sessionId });
      setSelectedSessionId(sessionId);
    },
    [sessions, updateSchoolSettings]
  );

  const saveClass = useCallback(
    async (input: { id?: string; name: string; order: number; isActive?: boolean }) => {
      if (!currentSchoolId) throw new Error('Active school workspace required.');
      const cleanName = sanitizeText(input.name, 60);
      const dup = classes.find((c) => c.name.toLowerCase() === cleanName.toLowerCase() && c.id !== input.id);
      if (dup) throw new Error(`Class "${cleanName}" already exists.`);

      const isEdit = !!input.id;
      const record: SchoolClass = {
        id: input.id || generateSafeId('cls'),
        schoolId: currentSchoolId,
        name: cleanName,
        order: input.order,
        isActive: input.isActive ?? true,
      };
      setClasses((prev) => {
        const next = prev.some((c) => c.id === record.id)
          ? prev.map((c) => (c.id === record.id ? record : c))
          : [...prev, record];
        return next.sort((a, b) => a.order - b.order);
      });
      await saveRecordOfflineFirst('classes', record, isEdit ? 'update' : 'create', isEdit ? {
        updateFields: { name: record.name, order: record.order, isActive: record.isActive },
      } : undefined);
      await refreshSyncQueueStats();
      pushToast('success', isEdit ? 'Class Updated' : 'Class Added', `${record.name} saved.`);
    },
    [currentSchoolId, classes, refreshSyncQueueStats, pushToast]
  );

  const removeClass = useCallback(
    async (classId: string) => {
      const hasStudents = allStudents.some((s) => s.classId === classId);
      const hasStructures = feeStructures.some((fs) => fs.classId === classId);
      if (hasStudents || hasStructures) {
        throw new Error('Cannot delete a class that has enrolled students or configured fee structures.');
      }
      setClasses((prev) => prev.filter((c) => c.id !== classId));
      await deleteRecordOfflineFirst('classes', classId);
      await refreshSyncQueueStats();
      pushToast('success', 'Class Removed', 'Class deleted safely.');
    },
    [allStudents, feeStructures, refreshSyncQueueStats, pushToast]
  );

  const saveSection = useCallback(
    async (input: { id?: string; name: string; description?: string; isActive?: boolean }) => {
      if (!currentSchoolId) throw new Error('Active school workspace required.');
      const cleanName = sanitizeText(input.name, 30);
      const dup = sections.find((s) => s.name.toLowerCase() === cleanName.toLowerCase() && s.id !== input.id);
      if (dup) throw new Error(`Section "${cleanName}" already exists.`);

      const isEdit = !!input.id;
      const record: Section = {
        id: input.id || generateSafeId('sec'),
        schoolId: currentSchoolId,
        name: cleanName,
        description: sanitizeText(input.description || '', 160),
        isActive: input.isActive ?? true,
      };
      setSections((prev) => {
        const next = prev.some((s) => s.id === record.id)
          ? prev.map((s) => (s.id === record.id ? record : s))
          : [...prev, record];
        return next.sort((a, b) => a.name.localeCompare(b.name));
      });
      await saveRecordOfflineFirst('sections', record, isEdit ? 'update' : 'create', isEdit ? {
        updateFields: { name: record.name, description: record.description, isActive: record.isActive },
      } : undefined);
      await refreshSyncQueueStats();
      pushToast('success', isEdit ? 'Section Updated' : 'Section Added', `Section ${record.name} saved.`);
    },
    [currentSchoolId, sections, refreshSyncQueueStats, pushToast]
  );

  const removeSection = useCallback(
    async (sectionId: string) => {
      if (allStudents.some((s) => s.sectionId === sectionId)) {
        throw new Error('Cannot remove a section assigned to existing students.');
      }
      setSections((prev) => prev.filter((s) => s.id !== sectionId));
      await deleteRecordOfflineFirst('sections', sectionId);
      await refreshSyncQueueStats();
      pushToast('success', 'Section Removed', 'Section deleted safely.');
    },
    [allStudents, refreshSyncQueueStats, pushToast]
  );

  const saveFeeCategory = useCallback(
    async (input: {
      id?: string;
      name: string;
      description?: string;
      defaultFrequency: FeeCategory['defaultFrequency'];
      isActive?: boolean;
    }) => {
      if (!currentSchoolId) throw new Error('Active school workspace required.');
      const cleanName = sanitizeText(input.name, BLUEPRINT_LIMITS.feeCategoryNameMax);
      const dup = feeCategories.find((c) => c.name.toLowerCase() === cleanName.toLowerCase() && c.id !== input.id);
      if (dup) throw new Error(`Fee category "${cleanName}" already exists.`);

      const isEdit = !!input.id;
      const record: FeeCategory = {
        id: input.id || generateSafeId('cat'),
        schoolId: currentSchoolId,
        name: cleanName,
        description: sanitizeText(input.description || '', 240),
        defaultFrequency: input.defaultFrequency,
        isActive: input.isActive ?? true,
      };
      setFeeCategories((prev) => {
        const next = prev.some((c) => c.id === record.id)
          ? prev.map((c) => (c.id === record.id ? record : c))
          : [...prev, record];
        return next.sort((a, b) => a.name.localeCompare(b.name));
      });
      await saveRecordOfflineFirst('fee_categories', record, isEdit ? 'update' : 'create', isEdit ? {
        updateFields: {
          name: record.name,
          description: record.description,
          defaultFrequency: record.defaultFrequency,
          isActive: record.isActive,
        },
      } : undefined);
      await refreshSyncQueueStats();
      pushToast('success', isEdit ? 'Fee Category Updated' : 'Fee Category Added', record.name);
    },
    [currentSchoolId, feeCategories, refreshSyncQueueStats, pushToast]
  );

  const removeFeeCategory = useCallback(
    async (categoryId: string) => {
      const usedInPayments = payments.some((p) => p.feeCategoryId === categoryId);
      const usedInStructures = feeStructures.some((fs) => fs.feeCategoryId === categoryId);
      if (usedInPayments || usedInStructures) {
        throw new Error('Cannot delete a fee category used in existing fee structures or historical payments.');
      }
      setFeeCategories((prev) => prev.filter((c) => c.id !== categoryId));
      await deleteRecordOfflineFirst('fee_categories', categoryId);
      await refreshSyncQueueStats();
      pushToast('success', 'Fee Category Deleted', 'Category removed safely.');
    },
    [payments, feeStructures, refreshSyncQueueStats, pushToast]
  );

  const saveFeeStructure = useCallback(
    async (input: {
      id?: string;
      classId: string;
      feeCategoryId: string;
      amount: number;
      frequency: FeeStructure['frequency'];
      effectiveDate: string;
      enabled: boolean;
    }) => {
      const category = feeCategories.find((c) => c.id === input.feeCategoryId);
      if (!category) throw new Error('Selected fee category not found.');

      const existing =
        (input.id ? feeStructures.find((fs) => fs.id === input.id) : undefined) ||
        feeStructures.find(
          (fs) =>
            fs.academicSessionId === activeSessionId &&
            fs.classId === input.classId &&
            fs.feeCategoryId === input.feeCategoryId
        );

      if (!currentSchoolId) throw new Error('Active school workspace required.');
      const isEdit = !!existing;
      const baseVersion = existing?.version || 1;
      const record: FeeStructure = {
        id:
          existing?.id ||
          `${tenantPrefix}_fs_${activeSessionId}_${input.classId}_${input.feeCategoryId}`
            .replace(/[^a-zA-Z0-9_-]/g, '_')
            .slice(0, 120),
        schoolId: currentSchoolId,
        academicSessionId: activeSessionId,
        classId: input.classId,
        feeCategoryId: input.feeCategoryId,
        feeCategoryName: category.name,
        amount: Math.max(0, Number(input.amount)),
        frequency: input.frequency,
        effectiveDate: input.effectiveDate || getTodayISO(),
        enabled: input.enabled,
        version: isEdit ? baseVersion + 1 : 1,
      };

      setFeeStructures((prev) =>
        prev.some((x) => x.id === record.id)
          ? prev.map((x) => (x.id === record.id ? record : x))
          : [...prev, record]
      );

      const res = await saveRecordOfflineFirst('fee_structures', record, isEdit ? 'update' : 'create', isEdit ? {
        baseVersion,
        updateFields: {
          feeCategoryName: record.feeCategoryName,
          amount: record.amount,
          frequency: record.frequency,
          effectiveDate: record.effectiveDate,
          enabled: record.enabled,
          version: record.version,
        },
      } : undefined);

      await appendAudit(
        'FEE_STRUCTURE_UPDATED',
        'fee_structures',
        record.id,
        `Set ${category.name} for class ${input.classId} to ₹${record.amount} (${record.frequency}, ${record.enabled ? 'enabled' : 'disabled'})`
      );
      await refreshSyncQueueStats();
      if (res.conflict) {
        pushToast('error', 'Sync Conflict', 'This fee schedule was modified on another device. Review in Settings > Sync.');
      } else {
        pushToast('success', 'Fee Structure Saved', 'Historical payments and issued receipts remain untouched.');
      }
    },
    [currentSchoolId, tenantPrefix, feeCategories, feeStructures, activeSessionId, appendAudit, refreshSyncQueueStats, pushToast]
  );

  const admitOrUpdateStudent = useCallback(
    async (
      input: Omit<Student, 'id' | 'schoolId' | 'academicSessionId' | 'className' | 'sectionName' | 'status' | 'version'> & {
        id?: string;
      }
    ): Promise<Student> => {
      const cls = classes.find((c) => c.id === input.classId);
      const sec = sections.find((s) => s.id === input.sectionId);
      if (!cls || !sec) throw new Error('Valid class and section must be selected.');

      const cleanAdmNo = sanitizeText(input.admissionNumber, BLUEPRINT_LIMITS.admissionNumberMax);
      const cleanName = sanitizeText(input.studentName, BLUEPRINT_LIMITS.studentNameMax);
      const cleanFather = sanitizeText(input.fatherName, BLUEPRINT_LIMITS.fatherNameMax);
      const cleanMobile = sanitizeText(input.mobile, BLUEPRINT_LIMITS.mobileMax);

      // Unique admission number check across all students
      const dupAdm = allStudents.find(
        (s) => s.admissionNumber.toLowerCase() === cleanAdmNo.toLowerCase() && s.id !== input.id
      );
      if (dupAdm) {
        throw new Error(`Admission number "${cleanAdmNo}" is already assigned to ${dupAdm.studentName}.`);
      }

      // Duplicate student safeguard (same name + father name + mobile in same session)
      if (!input.id) {
        const dupStudent = sessionStudents.find(
          (s) =>
            s.studentName.toLowerCase() === cleanName.toLowerCase() &&
            s.fatherName.toLowerCase() === cleanFather.toLowerCase() &&
            s.mobile.replace(/\D/g, '') === cleanMobile.replace(/\D/g, '')
        );
        if (dupStudent) {
          throw new Error(
            `A matching student "${dupStudent.studentName}" (Adm #${dupStudent.admissionNumber}) already exists in this session.`
          );
        }
      }

      const existing = input.id ? allStudents.find((s) => s.id === input.id) : undefined;
      const isEdit = !!existing;
      const baseVersion = existing?.version || 1;

      if (!currentSchoolId) throw new Error('Active school workspace required.');

      // Atomic server-side Admission Number reservation for auto-generated numbers when online
      let finalAdmissionNo = cleanAdmNo;
      let reservedNextSeq: number | null = null;
      if (!isEdit && school && navigator.onLine) {
        const admPrefix = school.admissionPrefix || 'ADM';
        const yearShort = (activeSession?.name || '2026-27').slice(0, 4);
        const autoPattern = new RegExp(`^${admPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-${yearShort}-\\d+$`, 'i');
        if (autoPattern.test(cleanAdmNo)) {
          const reserved = await reserveNextAdmissionNumber(currentSchoolId, admPrefix, yearShort);
          if (reserved) {
            finalAdmissionNo = reserved.admissionNumber;
            reservedNextSeq = reserved.nextSeq;
          }
        }
      }

      const record: Student = {
        id: existing?.id || generateSafeId('stu'),
        schoolId: currentSchoolId,
        academicSessionId: existing?.academicSessionId || activeSessionId,
        admissionNumber: finalAdmissionNo,
        studentName: cleanName,
        fatherName: cleanFather,
        motherName: sanitizeText(input.motherName || '', BLUEPRINT_LIMITS.motherNameMax),
        classId: cls.id,
        className: cls.name,
        sectionId: sec.id,
        sectionName: sec.name,
        rollNumber: sanitizeText(input.rollNumber || '', 30),
        dob: sanitizeText(input.dob || '', 20),
        mobile: cleanMobile,
        address: sanitizeText(input.address || '', BLUEPRINT_LIMITS.addressMax),
        admissionDate: input.admissionDate || getTodayISO(),
        photoUrl: input.photoUrl ? input.photoUrl.slice(0, BLUEPRINT_LIMITS.photoMaxLen) : existing?.photoUrl || '',
        status: existing?.status || 'active',
        version: isEdit ? baseVersion + 1 : 1,
      };

      setAllStudents((prev) =>
        prev.some((s) => s.id === record.id)
          ? prev.map((s) => (s.id === record.id ? record : s))
          : [record, ...prev]
      );

      const res = await saveRecordOfflineFirst('students', record, isEdit ? 'update' : 'create', isEdit ? {
        baseVersion,
        updateFields: {
          admissionNumber: record.admissionNumber,
          studentName: record.studentName,
          fatherName: record.fatherName,
          motherName: record.motherName || '',
          classId: record.classId,
          className: record.className,
          sectionId: record.sectionId,
          sectionName: record.sectionName,
          rollNumber: record.rollNumber || '',
          dob: record.dob || '',
          mobile: record.mobile,
          address: record.address || '',
          admissionDate: record.admissionDate,
          photoUrl: record.photoUrl || '',
          status: record.status,
          version: record.version,
        },
      } : undefined);

      // Update local nextAdmissionSeq (already atomically committed on Firestore if reservedNextSeq != null)
      if (!isEdit && school) {
        if (reservedNextSeq !== null) {
          setSchool({ ...school, nextAdmissionSeq: reservedNextSeq });
        } else {
          const nextSeq = (school.nextAdmissionSeq || 1001) + 1;
          setSchool({ ...school, nextAdmissionSeq: nextSeq });
          await saveRecordOfflineFirst('schools', { ...school, nextAdmissionSeq: nextSeq }, 'update', {
            updateFields: { nextAdmissionSeq: nextSeq },
          });
        }
      }

      await appendAudit(
        isEdit ? 'STUDENT_UPDATED' : 'STUDENT_ADMITTED',
        'students',
        record.id,
        `${isEdit ? 'Updated' : 'Admitted'} ${record.studentName} (${record.admissionNumber}, ${record.className}-${record.sectionName})`
      );
      await refreshSyncQueueStats();

      if (res.conflict) {
        pushToast('error', 'Simultaneous Edit Conflict', `${record.studentName} was edited on another device. Resolve in Settings > Sync.`);
      } else {
        pushToast(
          'success',
          isEdit ? 'Student Profile Updated' : 'Student Admitted',
          res.synced ? `${record.studentName} (${record.admissionNumber}) synced to cloud.` : `${record.studentName} saved offline; queued for sync.`
        );
      }

      return record;
    },
    [currentSchoolId, classes, sections, allStudents, sessionStudents, activeSessionId, activeSession, school, appendAudit, refreshSyncQueueStats, pushToast]
  );

  const archiveOrDeleteStudent = useCallback(
    async (studentId: string): Promise<'archived' | 'deleted'> => {
      const stu = allStudents.find((s) => s.id === studentId);
      if (!stu) throw new Error('Student record not found.');

      const hasFinancialHistory =
        payments.some((p) => p.studentId === studentId) ||
        feeObligations.some((o) => o.studentId === studentId && o.paidAmount > 0);

      if (hasFinancialHistory) {
        // NEVER delete financial history: archive student instead!
        const archived: Student = { ...stu, status: 'archived', version: stu.version + 1 };
        setAllStudents((prev) => prev.map((s) => (s.id === studentId ? archived : s)));
        await saveRecordOfflineFirst('students', archived, 'update', {
          baseVersion: stu.version,
          updateFields: { status: 'archived', version: archived.version },
        });
        await appendAudit(
          'STUDENT_ARCHIVED',
          'students',
          studentId,
          `Archived ${stu.studentName} (${stu.admissionNumber}); all payment & receipt history preserved.`
        );
        await refreshSyncQueueStats();
        pushToast('info', 'Student Archived', 'Financial history is preserved. Student moved to archived status.');
        return 'archived';
      }

      setAllStudents((prev) => prev.filter((s) => s.id !== studentId));
      await deleteRecordOfflineFirst('students', studentId);
      await appendAudit('STUDENT_DELETED', 'students', studentId, `Deleted student ${stu.studentName} (${stu.admissionNumber}) with no payment history.`);
      await refreshSyncQueueStats();
      pushToast('success', 'Student Removed', `${stu.studentName} deleted.`);
      return 'deleted';
    },
    [allStudents, payments, feeObligations, appendAudit, refreshSyncQueueStats, pushToast]
  );

  const collectFee = useCallback(
    async (input: {
      studentId: string;
      feeCategoryId: string;
      feeCategoryName: string;
      feeStructureId?: string;
      periodKey: string;
      periodLabel: string;
      dueDate?: string;
      totalObligationAmount: number;
      amountPaid: number;
      paymentMethod: PaymentMethod;
      referenceNumber?: string;
      paymentDate: string;
      notes?: string;
    }) => {
      if (!user || !school) throw new Error('Active admin session and school configuration required.');
      const student = allStudents.find((s) => s.id === input.studentId);
      if (!student) throw new Error('Selected student not found.');

      const amountPaid = Math.round(Number(input.amountPaid));
      if (!Number.isFinite(amountPaid) || amountPaid <= 0) {
        throw new Error('Payment amount must be greater than zero.');
      }

      const oblId = buildObligationId(
        student.id,
        student.academicSessionId,
        input.feeCategoryId,
        input.periodKey
      );
      const existingObl = feeObligations.find((o) => o.id === oblId);
      const totalAmount = existingObl ? existingObl.totalAmount : Math.max(amountPaid, Number(input.totalObligationAmount));
      const previouslyPaid = existingObl ? existingObl.paidAmount : 0;
      const previousDue = Math.max(0, totalAmount - previouslyPaid);

      if (amountPaid > previousDue && previousDue > 0) {
        throw new Error(`Payment amount (₹${amountPaid}) exceeds pending balance (₹${previousDue}) for this fee period.`);
      }

      const newPaid = previouslyPaid + amountPaid;
      const remainingDue = Math.max(0, totalAmount - newPaid);
      const newStatus: FeeObligation['status'] =
        remainingDue <= 0 ? 'paid' : newPaid > 0 ? 'partial' : 'unpaid';

      const obligation: FeeObligation = {
        id: oblId,
        schoolId: currentSchoolId,
        academicSessionId: student.academicSessionId,
        studentId: student.id,
        admissionNumber: student.admissionNumber,
        classId: student.classId,
        feeCategoryId: input.feeCategoryId,
        feeCategoryName: sanitizeText(input.feeCategoryName, 80),
        feeStructureId: input.feeStructureId || existingObl?.feeStructureId || '',
        periodKey: sanitizeText(input.periodKey, 40),
        periodLabel: sanitizeText(input.periodLabel, 80),
        totalAmount,
        paidAmount: newPaid,
        remainingAmount: remainingDue,
        status: newStatus,
        dueDate: input.dueDate || existingObl?.dueDate || '',
      };

      const receiptSeq = school.nextReceiptSeq || 1001;
      const prefix = school.receiptPrefix || 'RCP';
      const sessionShort = (activeSession?.name || '26-27').replace(/[^0-9-]/g, '');
      const receiptNumber = `${prefix}-${sessionShort}-${String(receiptSeq).padStart(4, '0')}`;
      const transactionId = generateSafeId('TXN').toUpperCase();
      const receiptId = generateSafeId('rcp');

      const payment: PaymentRecord = {
        id: transactionId,
        transactionId,
        receiptNumber,
        schoolId: currentSchoolId,
        academicSessionId: student.academicSessionId,
        studentId: student.id,
        admissionNumber: student.admissionNumber,
        studentName: student.studentName,
        fatherName: student.fatherName,
        classId: student.classId,
        className: student.className,
        sectionName: student.sectionName,
        obligationId: oblId,
        feeCategoryId: input.feeCategoryId,
        feeCategoryName: sanitizeText(input.feeCategoryName, 80),
        periodKey: sanitizeText(input.periodKey, 40),
        periodLabel: sanitizeText(input.periodLabel, 80),
        amountPaid,
        previousDue,
        remainingDue,
        paymentMethod: input.paymentMethod,
        referenceNumber: sanitizeText(input.referenceNumber || '', 80),
        paymentDate: input.paymentDate || getTodayISO(),
        notes: sanitizeText(input.notes || '', BLUEPRINT_LIMITS.notesMax),
        status: 'completed',
        recordedByUid: user.uid,
      };

      const receipt: ReceiptRecord = {
        id: receiptId,
        schoolId: currentSchoolId,
        academicSessionId: student.academicSessionId,
        receiptNumber,
        transactionId,
        paymentId: payment.id,
        studentId: student.id,
        admissionNumber: student.admissionNumber,
        studentName: student.studentName,
        fatherName: student.fatherName,
        className: student.className,
        sectionName: student.sectionName,
        paymentDate: payment.paymentDate,
        feeCategoryName: payment.feeCategoryName,
        periodLabel: payment.periodLabel,
        amountPaid,
        previousDue,
        remainingDue,
        paymentMethod: payment.paymentMethod,
        schoolNameSnapshot: school.name,
        schoolAddressSnapshot: school.address || '',
        status: 'valid',
      };

      const auditLog: AuditLogRecord = {
        id: generateSafeId('aud'),
        schoolId: currentSchoolId,
        academicSessionId: student.academicSessionId,
        action: 'PAYMENT_COLLECTED',
        entityType: 'payments',
        entityId: payment.id,
        summary: `Collected ₹${amountPaid} (${payment.paymentMethod}) from ${student.studentName} [${receiptNumber}] for ${payment.feeCategoryName} - ${payment.periodLabel}`,
        actorUid: user.uid,
        actorEmail: user.email || 'admin@school.local',
      };

      const result = await recordFeePaymentAtomic({
        obligation,
        obligationExisted: !!existingObl,
        payment,
        receipt,
        auditLog,
        nextReceiptSeq: receiptSeq + 1,
        receiptPrefix: prefix,
        sessionShort,
      });

      if (result.duplicatePrevented) {
        throw new Error('Duplicate transaction prevented.');
      }

      const finalReceiptNo = result.finalReceiptNumber || receiptNumber;
      const finalNextSeq = result.finalNextReceiptSeq || receiptSeq + 1;
      const finalPayment: PaymentRecord = { ...payment, receiptNumber: finalReceiptNo };
      const finalReceipt: ReceiptRecord = { ...receipt, receiptNumber: finalReceiptNo };
      const finalAuditLog: AuditLogRecord = {
        ...auditLog,
        summary: auditLog.summary.replace(receiptNumber, finalReceiptNo),
      };

      // Update in-memory state immediately (deduplicated by ID in case onSnapshot already delivered the transaction)
      setFeeObligations((prev) =>
        prev.some((o) => o.id === oblId)
          ? prev.map((o) => (o.id === oblId ? obligation : o))
          : [...prev, obligation]
      );
      setPayments((prev) => [
        { ...finalPayment, _syncStatus: result.synced ? 'synced' : 'pending' },
        ...prev.filter((p) => p.id !== finalPayment.id),
      ]);
      setReceipts((prev) => [
        { ...finalReceipt, _syncStatus: result.synced ? 'synced' : 'pending' },
        ...prev.filter((r) => r.id !== finalReceipt.id),
      ]);
      setSchool((prev) => (prev ? { ...prev, nextReceiptSeq: finalNextSeq } : prev));
      setAuditLogs((prev) => [finalAuditLog, ...prev.filter((a) => a.id !== finalAuditLog.id)]);

      await refreshSyncQueueStats();
      pushToast(
        'success',
        `Receipt ${finalReceiptNo} Generated`,
        result.synced
          ? `₹${amountPaid} recorded and synchronized to cloud.`
          : `₹${amountPaid} saved offline; queued for cloud sync.`
      );

      return { payment: finalPayment, receipt: finalReceipt, synced: result.synced };
    },
    [user, school, currentSchoolId, allStudents, feeObligations, activeSession, refreshSyncQueueStats, pushToast]
  );

  const reversePayment = useCallback(
    async (paymentId: string, reason: string) => {
      const payment = payments.find((p) => p.id === paymentId);
      if (!payment) throw new Error('Payment record not found.');
      if (payment.status === 'reversed') throw new Error('Payment is already reversed.');
      const cleanReason = sanitizeText(reason, 300);
      if (cleanReason.length < 3) throw new Error('Please provide a valid reversal reason.');

      // 1. Mark payment reversed (financial immutability preserved)
      const reversedPayment: PaymentRecord = {
        ...payment,
        status: 'reversed',
        reversalReason: cleanReason,
      };
      setPayments((prev) => prev.map((p) => (p.id === paymentId ? reversedPayment : p)));
      await saveRecordOfflineFirst('payments', reversedPayment, 'update', {
        updateFields: { status: 'reversed', reversalReason: cleanReason },
      });

      // 2. Void matching receipt
      const matchingReceipt = receipts.find((r) => r.paymentId === paymentId);
      if (matchingReceipt) {
        const voidedReceipt: ReceiptRecord = { ...matchingReceipt, status: 'voided' };
        setReceipts((prev) => prev.map((r) => (r.id === matchingReceipt.id ? voidedReceipt : r)));
        await saveRecordOfflineFirst('receipts', voidedReceipt, 'update', {
          updateFields: { status: 'voided' },
        });
      }

      // 3. Recalculate obligation paid/remaining balance
      const obl = feeObligations.find((o) => o.id === payment.obligationId);
      if (obl) {
        const newPaid = Math.max(0, obl.paidAmount - payment.amountPaid);
        const newRem = Math.max(0, obl.totalAmount - newPaid);
        const newStatus: FeeObligation['status'] = newRem <= 0 ? 'paid' : newPaid > 0 ? 'partial' : 'unpaid';
        const updatedObl: FeeObligation = { ...obl, paidAmount: newPaid, remainingAmount: newRem, status: newStatus };
        setFeeObligations((prev) => prev.map((o) => (o.id === obl.id ? updatedObl : o)));
        await saveRecordOfflineFirst('fee_obligations', updatedObl, 'update', {
          updateFields: { paidAmount: newPaid, remainingAmount: newRem, status: newStatus },
        });
      }

      await appendAudit(
        'PAYMENT_REVERSED',
        'payments',
        paymentId,
        `Reversed payment ${payment.receiptNumber} (₹${payment.amountPaid}). Reason: ${cleanReason}`
      );
      await refreshSyncQueueStats();
      pushToast('info', 'Payment Reversed', `Receipt ${payment.receiptNumber} voided and balance updated.`);
    },
    [payments, receipts, feeObligations, appendAudit, refreshSyncQueueStats, pushToast]
  );

  const resolveConflict = useCallback(
    async (conflictId: string, resolution: 'keep_local' | 'keep_remote') => {
      const conflict = conflicts.find((c) => c.conflictId === conflictId);
      if (!conflict || !currentSchoolId) return;

      if (resolution === 'keep_remote') {
        const remoteWithId = { ...conflict.remotePayload, id: conflict.docId, _syncStatus: 'synced' } as unknown as { id: string };
        await idbPut(conflict.collection, remoteWithId);
      } else {
        const remoteVer = typeof conflict.remotePayload.version === 'number' ? conflict.remotePayload.version : 1;
        const patched = { ...conflict.localPayload, version: remoteVer + 1 };
        await saveRecordOfflineFirst(
          conflict.collection,
          { ...conflict.remotePayload, ...patched, id: conflict.docId, schoolId: currentSchoolId },
          'update',
          { baseVersion: remoteVer, updateFields: patched }
        );
      }

      await resolveSyncConflictRecord(conflictId, resolution);
      await clearResolvedConflicts();
      await hydrateFromIndexedDb(currentSchoolId);
      pushToast('success', 'Conflict Resolved', resolution === 'keep_remote' ? 'Kept latest cloud version.' : 'Applied local version to cloud.');
    },
    [conflicts, currentSchoolId, hydrateFromIndexedDb, pushToast]
  );

  const triggerCloudBackup = useCallback(
    async (type: BackupType): Promise<BackupRecord> => {
      if (!user || !currentSchoolId) throw new Error('Admin login required.');
      const bkp = await saveCloudBackupSnapshot(type, user.uid, currentSchoolId);
      setBackups((prev) => [bkp, ...prev.filter((x) => x.id !== bkp.id)]);
      await appendAudit('BACKUP_CREATED', 'backups', bkp.id, `Created ${type} backup (${bkp.studentCount} students, ${bkp.paymentCount} payments)`);
      pushToast('success', 'Cloud Backup Confirmed', `Snapshot ${bkp.id} verified on server.`);
      return bkp;
    },
    [user, currentSchoolId, appendAudit, pushToast]
  );

  const performRestore = useCallback(
    async (bundle: FullBackupBundle): Promise<number> => {
      if (!user || !currentSchoolId) throw new Error('Admin login required.');
      const { restoredCount } = await restoreFromBackupBundle(
        bundle,
        user.uid,
        user.email || 'admin@school.local',
        currentSchoolId
      );
      await hydrateFromIndexedDb(currentSchoolId);
      pushToast('success', 'Backup Restored Successfully', `${restoredCount} records restored and synchronized.`);
      return restoredCount;
    },
    [user, currentSchoolId, hydrateFromIndexedDb, pushToast]
  );

  const value: SchoolDataContextValue = {
    authReady,
    user,
    schoolId: currentSchoolId,
    isAuthorizedAdmin,
    authDenialReason,
    isOnline,
    syncState,
    pendingSyncCount,
    conflicts,
    lastSyncAt,
    syncNow,
    resolveConflict,
    loadingData,
    school,
    sessions,
    activeSessionId,
    activeSession,
    setActiveSessionView: setSelectedSessionId,
    classes,
    sections,
    allStudents,
    sessionStudents,
    feeCategories,
    feeStructures,
    sessionFeeStructures,
    feeObligations,
    sessionObligations,
    payments,
    sessionPayments,
    receipts,
    sessionReceipts,
    backups,
    syncDevices,
    auditLogs,
    studentFeeSummaries,
    updateSchoolSettings,
    createAcademicSession,
    setDefaultActiveSession,
    saveClass,
    removeClass,
    saveSection,
    removeSection,
    saveFeeCategory,
    removeFeeCategory,
    saveFeeStructure,
    admitOrUpdateStudent,
    archiveOrDeleteStudent,
    collectFee,
    reversePayment,
    triggerCloudBackup,
    performRestore,
    toasts,
    pushToast,
    dismissToast,
  };

  return <SchoolDataContext.Provider value={value}>{children}</SchoolDataContext.Provider>;
};

export function useSchoolData(): SchoolDataContextValue {
  const ctx = useContext(SchoolDataContext);
  if (!ctx) throw new Error('useSchoolData must be used inside SchoolDataProvider');
  return ctx;
}
