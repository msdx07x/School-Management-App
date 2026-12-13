import React, { useMemo, useState } from 'react';
import { Download, IndianRupee } from 'lucide-react';
import { useSchoolData } from '../context/SchoolDataContext';
import { downloadTextFile, formatINR, toCsv } from '../lib/validation';
import { PaginationBar } from '../components/PaginationBar';

interface PendingFeesPageProps {
  onCollectFeeForStudent: (studentId: string) => void;
  onOpenStudentProfile: (studentId: string) => void;
}

export const PendingFeesPage: React.FC<PendingFeesPageProps> = ({
  onCollectFeeForStudent,
  onOpenStudentProfile,
}) => {
  const {
    activeSession,
    classes,
    sections,
    feeCategories,
    sessionStudents,
    studentFeeSummaries,
  } = useSchoolData();

  const [viewTab, setViewTab] = useState<'students' | 'classes' | 'periods'>('students');
  const [classFilter, setClassFilter] = useState('all');
  const [sectionFilter, setSectionFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [periodFilter, setPeriodFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unpaid' | 'partial' | 'paid'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const activeStudents = useMemo(
    () => sessionStudents.filter((s) => s.status === 'active'),
    [sessionStudents]
  );

  // Collect all unique period labels present in active session
  const allPeriods = useMemo(() => {
    const map = new Map<string, string>();
    for (const stu of activeStudents) {
      const sum = studentFeeSummaries.get(stu.id);
      if (!sum) continue;
      for (const item of sum.items) {
        map.set(item.periodKey, item.periodLabel);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [activeStudents, studentFeeSummaries]);

  // Filtered per-student rows with dynamic category/period slicing
  const computedRows = useMemo(() => {
    return activeStudents
      .filter((s) => {
        if (classFilter !== 'all' && s.classId !== classFilter) return false;
        if (sectionFilter !== 'all' && s.sectionId !== sectionFilter) return false;
        return true;
      })
      .map((student) => {
        const sum = studentFeeSummaries.get(student.id);
        const matchingItems = (sum?.items || []).filter((item) => {
          if (categoryFilter !== 'all' && item.feeCategoryId !== categoryFilter) return false;
          if (periodFilter !== 'all' && item.periodKey !== periodFilter) return false;
          return true;
        });

        const payable = matchingItems.reduce((a, b) => a + b.totalAmount, 0);
        const paid = matchingItems.reduce((a, b) => a + b.paidAmount, 0);
        const remaining = matchingItems.reduce((a, b) => a + b.remainingAmount, 0);
        const status: 'paid' | 'partial' | 'unpaid' =
          payable > 0 && remaining <= 0
            ? 'paid'
            : paid > 0
            ? 'partial'
            : payable === 0
            ? 'paid'
            : 'unpaid';

        return { student, items: matchingItems, payable, paid, remaining, status };
      })
      .filter((row) => {
        if (statusFilter !== 'all' && row.status !== statusFilter) return false;
        return true;
      });
  }, [activeStudents, studentFeeSummaries, classFilter, sectionFilter, categoryFilter, periodFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(computedRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(
    () => computedRows.slice((safePage - 1) * pageSize, safePage * pageSize),
    [computedRows, safePage, pageSize]
  );

  const totals = useMemo(() => {
    const totalPayable = computedRows.reduce((s, r) => s + r.payable, 0);
    const totalPaid = computedRows.reduce((s, r) => s + r.paid, 0);
    const totalRemaining = computedRows.reduce((s, r) => s + r.remaining, 0);
    const paidCount = computedRows.filter((r) => r.status === 'paid' && r.payable > 0).length;
    const partialCount = computedRows.filter((r) => r.status === 'partial').length;
    const unpaidCount = computedRows.filter((r) => r.status === 'unpaid').length;
    return { totalPayable, totalPaid, totalRemaining, paidCount, partialCount, unpaidCount };
  }, [computedRows]);

  // Class-wise pending aggregation
  const classBreakdown = useMemo(() => {
    return classes
      .map((cls) => {
        const rows = computedRows.filter((r) => r.student.classId === cls.id);
        return {
          cls,
          studentCount: rows.length,
          payable: rows.reduce((s, r) => s + r.payable, 0),
          paid: rows.reduce((s, r) => s + r.paid, 0),
          remaining: rows.reduce((s, r) => s + r.remaining, 0),
        };
      })
      .filter((x) => x.studentCount > 0 || x.payable > 0);
  }, [classes, computedRows]);

  // Period/Month-wise pending aggregation
  const periodBreakdown = useMemo(() => {
    const map = new Map<string, { periodKey: string; periodLabel: string; payable: number; paid: number; remaining: number; pendingStudents: number }>();
    for (const r of computedRows) {
      for (const item of r.items) {
        const curr = map.get(item.periodKey) || {
          periodKey: item.periodKey,
          periodLabel: item.periodLabel,
          payable: 0,
          paid: 0,
          remaining: 0,
          pendingStudents: 0,
        };
        curr.payable += item.totalAmount;
        curr.paid += item.paidAmount;
        curr.remaining += item.remainingAmount;
        if (item.remainingAmount > 0) curr.pendingStudents += 1;
        map.set(item.periodKey, curr);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.periodKey.localeCompare(b.periodKey));
  }, [computedRows]);

  const handleExportCsv = () => {
    const csv = toCsv(
      ['Admission No', 'Student Name', 'Father Name', 'Class', 'Section', 'Mobile', 'Total Payable', 'Total Paid', 'Pending Balance', 'Status'],
      computedRows.map((r) => [
        r.student.admissionNumber,
        r.student.studentName,
        r.student.fatherName,
        r.student.className,
        r.student.sectionName,
        r.student.mobile,
        r.payable,
        r.paid,
        r.remaining,
        r.status,
      ])
    );
    downloadTextFile(`pending-fees-${activeSession?.name || 'session'}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Pending Fees & Balances</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Live fee calculation for Session {activeSession?.name}. No automatic late fines or penalties applied.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Export Pending CSV
        </button>
      </div>

      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Payable</p>
          <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">{formatINR(totals.totalPayable)}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Collected</p>
          <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-emerald-700">{formatINR(totals.totalPaid)}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Remaining Due</p>
          <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-amber-700">{formatINR(totals.totalRemaining)}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Fully Paid</p>
          <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-emerald-700">{totals.paidCount}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Partially Paid</p>
          <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-sky-700">{totals.partialCount}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Unpaid</p>
          <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-red-700">{totals.unpaidCount}</p>
        </div>
      </div>

      {/* Filters & View Switcher */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="all">All Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <select
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="all">All Sections</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>Section {s.name}</option>
            ))}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="all">All Fee Categories</option>
            {feeCategories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <select
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="all">All Months / Periods</option>
            {allPeriods.map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="all">All Payment Statuses</option>
            <option value="unpaid">Unpaid Only</option>
            <option value="partial">Partially Paid Only</option>
            <option value="paid">Fully Paid Only</option>
          </select>
        </div>

        <div className="flex items-center p-1 bg-slate-100 rounded-lg">
          {[
            { id: 'students', label: 'Student-Wise' },
            { id: 'classes', label: 'Class-Wise' },
            { id: 'periods', label: 'Month / Period' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setViewTab(tab.id as typeof viewTab)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewTab === tab.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Student-wise Table */}
      {viewTab === 'students' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Adm #</th>
                  <th className="px-5 py-3">Student & Class</th>
                  <th className="px-5 py-3 text-right">Payable</th>
                  <th className="px-5 py-3 text-right">Paid</th>
                  <th className="px-5 py-3 text-right">Pending Due</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {computedRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-xs text-slate-500">
                      No matching student records for the selected filters.
                    </td>
                  </tr>
                ) : (
                  paginatedRows.map((row) => (
                    <tr key={row.student.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-mono text-xs font-semibold text-[#0F2544]">
                        {row.student.admissionNumber}
                      </td>
                      <td className="px-5 py-3">
                        <button
                          type="button"
                          onClick={() => onOpenStudentProfile(row.student.id)}
                          className="font-semibold text-slate-900 hover:text-sky-700 text-left"
                        >
                          {row.student.studentName}
                        </button>
                        <p className="text-xs text-slate-500">
                          {row.student.className}-{row.student.sectionName} · {row.student.mobile}
                        </p>
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-700">
                        {formatINR(row.payable)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-emerald-700">
                        {formatINR(row.paid)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-amber-700">
                        {formatINR(row.remaining)}
                      </td>
                      <td className="px-5 py-3 text-xs font-medium">
                        {row.status === 'paid' && <span className="text-emerald-700">Fully Paid</span>}
                        {row.status === 'partial' && <span className="text-sky-700">Partial</span>}
                        {row.status === 'unpaid' && <span className="text-red-700">Unpaid</span>}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {row.remaining > 0 ? (
                          <button
                            type="button"
                            onClick={() => onCollectFeeForStudent(row.student.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg whitespace-nowrap"
                          >
                            <IndianRupee className="w-3.5 h-3.5" />
                            Collect
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">Settled</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <PaginationBar
            totalItems={computedRows.length}
            page={safePage}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      )}

      {/* Class-wise Summary */}
      {viewTab === 'classes' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Class</th>
                  <th className="px-5 py-3 text-right">Students</th>
                  <th className="px-5 py-3 text-right">Total Payable</th>
                  <th className="px-5 py-3 text-right">Total Paid</th>
                  <th className="px-5 py-3 text-right">Pending Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classBreakdown.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-xs text-slate-500">
                      No class fee data available yet.
                    </td>
                  </tr>
                ) : (
                  classBreakdown.map((item) => (
                    <tr key={item.cls.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-medium text-slate-900">{item.cls.name}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-600">{item.studentCount}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-800">{formatINR(item.payable)}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-emerald-700">{formatINR(item.paid)}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-amber-700">{formatINR(item.remaining)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Month/Period-wise Summary */}
      {viewTab === 'periods' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Month / Fee Period</th>
                  <th className="px-5 py-3 text-right">Pending Fee Items</th>
                  <th className="px-5 py-3 text-right">Total Payable</th>
                  <th className="px-5 py-3 text-right">Collected</th>
                  <th className="px-5 py-3 text-right">Pending Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {periodBreakdown.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-xs text-slate-500">
                      No fee periods configured yet.
                    </td>
                  </tr>
                ) : (
                  periodBreakdown.map((p) => (
                    <tr key={p.periodKey} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-medium text-slate-900">{p.periodLabel}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-600">{p.pendingStudents}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-800">{formatINR(p.payable)}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-emerald-700">{formatINR(p.paid)}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-amber-700">{formatINR(p.remaining)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
