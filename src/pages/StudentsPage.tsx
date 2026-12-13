import React, { useMemo, useState } from 'react';
import {
  UserPlus,
  Search,
  Edit3,
  Trash2,
  Eye,
  ArrowLeft,
  Upload,
  IndianRupee,
  Printer,
  FileDown,
  Archive,
  X,
} from 'lucide-react';
import { useSchoolData } from '../context/SchoolDataContext';
import {
  compressImageFile,
  formatINR,
  getTodayISO,
  validateStudentInput,
} from '../lib/validation';
import { downloadSingleReceiptPdf } from '../lib/receiptPdf';
import { computeStudentAnnualSnapshot, loadReceiptTemplate } from '../lib/receiptTemplate';
import { DEFAULT_LOGO_PATH, type ReceiptRecord, type Student } from '../types/models';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PaginationBar } from '../components/PaginationBar';

interface StudentsPageProps {
  selectedStudentId: string | null;
  onClearSelectedStudent: () => void;
  onSelectStudent: (id: string) => void;
  onCollectFeeForStudent: (studentId: string) => void;
  onReprintReceipt: (receiptId: string) => void;
}

export const StudentsPage: React.FC<StudentsPageProps> = ({
  selectedStudentId,
  onClearSelectedStudent,
  onSelectStudent,
  onCollectFeeForStudent,
  onReprintReceipt,
}) => {
  const {
    school,
    activeSession,
    classes,
    sections,
    sessionStudents,
    allStudents,
    studentFeeSummaries,
    payments,
    receipts,
    admitOrUpdateStudent,
    archiveOrDeleteStudent,
    pushToast,
  } = useSchoolData();

  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [sectionFilter, setSectionFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [saving, setSaving] = useState(false);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);

  const handleDownloadStudentReceiptPdf = async (rcp: ReceiptRecord) => {
    if (downloadingPdfId) return;
    setDownloadingPdfId(rcp.id);
    try {
      const template = loadReceiptTemplate(school?.id);
      const schoolContact = [school?.mobile, school?.email].filter(Boolean).join(' | ');
      const sessionPayList = payments.filter((p) => p.academicSessionId === rcp.academicSessionId);
      const annualSnapshot = computeStudentAnnualSnapshot(rcp, studentFeeSummaries, sessionPayList);
      await downloadSingleReceiptPdf(rcp, {
        logoUrl: school?.logoUrl || DEFAULT_LOGO_PATH,
        schoolContact,
        footerText: school?.receiptFooter || '',
        sessionName: activeSession?.name,
        template,
        annualSnapshot,
      });
      pushToast('success', 'Receipt PDF Downloaded', `Saved ${rcp.receiptNumber}.pdf`);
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
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);

  // Form fields
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [studentName, setStudentName] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [motherName, setMotherName] = useState('');
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [dob, setDob] = useState('');
  const [mobile, setMobile] = useState('');
  const [address, setAddress] = useState('');
  const [admissionDate, setAdmissionDate] = useState(getTodayISO());
  const [photoUrl, setPhotoUrl] = useState('');

  const generateNextAdmissionNo = () => {
    const prefix = school?.admissionPrefix || 'ADM';
    const yearShort = (activeSession?.name || '2026-27').slice(0, 4);
    let seq = school?.nextAdmissionSeq || 1001;
    let candidate = `${prefix}-${yearShort}-${seq}`;
    while (allStudents.some((s) => s.admissionNumber.toLowerCase() === candidate.toLowerCase())) {
      seq++;
      candidate = `${prefix}-${yearShort}-${seq}`;
    }
    return candidate;
  };

  const openNewAdmission = () => {
    setEditingStudent(null);
    setAdmissionNumber(generateNextAdmissionNo());
    setStudentName('');
    setFatherName('');
    setMotherName('');
    setClassId(classes[0]?.id || '');
    setSectionId(sections[0]?.id || '');
    setRollNumber('');
    setDob('');
    setMobile('');
    setAddress('');
    setAdmissionDate(getTodayISO());
    setPhotoUrl('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditStudent = (stu: Student) => {
    setEditingStudent(stu);
    setAdmissionNumber(stu.admissionNumber);
    setStudentName(stu.studentName);
    setFatherName(stu.fatherName);
    setMotherName(stu.motherName || '');
    setClassId(stu.classId);
    setSectionId(stu.sectionId);
    setRollNumber(stu.rollNumber || '');
    setDob(stu.dob || '');
    setMobile(stu.mobile);
    setAddress(stu.address || '');
    setAdmissionDate(stu.admissionDate);
    setPhotoUrl(stu.photoUrl || '');
    setFormError(null);
    setModalOpen(true);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 220, 0.72);
      setPhotoUrl(compressed);
    } catch (err) {
      pushToast('error', 'Photo Upload Failed', err instanceof Error ? err.message : 'Invalid image.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const err = validateStudentInput({
      admissionNumber,
      studentName,
      fatherName,
      classId,
      sectionId,
      mobile,
      admissionDate,
    });
    if (err) {
      setFormError(err);
      return;
    }

    setSaving(true);
    try {
      await admitOrUpdateStudent({
        id: editingStudent?.id,
        admissionNumber,
        studentName,
        fatherName,
        motherName,
        classId,
        sectionId,
        rollNumber,
        dob,
        mobile,
        address,
        admissionDate,
        photoUrl,
      });
      setModalOpen(false);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Failed to save student.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await archiveOrDeleteStudent(deleteTarget.id);
      if (selectedStudentId === deleteTarget.id) {
        onClearSelectedStudent();
      }
      setDeleteTarget(null);
    } catch (err) {
      pushToast('error', 'Action Failed', err instanceof Error ? err.message : 'Could not update student.');
    } finally {
      setSaving(false);
    }
  };

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sessionStudents.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (classFilter !== 'all' && s.classId !== classFilter) return false;
      if (sectionFilter !== 'all' && s.sectionId !== sectionFilter) return false;
      if (!q) return true;
      return (
        s.studentName.toLowerCase().includes(q) ||
        s.admissionNumber.toLowerCase().includes(q) ||
        s.fatherName.toLowerCase().includes(q) ||
        s.mobile.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q) ||
        s.sectionName.toLowerCase().includes(q)
      );
    });
  }, [sessionStudents, statusFilter, classFilter, sectionFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedStudents = useMemo(
    () => filteredStudents.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredStudents, safePage, pageSize]
  );

  // ==================== STUDENT PROFILE VIEW ====================
  const profileStudent = selectedStudentId
    ? allStudents.find((s) => s.id === selectedStudentId)
    : null;

  if (profileStudent) {
    const summary = studentFeeSummaries.get(profileStudent.id);
    const stuPayments = payments.filter((p) => p.studentId === profileStudent.id);
    const stuReceipts = receipts.filter((r) => r.studentId === profileStudent.id);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={onClearSelectedStudent}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Student Directory
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => openEditStudent(profileStudent)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit Profile
            </button>
            <button
              type="button"
              onClick={() => onCollectFeeForStudent(profileStudent.id)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg whitespace-nowrap shrink-0"
            >
              <IndianRupee className="w-3.5 h-3.5" />
              Collect Fee
            </button>
          </div>
        </div>

        {/* Profile Header Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              {profileStudent.photoUrl ? (
                <img
                  src={profileStudent.photoUrl}
                  alt={profileStudent.studentName}
                  className="w-20 h-20 rounded-xl object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-20 h-20 rounded-xl bg-[#0F2544] text-white flex items-center justify-center text-2xl font-semibold font-display shrink-0">
                  {profileStudent.studentName.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <h2 className="text-xl font-semibold text-slate-900">{profileStudent.studentName}</h2>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-[#0F2544]">{profileStudent.admissionNumber}</span>
                  <span aria-hidden="true">·</span>
                  <span>{profileStudent.className} — Section {profileStudent.sectionName}</span>
                  {profileStudent.rollNumber && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Roll #{profileStudent.rollNumber}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className={profileStudent.status === 'active' ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                    {profileStudent.status === 'active' ? 'Active Student' : 'Archived'}
                  </span>
                </div>
              </div>
            </div>

            {/* Fee KPI Strip */}
            <div className="grid grid-cols-3 gap-6 pt-4 md:pt-0 border-t md:border-t-0 border-slate-100">
              <div>
                <p className="text-xs text-slate-500">Total Payable</p>
                <p className="mt-0.5 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                  {formatINR(summary?.totalPayable || 0)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Total Paid</p>
                <p className="mt-0.5 text-lg font-semibold text-emerald-700 font-mono tabular-nums">
                  {formatINR(summary?.totalPaid || 0)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Pending Due</p>
                <p className="mt-0.5 text-lg font-semibold text-amber-700 font-mono tabular-nums">
                  {formatINR(summary?.totalRemaining || 0)}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-6 border-t border-slate-100 grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
            <div>
              <p className="text-xs text-slate-500">Father&apos;s Name</p>
              <p className="mt-0.5 font-medium text-slate-900">{profileStudent.fatherName}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Mother&apos;s Name</p>
              <p className="mt-0.5 font-medium text-slate-900">{profileStudent.motherName || '—'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Mobile Number</p>
              <p className="mt-0.5 font-medium text-slate-900 font-mono tabular-nums">{profileStudent.mobile}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Date of Birth / Admission</p>
              <p className="mt-0.5 font-medium text-slate-900 font-mono tabular-nums">
                {profileStudent.dob || '—'} / {profileStudent.admissionDate}
              </p>
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <p className="text-xs text-slate-500">Residential Address</p>
              <p className="mt-0.5 text-slate-800">{profileStudent.address || '—'}</p>
            </div>
          </div>
        </div>

        {/* Fee Schedule & Dues Breakdown */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Student Fee Ledger ({activeSession?.name})</h3>
              <p className="text-xs text-slate-500 mt-0.5">Frozen obligations preserve historical fee rates automatically.</p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Fee Category</th>
                  <th className="px-5 py-3">Period</th>
                  <th className="px-5 py-3 text-right">Fee Amount</th>
                  <th className="px-5 py-3 text-right">Paid</th>
                  <th className="px-5 py-3 text-right">Remaining</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {!summary || summary.items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                      No fee structure configured for {profileStudent.className} in session {activeSession?.name}.
                    </td>
                  </tr>
                ) : (
                  summary.items.map((item) => (
                    <tr key={item.obligationId} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-medium text-slate-900">{item.feeCategoryName}</td>
                      <td className="px-5 py-3 text-slate-600">{item.periodLabel}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-800">
                        {formatINR(item.totalAmount)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-emerald-700">
                        {formatINR(item.paidAmount)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums font-medium text-amber-700">
                        {formatINR(item.remainingAmount)}
                      </td>
                      <td className="px-5 py-3 text-xs font-medium">
                        {item.status === 'paid' && <span className="text-emerald-700">Paid</span>}
                        {item.status === 'partial' && <span className="text-sky-700">Partial</span>}
                        {item.status === 'unpaid' && <span className="text-amber-700">Pending</span>}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Payment History */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Payment History ({stuPayments.length})</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3">Receipt #</th>
                  <th className="px-5 py-3">Category & Period</th>
                  <th className="px-5 py-3">Method</th>
                  <th className="px-5 py-3 text-right">Amount Paid</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stuPayments.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-8 text-center text-slate-500">
                      No payments recorded for this student yet.
                    </td>
                  </tr>
                ) : (
                  stuPayments.map((pay) => {
                    const rcp = stuReceipts.find((r) => r.paymentId === pay.id);
                    return (
                      <tr key={pay.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3 font-mono tabular-nums text-xs text-slate-600">{pay.paymentDate}</td>
                        <td className="px-5 py-3 font-mono tabular-nums text-xs font-semibold text-[#0F2544]">{pay.receiptNumber}</td>
                        <td className="px-5 py-3 text-slate-800">
                          {pay.feeCategoryName} <span className="text-slate-400">·</span> <span className="text-slate-600">{pay.periodLabel}</span>
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-600">{pay.paymentMethod}</td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatINR(pay.amountPaid)}
                        </td>
                        <td className="px-5 py-3 text-xs font-medium">
                          {pay.status === 'completed' ? (
                            <span className="text-emerald-700">Completed</span>
                          ) : (
                            <span className="text-red-700">Reversed</span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-right">
                          {rcp && (
                            <div className="inline-flex items-center justify-end gap-3">
                              <button
                                type="button"
                                disabled={downloadingPdfId === rcp.id}
                                onClick={() => handleDownloadStudentReceiptPdf(rcp)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-900 disabled:opacity-50"
                              >
                                <FileDown className="w-3.5 h-3.5" />
                                {downloadingPdfId === rcp.id ? '...' : 'PDF'}
                              </button>
                              <button
                                type="button"
                                onClick={() => onReprintReceipt(rcp.id)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-900"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                Print
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // ==================== STUDENT DIRECTORY VIEW ====================
  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Student Admissions & Directory</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Session {activeSession?.name || 'Active'} · {sessionStudents.filter((s) => s.status === 'active').length} active students
          </p>
        </div>
        <button
          type="button"
          onClick={openNewAdmission}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          New Admission
        </button>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name, admission #, father, mobile..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F2544]"
          />
        </div>

        <select
          aria-label="Filter by Class"
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:border-[#0F2544]"
        >
          <option value="all">All Classes</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by Section"
          value={sectionFilter}
          onChange={(e) => setSectionFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:border-[#0F2544]"
        >
          <option value="all">All Sections</option>
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              Section {s.name}
            </option>
          ))}
        </select>

        <div className="flex items-center p-1 bg-slate-100 rounded-lg">
          {(['active', 'archived', 'all'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                statusFilter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Students Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                <th className="px-5 py-3">Adm. No</th>
                <th className="px-5 py-3">Student & Father</th>
                <th className="px-5 py-3">Class / Sec</th>
                <th className="px-5 py-3">Mobile</th>
                <th className="px-5 py-3 text-right">Paid</th>
                <th className="px-5 py-3 text-right">Pending</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center">
                    <p className="text-sm font-medium text-slate-700">No students found in this view.</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Admit your first student using the &ldquo;New Admission&rdquo; button above.
                    </p>
                  </td>
                </tr>
              ) : (
                paginatedStudents.map((stu) => {
                  const sum = studentFeeSummaries.get(stu.id);
                  return (
                    <tr key={stu.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-5 py-3.5 font-mono tabular-nums text-xs font-semibold text-[#0F2544]">
                        {stu.admissionNumber}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          {stu.photoUrl ? (
                            <img
                              src={stu.photoUrl}
                              alt={stu.studentName}
                              className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-slate-100 text-[#0F2544] font-semibold text-xs flex items-center justify-center shrink-0">
                              {stu.studentName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <button
                              type="button"
                              onClick={() => onSelectStudent(stu.id)}
                              className="font-semibold text-slate-900 hover:text-sky-700 text-left"
                            >
                              {stu.studentName}
                            </button>
                            <p className="text-xs text-slate-500">Father: {stu.fatherName}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">
                        {stu.className} · {stu.sectionName}
                        {stu.rollNumber ? <span className="text-xs text-slate-400"> (#{stu.rollNumber})</span> : null}
                      </td>
                      <td className="px-5 py-3.5 font-mono tabular-nums text-xs text-slate-600">{stu.mobile}</td>
                      <td className="px-5 py-3.5 text-right font-mono tabular-nums text-emerald-700 font-medium">
                        {formatINR(sum?.totalPaid || 0)}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono tabular-nums text-amber-700 font-semibold">
                        {formatINR(sum?.totalRemaining || 0)}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectStudent(stu.id)}
                            title="View Profile"
                            className="p-1.5 text-slate-500 hover:text-[#0F2544] hover:bg-slate-100 rounded-md"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onCollectFeeForStudent(stu.id)}
                            title="Collect Fee"
                            className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-md"
                          >
                            <IndianRupee className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditStudent(stu)}
                            title="Edit Student"
                            className="p-1.5 text-slate-500 hover:text-sky-700 hover:bg-sky-50 rounded-md"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(stu)}
                            title={payments.some((p) => p.studentId === stu.id) ? 'Archive Student' : 'Delete Student'}
                            className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-md"
                          >
                            {payments.some((p) => p.studentId === stu.id) ? (
                              <Archive className="w-4 h-4" />
                            ) : (
                              <Trash2 className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <PaginationBar
          totalItems={filteredStudents.length}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </div>

      {/* Admission / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-2xl w-full my-8 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {editingStudent ? 'Edit Student Record' : 'New Student Admission'}
                </h3>
                <p className="text-xs text-slate-500">Academic Session {activeSession?.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {formError}
                </div>
              )}

              {/* Photo & Admission Number */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 pb-4 border-b border-slate-100">
                <div className="flex items-center gap-3">
                  {photoUrl ? (
                    <img
                      src={photoUrl}
                      alt="Student preview"
                      className="w-16 h-16 rounded-xl object-cover border border-slate-200"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-xs text-slate-500">
                      Photo
                    </div>
                  )}
                  <div>
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      Upload Photo
                      <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                    </label>
                    <p className="text-[11px] text-slate-400 mt-1">Auto-compressed for offline sync</p>
                  </div>
                </div>

                <div className="sm:ml-auto w-full sm:w-52">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Admission Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={admissionNumber}
                    onChange={(e) => setAdmissionNumber(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Student Name *</label>
                  <input
                    type="text"
                    required
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="Full student name"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Father&apos;s Name *</label>
                  <input
                    type="text"
                    required
                    value={fatherName}
                    onChange={(e) => setFatherName(e.target.value)}
                    placeholder="Father's full name"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mother&apos;s Name</label>
                  <input
                    type="text"
                    value={motherName}
                    onChange={(e) => setMotherName(e.target.value)}
                    placeholder="Mother's full name"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Number *</label>
                  <input
                    type="tel"
                    required
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="e.g. 9810012345"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Class *</label>
                  <select
                    required
                    value={classId}
                    onChange={(e) => setClassId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0F2544]"
                  >
                    <option value="">Select Class</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Section *</label>
                    <select
                      required
                      value={sectionId}
                      onChange={(e) => setSectionId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0F2544]"
                    >
                      <option value="">Select</option>
                      {sections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Roll Number</label>
                    <input
                      type="text"
                      value={rollNumber}
                      onChange={(e) => setRollNumber(e.target.value)}
                      placeholder="e.g. 12"
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date of Birth</label>
                  <input
                    type="date"
                    value={dob}
                    onChange={(e) => setDob(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Admission Date *</label>
                  <input
                    type="date"
                    required
                    value={admissionDate}
                    onChange={(e) => setAdmissionDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Residential Address</label>
                  <textarea
                    rows={2}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Street, locality, city, PIN code"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingStudent ? 'Update Student' : 'Complete Admission'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Safe Archive/Delete Confirmation */}
      <ConfirmDialog
        open={!!deleteTarget}
        title={
          deleteTarget && payments.some((p) => p.studentId === deleteTarget.id)
            ? 'Archive Student Record?'
            : 'Delete Student Record?'
        }
        description={
          deleteTarget && payments.some((p) => p.studentId === deleteTarget.id)
            ? `${deleteTarget.studentName} (${deleteTarget.admissionNumber}) has recorded payment history. Financial records are never permanently deleted — confirming will archive this student while preserving all receipts and ledger history.`
            : `Permanently delete ${deleteTarget?.studentName} (${deleteTarget?.admissionNumber})? This student has no payment records.`
        }
        confirmLabel={
          deleteTarget && payments.some((p) => p.studentId === deleteTarget.id)
            ? 'Archive Student'
            : 'Delete Student'
        }
        variant="danger"
        busy={saving}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
