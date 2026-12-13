import React, { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { useSchoolData } from '../context/SchoolDataContext';
import { downloadTextFile, formatINR, getTodayISO, toCsv } from '../lib/validation';

type ReportTab =
  | 'daily'
  | 'monthly'
  | 'classwise'
  | 'methods'
  | 'student-history'
  | 'session';

export const ReportsPage: React.FC = () => {
  const {
    school,
    activeSession,
    sessions,
    classes,
    sections,
    payments,
    sessionPayments,
    sessionStudents,
    studentFeeSummaries,
  } = useSchoolData();

  const [reportTab, setReportTab] = useState<ReportTab>('daily');
  const [fromDate, setFromDate] = useState(getTodayISO().slice(0, 8) + '01');
  const [toDate, setToDate] = useState(getTodayISO());
  const [classFilter, setClassFilter] = useState('all');
  const [sectionFilter, setSectionFilter] = useState('all');

  const completedSessionPayments = useMemo(() => {
    return sessionPayments.filter((p) => {
      if (p.status !== 'completed') return false;
      if (classFilter !== 'all' && p.classId !== classFilter) return false;
      if (sectionFilter !== 'all') {
        const sec = sections.find((s) => s.id === sectionFilter);
        if (sec && p.sectionName !== sec.name) return false;
      }
      if (fromDate && p.paymentDate < fromDate) return false;
      if (toDate && p.paymentDate > toDate) return false;
      return true;
    });
  }, [sessionPayments, classFilter, sectionFilter, sections, fromDate, toDate]);

  const filteredTotal = useMemo(
    () => completedSessionPayments.reduce((s, p) => s + p.amountPaid, 0),
    [completedSessionPayments]
  );

  // Daily grouped
  const dailyRows = useMemo(() => {
    const map = new Map<string, { date: string; count: number; cash: number; upi: number; bank: number; cheque: number; total: number }>();
    for (const p of completedSessionPayments) {
      const row = map.get(p.paymentDate) || { date: p.paymentDate, count: 0, cash: 0, upi: 0, bank: 0, cheque: 0, total: 0 };
      row.count += 1;
      row.total += p.amountPaid;
      if (p.paymentMethod === 'Cash') row.cash += p.amountPaid;
      else if (p.paymentMethod === 'UPI') row.upi += p.amountPaid;
      else if (p.paymentMethod === 'Bank Transfer') row.bank += p.amountPaid;
      else if (p.paymentMethod === 'Cheque') row.cheque += p.amountPaid;
      map.set(p.paymentDate, row);
    }
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [completedSessionPayments]);

  // Monthly grouped (full session, ignoring narrow date filter if user switches to monthly)
  const monthlyRows = useMemo(() => {
    const map = new Map<string, { month: string; count: number; total: number }>();
    for (const p of sessionPayments.filter((x) => x.status === 'completed')) {
      if (classFilter !== 'all' && p.classId !== classFilter) continue;
      const m = p.paymentDate.slice(0, 7);
      const row = map.get(m) || { month: m, count: 0, total: 0 };
      row.count += 1;
      row.total += p.amountPaid;
      map.set(m, row);
    }
    return Array.from(map.values()).sort((a, b) => b.month.localeCompare(a.month));
  }, [sessionPayments, classFilter]);

  // Class-wise collection
  const classRows = useMemo(() => {
    return classes
      .map((cls) => {
        const clsPayments = completedSessionPayments.filter((p) => p.classId === cls.id);
        const clsStudents = sessionStudents.filter((s) => s.classId === cls.id && s.status === 'active');
        const pending = clsStudents.reduce((s, stu) => s + (studentFeeSummaries.get(stu.id)?.totalRemaining || 0), 0);
        return {
          className: cls.name,
          students: clsStudents.length,
          transactions: clsPayments.length,
          collected: clsPayments.reduce((s, p) => s + p.amountPaid, 0),
          pending,
        };
      })
      .filter((r) => r.students > 0 || r.transactions > 0);
  }, [classes, completedSessionPayments, sessionStudents, studentFeeSummaries]);

  // Payment method summary
  const methodRows = useMemo(() => {
    const methods = ['Cash', 'UPI', 'Bank Transfer', 'Cheque'] as const;
    return methods.map((method) => {
      const matched = completedSessionPayments.filter((p) => p.paymentMethod === method);
      const total = matched.reduce((s, p) => s + p.amountPaid, 0);
      return {
        method,
        count: matched.length,
        total,
        share: filteredTotal > 0 ? Math.round((total / filteredTotal) * 100) : 0,
      };
    });
  }, [completedSessionPayments, filteredTotal]);

  // Session-wise comparison across all academic sessions
  const sessionComparisonRows = useMemo(() => {
    return sessions.map((sess) => {
      const sessPays = payments.filter((p) => p.academicSessionId === sess.id && p.status === 'completed');
      return {
        sessionName: sess.name,
        period: `${sess.startDate} to ${sess.endDate}`,
        transactions: sessPays.length,
        totalCollected: sessPays.reduce((s, p) => s + p.amountPaid, 0),
        isActive: sess.isActive,
      };
    });
  }, [sessions, payments]);

  const handleExportCurrentCsv = () => {
    let csv = '';
    const slug = `${reportTab}-${activeSession?.name || 'session'}`;
    if (reportTab === 'daily') {
      csv = toCsv(
        ['Date', 'Transactions', 'Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Total Collected'],
        dailyRows.map((r) => [r.date, r.count, r.cash, r.upi, r.bank, r.cheque, r.total])
      );
    } else if (reportTab === 'monthly') {
      csv = toCsv(
        ['Month', 'Transactions', 'Total Collected'],
        monthlyRows.map((r) => [r.month, r.count, r.total])
      );
    } else if (reportTab === 'classwise') {
      csv = toCsv(
        ['Class', 'Active Students', 'Transactions', 'Collected', 'Pending Balance'],
        classRows.map((r) => [r.className, r.students, r.transactions, r.collected, r.pending])
      );
    } else if (reportTab === 'methods') {
      csv = toCsv(
        ['Payment Method', 'Transactions', 'Total Collected', 'Share (%)'],
        methodRows.map((r) => [r.method, r.count, r.total, `${r.share}%`])
      );
    } else if (reportTab === 'student-history') {
      csv = toCsv(
        ['Date', 'Receipt #', 'Transaction ID', 'Admission #', 'Student', 'Class', 'Section', 'Fee Category', 'Period', 'Method', 'Amount Paid'],
        completedSessionPayments.map((p) => [
          p.paymentDate,
          p.receiptNumber,
          p.transactionId,
          p.admissionNumber,
          p.studentName,
          p.className,
          p.sectionName,
          p.feeCategoryName,
          p.periodLabel,
          p.paymentMethod,
          p.amountPaid,
        ])
      );
    } else {
      csv = toCsv(
        ['Academic Session', 'Period', 'Transactions', 'Total Collected'],
        sessionComparisonRows.map((r) => [r.sessionName, r.period, r.transactions, r.totalCollected])
      );
    }
    downloadTextFile(`report-${slug}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Reports & Financial Analytics</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Verified totals matched strictly against completed payment transactions for Session {activeSession?.name}.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCurrentCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / PDF Report
          </button>
        </div>
      </div>

      {/* Report Selector Tabs */}
      <div className="no-print flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        {[
          { id: 'daily', label: 'Daily Collection' },
          { id: 'monthly', label: 'Monthly Collection' },
          { id: 'classwise', label: 'Class-Wise' },
          { id: 'methods', label: 'Payment Methods' },
          { id: 'student-history', label: 'Transaction Ledger' },
          { id: 'session', label: 'Academic Sessions' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setReportTab(t.id as ReportTab)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              reportTab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Filters Row */}
      {reportTab !== 'session' && (
        <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-4">
          {reportTab !== 'monthly' && (
            <>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">From Date</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">To Date</label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>
            </>
          )}
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Class</label>
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="all">All Classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Section</label>
            <select
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="all">All Sections</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>Section {s.name}</option>
              ))}
            </select>
          </div>
          <div className="ml-auto text-right">
            <p className="text-[11px] text-slate-500">Filtered Total</p>
            <p className="text-lg font-semibold font-mono tabular-nums text-[#0F2544]">
              {formatINR(filteredTotal)}
            </p>
          </div>
        </div>
      )}

      {/* Printable Report Surface */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {school?.name} — {reportTab.replace('-', ' ').toUpperCase()} REPORT
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Academic Session {activeSession?.name} · Range: {fromDate} to {toDate}
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500">Generated {getTodayISO()}</span>
        </div>

        <div className="overflow-x-auto">
          {reportTab === 'daily' && (
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3 text-right">Receipts</th>
                  <th className="px-5 py-3 text-right">Cash</th>
                  <th className="px-5 py-3 text-right">UPI</th>
                  <th className="px-5 py-3 text-right">Bank Transfer</th>
                  <th className="px-5 py-3 text-right">Cheque</th>
                  <th className="px-5 py-3 text-right">Daily Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dailyRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-xs text-slate-500">
                      No completed payments in the selected date range.
                    </td>
                  </tr>
                ) : (
                  dailyRows.map((r) => (
                    <tr key={r.date} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-mono text-xs font-medium text-slate-900">{r.date}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-600">{r.count}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-700">{formatINR(r.cash)}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-700">{formatINR(r.upi)}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-700">{formatINR(r.bank)}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-700">{formatINR(r.cheque)}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-[#0F2544]">{formatINR(r.total)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {reportTab === 'monthly' && (
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Month (YYYY-MM)</th>
                  <th className="px-5 py-3 text-right">Completed Transactions</th>
                  <th className="px-5 py-3 text-right">Total Collected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {monthlyRows.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-5 py-10 text-center text-xs text-slate-500">
                      No monthly collections recorded yet in this session.
                    </td>
                  </tr>
                ) : (
                  monthlyRows.map((r) => (
                    <tr key={r.month}>
                      <td className="px-5 py-3 font-mono font-medium text-slate-900">{r.month}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-600">{r.count}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-[#0F2544]">{formatINR(r.total)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {reportTab === 'classwise' && (
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Class</th>
                  <th className="px-5 py-3 text-right">Students</th>
                  <th className="px-5 py-3 text-right">Transactions</th>
                  <th className="px-5 py-3 text-right">Collected (Filtered)</th>
                  <th className="px-5 py-3 text-right">Session Pending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-xs text-slate-500">
                      No class-wise records found.
                    </td>
                  </tr>
                ) : (
                  classRows.map((r) => (
                    <tr key={r.className}>
                      <td className="px-5 py-3 font-medium text-slate-900">{r.className}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-600">{r.students}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-600">{r.transactions}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-emerald-700">{formatINR(r.collected)}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-amber-700">{formatINR(r.pending)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {reportTab === 'methods' && (
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Payment Method</th>
                  <th className="px-5 py-3 text-right">Transactions</th>
                  <th className="px-5 py-3 text-right">Total Received</th>
                  <th className="px-5 py-3 text-right">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {methodRows.map((r) => (
                  <tr key={r.method}>
                    <td className="px-5 py-3 font-medium text-slate-900">{r.method}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-600">{r.count}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-[#0F2544]">{formatINR(r.total)}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-600">{r.share}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportTab === 'student-history' && (
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Receipt #</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Category & Period</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {completedSessionPayments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-xs text-slate-500">
                      No transactions match these filters.
                    </td>
                  </tr>
                ) : (
                  completedSessionPayments.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{p.paymentDate}</td>
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold text-[#0F2544]">{p.receiptNumber}</td>
                      <td className="px-4 py-2.5 text-slate-900 font-medium">
                        {p.studentName} <span className="text-xs text-slate-500 font-normal">({p.className}-{p.sectionName})</span>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">{p.feeCategoryName} · {p.periodLabel}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">{p.paymentMethod}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">{formatINR(p.amountPaid)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {reportTab === 'session' && (
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Academic Session</th>
                  <th className="px-5 py-3">Date Window</th>
                  <th className="px-5 py-3 text-right">Completed Payments</th>
                  <th className="px-5 py-3 text-right">Total Collected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sessionComparisonRows.map((r) => (
                  <tr key={r.sessionName}>
                    <td className="px-5 py-3 font-medium text-slate-900">
                      {r.sessionName} {r.isActive ? <span className="text-xs text-emerald-700 font-normal">· Active</span> : null}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-slate-600">{r.period}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-600">{r.transactions}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-[#0F2544]">{formatINR(r.totalCollected)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
