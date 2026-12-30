import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Plus,
  RefreshCw,
  Search,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  ROLE_META,
  type ExpenseApprovalStatus,
  type ExpenseCategory,
  type ExpenseRecord,
  type FinancePaymentMethod,
  type UserRole,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { supabase } from '@/lib/supabase';

const CAT_LABELS: Record<ExpenseCategory, string> = {
  rent: 'Rent',
  electricity: 'Electricity',
  gas: 'Oven Gas / Fuel',
  packaging: 'Packaging & Boxes',
  transport: 'Transport / Delivery',
  repairs: 'Equipment Repairs',
  marketing: 'Marketing',
  misc: 'Miscellaneous',
};

const STATUS_STYLE: Record<ExpenseApprovalStatus, { label: string; style: string }> = {
  pending: { label: 'Pending Review', style: 'bg-amber-100 text-amber-900' },
  approved: { label: 'Approved', style: 'bg-emerald-100 text-emerald-900' },
  rejected: { label: 'Rejected', style: 'bg-red-100 text-red-900' },
};

function formatINR(value: number): string {
  return `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function getRoleShort(roleStr: string | null): string {
  if (!roleStr) return 'Team';
  const meta = ROLE_META[roleStr as UserRole];
  return meta?.shortLabel ?? roleStr.replace('_', ' ');
}

export function ExpensesPage() {
  const { canManageAccounts } = useAuth();
  const [rows, setRows] = useState<ExpenseRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [statusTab, setStatusTab] = useState<'all' | ExpenseApprovalStatus>('all');
  const [catFilter, setCatFilter] = useState<'all' | ExpenseCategory>('all');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 200);
  const [visibleLimit, setVisibleLimit] = useState(25);
  const [showModal, setShowModal] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState<ExpenseCategory>('packaging');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [payMethod, setPayMethod] = useState<FinancePaymentMethod>('upi');
  const [vendorName, setVendorName] = useState('');
  const [refNo, setRefNo] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('expenses')
      .select('*')
      .order('expense_date', { ascending: false })
      .order('created_at', { ascending: false });
    if (err) {
      setError(err.message);
    } else {
      setRows((data ?? []) as ExpenseRecord[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusTab !== 'all' && r.approval_status !== statusTab) return false;
      if (catFilter !== 'all' && r.category !== catFilter) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        (r.vendor_name ?? '').toLowerCase().includes(q) ||
        (r.logged_by_name ?? '').toLowerCase().includes(q) ||
        (r.reference_no ?? '').toLowerCase().includes(q)
      );
    });
  }, [rows, statusTab, catFilter, debouncedSearch]);

  const stats = useMemo(() => {
    const monthPrefix = new Date().toISOString().slice(0, 7);
    const todayPrefix = new Date().toISOString().slice(0, 10);
    let mtdApproved = 0;
    let todayApproved = 0;
    let pendingCount = 0;
    let pendingAmount = 0;
    let approvedCount = 0;
    let rejectedCount = 0;
    for (const r of rows) {
      const a = Number(r.amount);
      if (r.approval_status === 'pending') {
        pendingCount++;
        pendingAmount += a;
      } else if (r.approval_status === 'rejected') {
        rejectedCount++;
      } else {
        approvedCount++;
        if (r.expense_date.startsWith(monthPrefix)) mtdApproved += a;
        if (r.expense_date === todayPrefix) todayApproved += a;
      }
    }
    return { mtdApproved, todayApproved, pendingCount, pendingAmount, approvedCount, rejectedCount, totalCount: rows.length };
  }, [rows]);

  async function handleDecision(row: ExpenseRecord, action: 'approve' | 'reject') {
    if (!supabase || !canManageAccounts) return;
    setBusyId(row.id);
    setError(null);
    const fn = action === 'approve' ? 'approve_expense' : 'reject_expense';
    const { error: rpcErr } = await supabase.rpc(fn, { p_id: row.id, p_note: null });
    setBusyId(null);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setNotice(
      action === 'approve'
        ? `Approved "${row.title}" (${formatINR(row.amount)}) — now counted in P&L.`
        : `Rejected "${row.title}".`,
    );
    await loadData();
  }

  function exportCsv() {
    const header = ['Date', 'Status', 'Department', 'Submitted By', 'Category', 'Title', 'Vendor', 'Payment Method', 'Reference', 'Amount (INR)', 'Notes'];
    const lines = [
      header.join(','),
      ...filtered.map((r) =>
        [
          r.expense_date,
          r.approval_status.toUpperCase(),
          getRoleShort(r.submitted_by_role),
          `"${(r.logged_by_name ?? '').replace(/"/g, '""')}"`,
          CAT_LABELS[r.category],
          `"${r.title.replace(/"/g, '""')}"`,
          `"${(r.vendor_name ?? '').replace(/"/g, '""')}"`,
          r.payment_method.toUpperCase(),
          `"${(r.reference_no ?? '').replace(/"/g, '""')}"`,
          r.amount,
          `"${(r.notes ?? '').replace(/"/g, '""')}"`,
        ].join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bakery-expenses-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Amount must be greater than 0.');
      return;
    }
    setSaving(true);
    setError(null);
    const { error: insErr } = await supabase.from('expenses').insert({
      expense_date: expenseDate,
      category,
      title: title.trim(),
      amount: amt,
      payment_method: payMethod,
      vendor_name: vendorName.trim() || null,
      reference_no: refNo.trim() || null,
      notes: notes.trim() || null,
    });
    setSaving(false);
    if (insErr) {
      setError(insErr.message);
      return;
    }
    setTitle('');
    setAmount('');
    setVendorName('');
    setRefNo('');
    setNotes('');
    setShowModal(false);
    setNotice(
      canManageAccounts
        ? `Recorded approved expense "${title.trim()}" (${formatINR(amt)}).`
        : `Submitted "${title.trim()}" (${formatINR(amt)}) to Accounts Manager for approval.`,
    );
    await loadData();
  }

  return (
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900 inline-flex items-center gap-2">
            <Wallet className="w-6 h-6 text-emerald-600" />
            {canManageAccounts ? 'Daily Expenses Ledger' : 'My Department Expenses'}
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            {canManageAccounts
              ? 'Approve expenses submitted by Pantry, Kitchen, Quality, Counter & Delivery managers — only approved entries hit P&L.'
              : 'Submit operational expenses (gas, packaging, bags, repairs, transport) directly to Accounts Manager for approval.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManageAccounts && (
            <button type="button" onClick={exportCsv} disabled={filtered.length === 0} className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-40 text-stone-700 text-xs font-medium px-3 py-2">
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          )}
          <button type="button" onClick={loadData} disabled={loading} className="inline-flex items-center rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 p-2">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button type="button" onClick={() => setShowModal(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium px-3.5 py-2">
            <Plus className="w-3.5 h-3.5" /> {canManageAccounts ? 'Add Expense' : 'Submit Expense'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Pending Review</p>
          <p className={`text-2xl font-semibold mt-1 ${stats.pendingCount > 0 ? 'text-amber-700' : 'text-stone-900'}`}>
            {stats.pendingCount}
            <span className="text-xs font-normal text-stone-500 ml-1.5">{formatINR(stats.pendingAmount)}</span>
          </p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Approved Today</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{formatINR(stats.todayApproved)}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Approved This Month</p>
          <p className="text-2xl font-semibold text-emerald-700 mt-1">{formatINR(stats.mtdApproved)}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Total Entries</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{stats.totalCount}</p>
        </div>
      </div>

      {notice && (
        <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2 text-xs text-emerald-900 flex items-center justify-between">
          <span className="inline-flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-700" /> {notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-medium hover:underline">Dismiss</button>
        </div>
      )}
      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-xs text-red-800 inline-flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" /> {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 text-xs font-medium">
            {(
              [
                ['all', `All (${stats.totalCount})`],
                ['pending', `Pending (${stats.pendingCount})`],
                ['approved', `Approved (${stats.approvedCount})`],
                ['rejected', `Rejected (${stats.rejectedCount})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStatusTab(k)}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  statusTab === k ? 'bg-emerald-100 text-emerald-900' : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <select value={catFilter} onChange={(e) => setCatFilter(e.target.value as 'all' | ExpenseCategory)} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700">
            <option value="all">All Categories</option>
            {(Object.keys(CAT_LABELS) as ExpenseCategory[]).map((k) => (
              <option key={k} value={k}>{CAT_LABELS[k]}</option>
            ))}
          </select>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title, staff, vendor..." className="w-full rounded-lg border border-stone-300 bg-white pl-8 pr-3 py-1.5 text-xs" />
        </div>
      </div>

      <div className="bg-surface border border-line rounded-2xl flex-1 min-h-0 overflow-auto shadow-card">
        {loading ? (
          <TableSkeleton rows={6} />
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm text-stone-500">
              {canManageAccounts
                ? 'No expenses match this filter yet. Department managers (Pantry, Kitchen, Quality, Counter, Delivery) can submit expenses right from their portal.'
                : 'You have not submitted any expenses yet.'}
            </p>
            <button type="button" onClick={() => setShowModal(true)} className="inline-flex items-center gap-1 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium px-3.5 py-2">
              <Plus className="w-3.5 h-3.5" /> {canManageAccounts ? 'Add first expense' : 'Submit first expense'}
            </button>
          </div>
        ) : (
          <table className="w-full text-xs text-left">
            <thead className="bg-stone-50 border-b border-stone-200 text-stone-500 sticky top-0 z-10">
              <tr>
                <th className="px-3 py-2.5 font-medium whitespace-nowrap">Date</th>
                <th className="px-3 py-2.5 font-medium min-w-[180px]">Expense</th>
                <th className="px-2.5 py-2.5 font-medium whitespace-nowrap">Dept / by</th>
                <th className="px-2.5 py-2.5 font-medium whitespace-nowrap">Category</th>
                <th className="px-2.5 py-2.5 font-medium whitespace-nowrap">Status</th>
                <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Amount</th>
                {canManageAccounts && <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filtered.slice(0, visibleLimit).map((r) => {
                const st = STATUS_STYLE[r.approval_status];
                return (
                  <tr key={r.id} className="hover:bg-stone-50">
                    <td className="px-3 py-2.5 text-stone-600 whitespace-nowrap font-mono">{r.expense_date}</td>
                    <td className="px-3 py-2.5 min-w-[180px]">
                      <p className="font-medium text-stone-900 leading-snug">{r.title}</p>
                      <p className="text-xs text-stone-500">
                        {r.vendor_name ?? '—'}{r.reference_no ? ` · ${r.reference_no}` : ''} · {r.payment_method.toUpperCase()}
                      </p>
                    </td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap">
                      <span className="ticket-chip">
                        {getRoleShort(r.submitted_by_role)}
                      </span>
                      <p className="text-xs text-stone-500 mt-0.5 truncate max-w-[130px]">{r.logged_by_name ?? '—'}</p>
                    </td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-md bg-stone-100 text-stone-700 font-medium whitespace-nowrap">
                        {CAT_LABELS[r.category]}
                      </span>
                    </td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${st.style}`}>
                        {st.label}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-medium text-stone-900 whitespace-nowrap">
                      {formatINR(r.amount)}
                    </td>
                    {canManageAccounts && (
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {r.approval_status === 'pending' ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busyId === r.id}
                              onClick={() => handleDecision(r, 'approve')}
                              className="inline-flex items-center gap-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-medium px-2 py-1"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Approve
                            </button>
                            <button
                              type="button"
                              disabled={busyId === r.id}
                              onClick={() => handleDecision(r, 'reject')}
                              className="inline-flex items-center rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-50 text-red-700 p-1"
                              title="Reject"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-stone-400">—</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {!loading && filtered.length > visibleLimit && (
          <div className="px-4 py-3 border-t border-line flex items-center justify-between gap-3 bg-sidebar/50">
            <span className="text-xs text-ink-muted font-mono tabular-nums">
              Showing {visibleLimit} of {filtered.length}
            </span>
            <button
              type="button"
              onClick={() => setVisibleLimit((prev) => prev + 25)}
              className="h-8 px-3.5 rounded-lg border border-line-strong bg-surface hover:bg-raised text-xs font-medium text-ink ledger-press"
            >
              Load more
            </button>
          </div>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-md shadow-modal overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <div>
                <h2 className="font-semibold text-stone-900">
                  {canManageAccounts ? 'Add Expense' : 'Submit Department Expense'}
                </h2>
                {!canManageAccounts && (
                  <p className="text-xs text-stone-500">Sent to Accounts Manager for approval.</p>
                )}
              </div>
              <button type="button" onClick={() => setShowModal(false)} className="text-stone-400 hover:text-stone-700"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Date</label>
                  <input type="date" required value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Category</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)} className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm">
                    {(Object.keys(CAT_LABELS) as ExpenseCategory[]).map((k) => (
                      <option key={k} value={k}>{CAT_LABELS[k]}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Description / Title</label>
                <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Commercial LPG Cylinder Refill" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Amount (₹)</label>
                  <input type="number" required min="0.01" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Payment method</label>
                  <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as FinancePaymentMethod)} className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm">
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                    <option value="bank">Bank Transfer</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input type="text" value={vendorName} onChange={(e) => setVendorName(e.target.value)} placeholder="Vendor (optional)" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                <input type="text" value={refNo} onChange={(e) => setRefNo(e.target.value)} placeholder="Bill / Receipt #" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
              </div>
              <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowModal(false)} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700">Cancel</button>
                <button type="submit" disabled={saving} className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-sm font-medium disabled:opacity-50">
                  {saving ? 'Saving...' : canManageAccounts ? 'Save Expense' : 'Send to Accounts'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
