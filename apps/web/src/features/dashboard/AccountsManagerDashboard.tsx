import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Download, RefreshCw } from 'lucide-react';
import type {
  ExpenseRecord,
  Profile,
  Supplier,
  SupplierPayment,
} from '@bakery/shared';
import {
  btnIcon,
  btnPrimary,
  btnSecondary,
  LedgerCard,
  PageHeader,
  StatTile,
  TicketChip,
} from '@/components/ui/Ledger';
import { AnimatedNumber } from '@/components/ui/Motion';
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
  const abs = Math.abs(Math.round(num)).toLocaleString('en-IN');
  return num < 0 ? `−₹${abs}` : `₹${abs}`;
}

export function AccountsManagerDashboard() {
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

  const totalSupplierDue = useMemo(() => payables.reduce((sum, s) => sum + s.due, 0), [payables]);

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
  const maxBar = Math.max(1, mtdPnl?.revenue ?? 0, mtdPnl?.purchases ?? 0, mtdPnl?.expenses ?? 0, mtdPnl?.salaries ?? 0);

  return (
    <div className="space-y-6">
      <PageHeader
        meta={<span>Accounts ledger</span>}
        title={monthLabel}
        actions={
          <>
            <Link to="/reports" className={btnSecondary}>Reports</Link>
            <button type="button" disabled={!mtdPnl} onClick={exportPnlCsv} className={btnPrimary}>
              <Download className="w-4 h-4" strokeWidth={1.5} />
              Export P&amp;L
            </button>
            <button type="button" onClick={loadData} disabled={loading} title="Refresh" className={btnIcon}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.5} />
            </button>
          </>
        }
      />

      {error && (
        <div className="bg-negative-soft border border-negative/20 rounded-lg px-4 py-2.5 text-sm text-negative inline-flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} /> {error}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatTile
          label="Net profit (month to date)"
          value={<AnimatedNumber value={net} format={formatINR} />}
          meta={`In ${formatINR(mtdPnl?.revenue ?? 0)} · Out ${formatINR(totalOutflow)}`}
          tone={net >= 0 ? 'positive' : 'negative'}
        />
        <StatTile
          label="Today's sales"
          value={<AnimatedNumber value={todayPnl?.revenue ?? 0} format={formatINR} />}
          meta={`${todayPnl?.bills ?? 0} bill${todayPnl?.bills === 1 ? '' : 's'} · ${formatINR(mtdPnl?.revenue ?? 0)} month to date`}
          to="/my-sales"
        />
        <StatTile
          label="Pending expenses"
          value={<AnimatedNumber value={pendingExpenses.length} />}
          meta={pendingExpenses.length > 0 ? `${formatINR(mtdPnl?.pending_expenses ?? 0)} awaiting review` : 'All caught up'}
          tone={pendingExpenses.length > 0 ? 'warning' : 'neutral'}
          to="/expenses"
        />
        <StatTile
          label="Supplier dues"
          value={<AnimatedNumber value={totalSupplierDue} format={formatINR} />}
          meta={`${payables.filter((p) => p.due > 0).length} vendor${payables.filter((p) => p.due > 0).length === 1 ? '' : 's'} payable`}
          tone={totalSupplierDue > 0 ? 'neutral' : 'positive'}
          to="/suppliers"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-12 gap-4">
        <LedgerCard
          className="xl:col-span-4"
          title="Monthly P&L"
          actionLabel="Full report"
          actionTo="/reports"
          footer={
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-medium text-ink-secondary">Net profit</span>
              <span className={`text-lg font-medium font-mono tabular-nums ${net >= 0 ? 'text-positive' : 'text-negative'}`}>
                {formatINR(net)}
              </span>
            </div>
          }
        >
          <div className="space-y-4">
            {[
              { label: 'Revenue', amount: mtdPnl?.revenue ?? 0, bar: 'bg-accent', sign: '' },
              { label: 'Purchases', amount: mtdPnl?.purchases ?? 0, bar: 'bg-ink/25', sign: '−' },
              { label: 'Expenses', amount: mtdPnl?.expenses ?? 0, bar: 'bg-ink/20', sign: '−' },
              { label: 'Salaries', amount: mtdPnl?.salaries ?? 0, bar: 'bg-ink/15', sign: '−' },
            ].map((row) => {
              const pct = row.amount > 0 ? Math.max(2, Math.round((row.amount / maxBar) * 100)) : 0;
              return (
                <div key={row.label} className="space-y-1.5">
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="text-ink-secondary">{row.label}</span>
                    <span className="font-mono text-[13px] tabular-nums text-ink">
                      {row.amount > 0 ? `${row.sign}${formatINR(row.amount)}` : formatINR(0)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-[4px] bg-raised overflow-hidden">
                    <div className={`h-full rounded-[4px] ${row.bar}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </LedgerCard>

        <LedgerCard
          className="xl:col-span-4"
          title="Counter sales"
          actionLabel="Monitor"
          actionTo="/my-sales"
          footer={
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-ink-muted">
              <span>Cash {formatINR(mtdPnl?.cash_sales ?? 0)}</span>
              <span>UPI {formatINR(mtdPnl?.upi_sales ?? 0)}</span>
              <span>Card {formatINR(mtdPnl?.card_sales ?? 0)}</span>
            </div>
          }
        >
          {counterTotals.length === 0 ? (
            <p className="text-sm text-ink-muted">No counter managers added yet</p>
          ) : (
            <div className="divide-y divide-line">
              {counterTotals.map((cm) => (
                <div key={cm.id} className="py-2.5 flex items-center justify-between text-sm">
                  <div className="min-w-0 pr-3">
                    <p className="font-medium text-ink truncate">{cm.name}</p>
                    <p className="text-xs text-ink-muted tabular-nums">
                      {cm.bills} bill{cm.bills === 1 ? '' : 's'} this month
                    </p>
                  </div>
                  <span className="font-mono text-[13px] font-medium tabular-nums text-ink shrink-0">
                    {formatINR(cm.revenue)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </LedgerCard>

        <LedgerCard
          className="lg:col-span-2 xl:col-span-4"
          title="Approvals & dues"
          actionLabel="Ledger"
          actionTo="/expenses"
          footer={
            <div className="flex flex-wrap items-center gap-2">
              <Link to="/expenses" className={`${btnSecondary} flex-1 min-w-0`}>Expense</Link>
              <Link to="/salaries" className={`${btnSecondary} flex-1 min-w-0`}>Salaries</Link>
            </div>
          }
        >
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 gap-5 xl:gap-4">
            <div className="space-y-2">
              <p className="text-xs text-ink-muted">Expense requests</p>
              {pendingExpenses.length === 0 ? (
                <p className="text-xs text-ink-secondary">No pending requests</p>
              ) : (
                <div className="space-y-2">
                  {pendingExpenses.slice(0, 3).map((e) => (
                    <div key={e.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-ink truncate">{e.title}</span>
                      <TicketChip code={formatINR(e.amount)} tone="warning" showDot />
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="pt-4 border-t border-line md:pt-0 md:border-t-0 md:pl-5 md:border-l xl:pt-3 xl:border-t xl:pl-0 xl:border-l-0 space-y-2">
              <p className="text-xs text-ink-muted">Supplier balances</p>
              {payables.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-ink-secondary truncate">{s.name}</span>
                  <span className={`font-mono tabular-nums whitespace-nowrap ${s.due > 0 ? 'text-ink font-medium' : 'text-positive'}`}>
                    {s.due > 0 ? formatINR(s.due) : 'Settled'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </LedgerCard>
      </div>
    </div>
  );
}
