import React, { useEffect, useState } from 'react';
import {
  Building2,
  CalendarRange,
  GraduationCap,
  Shield,
  RefreshCw,
  Upload,
  Plus,
  Trash2,
  Check,
  AlertTriangle,
} from 'lucide-react';
import { useSchoolData } from '../context/SchoolDataContext';
import { changeAdminPassword } from '../lib/firebase';
import { compressImageFile } from '../lib/validation';
import { DEFAULT_LOGO_PATH } from '../types/models';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PWAInstallButton } from '../components/PWAInstallButton';

type SettingsTab = 'school' | 'sessions' | 'classes' | 'account' | 'sync';

export const SettingsPage: React.FC = () => {
  const {
    school,
    user,
    sessions,
    activeSession,
    classes,
    sections,
    sessionStudents,
    sessionPayments,
    sessionReceipts,
    backups,
    conflicts,
    syncDevices,
    auditLogs,
    pendingSyncCount,
    lastSyncAt,
    isOnline,
    updateSchoolSettings,
    createAcademicSession,
    setDefaultActiveSession,
    saveClass,
    removeClass,
    saveSection,
    removeSection,
    syncNow,
    resolveConflict,
    pushToast,
  } = useSchoolData();

  const [activeTab, setActiveTab] = useState<SettingsTab>(conflicts.length > 0 ? 'sync' : 'school');

  // School Profile state
  const [schoolName, setSchoolName] = useState(school?.name || '');
  const [schoolAddress, setSchoolAddress] = useState(school?.address || '');
  const [schoolMobile, setSchoolMobile] = useState(school?.mobile || '');
  const [schoolEmail, setSchoolEmail] = useState(school?.email || '');
  const [logoUrl, setLogoUrl] = useState(school?.logoUrl || DEFAULT_LOGO_PATH);
  const [receiptPrefix, setReceiptPrefix] = useState(school?.receiptPrefix || 'RCP');
  const [admissionPrefix, setAdmissionPrefix] = useState(school?.admissionPrefix || 'ADM');
  const [receiptFooter, setReceiptFooter] = useState(school?.receiptFooter || '');
  const [savingSchool, setSavingSchool] = useState(false);

  useEffect(() => {
    if (!school) return;
    setSchoolName(school.name || '');
    setSchoolAddress(school.address || '');
    setSchoolMobile(school.mobile || '');
    setSchoolEmail(school.email || '');
    setLogoUrl(school.logoUrl || DEFAULT_LOGO_PATH);
    setReceiptPrefix(school.receiptPrefix || 'RCP');
    setAdmissionPrefix(school.admissionPrefix || 'ADM');
    setReceiptFooter(school.receiptFooter || '');
  }, [school]);

  // New Session state
  const [newSessName, setNewSessName] = useState('2027-28');
  const [newSessStart, setNewSessStart] = useState('2027-04-01');
  const [newSessEnd, setNewSessEnd] = useState('2028-03-31');
  const [makeNewActive, setMakeNewActive] = useState(false);

  // Class & Section state
  const [newClassName, setNewClassName] = useState('');
  const [newSectionName, setNewSectionName] = useState('');
  const [confirmDeleteClass, setConfirmDeleteClass] = useState<string | null>(null);
  const [confirmDeleteSection, setConfirmDeleteSection] = useState<string | null>(null);

  // Password Change state
  const [currPwd, setCurrPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 200, 0.8);
      setLogoUrl(compressed);
    } catch (err) {
      pushToast('error', 'Logo Upload Failed', err instanceof Error ? err.message : 'Invalid file.');
    }
  };

  const handleSaveSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolName.trim()) return;
    setSavingSchool(true);
    try {
      await updateSchoolSettings({
        name: schoolName,
        address: schoolAddress,
        mobile: schoolMobile,
        email: schoolEmail,
        logoUrl,
        receiptPrefix,
        admissionPrefix,
        receiptFooter,
      });
    } catch (err) {
      pushToast('error', 'Save Failed', err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSavingSchool(false);
    }
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createAcademicSession({
        name: newSessName,
        startDate: newSessStart,
        endDate: newSessEnd,
        makeActive: makeNewActive,
      });
      setNewSessName('');
    } catch (err) {
      pushToast('error', 'Session Error', err instanceof Error ? err.message : 'Could not create session.');
    }
  };

  const handleAddClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClassName.trim()) return;
    try {
      await saveClass({ name: newClassName, order: classes.length + 1 });
      setNewClassName('');
    } catch (err) {
      pushToast('error', 'Could Not Add Class', err instanceof Error ? err.message : 'Error');
    }
  };

  const handleAddSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSectionName.trim()) return;
    try {
      await saveSection({ name: newSectionName });
      setNewSectionName('');
    } catch (err) {
      pushToast('error', 'Could Not Add Section', err instanceof Error ? err.message : 'Error');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPwd.length < 8) {
      pushToast('error', 'Weak Password', 'New password must be at least 8 characters.');
      return;
    }
    if (newPwd !== confirmPwd) {
      pushToast('error', 'Mismatch', 'New password and confirmation do not match.');
      return;
    }
    setPwdBusy(true);
    try {
      await changeAdminPassword(currPwd, newPwd);
      setCurrPwd('');
      setNewPwd('');
      setConfirmPwd('');
      pushToast('success', 'Password Updated', 'Your Admin password has been changed.');
    } catch (err) {
      pushToast('error', 'Password Change Unavailable', err instanceof Error ? err.message : 'Failed.');
    } finally {
      setPwdBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Administration Settings</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Configure school details, academic sessions, classes, sections, admin security, and multi-device sync.
          </p>
        </div>
        <PWAInstallButton />
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        {[
          { id: 'school', label: 'School & Receipts', icon: Building2 },
          { id: 'sessions', label: 'Academic Sessions', icon: CalendarRange },
          { id: 'classes', label: 'Classes & Sections', icon: GraduationCap },
          { id: 'account', label: 'Admin Security', icon: Shield },
          { id: 'sync', label: `Sync & Audit${conflicts.length > 0 ? ` (${conflicts.length})` : ''}`, icon: RefreshCw },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id as SettingsTab)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: SCHOOL PROFILE & RECEIPT SETTINGS */}
      {activeTab === 'school' && (
        <form onSubmit={handleSaveSchool} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6 max-w-3xl">
          <div className="flex items-center gap-4 pb-5 border-b border-slate-100">
            <img
              src={logoUrl || DEFAULT_LOGO_PATH}
              alt="School Logo"
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-xl object-cover border border-slate-200 bg-white"
            />
            <div>
              <p className="text-sm font-semibold text-slate-900">School Emblem / Logo</p>
              <p className="text-xs text-slate-500 mt-0.5">Printed on every A4 receipt and sidebar header.</p>
              <label className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Upload School Logo
                <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
              </label>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">School Name *</label>
              <input
                type="text"
                required
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Number</label>
              <input
                type="text"
                value={schoolMobile}
                onChange={(e) => setSchoolMobile(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Official Email Address</label>
              <input
                type="email"
                value={schoolEmail}
                onChange={(e) => setSchoolEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">School Address</label>
              <textarea
                rows={2}
                value={schoolAddress}
                onChange={(e) => setSchoolAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Admission Number Prefix</label>
              <input
                type="text"
                value={admissionPrefix}
                onChange={(e) => setAdmissionPrefix(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Receipt Number Prefix</label>
              <input
                type="text"
                value={receiptPrefix}
                onChange={(e) => setReceiptPrefix(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Receipt Footer Note</label>
              <input
                type="text"
                value={receiptFooter}
                onChange={(e) => setReceiptFooter(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex justify-end">
            <button
              type="submit"
              disabled={savingSchool}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg disabled:opacity-60"
            >
              <Check className="w-4 h-4" />
              {savingSchool ? 'Saving...' : 'Save School Settings'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: ACADEMIC SESSIONS */}
      {activeTab === 'sessions' && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
            <h3 className="text-base font-semibold text-slate-900">Create New Academic Session</h3>
            <p className="text-xs text-slate-500 mt-1">
              Previous sessions and all their student & payment records remain strictly isolated and preserved.
            </p>
            <form onSubmit={handleCreateSession} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Session Label *</label>
                <input
                  type="text"
                  required
                  value={newSessName}
                  onChange={(e) => setNewSessName(e.target.value)}
                  placeholder="e.g. 2027-28"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Start Date</label>
                  <input
                    type="date"
                    required
                    value={newSessStart}
                    onChange={(e) => setNewSessStart(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">End Date</label>
                  <input
                    type="date"
                    required
                    value={newSessEnd}
                    onChange={(e) => setNewSessEnd(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={makeNewActive}
                  onChange={(e) => setMakeNewActive(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Set as default active academic session immediately
              </label>
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg"
              >
                <Plus className="w-4 h-4" />
                Create Session
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Academic Sessions ({sessions.length})</h3>
            </div>
            <div className="divide-y divide-slate-100">
              {sessions.map((s) => (
                <div key={s.id} className="px-6 py-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 font-mono">
                      {s.name}{' '}
                      {s.isActive && <span className="text-xs font-sans font-medium text-emerald-700 ml-1">· Active Default</span>}
                    </p>
                    <p className="text-xs text-slate-500 font-mono mt-0.5">
                      {s.startDate} → {s.endDate}
                    </p>
                  </div>
                  {!s.isActive && (
                    <button
                      type="button"
                      onClick={() => setDefaultActiveSession(s.id)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                    >
                      Set Active
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: CLASSES & SECTIONS */}
      {activeTab === 'classes' && (
        <div className="grid lg:grid-cols-2 gap-6 items-start">
          {/* Classes */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Classes ({classes.length})</h3>
              <form onSubmit={handleAddClass} className="mt-3 flex gap-2">
                <input
                  type="text"
                  value={newClassName}
                  onChange={(e) => setNewClassName(e.target.value)}
                  placeholder="Add custom class (e.g. Pre-Nursery)"
                  className="flex-1 px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                />
                <button
                  type="submit"
                  className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg whitespace-nowrap"
                >
                  Add Class
                </button>
              </form>
            </div>
            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {classes.map((c) => (
                <div key={c.id} className="px-5 py-2.5 flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-800">{c.name}</span>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteClass(c.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                    title="Delete Class (only when safe)"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Sections */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Sections ({sections.length})</h3>
              <form onSubmit={handleAddSection} className="mt-3 flex gap-2">
                <input
                  type="text"
                  value={newSectionName}
                  onChange={(e) => setNewSectionName(e.target.value)}
                  placeholder="Add section (e.g. E, Science, Arts)"
                  className="flex-1 px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                />
                <button
                  type="submit"
                  className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg whitespace-nowrap"
                >
                  Add Section
                </button>
              </form>
            </div>
            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {sections.map((s) => (
                <div key={s.id} className="px-5 py-2.5 flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-800">Section {s.name}</span>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSection(s.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                    title="Delete Section (only when safe)"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: ADMIN SECURITY & CHANGE PASSWORD */}
      {activeTab === 'account' && (
        <div className="grid lg:grid-cols-2 gap-6 items-start">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <h3 className="text-base font-semibold text-slate-900">Administrator Account &amp; Workspace</h3>
            <div className="text-sm space-y-2 pt-2">
              <p><span className="text-slate-500">Name:</span> <strong className="text-slate-900">{user?.displayName || 'School Administrator'}</strong></p>
              <p><span className="text-slate-500">Email:</span> <span className="font-mono text-slate-900">{user?.email}</span></p>
              <p><span className="text-slate-500">Role:</span> <span className="text-emerald-700 font-medium">School Workspace Owner</span></p>
              <p><span className="text-slate-500">Workspace ID:</span> <span className="font-mono text-xs text-slate-700">{school?.schoolId || '—'}</span></p>
              <p><span className="text-slate-500">Data Isolation:</span> <span className="text-slate-700">Private per-Gmail cloud database</span></p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h3 className="text-base font-semibold text-slate-900">Change Admin Password</h3>
            <p className="text-xs text-slate-500 mt-1">
              Applies when signed in with Email/Password. Google Sign-In accounts manage passwords via Google Account Security.
            </p>
            <form onSubmit={handleChangePassword} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Current Password</label>
                <input
                  type="password"
                  required
                  value={currPwd}
                  onChange={(e) => setCurrPwd(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">New Password (min 8 chars)</label>
                <input
                  type="password"
                  required
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Confirm New Password</label>
                <input
                  type="password"
                  required
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={pwdBusy}
                className="px-4 py-2 text-xs font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg disabled:opacity-50"
              >
                {pwdBusy ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 5: SYNCHRONIZATION, CONFLICTS & AUDIT LOG */}
      {activeTab === 'sync' && (
        <div className="space-y-6">
          {/* Sync Overview */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Multi-Browser & Offline Synchronization</h3>
              <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
                Online browsers receive real-time updates automatically across Google Chrome, Microsoft Edge, and other devices signed into the same Admin account. An offline device stores changes in IndexedDB and cannot receive another device&apos;s newer changes until it reconnects.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-600 font-mono">
                <span>Network: {isOnline ? 'Online' : 'Offline'}</span>
                <span>·</span>
                <span>Pending Queue: {pendingSyncCount}</span>
                <span>·</span>
                <span>Last Sync: {lastSyncAt ? lastSyncAt.slice(0, 19).replace('T', ' ') : 'Initial'}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => syncNow()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Synchronize Now
            </button>
          </div>

          {/* Large-School Scaling & Production Deployment Readiness */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Large-School Scaling &amp; Production Readiness</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Active safeguards engineered for high-volume schools (2,000–10,000+ students &amp; tens of thousands of annual fee transactions).
                </p>
              </div>
              <span className="text-xs font-mono text-emerald-700 font-semibold">
                Session {activeSession?.name || '—'}
              </span>
            </div>

            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/60">
                <p className="font-semibold text-slate-900">Unlimited Session-Scoped Sync</p>
                <p className="text-slate-600 mt-1 leading-relaxed">
                  Only the active session is synced live ({sessionStudents.length.toLocaleString('en-IN')} students, {sessionPayments.length.toLocaleString('en-IN')} payments, {sessionReceipts.length.toLocaleString('en-IN')} receipts) with zero row caps and paginated tables.
                </p>
              </div>
              <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/60">
                <p className="font-semibold text-slate-900">Atomic Server-Side Numbering</p>
                <p className="text-slate-600 mt-1 leading-relaxed">
                  Receipt numbers and auto-generated Admission numbers are reserved atomically inside Firestore transactions so simultaneous tabs never collide.
                </p>
              </div>
              <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/60">
                <p className="font-semibold text-slate-900">Multi-Chunk Cloud Backups</p>
                <p className="text-slate-600 mt-1 leading-relaxed">
                  {backups.length} snapshot(s) saved. Databases over 450 KB automatically split into verified 450 KB chunks with SHA-256 integrity checks.
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-4 text-xs text-slate-700 space-y-1.5 leading-relaxed">
              <p className="font-semibold text-[#0F2544]">Live School Go-Live Checklist (Firebase Console)</p>
              <p>
                1. <strong>Upgrade to Firebase Blaze Plan + Budget Alert:</strong> Set a monthly billing budget alert (e.g. ₹500–₹1,000/mo) so peak fee-collection days (1st–10th of each month) never hit Spark free-tier daily read/write caps.
              </p>
              <p>
                2. <strong>Custom Domain &amp; PWA Install:</strong> Host via Firebase Hosting on your school&apos;s domain (e.g. <code className="font-mono">fees.yourschool.edu.in</code>) and click &ldquo;Install App&rdquo; on every office desktop in Chrome/Edge.
              </p>
              <p>
                3. <strong>Weekly Local JSON Archive:</strong> In addition to automatic daily cloud snapshots, download a weekly <code className="font-mono">.json</code> backup from <strong>Backups</strong> to an external drive or Google Drive.
              </p>
            </div>
          </div>

          {/* Conflict Resolution Center */}
          {conflicts.length > 0 && (
            <div className="bg-white border border-red-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="text-base font-semibold">Simultaneous Edit Conflicts ({conflicts.length})</h3>
              </div>
              <p className="text-xs text-slate-600">
                The following records were edited on another browser while this device was offline. To guarantee newer data is never silently overwritten, choose which version to keep:
              </p>
              <div className="space-y-3">
                {conflicts.map((c) => (
                  <div key={c.conflictId} className="border border-slate-200 rounded-lg p-4 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-slate-900">
                        {c.collection} / {c.docId}
                      </span>
                      <span className="text-slate-500">Detected {c.detectedAtIso.slice(0, 19).replace('T', ' ')}</span>
                    </div>
                    <div className="grid md:grid-cols-2 gap-3 text-xs font-mono">
                      <div className="bg-amber-50/60 border border-amber-200 rounded p-3 overflow-x-auto">
                        <p className="font-sans font-semibold text-amber-900 mb-1">Local Offline Edit</p>
                        <pre className="text-[11px] whitespace-pre-wrap">{JSON.stringify(c.localPayload, null, 2)}</pre>
                      </div>
                      <div className="bg-sky-50/60 border border-sky-200 rounded p-3 overflow-x-auto">
                        <p className="font-sans font-semibold text-sky-900 mb-1">Newer Cloud Version</p>
                        <pre className="text-[11px] whitespace-pre-wrap">{JSON.stringify(c.remotePayload, null, 2)}</pre>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => resolveConflict(c.conflictId, 'keep_remote')}
                        className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg"
                      >
                        Keep Cloud Version (Recommended)
                      </button>
                      <button
                        type="button"
                        onClick={() => resolveConflict(c.conflictId, 'keep_local')}
                        className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                      >
                        Apply My Local Version
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Synced Browsers / Devices */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Connected Browsers & Devices ({syncDevices.length})</h3>
            </div>
            <div className="divide-y divide-slate-100">
              {syncDevices.length === 0 ? (
                <p className="px-6 py-6 text-xs text-slate-500">Device sync records appear once synchronized with Firestore.</p>
              ) : (
                syncDevices.map((d) => (
                  <div key={d.id} className="px-6 py-3 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-semibold text-slate-900">{d.deviceLabel}</p>
                      <p className="text-slate-500 font-mono">{d.deviceId}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-medium text-emerald-700 capitalize">{d.status}</p>
                      <p className="text-slate-400 font-mono">{d.lastSyncIso ? d.lastSyncIso.slice(0, 19).replace('T', ' ') : '—'}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Financial Audit Trail */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Immutable Financial & System Audit Trail ({auditLogs.length})</h3>
            </div>
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {auditLogs.length === 0 ? (
                <p className="px-6 py-6 text-xs text-slate-500">Audit events will be logged automatically as actions occur.</p>
              ) : (
                auditLogs.slice(0, 40).map((log) => (
                  <div key={log.id} className="px-6 py-3 flex items-start justify-between gap-4 text-xs">
                    <div>
                      <p className="font-semibold text-slate-800">{log.action}</p>
                      <p className="text-slate-600 mt-0.5">{log.summary}</p>
                    </div>
                    <div className="text-right shrink-0 text-slate-400 font-mono">
                      <p>{String(log.createdAt || '').slice(0, 19).replace('T', ' ')}</p>
                      <p className="font-sans">{log.actorEmail}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Class */}
      <ConfirmDialog
        open={!!confirmDeleteClass}
        title="Delete Class?"
        description="Classes can only be removed when no students are enrolled and no fee structures reference them."
        confirmLabel="Remove Class"
        variant="danger"
        onConfirm={async () => {
          if (!confirmDeleteClass) return;
          try {
            await removeClass(confirmDeleteClass);
          } catch (err) {
            pushToast('error', 'Cannot Delete Class', err instanceof Error ? err.message : 'Class in use.');
          }
          setConfirmDeleteClass(null);
        }}
        onCancel={() => setConfirmDeleteClass(null)}
      />

      {/* Confirm Delete Section */}
      <ConfirmDialog
        open={!!confirmDeleteSection}
        title="Delete Section?"
        description="Sections can only be removed when no students are assigned to them."
        confirmLabel="Remove Section"
        variant="danger"
        onConfirm={async () => {
          if (!confirmDeleteSection) return;
          try {
            await removeSection(confirmDeleteSection);
          } catch (err) {
            pushToast('error', 'Cannot Delete Section', err instanceof Error ? err.message : 'Section in use.');
          }
          setConfirmDeleteSection(null);
        }}
        onCancel={() => setConfirmDeleteSection(null)}
      />
    </div>
  );
};
