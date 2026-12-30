import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  RefreshCw,
  RotateCcw,
  Users,
  X,
} from 'lucide-react';
import { ROLE_META, type Profile, type SalaryRecord, type SalaryStatus } from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

type FilterTab = 'all' | 'pending' | 'delivered';

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function localCurrentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatINR(value: number): string {
  return `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function methodLabel(method: 'cash' | 'upi' | 'bank'): string {
  if (method === 'upi') return 'UPI';
  if (method === 'cash') return 'Cash';
  return 'Bank';
}

export function SalariesPage() {
  const { canManageAccounts } = useAuth();
  const [payMonth, setPayMonth] = useState(localCurrentMonth);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [records, setRecords] = useState<SalaryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; undoProfile?: Profile; undoPrevStatus?: SalaryStatus } | null>(null);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const [editingProfile, setEditingProfile] = useState<Profile | null>(null);
  const [baseSalary, setBaseSalary] = useState('0');
  const [advances, setAdvances] = useState('0');
  const [bonus, setBonus] = useState('0');
  const [deductions, setDeductions] = useState('0');
  const [status, setStatus] = useState<SalaryStatus>('pending');
  const [paidOn, setPaidOn] = useState(localToday);
  const [payMethod, setPayMethod] = useState<'cash' | 'upi' | 'bank'>('bank');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const [profRes, salRes] = await Promise.all([
      supabase.from('profiles').select('id, full_name, role').order('full_name'),
      supabase.from('salary_records').select('*').eq('pay_month', payMonth),
    ]);
    const err = profRes.error || salRes.error;
    if (err) {
      setError(err.message);
    } else {
      setProfiles((profRes.data ?? []) as Profile[]);
      setRecords((salRes.data ?? []) as SalaryRecord[]);
    }
    setLoading(false);
  }, [payMonth]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const recordMap = useMemo(() => {
    const m = new Map<string, SalaryRecord>();
    for (const r of records) m.set(r.profile_id, r);
    return m;
  }, [records]);

  const stats = useMemo(() => {
    let totalGross = 0;
    let totalDelivered = 0;
    let totalDue = 0;
    let deliveredCount = 0;
    for (const r of records) {
      const net = Math.max(0, Number(r.base_salary) + Number(r.bonus) - Number(r.deductions));
      const adv = Number(r.advances_paid);
      totalGross += net;
      if (r.status === 'paid') {
        deliveredCount++;
        totalDelivered += net;
      } else {
        totalDelivered += adv;
        totalDue += Math.max(0, net - adv);
      }
    }
    const pendingCount = profiles.length - deliveredCount;
    return { totalGross, totalDelivered, totalDue, deliveredCount, pendingCount };
  }, [records, profiles.length]);

  const pendingReadyRows = useMemo(() => {
    return profiles
      .map((p) => ({ profile: p, record: recordMap.get(p.id) }))
      .filter(({ record }) => {
        if (!record || record.status === 'paid') return false;
        const net = Math.max(0, Number(record.base_salary) + Number(record.bonus) - Number(record.deductions));
        return net > 0;
      });
  }, [profiles, recordMap]);

  const filteredProfiles = useMemo(() => {
    if (filter === 'delivered') {
      return profiles.filter((p) => recordMap.get(p.id)?.status === 'paid');
    }
    if (filter === 'pending') {
      return profiles.filter((p) => recordMap.get(p.id)?.status !== 'paid');
    }
    return profiles;
  }, [profiles, recordMap, filter]);

  function openEditor(p: Profile) {
    const ex = recordMap.get(p.id);
    setEditingProfile(p);
    setBaseSalary(String(ex?.base_salary ?? 0));
    setAdvances(String(ex?.advances_paid ?? 0));
    setBonus(String(ex?.bonus ?? 0));
    setDeductions(String(ex?.deductions ?? 0));
    setStatus(ex?.status ?? 'pending');
    setPaidOn(ex?.paid_on ?? localToday());
    setPayMethod(ex?.payment_method ?? 'bank');
    setNotes(ex?.notes ?? '');
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !editingProfile) return;
    setSaving(true);
    setError(null);
    const { error: upErr } = await supabase.from('salary_records').upsert(
      {
        profile_id: editingProfile.id,
        staff_name: editingProfile.full_name ?? 'Staff',
        pay_month: payMonth,
        base_salary: Math.max(0, Number(baseSalary) || 0),
        advances_paid: Math.max(0, Number(advances) || 0),
        bonus: Math.max(0, Number(bonus) || 0),
        deductions: Math.max(0, Number(deductions) || 0),
        status,
        paid_on: status === 'paid' ? (paidOn || localToday()) : null,
        payment_method: payMethod,
        notes: notes.trim() || null,
      },
      { onConflict: 'profile_id,pay_month' },
    );
    setSaving(false);
    if (upErr) {
      setError(upErr.message);
      return;
    }
    setEditingProfile(null);
    setNotice({
      text: `Saved ${payMonth} payroll for ${editingProfile.full_name ?? 'staff'}${status === 'paid' ? ' — marked delivered.' : '.'}`,
    });
    await loadData();
  }

  async function handleMarkDelivered(p: Profile) {
    if (!supabase) return;
    const r = recordMap.get(p.id);
    if (!r) return;
    setBusyId(p.id);
    setError(null);
    const prevStatus = r.status;
    const deliveredDate = localToday();
    const { error: upErr } = await supabase
      .from('salary_records')
      .update({ status: 'paid', paid_on: deliveredDate })
      .eq('id', r.id);
    setBusyId(null);
    if (upErr) {
      setError(upErr.message);
      return;
    }
    const net = Math.max(0, Number(r.base_salary) + Number(r.bonus) - Number(r.deductions));
    setNotice({
      text: `Marked ${p.full_name ?? 'staff'}'s salary (${formatINR(net)}) as delivered on ${formatShortDate(deliveredDate)} via ${methodLabel(r.payment_method)}.`,
      undoProfile: p,
      undoPrevStatus: prevStatus,
    });
    await loadData();
  }

  async function handleRevertDelivered(p: Profile, targetStatus?: SalaryStatus) {
    if (!supabase) return;
    const r = recordMap.get(p.id);
    if (!r) return;
    setBusyId(p.id);
    setError(null);
    const nextStatus: SalaryStatus =
      targetStatus && targetStatus !== 'paid'
        ? targetStatus
        : Number(r.advances_paid) > 0
          ? 'partial'
          : 'pending';
    const { error: upErr } = await supabase
      .from('salary_records')
      .update({ status: nextStatus, paid_on: null })
      .eq('id', r.id);
    setBusyId(null);
    if (upErr) {
      setError(upErr.message);
      return;
    }
    setNotice({ text: `Reverted ${p.full_name ?? 'staff'}'s salary back to ${nextStatus}.` });
    await loadData();
  }

  async function handleMarkAllDelivered() {
    if (!supabase || pendingReadyRows.length === 0) return;
    setMarkingAll(true);
    setError(null);
    const ids = pendingReadyRows.map((x) => x.record!.id);
    const deliveredDate = localToday();
    const { error: upErr } = await supabase
      .from('salary_records')
      .update({ status: 'paid', paid_on: deliveredDate })
      .in('id', ids);
    setMarkingAll(false);
    if (upErr) {
      setError(upErr.message);
      return;
    }
    setNotice({
      text: `Marked ${ids.length} salar${ids.length === 1 ? 'y' : 'ies'} as delivered on ${formatShortDate(deliveredDate)}.`,
    });
    await loadData();
  }

  function exportCsv() {
    const header = ['Month', 'Staff', 'Role', 'Base', 'Bonus', 'Deductions', 'Advances Paid', 'Balance Due', 'Delivery Status', 'Delivered On', 'Method'];
    const lines = [
      header.join(','),
      ...profiles.map((p) => {
        const r = recordMap.get(p.id);
        const net = r ? Math.max(0, Number(r.base_salary) + Number(r.bonus) - Number(r.deductions)) : 0;
        const adv = r ? Number(r.advances_paid) : 0;
        const due = r?.status === 'paid' ? 0 : Math.max(0, net - adv);
        const label = r?.status === 'paid' ? 'delivered' : r?.status === 'partial' ? 'partial' : r ? 'pending' : 'not_set';
        return [
          payMonth,
          `"${(p.full_name ?? 'Staff').replace(/"/g, '""')}"`,
          ROLE_META[p.role]?.shortLabel ?? p.role,
          r?.base_salary ?? 0,
          r?.bonus ?? 0,
          r?.deductions ?? 0,
          adv,
          due,
          label,
          r?.paid_on ?? '',
          r?.payment_method ?? '',
        ].join(',');
      }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bakery-payroll-${payMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const editorNet = Math.max(0, (Number(baseSalary) || 0) + (Number(bonus) || 0) - (Number(deductions) || 0));
  const editorBalance = status === 'paid' ? 0 : Math.max(0, editorNet - (Number(advances) || 0));

  return (
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900 inline-flex items-center gap-2">
            <Users className="w-6 h-6 text-emerald-600" />
            Staff Salaries &amp; Advances
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Set monthly pay and mark each salary as delivered once paid out.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={payMonth}
            onChange={(e) => setPayMonth(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-800"
          />
          <button type="button" onClick={exportCsv} className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 text-xs font-medium px-3 py-2">
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button type="button" onClick={loadData} disabled={loading} className="inline-flex items-center rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 p-2">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Monthly Payroll ({payMonth})</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{formatINR(stats.totalGross)}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Delivered / Paid Out</p>
          <p className="text-2xl font-semibold text-emerald-700 mt-1">{formatINR(stats.totalDelivered)}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Balance Due</p>
          <p className={`text-2xl font-semibold mt-1 ${stats.totalDue > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>{formatINR(stats.totalDue)}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Salaries Delivered</p>
          <p className="text-2xl font-semibold text-emerald-700 mt-1">{stats.deliveredCount} / {profiles.length}</p>
        </div>
      </div>

      {/* Filter Pills + Bulk Action */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="inline-flex items-center gap-1 bg-stone-100 p-1 rounded-xl">
          {(
            [
              { id: 'all', label: `All (${profiles.length})` },
              { id: 'pending', label: `Pending (${stats.pendingCount})` },
              { id: 'delivered', label: `Delivered (${stats.deliveredCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                filter === tab.id
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {canManageAccounts && pendingReadyRows.length > 0 && (
          <button
            type="button"
            disabled={markingAll}
            onClick={handleMarkAllDelivered}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-medium px-3 py-1.5 transition-colors"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {markingAll ? 'Marking...' : `Mark All Set Delivered (${pendingReadyRows.length})`}
          </button>
        )}
      </div>

      {notice && (
        <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2 text-xs text-emerald-900 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            {notice.text}
          </span>
          <div className="flex items-center gap-3 shrink-0">
            {notice.undoProfile && (
              <button
                type="button"
                onClick={() => handleRevertDelivered(notice.undoProfile!, notice.undoPrevStatus)}
                className="font-semibold underline hover:text-emerald-700"
              >
                Undo
              </button>
            )}
            <button type="button" onClick={() => setNotice(null)} className="font-medium hover:underline">
              Dismiss
            </button>
          </div>
        </div>
      )}
      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-xs text-red-800 inline-flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" /> {error}
        </div>
      )}

      <div className="bg-white border border-stone-200 rounded-2xl flex-1 min-h-0 overflow-y-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-stone-50 border-b border-stone-200 text-stone-500 sticky top-0">
            <tr>
              <th className="px-4 py-3 font-medium">Employee</th>
              <th className="px-3 py-3 font-medium text-right">Payable</th>
              <th className="px-3 py-3 font-medium text-right">Advances</th>
              <th className="px-3 py-3 font-medium text-right">Balance Due</th>
              <th className="px-3 py-3 font-medium">Delivery Status</th>
              <th className="px-4 py-3 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {filteredProfiles.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-stone-400">
                  {filter === 'delivered' ? 'No salaries marked delivered yet for this month.' : 'No staff records in this view.'}
                </td>
              </tr>
            ) : (
              filteredProfiles.map((p) => {
                const r = recordMap.get(p.id);
                const net = r ? Math.max(0, Number(r.base_salary) + Number(r.bonus) - Number(r.deductions)) : 0;
                const adv = r ? Number(r.advances_paid) : 0;
                const due = r?.status === 'paid' ? 0 : Math.max(0, net - adv);
                const isDelivered = r?.status === 'paid';
                const canQuickDeliver = Boolean(r && !isDelivered && net > 0);
                const isBusy = busyId === p.id;
                const hasAdjustment = Boolean(r && (Number(r.bonus) > 0 || Number(r.deductions) > 0));

                return (
                  <tr key={p.id} className={isDelivered ? 'bg-emerald-50/30 hover:bg-emerald-50/50' : 'hover:bg-stone-50'}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-stone-900">{p.full_name ?? 'Unnamed'}</p>
                      <p className="text-[11px] text-stone-500">{ROLE_META[p.role]?.label ?? p.role}</p>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <p className="font-medium text-stone-900">{formatINR(net)}</p>
                      {hasAdjustment && r && (
                        <p className="text-[10px] text-stone-400">
                          {formatINR(Number(r.base_salary))}
                          {Number(r.bonus) > 0 ? ` +${formatINR(Number(r.bonus))}` : ''}
                          {Number(r.deductions) > 0 ? ` −${formatINR(Number(r.deductions))}` : ''}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right text-sky-700">{formatINR(adv)}</td>
                    <td className="px-3 py-3 text-right font-semibold text-stone-900">
                      {isDelivered ? (
                        <span className="text-emerald-700 font-medium">₹0</span>
                      ) : (
                        formatINR(due)
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {isDelivered && r ? (
                        <div className="space-y-0.5" title={r.updated_by_name ? `Marked by ${r.updated_by_name}` : undefined}>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                            <Check className="w-3 h-3" /> Delivered
                          </span>
                          <p className="text-[10px] text-stone-500 pl-0.5">
                            {formatShortDate(r.paid_on) || 'Paid'} · {methodLabel(r.payment_method)}
                          </p>
                        </div>
                      ) : r?.status === 'partial' ? (
                        <div className="space-y-0.5">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-100 text-sky-800">
                            Partial
                          </span>
                          <p className="text-[10px] text-stone-400 pl-0.5">{methodLabel(r.payment_method)}</p>
                        </div>
                      ) : r ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800">
                          Pending
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-stone-100 text-stone-500">
                          Not Set
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canManageAccounts && (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {canQuickDeliver && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleMarkDelivered(p)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-2.5 py-1 text-[11px] font-medium transition-colors"
                            >
                              <Check className="w-3 h-3" />
                              {isBusy ? 'Saving...' : 'Mark Delivered'}
                            </button>
                          )}
                          {isDelivered && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRevertDelivered(p)}
                              title="Undo delivered status"
                              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 disabled:opacity-50 px-2 py-1 text-[11px] font-medium text-stone-600 transition-colors"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Undo
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditor(p)}
                            className="rounded-lg border border-stone-300 bg-white hover:bg-stone-100 px-3 py-1 text-[11px] font-medium text-stone-800"
                          >
                            {r ? 'Edit' : 'Set Salary'}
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

      {editingProfile && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-md shadow-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h2 className="font-semibold text-stone-900">
                Payroll ({payMonth}) — {editingProfile.full_name}
              </h2>
              <button type="button" onClick={() => setEditingProfile(null)} className="text-stone-400 hover:text-stone-700"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Base Salary (₹)</label>
                  <input type="number" min="0" step="any" value={baseSalary} onChange={(e) => setBaseSalary(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Bonus (₹)</label>
                  <input type="number" min="0" step="any" value={bonus} onChange={(e) => setBonus(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Advances Paid (₹)</label>
                  <input type="number" min="0" step="any" value={advances} onChange={(e) => setAdvances(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Deductions (₹)</label>
                  <input type="number" min="0" step="any" value={deductions} onChange={(e) => setDeductions(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Delivery Status</label>
                  <select value={status} onChange={(e) => setStatus(e.target.value as SalaryStatus)} className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm">
                    <option value="pending">Pending</option>
                    <option value="partial">Partial (Advance)</option>
                    <option value="paid">Delivered (Paid in Full)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Method</label>
                  <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as 'cash' | 'upi' | 'bank')} className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm">
                    <option value="bank">Bank Transfer</option>
                    <option value="upi">UPI</option>
                    <option value="cash">Cash</option>
                  </select>
                </div>
              </div>
              {status === 'paid' && (
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Delivered On</label>
                  <input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
              )}
              <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />

              <div className="rounded-xl bg-stone-50 border border-stone-200 px-3.5 py-2.5 flex items-center justify-between text-xs">
                <span className="text-stone-500">
                  Net Payable: <strong className="text-stone-800">{formatINR(editorNet)}</strong>
                </span>
                <span className={status === 'paid' ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                  {status === 'paid' ? 'Delivered (₹0 due)' : `Due: ${formatINR(editorBalance)}`}
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setEditingProfile(null)} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700">Cancel</button>
                <button type="submit" disabled={saving} className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-sm font-medium disabled:opacity-50">
                  {saving ? 'Saving...' : status === 'paid' ? 'Save & Mark Delivered' : 'Save Payroll'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
