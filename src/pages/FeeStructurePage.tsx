import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Copy, Check, ShieldAlert } from 'lucide-react';
import { useSchoolData } from '../context/SchoolDataContext';
import { formatINR, getTodayISO } from '../lib/validation';
import type { FeeFrequency } from '../types/models';
import { ConfirmDialog } from '../components/ConfirmDialog';

const FREQUENCIES: Array<{ value: FeeFrequency; label: string; multiplier: number }> = [
  { value: 'monthly', label: 'Monthly (12/yr)', multiplier: 12 },
  { value: 'quarterly', label: 'Quarterly (4/yr)', multiplier: 4 },
  { value: 'half-yearly', label: 'Half-Yearly (2/yr)', multiplier: 2 },
  { value: 'yearly', label: 'Yearly (1/yr)', multiplier: 1 },
  { value: 'one-time', label: 'One-Time', multiplier: 1 },
];

export const FeeStructurePage: React.FC = () => {
  const {
    activeSession,
    classes,
    feeCategories,
    sessionFeeStructures,
    saveFeeCategory,
    removeFeeCategory,
    saveFeeStructure,
    pushToast,
  } = useSchoolData();

  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.id || '');
  const [viewMode, setViewMode] = useState<'configure' | 'overview' | 'categories'>('configure');
  const [copySourceClassId, setCopySourceClassId] = useState('');

  // Draft values for active class
  const [draftAmounts, setDraftAmounts] = useState<Record<string, string>>({});
  const [draftFreqs, setDraftFreqs] = useState<Record<string, FeeFrequency>>({});
  const [draftDates, setDraftDates] = useState<Record<string, string>>({});
  const [draftEnabled, setDraftEnabled] = useState<Record<string, boolean>>({});
  const [savingCatId, setSavingCatId] = useState<string | null>(null);

  // New Category Form
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [newCatFreq, setNewCatFreq] = useState<FeeFrequency>('monthly');
  const [deleteCatId, setDeleteCatId] = useState<string | null>(null);

  const activeClassId = selectedClassId || classes[0]?.id || '';
  const activeClass = classes.find((c) => c.id === activeClassId);

  const classStructureMap = useMemo(() => {
    const map = new Map<string, typeof sessionFeeStructures[number]>();
    for (const fs of sessionFeeStructures) {
      if (fs.classId === activeClassId) {
        map.set(fs.feeCategoryId, fs);
      }
    }
    return map;
  }, [sessionFeeStructures, activeClassId]);

  const handleSelectClass = (cid: string) => {
    setSelectedClassId(cid);
    setDraftAmounts({});
    setDraftFreqs({});
    setDraftDates({});
    setDraftEnabled({});
  };

  const handleSaveRow = async (catId: string) => {
    const existing = classStructureMap.get(catId);
    const cat = feeCategories.find((c) => c.id === catId);
    if (!cat || !activeClassId) return;

    const amountStr = draftAmounts[catId] ?? (existing ? String(existing.amount) : '0');
    const amount = Number(amountStr);
    if (!Number.isFinite(amount) || amount < 0) {
      pushToast('error', 'Invalid Amount', 'Fee amount must be 0 or greater.');
      return;
    }

    const frequency = draftFreqs[catId] ?? existing?.frequency ?? cat.defaultFrequency;
    const effectiveDate = draftDates[catId] ?? existing?.effectiveDate ?? getTodayISO();
    const enabled = draftEnabled[catId] ?? existing?.enabled ?? true;

    setSavingCatId(catId);
    try {
      await saveFeeStructure({
        id: existing?.id,
        classId: activeClassId,
        feeCategoryId: catId,
        amount,
        frequency,
        effectiveDate,
        enabled,
      });
    } catch (err) {
      pushToast('error', 'Save Failed', err instanceof Error ? err.message : 'Unable to save fee structure.');
    } finally {
      setSavingCatId(null);
    }
  };

  const handleCopyFromClass = async () => {
    if (!copySourceClassId || !activeClassId || copySourceClassId === activeClassId) return;
    const sourceRules = sessionFeeStructures.filter((fs) => fs.classId === copySourceClassId);
    if (sourceRules.length === 0) {
      pushToast('info', 'Nothing to Copy', 'The selected source class has no configured fee rules yet.');
      return;
    }
    for (const rule of sourceRules) {
      await saveFeeStructure({
        classId: activeClassId,
        feeCategoryId: rule.feeCategoryId,
        amount: rule.amount,
        frequency: rule.frequency,
        effectiveDate: getTodayISO(),
        enabled: rule.enabled,
      });
    }
    setCopySourceClassId('');
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      await saveFeeCategory({
        name: newCatName,
        description: newCatDesc,
        defaultFrequency: newCatFreq,
      });
      setNewCatName('');
      setNewCatDesc('');
    } catch (err) {
      pushToast('error', 'Could Not Add Category', err instanceof Error ? err.message : 'Error');
    }
  };

  const handleConfirmDeleteCategory = async () => {
    if (!deleteCatId) return;
    try {
      await removeFeeCategory(deleteCatId);
      setDeleteCatId(null);
    } catch (err) {
      pushToast('error', 'Cannot Delete Category', err instanceof Error ? err.message : 'Category is in use.');
      setDeleteCatId(null);
    }
  };

  // Compute annual estimate for active class
  const activeClassAnnualEstimate = useMemo(() => {
    let total = 0;
    for (const cat of feeCategories) {
      const existing = classStructureMap.get(cat.id);
      const enabled = draftEnabled[cat.id] ?? existing?.enabled ?? false;
      if (!enabled) continue;
      const amt = Number(draftAmounts[cat.id] ?? existing?.amount ?? 0);
      const freq = draftFreqs[cat.id] ?? existing?.frequency ?? cat.defaultFrequency;
      const mult = FREQUENCIES.find((f) => f.value === freq)?.multiplier || 1;
      total += amt * mult;
    }
    return total;
  }, [feeCategories, classStructureMap, draftAmounts, draftFreqs, draftEnabled]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Dynamic Fee Structure</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Configure class-wise fees for Academic Session {activeSession?.name}.
          </p>
        </div>

        {/* Segmented Control */}
        <div className="flex items-center p-1 bg-slate-200/70 rounded-lg self-start">
          {[
            { id: 'configure', label: 'Class Configuration' },
            { id: 'overview', label: 'Complete Schedule' },
            { id: 'categories', label: 'Fee Categories' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setViewMode(tab.id as typeof viewMode)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === tab.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Historical Integrity Callout */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex items-start gap-3 text-xs text-slate-600">
        <ShieldAlert className="w-4 h-4 text-[#0F2544] shrink-0 mt-0.5" />
        <p>
          <strong className="text-slate-900">Historical Fee Protection:</strong> Updating fee amounts or frequencies affects only newly billed periods. Previously collected payments, frozen student obligations, and issued receipts remain strictly unchanged.
        </p>
      </div>

      {/* TAB 1: CLASS-WISE CONFIGURATION */}
      {viewMode === 'configure' && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Class Selector List */}
          <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
              <p className="text-xs font-semibold text-slate-700">Select Class ({classes.length})</p>
            </div>
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {classes.map((cls) => {
                const count = sessionFeeStructures.filter((fs) => fs.classId === cls.id && fs.enabled && fs.amount > 0).length;
                const selected = cls.id === activeClassId;
                return (
                  <button
                    key={cls.id}
                    type="button"
                    onClick={() => handleSelectClass(cls.id)}
                    className={`w-full px-4 py-2.5 text-left flex items-center justify-between text-sm transition-colors ${
                      selected ? 'bg-[#0F2544] text-white font-medium' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{cls.name}</span>
                    <span className={`text-xs font-mono tabular-nums ${selected ? 'text-sky-200' : 'text-slate-400'}`}>
                      {count} active
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Class Fee Table */}
          <div className="lg:col-span-9 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {activeClass?.name || 'Class'} — Session {activeSession?.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Estimated annual total per student:{' '}
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatINR(activeClassAnnualEstimate)}
                  </span>
                </p>
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Copy fee structure from another class"
                  value={copySourceClassId}
                  onChange={(e) => setCopySourceClassId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
                >
                  <option value="">Copy from class...</option>
                  {classes
                    .filter((c) => c.id !== activeClassId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!copySourceClassId}
                  onClick={handleCopyFromClass}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                    <th className="px-5 py-3">Enable</th>
                    <th className="px-5 py-3">Fee Category</th>
                    <th className="px-5 py-3">Amount (₹)</th>
                    <th className="px-5 py-3">Frequency</th>
                    <th className="px-5 py-3">Effective Date</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {feeCategories.map((cat) => {
                    const existing = classStructureMap.get(cat.id);
                    const isEnabled = draftEnabled[cat.id] ?? existing?.enabled ?? false;
                    const amountVal = draftAmounts[cat.id] ?? (existing ? String(existing.amount) : '');
                    const freqVal = draftFreqs[cat.id] ?? existing?.frequency ?? cat.defaultFrequency;
                    const dateVal = draftDates[cat.id] ?? existing?.effectiveDate ?? getTodayISO();

                    return (
                      <tr key={cat.id} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3.5">
                          <input
                            type="checkbox"
                            checked={isEnabled}
                            onChange={(e) =>
                              setDraftEnabled((prev) => ({ ...prev, [cat.id]: e.target.checked }))
                            }
                            className="w-4 h-4 rounded border-slate-300 text-[#0F2544] focus:ring-[#0F2544]"
                          />
                        </td>
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-slate-900">{cat.name}</p>
                          {cat.description && <p className="text-xs text-slate-500">{cat.description}</p>}
                        </td>
                        <td className="px-5 py-3.5">
                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={amountVal}
                            onChange={(e) => {
                              setDraftAmounts((prev) => ({ ...prev, [cat.id]: e.target.value }));
                              if (!isEnabled && Number(e.target.value) > 0) {
                                setDraftEnabled((prev) => ({ ...prev, [cat.id]: true }));
                              }
                            }}
                            placeholder="0"
                            className="w-28 px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                          />
                        </td>
                        <td className="px-5 py-3.5">
                          <select
                            value={freqVal}
                            onChange={(e) =>
                              setDraftFreqs((prev) => ({ ...prev, [cat.id]: e.target.value as FeeFrequency }))
                            }
                            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0F2544]"
                          >
                            {FREQUENCIES.map((f) => (
                              <option key={f.value} value={f.value}>
                                {f.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-5 py-3.5">
                          <input
                            type="date"
                            value={dateVal}
                            onChange={(e) =>
                              setDraftDates((prev) => ({ ...prev, [cat.id]: e.target.value }))
                            }
                            className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                          />
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            type="button"
                            disabled={savingCatId === cat.id}
                            onClick={() => handleSaveRow(cat.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" />
                            {savingCatId === cat.id ? 'Saving...' : 'Save'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: COMPLETE MATRIX OVERVIEW */}
      {viewMode === 'overview' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              Complete School Fee Structure — Session {activeSession?.name}
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Class</th>
                  {feeCategories.map((cat) => (
                    <th key={cat.id} className="px-4 py-3 text-right whitespace-nowrap">
                      {cat.name}
                    </th>
                  ))}
                  <th className="px-5 py-3 text-right">Est. Annual Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classes.map((cls) => {
                  let annualTotal = 0;
                  return (
                    <tr key={cls.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-medium text-slate-900 whitespace-nowrap">{cls.name}</td>
                      {feeCategories.map((cat) => {
                        const rule = sessionFeeStructures.find(
                          (fs) => fs.classId === cls.id && fs.feeCategoryId === cat.id && fs.enabled
                        );
                        if (rule) {
                          const mult = FREQUENCIES.find((f) => f.value === rule.frequency)?.multiplier || 1;
                          annualTotal += rule.amount * mult;
                        }
                        return (
                          <td key={cat.id} className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                            {rule && rule.amount > 0 ? (
                              <div>
                                <span className="text-slate-900 font-medium">{formatINR(rule.amount)}</span>
                                <span className="block text-[10px] text-slate-400">{rule.frequency}</span>
                              </div>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-[#0F2544]">
                        {formatINR(annualTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: FEE CATEGORIES MANAGEMENT */}
      {viewMode === 'categories' && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
            <h3 className="text-base font-semibold text-slate-900">Add New Fee Category</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Create custom categories such as Computer Lab Fee, Exam Fee, Hostel Fee, or Library Fee.
            </p>
            <form onSubmit={handleAddCategory} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category Name *</label>
                <input
                  type="text"
                  required
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="e.g. Exam Fee"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Default Payment Frequency</label>
                <select
                  value={newCatFreq}
                  onChange={(e) => setNewCatFreq(e.target.value as FeeFrequency)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0F2544]"
                >
                  {FREQUENCIES.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <input
                  type="text"
                  value={newCatDesc}
                  onChange={(e) => setNewCatDesc(e.target.value)}
                  placeholder="Optional note for staff"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2544]"
                />
              </div>
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F2544] hover:bg-[#173560] rounded-lg"
              >
                <Plus className="w-4 h-4" />
                Add Fee Category
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Configured Fee Categories ({feeCategories.length})</h3>
            </div>
            <div className="divide-y divide-slate-100">
              {feeCategories.map((cat) => (
                <div key={cat.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{cat.name}</p>
                    <p className="text-xs text-slate-500">
                      Default: {cat.defaultFrequency} {cat.description ? `· ${cat.description}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteCatId(cat.id)}
                    className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                    title="Delete Fee Category"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!deleteCatId}
        title="Delete Fee Category?"
        description="This category will only be deleted if it is not referenced by any class fee structure or historical payment transaction."
        confirmLabel="Delete Category"
        variant="danger"
        onConfirm={handleConfirmDeleteCategory}
        onCancel={() => setDeleteCatId(null)}
      />
    </div>
  );
};
