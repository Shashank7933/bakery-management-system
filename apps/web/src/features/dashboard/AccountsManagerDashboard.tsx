import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowUpRight, Download, RefreshCw } from 'lucide-react';
import type {
  ExpenseRecord,
  Profile,
  Supplier,
  SupplierPayment,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

interface PnlSummary {
  revenue: number;
  bills: number;
  cash_sales: number;
  upi_sales: number;
  card_sales: number;
  voided_total: number;
  purchases: number;
  expenses: number;
  pending_expenses?: number;
  salaries: number;
  supplier_payments: number;
  net_profit: number;
}

interface BatchSpendRow {
  supplier_id: number | null;
  cost_per_unit: number | null;
  stock_movements: { quantity: number; reason: string }[];
}

interface SaleMiniRow {
  total_amount: number;
  sold_by: string | null;
  status: string;
}

function formatINR(value: number): string {
  const num = Number(value);
  const abs = Math.abs(num).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return num < 0 ? `−₹${abs}` : `₹${abs}`;
}

export function AccountsManagerDashboard() {
  const { profile } = useAuth();

  const [todayPnl, setTodayPnl] = useState<PnlSummary | null>(null);
  const [mtdPnl, setMtdPnl] = useState<PnlSummary | null>(null);
  const [pendingExpenses, setPendingExpenses] = useState<ExpenseRecord[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [batches, setBatches] = useState<BatchSpendRow[]>([]);
  const [payments, setPayments] = useState<SupplierPayment[]>([]);
  const [counterProfiles, setCounterProfiles] = useState<Profile[]>([]);
  const [mtdSales, setMtdSales] = useState<SaleMiniRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const monthStartStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const monthLabel = now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const [todayRes, mtdRes, pendRes, supRes, batRes, payRes, cmRes, salesRes] = await Promise.all([
      supabase.rpc('get_accounts_pnl_summary', { p_start: todayStr, p_end: todayStr }),
      supabase.rpc('get_accounts_pnl_summary', { p_start: monthStartStr, p_end: todayStr }),
      supabase
        .from('expenses')
        .select('*')
        .eq('approval_status', 'pending')
        .order('expense_date', { ascending: false })
        .limit(5),
      supabase.from('suppliers').select('id, name, phone').order('name'),
      supabase.from('batches').select('supplier_id, cost_per_unit, stock_movements(quantity, reason)'),
      supabase.from('supplier_payments').select('*'),
      supabase.from('profiles').select('id, full_name, role').in('role', ['counter_manager', 'manager']).order('full_name'),
      supabase
        .from('sales')
        .select('total_amount, sold_by, status')
        .gte('sold_at', `${monthStartStr}T00:00:00`),
    ]);
    const err = todayRes.error || mtdRes.error || pendRes.error || supRes.error;
    if (err) {
      setError(err.message);
    } else {
      setTodayPnl(todayRes.data as PnlSummary);
      setMtdPnl(mtdRes.data as PnlSummary);
      setPendingExpenses((pendRes.data ?? []) as ExpenseRecord[]);
      setSuppliers((supRes.data ?? []) as Supplier[]);
      setBatches((batRes.data ?? []) as unknown as BatchSpendRow[]);
      setPayments((payRes.data ?? []) as SupplierPayment[]);
      setCounterProfiles((cmRes.data ?? []) as Profile[]);
      setMtdSales((salesRes.data ?? []) as SaleMiniRow[]);
    }
    setLoading(false);
  }, [todayStr, monthStartStr]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const payables = useMemo(() => {
    const purchased = new Map<number, number>();
    for (const b of batches) {
      if (b.supplier_id === null || b.cost_per_unit === null) continue;
      const qty = b.stock_movements
        .filter((m) => m.reason === 'purchase' && m.quantity > 0)
        .reduce((s, m) => s + Number(m.quantity), 0);
      purchased.set(b.supplier_id, (purchased.get(b.supplier_id) ?? 0) + qty * Number(b.cost_per_unit));
    }
    const paid = new Map<number, number>();
    for (const p of payments) {
      paid.set(p.supplier_id, (paid.get(p.supplier_id) ?? 0) + Number(p.amount));
    }
    return suppliers.map((s) => {
      const due = Math.max(0, (purchased.get(s.id) ?? 0) - (paid.get(s.id) ?? 0));
      return { id: s.id, name: s.name, due };
    });
  }, [suppliers, batches, payments]);

  const totalSupplierDue = useMemo(
    () => payables.reduce((sum, s) => sum + s.due, 0),
    [payables],
  );

  const counterTotals = useMemo(() => {
    const cmMap = new Map<string, { id: string; name: string; bills: number; revenue: number }>();
    for (const c of counterProfiles) {
      cmMap.set(c.id, { id: c.id, name: c.full_name || 'Counter Manager', bills: 0, revenue: 0 });
    }
    for (const s of mtdSales) {
      if (s.status === 'voided' || !s.sold_by || !cmMap.has(s.sold_by)) continue;
      const entry = cmMap.get(s.sold_by)!;
      entry.bills++;
      entry.revenue += Number(s.total_amount);
    }
    return Array.from(cmMap.values()).sort((a, b) => b.revenue - a.revenue);
  }, [counterProfiles, mtdSales]);

  function exportPnlCsv() {
    if (!mtdPnl) return;
    const rows = [
      ['Period', `${monthStartStr} to ${todayStr}`],
      ['Total Sales Revenue (INR)', mtdPnl.revenue],
      ['Cash Sales', mtdPnl.cash_sales],
      ['UPI Sales', mtdPnl.upi_sales],
      ['Card Sales', mtdPnl.card_sales],
      ['Less: Ingredient Purchases', mtdPnl.purchases],
      ['Less: Approved Expenses', mtdPnl.expenses],
      ['Less: Salaries & Advances', mtdPnl.salaries],
      ['Estimated Net Profit (INR)', mtdPnl.net_profit],
    ];
    const csv = ['Line Item,Amount', ...rows.map(([k, v]) => `"${k}",${v}`)].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bakery-pnl-${todayStr.slice(0, 7)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const net = mtdPnl?.net_profit ?? 0;
  const totalOutflow = (mtdPnl?.purchases ?? 0) + (mtdPnl?.expenses ?? 0) + (mtdPnl?.salaries ?? 0);

  return (
    <div className="space-y-8 py-2">
      {/* Minimal Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-stone-400">{monthLabel}</p>
          <h1 className="text-3xl font-semibold tracking-tight text-stone-900 mt-1">
            {profile?.full_name ? `Hi, ${profile.full_name.replace(/^Demo\s+/i, '')}` : 'Accounts Overview'}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/reports"
            className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-medium px-3.5 py-2 transition-colors"
          >
            Reports <ArrowUpRight className="w-3.5 h-3.5 text-stone-400" />
          </Link>
          <button
            type="button"
            disabled={!mtdPnl}
            onClick={exportPnlCsv}
            className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white text-xs font-medium px-3.5 py-2 transition-colors"
          >
            <Download className="w-3.5 h-3.5" /> Export P&amp;L
          </button>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            title="Refresh"
            className="rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-500 p-2 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-xs text-red-800 inline-flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {/* 4 Calm Minimal KPI Tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-stone-200/80 rounded-2xl p-5">
          <p className="text-xs text-stone-400">Net Profit (MTD)</p>
          <p className={`text-2xl font-semibold tracking-tight mt-2 ${net >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
            {formatINR(net)}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            In {formatINR(mtdPnl?.revenue ?? 0)} · Out {formatINR(totalOutflow)}
          </p>
        </div>

        <Link to="/my-sales" className="bg-white border border-stone-200/80 hover:border-stone-300 rounded-2xl p-5 transition-colors">
          <p className="text-xs text-stone-400">Today&apos;s Sales</p>
          <p className="text-2xl font-semibold tracking-tight text-stone-900 mt-2">
            {formatINR(todayPnl?.revenue ?? 0)}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            {todayPnl?.bills ?? 0} bill{todayPnl?.bills === 1 ? '' : 's'} · MTD {formatINR(mtdPnl?.revenue ?? 0)}
          </p>
        </Link>

        <Link to="/expenses" className="bg-white border border-stone-200/80 hover:border-stone-300 rounded-2xl p-5 transition-colors">
          <p className="text-xs text-stone-400">Pending Expenses</p>
          <p className={`text-2xl font-semibold tracking-tight mt-2 ${pendingExpenses.length > 0 ? 'text-amber-700' : 'text-stone-900'}`}>
            {pendingExpenses.length}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            {pendingExpenses.length > 0
              ? `${formatINR(mtdPnl?.pending_expenses ?? 0)} awaiting review`
              : 'All caught up'}
          </p>
        </Link>

        <Link to="/suppliers" className="bg-white border border-stone-200/80 hover:border-stone-300 rounded-2xl p-5 transition-colors">
          <p className="text-xs text-stone-400">Supplier Dues</p>
          <p className={`text-2xl font-semibold tracking-tight mt-2 ${totalSupplierDue > 0 ? 'text-stone-900' : 'text-emerald-700'}`}>
            {formatINR(totalSupplierDue)}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            {payables.filter((p) => p.due > 0).length} vendor{payables.filter((p) => p.due > 0).length === 1 ? '' : 's'} payable
          </p>
        </Link>
      </div>

      {/* 3 Spacious Minimal Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* 1. P&L Summary */}
        <section className="bg-white border border-stone-200/80 rounded-2xl p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-stone-900">Monthly P&amp;L</h2>
              <Link to="/reports" className="text-xs text-stone-400 hover:text-stone-900 inline-flex items-center gap-0.5">
                Full <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-stone-500">Revenue</span>
                <span className="font-medium text-stone-900">{formatINR(mtdPnl?.revenue ?? 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Purchases</span>
                <span className="text-stone-600">−{formatINR(mtdPnl?.purchases ?? 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Expenses</span>
                <span className="text-stone-600">−{formatINR(mtdPnl?.expenses ?? 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Salaries</span>
                <span className="text-stone-600">−{formatINR(mtdPnl?.salaries ?? 0)}</span>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-stone-100 flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500">Net Profit</span>
            <span className={`text-lg font-semibold ${net >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
              {formatINR(net)}
            </span>
          </div>
        </section>

        {/* 2. Counter Managers (strictly counter_manager!) */}
        <section className="bg-white border border-stone-200/80 rounded-2xl p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-stone-900">Counter Sales</h2>
              <Link to="/my-sales" className="text-xs text-stone-400 hover:text-stone-900 inline-flex items-center gap-0.5">
                Monitor <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            {counterTotals.length === 0 ? (
              <p className="text-sm text-stone-400">No counter managers added yet.</p>
            ) : (
              <div className="space-y-3.5">
                {counterTotals.map((cm) => (
                  <div key={cm.id} className="flex items-center justify-between text-sm">
                    <div>
                      <p className="font-medium text-stone-900">{cm.name}</p>
                      <p className="text-[11px] text-stone-400">{cm.bills} bill{cm.bills === 1 ? '' : 's'} this month</p>
                    </div>
                    <span className="font-semibold text-stone-900">{formatINR(cm.revenue)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-stone-100 flex items-center justify-between text-xs text-stone-400">
            <span>Cash {formatINR(mtdPnl?.cash_sales ?? 0)}</span>
            <span>UPI {formatINR(mtdPnl?.upi_sales ?? 0)}</span>
            <span>Card {formatINR(mtdPnl?.card_sales ?? 0)}</span>
          </div>
        </section>

        {/* 3. Pending Approvals & Supplier Dues */}
        <section className="bg-white border border-stone-200/80 rounded-2xl p-6 flex flex-col justify-between gap-5">
          <div className="space-y-5">
            <div>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-stone-900">Expense Approvals</h2>
                <Link to="/expenses" className="text-xs text-stone-400 hover:text-stone-900 inline-flex items-center gap-0.5">
                  Ledger <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </div>
              {pendingExpenses.length === 0 ? (
                <p className="text-xs text-stone-400">No pending requests from departments.</p>
              ) : (
                <div className="space-y-2">
                  {pendingExpenses.slice(0, 3).map((e) => (
                    <div key={e.id} className="flex items-center justify-between text-xs">
                      <span className="text-stone-700 truncate pr-2">{e.title}</span>
                      <span className="font-semibold text-amber-700 whitespace-nowrap">{formatINR(e.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-stone-100">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-stone-900">Supplier Dues</h2>
                <Link to="/suppliers" className="text-xs text-stone-400 hover:text-stone-900 inline-flex items-center gap-0.5">
                  Pay <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </div>
              <div className="space-y-2 text-xs">
                {payables.map((s) => (
                  <div key={s.id} className="flex items-center justify-between">
                    <span className="text-stone-600 truncate pr-2">{s.name}</span>
                    <span className={`font-medium whitespace-nowrap ${s.due > 0 ? 'text-stone-900' : 'text-emerald-700'}`}>
                      {s.due > 0 ? formatINR(s.due) : 'Settled'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-stone-100 flex items-center gap-2">
            <Link to="/expenses" className="flex-1 text-center rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-medium py-2 transition-colors">
              + Expense
            </Link>
            <Link to="/salaries" className="flex-1 text-center rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-medium py-2 transition-colors">
              Salaries
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
