import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, RefreshCw } from 'lucide-react';
import type { DeliverySlot } from '@bakery/shared';
import {
  btnIcon,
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
  purchases: number;
  expenses: number;
  salaries: number;
  net_profit: number;
}

interface BatchSpendRow {
  supplier_id: number | null;
  cost_per_unit: number | null;
  stock_movements: { quantity: number; reason: string }[];
}

interface DeliveryMiniRow {
  status: string;
  payment_mode: string;
  cod_handed_over: boolean;
  cod_collected_amount: number;
  total_amount: number;
  delivery_date: string;
  delivery_slot: DeliverySlot;
  delivered_at: string | null;
}

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatINR(value: number): string {
  const num = Number(value);
  const abs = Math.abs(Math.round(num)).toLocaleString('en-IN');
  return num < 0 ? `−₹${abs}` : `₹${abs}`;
}

function slotDeadlineMs(deliveryDate: string, slot: DeliverySlot): number {
  const hour = slot === 'morning' ? '12:00:00' : slot === 'afternoon' ? '17:00:00' : '21:00:00';
  return new Date(`${deliveryDate}T${hour}+05:30`).getTime();
}

export function OwnerDashboard() {
  const now = new Date();
  const todayStr = localToday();
  const monthStartStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const monthLabel = now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  const [todayPnl, setTodayPnl] = useState<PnlSummary | null>(null);
  const [mtdPnl, setMtdPnl] = useState<PnlSummary | null>(null);
  const [pendingExpenses, setPendingExpenses] = useState(0);
  const [openComplaints, setOpenComplaints] = useState(0);
  const [deliveries, setDeliveries] = useState<DeliveryMiniRow[]>([]);
  const [supplierDue, setSupplierDue] = useState(0);
  const [salaryPaidCount, setSalaryPaidCount] = useState(0);
  const [teamCount, setTeamCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const payMonth = todayStr.slice(0, 7);

    const [
      todayRes,
      mtdRes,
      expPendRes,
      compRes,
      delRes,
      batRes,
      supPayRes,
      salRes,
      profRes,
    ] = await Promise.all([
      supabase.rpc('get_accounts_pnl_summary', { p_start: todayStr, p_end: todayStr }),
      supabase.rpc('get_accounts_pnl_summary', { p_start: monthStartStr, p_end: todayStr }),
      supabase.from('expenses').select('id', { count: 'exact', head: true }).eq('approval_status', 'pending'),
      supabase.from('complaints').select('id', { count: 'exact', head: true }).in('status', ['open', 'in_progress']),
      supabase
        .from('delivery_orders')
        .select('status, payment_mode, cod_handed_over, cod_collected_amount, total_amount, delivery_date, delivery_slot, delivered_at'),
      supabase.from('batches').select('supplier_id, cost_per_unit, stock_movements(quantity, reason)'),
      supabase.from('supplier_payments').select('supplier_id, amount'),
      supabase.from('salary_records').select('status').eq('pay_month', payMonth),
      supabase.from('profiles').select('id', { count: 'exact', head: true }),
    ]);

    const firstErr = todayRes.error || mtdRes.error || delRes.error;
    if (firstErr) {
      setError(firstErr.message);
      setLoading(false);
      return;
    }

    setTodayPnl(todayRes.data as PnlSummary);
    setMtdPnl(mtdRes.data as PnlSummary);
    setPendingExpenses(expPendRes.count ?? 0);
    setOpenComplaints(compRes.count ?? 0);
    setDeliveries((delRes.data ?? []) as DeliveryMiniRow[]);

    const purchasedBySup = new Map<number, number>();
    for (const b of (batRes.data ?? []) as unknown as BatchSpendRow[]) {
      if (b.supplier_id === null || b.cost_per_unit === null) continue;
      const qty = (b.stock_movements ?? [])
        .filter((m) => m.reason === 'purchase' && m.quantity > 0)
        .reduce((s, m) => s + Number(m.quantity), 0);
      purchasedBySup.set(b.supplier_id, (purchasedBySup.get(b.supplier_id) ?? 0) + qty * Number(b.cost_per_unit));
    }
    const paidBySup = new Map<number, number>();
    for (const p of (supPayRes.data ?? []) as { supplier_id: number; amount: number }[]) {
      paidBySup.set(p.supplier_id, (paidBySup.get(p.supplier_id) ?? 0) + Number(p.amount));
    }
    let dueSum = 0;
    for (const [supId, purchased] of purchasedBySup.entries()) {
      dueSum += Math.max(0, purchased - (paidBySup.get(supId) ?? 0));
    }
    setSupplierDue(dueSum);

    const sals = (salRes.data ?? []) as { status: string }[];
    setSalaryPaidCount(sals.filter((s) => s.status === 'paid').length);
    setTeamCount(profRes.count ?? 0);
    setLoading(false);
  }, [todayStr, monthStartStr]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const metrics = useMemo(() => {
    const activeDeliveries = deliveries.filter(
      (d) => d.status === 'pending' || d.status === 'packed' || d.status === 'out_for_delivery',
    ).length;
    const deliveredRows = deliveries.filter((d) => d.status === 'delivered');
    const deliveredMtdValue = deliveredRows
      .filter((d) => d.delivery_date >= monthStartStr && d.delivery_date <= todayStr)
      .reduce((s, d) => s + Number(d.total_amount), 0);
    const codPendingRows = deliveredRows.filter((d) => d.payment_mode === 'cod' && !d.cod_handed_over);
    const codPendingAmount = codPendingRows.reduce(
      (s, d) => s + Number(d.cod_collected_amount || d.total_amount),
      0,
    );
    const onTimeChecks = deliveredRows
      .filter((d) => d.delivered_at)
      .map((d) => new Date(d.delivered_at!).getTime() <= slotDeadlineMs(d.delivery_date, d.delivery_slot));
    const onTimeRate =
      onTimeChecks.length > 0
        ? Math.round((onTimeChecks.filter(Boolean).length / onTimeChecks.length) * 100)
        : null;

    const outflow = (mtdPnl?.purchases ?? 0) + (mtdPnl?.expenses ?? 0) + (mtdPnl?.salaries ?? 0);
    const openIssues = openComplaints + pendingExpenses;
    const totalInflow = mtdPnl?.revenue ?? 0;

    return {
      activeDeliveries,
      deliveredMtdValue,
      codPendingAmount,
      onTimeRate,
      outflow,
      totalInflow,
      openIssues,
    };
  }, [deliveries, monthStartStr, todayStr, mtdPnl, openComplaints, pendingExpenses]);

  const net = mtdPnl?.net_profit ?? 0;
  const maxBar = Math.max(1, mtdPnl?.revenue ?? 0, mtdPnl?.purchases ?? 0, mtdPnl?.expenses ?? 0, mtdPnl?.salaries ?? 0);

  return (
    <div className="space-y-6">
      <PageHeader
        meta={<span>Owner ledger</span>}
        title={monthLabel}
        actions={
          <>
            <Link to="/reports" className={btnSecondary}>Reports</Link>
            <Link to="/settings" className={btnSecondary}>
              Team
              <span className="font-mono text-xs text-ink-muted tabular-nums">{teamCount}</span>
            </Link>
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
          meta={`In ${formatINR(metrics.totalInflow)} · Out ${formatINR(metrics.outflow)}`}
          tone={net >= 0 ? 'positive' : 'negative'}
          to="/reports"
        />
        <StatTile
          label="Today's sales"
          value={<AnimatedNumber value={todayPnl?.revenue ?? 0} format={formatINR} />}
          meta={`${todayPnl?.bills ?? 0} bill${todayPnl?.bills === 1 ? '' : 's'} · ${formatINR(metrics.totalInflow)} month to date`}
          to="/my-sales"
        />
        <StatTile
          label="Delivery on-time"
          value={metrics.onTimeRate !== null ? `${metrics.onTimeRate}%` : '—'}
          meta={`${metrics.activeDeliveries} active · ${formatINR(metrics.codPendingAmount)} COD due`}
          tone={metrics.onTimeRate !== null && metrics.onTimeRate < 85 ? 'warning' : 'neutral'}
          to="/delivery-metrics"
        />
        <StatTile
          label="Open issues"
          value={<AnimatedNumber value={metrics.openIssues} />}
          meta={`${openComplaints} complaints · ${pendingExpenses} expenses`}
          tone={metrics.openIssues > 0 ? 'warning' : 'positive'}
          to="/complaints"
        />
      </div>

      {/* Asymmetric ledger moment: wide Money flow bar ledger + narrow Watchlist */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <LedgerCard
          className="lg:col-span-7"
          title="Profit & loss ledger (month to date)"
          actionLabel="Full report"
          actionTo="/reports"
          footer={
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-medium text-ink-secondary">Net profit</span>
              <span className={`text-xl font-medium font-mono tabular-nums ${net >= 0 ? 'text-positive' : 'text-negative'}`}>
                {formatINR(net)}
              </span>
            </div>
          }
        >
          <div className="space-y-4">
            {[
              { label: 'Sales revenue', amount: mtdPnl?.revenue ?? 0, bar: 'bg-accent', sign: '' },
              { label: 'Ingredient purchases', amount: mtdPnl?.purchases ?? 0, bar: 'bg-ink/25', sign: '−' },
              { label: 'Operating expenses', amount: mtdPnl?.expenses ?? 0, bar: 'bg-ink/20', sign: '−' },
              { label: 'Staff salaries', amount: mtdPnl?.salaries ?? 0, bar: 'bg-ink/15', sign: '−' },
            ].map((row) => {
              const pct = row.amount > 0 ? Math.max(2, Math.round((row.amount / maxBar) * 100)) : 0;
              return (
                <div key={row.label} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-4 text-sm">
                    <span className="text-ink-secondary">{row.label}</span>
                    <span className="font-mono text-[13px] font-medium tabular-nums text-ink">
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
          className="lg:col-span-5"
          title="People & escalations"
          actionLabel="Payroll"
          actionTo="/salaries"
          footer={
            <div className="flex items-center gap-2">
              <Link to="/salaries" className={`${btnSecondary} flex-1`}>Salaries</Link>
              <Link to="/complaints" className={`${btnSecondary} flex-1`}>Complaints</Link>
            </div>
          }
        >
          <div className="divide-y divide-line text-sm">
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-ink-secondary">Active team logins</span>
              <span className="font-mono tabular-nums text-ink">{teamCount}</span>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-ink-secondary">Salaries delivered</span>
              <TicketChip
                code={`${salaryPaidCount} / ${teamCount}`}
                tone={salaryPaidCount > 0 ? 'positive' : 'neutral'}
                showDot
              />
            </div>
            <Link to="/expenses" className="py-2.5 flex items-center justify-between hover:text-accent transition-colors">
              <span className="text-ink-secondary">Pending expenses</span>
              <TicketChip
                code={String(pendingExpenses)}
                tone={pendingExpenses > 0 ? 'warning' : 'neutral'}
                showDot={pendingExpenses > 0}
              />
            </Link>
            <Link to="/complaints" className="py-2.5 flex items-center justify-between hover:text-accent transition-colors">
              <span className="text-ink-secondary">Open complaints</span>
              <TicketChip
                code={String(openComplaints)}
                tone={openComplaints > 0 ? 'warning' : 'neutral'}
                showDot={openComplaints > 0}
              />
            </Link>
          </div>
        </LedgerCard>
      </div>

      {/* Bottom sales & delivery row */}
      <LedgerCard
        title="Sales & delivery summary"
        actionLabel="Sales monitor"
        actionTo="/my-sales"
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 text-sm">
          <div>
            <p className="text-xs text-ink-muted whitespace-nowrap">Counter revenue</p>
            <p className="font-mono text-lg font-medium tabular-nums text-ink mt-1">
              {formatINR(mtdPnl?.revenue ?? 0)}
            </p>
            <p className="text-xs font-mono tabular-nums text-ink-muted mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
              <span>Cash {formatINR(mtdPnl?.cash_sales ?? 0)}</span>
              <span>UPI {formatINR(mtdPnl?.upi_sales ?? 0)}</span>
              <span>Card {formatINR(mtdPnl?.card_sales ?? 0)}</span>
            </p>
          </div>
          <div>
            <p className="text-xs text-ink-muted whitespace-nowrap">Delivered value</p>
            <p className="font-mono text-lg font-medium tabular-nums text-ink mt-1">
              {formatINR(metrics.deliveredMtdValue)}
            </p>
            <Link to="/delivery-metrics" className="text-xs text-ink-muted hover:text-accent mt-1 inline-block">
              View delivery metrics
            </Link>
          </div>
          <div>
            <p className="text-xs text-ink-muted">COD pending handover</p>
            <p className={`font-mono text-lg font-medium tabular-nums mt-1 ${metrics.codPendingAmount > 0 ? 'text-warning' : 'text-positive'}`}>
              {formatINR(metrics.codPendingAmount)}
            </p>
            <Link to="/margins" className="text-xs text-ink-muted hover:text-accent mt-1 inline-block">
              View margin reports
            </Link>
          </div>
          <div>
            <p className="text-xs text-ink-muted">Supplier dues</p>
            <p className="font-mono text-lg font-medium tabular-nums text-ink mt-1">
              {formatINR(supplierDue)}
            </p>
            <p className="text-xs text-ink-muted mt-1">Balance payable</p>
          </div>
        </div>
      </LedgerCard>
    </div>
  );
}
