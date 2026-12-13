import React, { useState } from 'react';
import {
  Download,
  Upload,
  CloudUpload,
  RotateCcw,
  FileSpreadsheet,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import { useSchoolData } from '../context/SchoolDataContext';
import { createBackupBundle, loadCloudBackupPayload, validateBackupBundle } from '../lib/syncEngine';
import {
  downloadTextFile,
  formatBytes,
  getTodayISO,
  toCsv,
} from '../lib/validation';
import type { BackupRecord, FullBackupBundle } from '../types/models';
import { ConfirmDialog } from '../components/ConfirmDialog';

export const BackupsPage: React.FC = () => {
  const {
    schoolId,
    isOnline,
    activeSession,
    allStudents,
    sessionStudents,
    sessionPayments,
    studentFeeSummaries,
    classes,
    backups,
    triggerCloudBackup,
    performRestore,
    pushToast,
  } = useSchoolData();

  const [busyCloud, setBusyCloud] = useState(false);
  const [busyDownload, setBusyDownload] = useState(false);
  const [loadingCloudId, setLoadingCloudId] = useState<string | null>(null);
  const [pendingRestoreBundle, setPendingRestoreBundle] = useState<FullBackupBundle | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const handleManualCloudBackup = async () => {
    setBusyCloud(true);
    try {
      await triggerCloudBackup('manual_cloud');
    } catch (err) {
      pushToast('error', 'Cloud Backup Failed', err instanceof Error ? err.message : 'Unable to save backup.');
    } finally {
      setBusyCloud(false);
    }
  };

  const handleDownloadFullJson = async () => {
    setBusyDownload(true);
    try {
      if (!schoolId) throw new Error('Active school workspace not ready.');
      const bundle = await createBackupBundle(schoolId);
      const json = JSON.stringify(bundle, null, 2);
      downloadTextFile(`scholarledger-full-backup-${getTodayISO()}.json`, json, 'application/json');
      pushToast('success', 'Full Backup Downloaded', `Verified checksum: ${bundle.checksum.slice(0, 12)}...`);
    } catch (err) {
      pushToast('error', 'Download Failed', err instanceof Error ? err.message : 'Unable to export backup.');
    } finally {
      setBusyDownload(false);
    }
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setRestoreError(null);
    setPendingRestoreBundle(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const validation = await validateBackupBundle(text);
      if (!validation.valid || !validation.bundle) {
        setRestoreError(validation.error || 'Backup validation failed.');
        return;
      }
      setPendingRestoreBundle(validation.bundle);
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Failed to read backup file.');
    }
    e.target.value = '';
  };

  const handleRestoreFromCloudRecord = async (record: BackupRecord) => {
    setRestoreError(null);
    if (!schoolId) return;
    setLoadingCloudId(record.id);
    try {
      const payloadJson = await loadCloudBackupPayload(record, schoolId);
      const validation = await validateBackupBundle(payloadJson);
      if (!validation.valid || !validation.bundle) {
        setRestoreError(validation.error || 'Stored cloud backup failed integrity verification.');
        return;
      }
      setPendingRestoreBundle(validation.bundle);
      setConfirmOpen(true);
    } catch (err) {
      pushToast(
        'error',
        'Could Not Load Cloud Snapshot',
        err instanceof Error ? err.message : 'Unable to fetch cloud backup chunks.'
      );
    } finally {
      setLoadingCloudId(null);
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestoreBundle) return;
    setRestoring(true);
    try {
      await performRestore(pendingRestoreBundle);
      setConfirmOpen(false);
      setPendingRestoreBundle(null);
    } catch (err) {
      pushToast('error', 'Restore Failed', err instanceof Error ? err.message : 'Could not restore backup.');
    } finally {
      setRestoring(false);
    }
  };

  // Excel / CSV Exports
  const exportAllStudentsCsv = () => {
    const csv = toCsv(
      ['Admission No', 'Student Name', 'Father Name', 'Mother Name', 'Class', 'Section', 'Roll No', 'DOB', 'Mobile', 'Address', 'Admission Date', 'Status'],
      allStudents.map((s) => [
        s.admissionNumber, s.studentName, s.fatherName, s.motherName || '',
        s.className, s.sectionName, s.rollNumber || '', s.dob || '',
        s.mobile, s.address || '', s.admissionDate, s.status,
      ])
    );
    downloadTextFile(`all-students-${getTodayISO()}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  const exportFeeCollectionCsv = () => {
    const csv = toCsv(
      ['Payment Date', 'Receipt No', 'Transaction ID', 'Admission No', 'Student Name', 'Class', 'Section', 'Category', 'Period', 'Amount Paid', 'Previous Due', 'Remaining Due', 'Payment Method', 'Status'],
      sessionPayments.map((p) => [
        p.paymentDate, p.receiptNumber, p.transactionId, p.admissionNumber,
        p.studentName, p.className, p.sectionName, p.feeCategoryName,
        p.periodLabel, p.amountPaid, p.previousDue, p.remainingDue,
        p.paymentMethod, p.status,
      ])
    );
    downloadTextFile(`fee-collection-${activeSession?.name || 'session'}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  const exportPendingFeesCsv = () => {
    const csv = toCsv(
      ['Admission No', 'Student Name', 'Class', 'Section', 'Mobile', 'Total Payable', 'Total Paid', 'Remaining Due', 'Status'],
      sessionStudents.map((stu) => {
        const s = studentFeeSummaries.get(stu.id);
        return [
          stu.admissionNumber, stu.studentName, stu.className, stu.sectionName, stu.mobile,
          s?.totalPayable || 0, s?.totalPaid || 0, s?.totalRemaining || 0, s?.paymentStatus || 'unpaid',
        ];
      })
    );
    downloadTextFile(`pending-fees-${activeSession?.name || 'session'}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  const exportClassWiseCsv = () => {
    const completed = sessionPayments.filter((p) => p.status === 'completed');
    const csv = toCsv(
      ['Class', 'Students', 'Total Collected', 'Total Pending'],
      classes.map((cls) => {
        const stus = sessionStudents.filter((s) => s.classId === cls.id && s.status === 'active');
        const col = completed.filter((p) => p.classId === cls.id).reduce((sum, p) => sum + p.amountPaid, 0);
        const pen = stus.reduce((sum, s) => sum + (studentFeeSummaries.get(s.id)?.totalRemaining || 0), 0);
        return [cls.name, stus.length, col, pen];
      })
    );
    downloadTextFile(`classwise-report-${activeSession?.name || 'session'}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Data Backup, Export & Recovery</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Point-in-time historical snapshots are maintained independently of real-time cloud sync so accidental deletions can always be recovered.
        </p>
      </div>

      {/* Primary Backup Actions */}
      <div className="grid md:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0F2544]">
              <ShieldCheck className="w-4 h-4" />
              <span>Cloud & Local Full Backups</span>
            </div>
            <h3 className="mt-2 text-base font-semibold text-slate-900">Create Verified Backup Snapshot</h3>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              Includes all academic sessions, students, classes, sections, fee structures, obligations, payment history, receipts, and school settings with SHA-256 integrity checksum. Large school databases (&gt;450 KB) are automatically split into verified multi-chunk cloud snapshots with no single-document size ceiling.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busyCloud || !isOnline}
              onClick={handleManualCloudBackup}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg disabled:opacity-50 whitespace-nowrap"
            >
              <CloudUpload className="w-4 h-4" />
              {busyCloud ? 'Saving Snapshot...' : 'Create Cloud Backup Now'}
            </button>
            <button
              type="button"
              disabled={busyDownload}
              onClick={handleDownloadFullJson}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              {busyDownload ? 'Preparing...' : 'Download Full Backup (.json)'}
            </button>
          </div>
        </div>

        {/* Restore Backup Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-700">
              <RotateCcw className="w-4 h-4" />
              <span>Validated Restore</span>
            </div>
            <h3 className="mt-2 text-base font-semibold text-slate-900">Restore From Backup File</h3>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              Select a previously downloaded <code className="font-mono">.json</code> backup. Every file is validated against its SHA-256 checksum and previewed before applying. A safety restore point is captured automatically first.
            </p>
          </div>

          <div>
            <label className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
              <Upload className="w-4 h-4" />
              Select Backup File (.json)
              <input type="file" accept=".json,application/json" onChange={handleSelectBackupFile} className="hidden" />
            </label>

            {restoreError && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{restoreError}</span>
              </div>
            )}

            {pendingRestoreBundle && (
              <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50 p-3.5 text-xs text-slate-800 space-y-2">
                <p className="font-semibold text-[#0F2544]">Backup File Verified — Ready to Preview & Restore</p>
                <p className="text-slate-600">
                  Exported: <span className="font-mono">{pendingRestoreBundle.exportedAt.slice(0, 19).replace('T', ' ')}</span> · Checksum:{' '}
                  <span className="font-mono">{pendingRestoreBundle.checksum.slice(0, 12)}</span>
                </p>
                <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-[11px]">
                  <span>Students: {pendingRestoreBundle.data.students.length}</span>
                  <span>Payments: {pendingRestoreBundle.data.payments.length}</span>
                  <span>Receipts: {pendingRestoreBundle.data.receipts.length}</span>
                  <span>Classes: {pendingRestoreBundle.data.classes.length}</span>
                  <span>Sessions: {pendingRestoreBundle.data.academic_sessions.length}</span>
                  <span>Schedules: {pendingRestoreBundle.data.fee_structures.length}</span>
                </div>
                <div className="pt-2 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => setConfirmOpen(true)}
                    className="px-3.5 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50"
                  >
                    Proceed to Restore
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingRestoreBundle(null)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Excel / CSV Quick Exports */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center gap-2 mb-3">
          <FileSpreadsheet className="w-4 h-4 text-[#0F2544]" />
          <h3 className="text-sm font-semibold text-slate-900">Excel / CSV Data Exports</h3>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={exportAllStudentsCsv}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 whitespace-nowrap"
          >
            All Students CSV ({allStudents.length})
          </button>
          <button
            type="button"
            onClick={exportFeeCollectionCsv}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 whitespace-nowrap"
          >
            Fee Collection CSV ({sessionPayments.length})
          </button>
          <button
            type="button"
            onClick={exportPendingFeesCsv}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 whitespace-nowrap"
          >
            Pending Fees CSV
          </button>
          <button
            type="button"
            onClick={exportClassWiseCsv}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 whitespace-nowrap"
          >
            Class-Wise Summary CSV
          </button>
        </div>
      </div>

      {/* Backup History Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Cloud Backup History ({backups.length})</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Confirmed server-verified snapshots. Latest 30 daily automatic backups are retained.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                <th className="px-5 py-3">Date & Time</th>
                <th className="px-5 py-3">Backup Type</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Records</th>
                <th className="px-5 py-3 text-right">Size</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {backups.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-500">
                    No cloud backup snapshots recorded yet. Click &ldquo;Create Cloud Backup Now&rdquo; above.
                  </td>
                </tr>
              ) : (
                backups.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-mono text-xs text-slate-800">
                      {b.backupDate} <span className="text-slate-400">{b.backupTime}</span>
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-700 capitalize">
                      {b.backupType.replace('_', ' ')}
                    </td>
                    <td className="px-5 py-3 text-xs font-medium">
                      <span className={b.status === 'completed' ? 'text-emerald-700' : 'text-red-700'}>
                        {b.status === 'completed' ? 'Confirmed' : 'Failed'}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                      {b.studentCount} stu · {b.paymentCount} pay
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                      {formatBytes(b.sizeBytes)}
                      {b.chunkCount && b.chunkCount > 0 ? (
                        <span className="text-slate-400"> · {b.chunkCount} chunks</span>
                      ) : null}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        disabled={!isOnline || loadingCloudId === b.id}
                        onClick={() => handleRestoreFromCloudRecord(b)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-900 disabled:opacity-40"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        {loadingCloudId === b.id ? 'Loading...' : 'Restore'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Server-Side Scheduled Backup Setup Guidance */}
      <div className="bg-slate-100/80 border border-slate-200 rounded-xl p-5 text-xs text-slate-600 leading-relaxed">
        <p className="font-semibold text-slate-800">Unattended Server-Side Nightly Backups (Optional Cloud Functions Upgrade)</p>
        <p className="mt-1">
          While ScholarLedger automatically confirms a daily cloud snapshot whenever an Admin opens the app online (retaining the latest 30 days), schools needing unattended 2:00 AM backups even when no browser is open can deploy a scheduled Firebase Cloud Function (<code className="font-mono">onSchedule(&quot;0 2 * * *&quot;)</code>) or Google Cloud Firestore Scheduled Export (requires Firebase Blaze plan). Complete setup instructions are included in <code className="font-mono">README.md</code>.
        </p>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Confirm Backup Restoration"
        description="Restoring this backup will update school settings, students, classes, sections, and fee schedules to match the selected snapshot, while preserving existing immutable payment records and creating an automatic safety restore point first. Continue?"
        confirmLabel="Restore Backup"
        variant="danger"
        busy={restoring}
        onConfirm={handleConfirmRestore}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
};
