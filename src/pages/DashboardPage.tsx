import React, { useMemo } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  AreaChart,
  Area,
} from 'recharts';
import {
  UserPlus,
  IndianRupee,
  Printer,
  Sliders,
  ArrowRight,
} from 'lucide-react';
import { useSchoolData } from '../context/SchoolDataContext';
import { formatINR, getTodayISO } from '../lib/validation';
import type { NavSection } from '../components/Layout';

interface DashboardPageProps {
  onNavigate: (nav: NavSection) => void;
  onOpenStudentProfile: (studentId: string) => void;
  onOpenReceiptPrint: (receiptId: string) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  onNavigate,
  onOpenStudentProfile,
  onOpenReceiptPrint,
}) => {
  const {
    activeSession,
    classes,
    sessionStudents,
    sessionPayments,
    sessionReceipts,
    studentFeeSummaries,
    loadingData,
  } = useSchoolData();

  const todayISO = getTodayISO();
  const currentMonthPrefix = todayISO.slice(0, 7); // YYYY-MM

  const stats = useMemo(() => {
    const activeStudents = sessionStudents.filter((s) => s.status === 'active');
    const completedPayments = sessionPayments.filter((p) => p.status === 'completed');

    const todaysCollection = completedPayments
      .filter((p) => p.paymentDate === todayISO)
      .reduce((sum, p) => sum + p.amountPaid, 0);

    const monthlyCollection = completedPayments
      .filter((p) => p.paymentDate.startsWith(currentMonthPrefix))
      .reduce((sum, p) => sum + p.amountPaid, 0);

    const totalReceived = completedPayments.reduce((sum, p) => sum + p.amountPaid, 0);

    let totalPayable = 0;
    let totalPending = 0;
    let fullyPaidStudents = 0;
    let partialStudents = 0;
    let unpaidStudents = 0;

    for (const stu of activeStudents) {
      const s = studentFeeSummaries.get(stu.id);
      if (!s) continue;
      totalPayable += s.totalPayable;
      totalPending += s.totalRemaining;
      if (s.totalPayable > 0) {
        if (s.paymentStatus === 'paid') fullyPaidStudents++;
        else if (s.paymentStatus === 'partial') partialStudents++;
        else unpaidStudents++;
      }
    }

    const collectionPercent =
      totalPayable > 0 ? Math.min(100, Math.round((totalReceived / totalPayable) * 100)) : 0;

    return {
      totalStudents: activeStudents.length,
      todaysCollection,
      monthlyCollection,
      totalReceived,
      totalPayable,
      totalPending,
      collectionPercent,
      fullyPaidStudents,
      partialStudents,
      unpaidStudents,
    };
  }, [sessionStudents, sessionPayments, studentFeeSummaries, todayISO, currentMonthPrefix]);

  // Class-wise collection chart data (actual database records)
  const classCollectionData = useMemo(() => {
    const completed = sessionPayments.filter((p) => p.status === 'completed');
    const byClass = new Map<string, number>();
    for (const p of completed) {
      byClass.set(p.classId, (byClass.get(p.classId) || 0) + p.amountPaid);
    }
    return classes
      .map((cls) => ({
        name: cls.name.replace('Class ', 'Cls '),
        fullName: cls.name,
        collected: byClass.get(cls.id) || 0,
      }))
      .filter((d) => d.collected > 0 || sessionStudents.some((s) => s.className === d.fullName));
  }, [classes, sessionPayments, sessionStudents]);

  // Monthly collection chart data (actual database records)
  const monthlyTrendData = useMemo(() => {
    const completed = sessionPayments.filter((p) => p.status === 'completed');
    const byMonth = new Map<string, number>();
    for (const p of completed) {
      const ym = p.paymentDate.slice(0, 7);
      byMonth.set(ym, (byMonth.get(ym) || 0) + p.amountPaid);
    }
    return Array.from(byMonth.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([ym, amount]) => ({ month: ym, amount }));
  }, [sessionPayments]);

  const recentPayments = useMemo(() => sessionPayments.slice(0, 6), [sessionPayments]);
  const recentAdmissions = useMemo(
    () =>
      [...sessionStudents]
        .sort((a, b) => b.admissionDate.localeCompare(a.admissionDate))
        .slice(0, 6),
    [sessionStudents]
  );

  if (loadingData) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Executive Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 tracking-tight">
            Financial Overview — Session {activeSession?.name || '2026-27'}
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Live school ledger summary ·{' '}
            <span className="font-mono tabular-nums font-medium text-slate-700">
              {stats.collectionPercent}%
            </span>{' '}
            of annual billed fees collected ({formatINR(stats.totalReceived)} / {formatINR(stats.totalPayable)})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('students')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200/90 rounded-lg hover:bg-slate-50 shadow-[0_1px_2px_rgba(15,23,42,0.03)] whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5 text-slate-500" />
            New Admission
          </button>
          <button
            type="button"
            onClick={() => onNavigate('fee-structure')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200/90 rounded-lg hover:bg-slate-50 shadow-[0_1px_2px_rgba(15,23,42,0.03)] whitespace-nowrap"
          >
            <Sliders className="w-3.5 h-3.5 text-slate-500" />
            Fee Structure
          </button>
          <button
            type="button"
            onClick={() => onNavigate('receipts')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200/90 rounded-lg hover:bg-slate-50 shadow-[0_1px_2px_rgba(15,23,42,0.03)] whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 text-slate-500" />
            Receipts & PDF
          </button>
          <button
            type="button"
            onClick={() => onNavigate('collect-fee')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg shadow-xs whitespace-nowrap"
          >
            <IndianRupee className="w-3.5 h-3.5" />
            Collect Fee
          </button>
        </div>
      </div>

      {/* 5 Primary Real-Time KPI Cards */}
      <div className="phone-kpi-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200/90 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <p className="text-xs font-medium text-slate-500">Total Students</p>
          <p className="mt-2.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {stats.totalStudents.toLocaleString('en-IN')}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Active in {activeSession?.name}</p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <p className="text-xs font-medium text-slate-500">Today&apos;s Collection</p>
          <p className="mt-2.5 text-2xl font-semibold font-mono tabular-nums text-[#0F2544]">
            {formatINR(stats.todaysCollection)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 font-mono">{todayISO}</p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <p className="text-xs font-medium text-slate-500">Monthly Collection</p>
          <p className="mt-2.5 text-2xl font-semibold font-mono tabular-nums text-sky-700">
            {formatINR(stats.monthlyCollection)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 font-mono">{currentMonthPrefix}</p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <p className="text-xs font-medium text-slate-500">Total Fees Received</p>
          <p className="mt-2.5 text-2xl font-semibold font-mono tabular-nums text-emerald-700">
            {formatINR(stats.totalReceived)}
          </p>
          <div className="mt-2">
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-600 rounded-full"
                style={{ width: `${stats.collectionPercent}%` }}
              />
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              {sessionPayments.filter((p) => p.status === 'completed').length} payments · {stats.collectionPercent}%
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <p className="text-xs font-medium text-slate-500">Total Fees Pending</p>
          <p className="mt-2.5 text-2xl font-semibold font-mono tabular-nums text-amber-700">
            {formatINR(stats.totalPending)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {stats.unpaidStudents} unpaid · {stats.partialStudents} partial
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid lg:grid-cols-12 gap-6">
        {/* Class-wise Collection Chart */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Class-Wise Fee Collection</h3>
              <p className="text-xs text-slate-500 mt-0.5">Actual received fees grouped by class</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-sky-700 hover:text-sky-900 inline-flex items-center gap-1"
            >
              Full Report <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {classCollectionData.length === 0 ? (
            <div className="h-60 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 rounded-lg p-6">
              <p className="text-sm font-medium text-slate-700">No fee collections recorded yet</p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">
                Admit students, configure class fee structures, and record payments to see real-time class collection charts.
              </p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={classCollectionData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val: unknown) => [formatINR(Number(val)), 'Collected']}
                    contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }}
                  />
                  <Bar dataKey="collected" fill="#0F2544" radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Monthly Trend + Pending Overview */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-6">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Monthly Collection Trend</h3>
            <p className="text-xs text-slate-500 mt-0.5">Completed receipts by month</p>

            {monthlyTrendData.length === 0 ? (
              <div className="mt-4 h-36 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                Monthly trend appears after your first fee collection.
              </div>
            ) : (
              <div className="mt-4 h-40 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={monthlyTrendData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      formatter={(val: unknown) => [formatINR(Number(val)), 'Received']}
                      contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }}
                    />
                    <Area type="monotone" dataKey="amount" stroke="#0284C7" fill="#E0F2FE" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-slate-700">Pending Fee Overview</h4>
              <button
                type="button"
                onClick={() => onNavigate('pending-fees')}
                className="text-xs font-medium text-sky-700 hover:text-sky-900"
              >
                View Dues
              </button>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-3 text-center">
              <div className="py-2 px-3 bg-slate-50 rounded-lg border border-slate-100">
                <p className="text-base font-semibold font-mono tabular-nums text-emerald-700">{stats.fullyPaidStudents}</p>
                <p className="text-[11px] text-slate-500">Fully Paid</p>
              </div>
              <div className="py-2 px-3 bg-slate-50 rounded-lg border border-slate-100">
                <p className="text-base font-semibold font-mono tabular-nums text-sky-700">{stats.partialStudents}</p>
                <p className="text-[11px] text-slate-500">Partial</p>
              </div>
              <div className="py-2 px-3 bg-slate-50 rounded-lg border border-slate-100">
                <p className="text-base font-semibold font-mono tabular-nums text-red-700">{stats.unpaidStudents}</p>
                <p className="text-[11px] text-slate-500">Unpaid</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Split: Recent Transactions & Recent Admissions */}
      <div className="grid lg:grid-cols-12 gap-6">
        {/* Recent Fee Transactions */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Recent Fee Transactions</h3>
            <button
              type="button"
              onClick={() => onNavigate('collect-fee')}
              className="text-xs font-medium text-sky-700 hover:text-sky-900"
            >
              Collect Fee
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="px-4 py-2.5">Receipt #</th>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5 text-right">Print</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentPayments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-500">
                      No fee transactions recorded in this session yet.
                    </td>
                  </tr>
                ) : (
                  recentPayments.map((p) => {
                    const rcp = sessionReceipts.find((r) => r.paymentId === p.id);
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-[#0F2544]">
                          {p.receiptNumber}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => onOpenStudentProfile(p.studentId)}
                            className="font-medium text-slate-900 hover:text-sky-700 text-left"
                          >
                            {p.studentName}
                          </button>
                          <p className="text-[11px] text-slate-500">
                            {p.className}-{p.sectionName} · {p.paymentDate}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {p.feeCategoryName} · {p.paymentMethod}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatINR(p.amountPaid)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {rcp && (
                            <button
                              type="button"
                              onClick={() => onOpenReceiptPrint(rcp.id)}
                              className="text-slate-500 hover:text-[#0F2544] p-1"
                              title="Print Receipt"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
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

        {/* Recent Admissions */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Recent Admissions</h3>
            <button
              type="button"
              onClick={() => onNavigate('students')}
              className="text-xs font-medium text-sky-700 hover:text-sky-900"
            >
              All Students
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {recentAdmissions.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-slate-500">
                No students admitted in session {activeSession?.name} yet.
              </div>
            ) : (
              recentAdmissions.map((stu) => (
                <button
                  key={stu.id}
                  type="button"
                  onClick={() => onOpenStudentProfile(stu.id)}
                  className="w-full px-5 py-3 text-left hover:bg-slate-50 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">{stu.studentName}</p>
                    <p className="text-xs text-slate-500 truncate">
                      {stu.admissionNumber} · Father: {stu.fatherName}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-medium text-[#0F2544]">{stu.className}-{stu.sectionName}</p>
                    <p className="text-[11px] font-mono text-slate-400">{stu.admissionDate}</p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
