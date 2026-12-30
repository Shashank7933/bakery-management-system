import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Plus, RefreshCw } from 'lucide-react';
import {
  daysUntilExpiry,
  EXPIRY_WARNING_DAYS,
  type DeliverySlot,
  type FinishedStockRow,
  type PantryRow,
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

interface SecuritySnapshot {
  total_tables: number;
  rls_enabled_tables: number;
  total_views: number;
  invoker_views: number;
  anon_exposed_functions: number;
  trigger_exposed_functions: number;
  total_policies: number;
  demo_accounts_count: number;
  role_counts: Record<string, number>;
}

interface PnlSummary {
  revenue: number;
  bills: number;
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

function isToday(iso: string): boolean {
  const d = new Date(iso);
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

function slotDeadlineMs(deliveryDate: string, slot: DeliverySlot): number {
  const hour = slot === 'morning' ? '12:00:00' : slot === 'afternoon' ? '17:00:00' : '21:00:00';
  return new Date(`${deliveryDate}T${hour}+05:30`).getTime();
}

export function AdminDashboard() {
  const now = new Date();
  const todayStr = localToday();
  const monthStartStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const monthLabel = now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  const [sec, setSec] = useState<SecuritySnapshot | null>(null);
  const [todayPnl, setTodayPnl] = useState<PnlSummary | null>(null);
  const [mtdPnl, setMtdPnl] = useState<PnlSummary | null>(null);
  const [pantry, setPantry] = useState<PantryRow[]>([]);
  const [readyStock, setReadyStock] = useState<FinishedStockRow[]>([]);
  const [pendingBake, setPendingBake] = useState(0);
  const [pendingRecipe, setPendingRecipe] = useState(0);
  const [pendingPurchase, setPendingPurchase] = useState(0);
  const [pendingExpenses, setPendingExpenses] = useState(0);
  const [openComplaints, setOpenComplaints] = useState(0);
  const [deliveries, setDeliveries] = useState<DeliveryMiniRow[]>([]);
  const [batchesToday, setBatchesToday] = useState(0);
  const [qaChecksToday, setQaChecksToday] = useState(0);
  const [qaFailsToday, setQaFailsToday] = useState(0);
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
      secRes,
      todayRes,
      mtdRes,
      pantryRes,
      stockRes,
      bakeReqRes,
      recReqRes,
      purReqRes,
      expPendRes,
      compRes,
      delRes,
      prodRes,
      hygRes,
      batRes,
      supPayRes,
      salRes,
      profRes,
    ] = await Promise.all([
      supabase.rpc('get_admin_security_snapshot'),
      supabase.rpc('get_accounts_pnl_summary', { p_start: todayStr, p_end: todayStr }),
      supabase.rpc('get_accounts_pnl_summary', { p_start: monthStartStr, p_end: todayStr }),
      supabase.from('pantry').select('id, name, unit, in_stock, is_low, next_expiry'),
      supabase.rpc('get_ready_stock_summary'),
      supabase.from('bake_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending_gm'),
      supabase.from('recipe_change_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending_gm'),
      supabase.from('purchase_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending_gm'),
      supabase.from('expenses').select('id', { count: 'exact', head: true }).eq('approval_status', 'pending'),
      supabase.from('complaints').select('id', { count: 'exact', head: true }).in('status', ['open', 'in_progress']),
      supabase.from('delivery_orders').select('status, payment_mode, cod_handed_over, delivery_date, delivery_slot, delivered_at'),
      supabase.from('production').select('batches_made, made_at').order('made_at', { ascending: false }).limit(50),
      supabase.from('hygiene_checks').select('status').eq('check_date', todayStr),
      supabase.from('batches').select('supplier_id, cost_per_unit, stock_movements(quantity, reason)'),
      supabase.from('supplier_payments').select('supplier_id, amount'),
      supabase.from('salary_records').select('status').eq('pay_month', payMonth),
      supabase.from('profiles').select('id', { count: 'exact', head: true }),
    ]);

    const firstErr = secRes.error || todayRes.error || mtdRes.error || pantryRes.error || stockRes.error;
    if (firstErr) {
      setError(firstErr.message);
      setLoading(false);
      return;
    }

    setSec(secRes.data as SecuritySnapshot);
    setTodayPnl(todayRes.data as PnlSummary);
    setMtdPnl(mtdRes.data as PnlSummary);
    setPantry((pantryRes.data ?? []) as PantryRow[]);
    setReadyStock((stockRes.data ?? []) as FinishedStockRow[]);
    setPendingBake(bakeReqRes.count ?? 0);
    setPendingRecipe(recReqRes.count ?? 0);
    setPendingPurchase(purReqRes.count ?? 0);
    setPendingExpenses(expPendRes.count ?? 0);
    setOpenComplaints(compRes.count ?? 0);
    setDeliveries((delRes.data ?? []) as DeliveryMiniRow[]);

    const todayProd = ((prodRes.data ?? []) as { batches_made: number; made_at: string }[])
      .filter((r) => isToday(r.made_at))
      .reduce((s, r) => s + Number(r.batches_made), 0);
    setBatchesToday(todayProd);

    const hygRows = (hygRes.data ?? []) as { status: string }[];
    setQaChecksToday(hygRows.length);
    setQaFailsToday(hygRows.filter((r) => r.status === 'fail').length);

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
    const lowStock = pantry.filter((p) => p.is_low).length;
    const expiring = pantry.filter((p) => {
      const d = daysUntilExpiry(p.next_expiry);
      return d !== null && d <= EXPIRY_WARNING_DAYS;
    }).length;
    const displayPieces = readyStock.reduce((s, r) => s + Math.max(0, Number(r.on_display)), 0);
    const activeDeliveries = deliveries.filter(
      (d) => d.status === 'pending' || d.status === 'packed' || d.status === 'out_for_delivery',
    ).length;
    const deliveredRows = deliveries.filter((d) => d.status === 'delivered');
    const codDueCount = deliveredRows.filter((d) => d.payment_mode === 'cod' && !d.cod_handed_over).length;
    const onTimeChecks = deliveredRows
      .filter((d) => d.delivered_at)
      .map((d) => new Date(d.delivered_at!).getTime() <= slotDeadlineMs(d.delivery_date, d.delivery_slot));
    const onTimeRate =
      onTimeChecks.length > 0
        ? Math.round((onTimeChecks.filter(Boolean).length / onTimeChecks.length) * 100)
        : null;

    const totalApprovals =
      pendingBake + pendingRecipe + pendingPurchase + pendingExpenses + openComplaints + codDueCount;
    const outflow = (mtdPnl?.purchases ?? 0) + (mtdPnl?.expenses ?? 0) + (mtdPnl?.salaries ?? 0);
    const rlsHealthy = sec ? sec.rls_enabled_tables === sec.total_tables : true;
    const viewsHealthy = sec ? sec.invoker_views === sec.total_views : true;
    const exposureCount = sec ? sec.anon_exposed_functions + sec.trigger_exposed_functions : 0;

    return {
      lowStock,
      expiring,
      displayPieces,
      activeDeliveries,
      codDueCount,
      onTimeRate,
      totalApprovals,
      outflow,
      rlsHealthy,
      viewsHealthy,
      exposureCount,
    };
  }, [pantry, readyStock, deliveries, pendingBake, pendingRecipe, pendingPurchase, pendingExpenses, openComplaints, mtdPnl, sec]);

  const net = mtdPnl?.net_profit ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        meta={<span>System &amp; operations · {monthLabel}</span>}
        title="Admin console"
        actions={
          <>
            <Link to="/reports" className={btnSecondary}>Reports</Link>
            <Link to="/settings" className={btnSecondary}>
              Team
              <span className="font-mono text-xs text-ink-muted tabular-nums">{teamCount}</span>
            </Link>
            <Link to="/sales" className={btnPrimary}>
              <Plus className="w-4 h-4" strokeWidth={1.5} />
              POS sale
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
          label="RLS coverage"
          value={sec ? `${sec.rls_enabled_tables} / ${sec.total_tables}` : '—'}
          meta={sec ? `${sec.total_policies} active policies` : 'Checking tables'}
          tone={metrics.rlsHealthy ? 'positive' : 'negative'}
        />
        <StatTile
          label="Function exposure"
          value={sec ? String(metrics.exposureCount) : '—'}
          meta={sec ? `${sec.invoker_views} / ${sec.total_views} invoker views` : 'Checking RPCs'}
          tone={metrics.exposureCount === 0 ? 'positive' : 'negative'}
        />
        <StatTile
          label="Action needed"
          value={<AnimatedNumber value={metrics.totalApprovals} />}
          meta={metrics.totalApprovals > 0 ? 'Pending queues & issues' : 'All queues clear'}
          tone={metrics.totalApprovals > 0 ? 'warning' : 'positive'}
          to="/bake-requests"
        />
        <StatTile
          label="Net profit (month to date)"
          value={<AnimatedNumber value={net} format={formatINR} />}
          meta={`In ${formatINR(mtdPnl?.revenue ?? 0)} · Out ${formatINR(metrics.outflow)}`}
          tone={net >= 0 ? 'positive' : 'negative'}
          to="/reports"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <LedgerCard
          title="Live security status"
          actionLabel="Roles"
          actionTo="/settings"
          footer={
            <div className="flex items-center gap-2">
              <Link to="/settings" className={`${btnSecondary} flex-1`}>Team &amp; roles</Link>
              <Link to="/compliance" className={`${btnSecondary} flex-1`}>FSSAI docs</Link>
            </div>
          }
        >
          <div className="divide-y divide-line text-sm">
            <div className="h-10 flex items-center justify-between gap-3">
              <span className="text-ink-secondary whitespace-nowrap">RLS-protected tables</span>
              <span className={`font-mono text-[13px] tabular-nums whitespace-nowrap ${metrics.rlsHealthy ? 'text-positive' : 'text-negative'}`}>
                {sec ? `${sec.rls_enabled_tables} / ${sec.total_tables}` : '—'}
              </span>
            </div>
            <div className="h-10 flex items-center justify-between gap-3">
              <span className="text-ink-secondary whitespace-nowrap">Security-invoker views</span>
              <span className={`font-mono text-[13px] tabular-nums whitespace-nowrap ${metrics.viewsHealthy ? 'text-positive' : 'text-negative'}`}>
                {sec ? `${sec.invoker_views} / ${sec.total_views}` : '—'}
              </span>
            </div>
            <div className="h-10 flex items-center justify-between gap-3">
              <span className="text-ink-secondary whitespace-nowrap">Anon / public RPCs</span>
              <span className={`font-mono text-[13px] tabular-nums whitespace-nowrap ${(sec?.anon_exposed_functions ?? 0) === 0 ? 'text-positive' : 'text-negative'}`}>
                {sec?.anon_exposed_functions ?? 0}
              </span>
            </div>
            <div className="h-10 flex items-center justify-between gap-3">
              <span className="text-ink-secondary whitespace-nowrap">Exposed trigger functions</span>
              <span className={`font-mono text-[13px] tabular-nums whitespace-nowrap ${(sec?.trigger_exposed_functions ?? 0) === 0 ? 'text-positive' : 'text-negative'}`}>
                {sec?.trigger_exposed_functions ?? 0}
              </span>
            </div>
            <div className="h-10 flex items-center justify-between gap-3">
              <span className="text-ink-secondary whitespace-nowrap">Active RLS policies</span>
              <span className="font-mono text-[13px] tabular-nums whitespace-nowrap text-ink">{sec?.total_policies ?? '—'}</span>
            </div>
            <div className="h-10 flex items-center justify-between gap-3">
              <span className="text-ink-secondary whitespace-nowrap">Demo accounts</span>
              <TicketChip
                code={String(sec?.demo_accounts_count ?? 0)}
                tone={(sec?.demo_accounts_count ?? 0) > 0 ? 'warning' : 'positive'}
                showDot
              />
            </div>
          </div>
        </LedgerCard>

        <LedgerCard
          title="Approvals & queues"
          meta={`${metrics.totalApprovals} open`}
          footer={
            <div className="flex items-center gap-2">
              <Link to="/expenses" className={`${btnSecondary} flex-1`}>Expenses</Link>
              <Link to="/complaints" className={`${btnSecondary} flex-1`}>Complaints</Link>
            </div>
          }
        >
          <div className="divide-y divide-line text-sm">
            {[
              { label: 'Bake requests', count: pendingBake, to: '/bake-requests' },
              { label: 'Recipe changes', count: pendingRecipe, to: '/recipe-approvals' },
              { label: 'Purchase requests', count: pendingPurchase, to: '/purchase-requests' },
              { label: 'Expense approvals', count: pendingExpenses, to: '/expenses' },
              { label: 'Open complaints', count: openComplaints, to: '/complaints' },
              { label: 'COD handovers', count: metrics.codDueCount, to: '/deliveries' },
            ].map((row) => (
              <Link
                key={row.label}
                to={row.to}
                className="h-10 flex items-center justify-between gap-3 hover:text-accent transition-colors"
              >
                <span className="text-ink-secondary whitespace-nowrap">{row.label}</span>
                <TicketChip
                  code={String(row.count)}
                  tone={row.count > 0 ? 'warning' : 'neutral'}
                  showDot={row.count > 0}
                />
              </Link>
            ))}
          </div>
        </LedgerCard>

        <LedgerCard
          title="Operations & finance"
          actionLabel="P&L"
          actionTo="/reports"
          footer={
            <div className="flex items-center gap-2">
              <Link to="/pantry" className={`${btnSecondary} flex-1`}>Pantry</Link>
              <Link to="/salaries" className={`${btnSecondary} flex-1`}>Salaries</Link>
            </div>
          }
        >
          <div className="divide-y divide-line text-sm">
            <div className="h-10 flex items-center justify-between gap-3">
              <span className="text-ink-secondary whitespace-nowrap">Today&apos;s sales</span>
              <span className="font-mono text-[13px] tabular-nums whitespace-nowrap text-ink">
                {formatINR(todayPnl?.revenue ?? 0)} ({todayPnl?.bills ?? 0})
              </span>
            </div>
            <div className="h-10 flex items-center justify-between gap-3">
              <span className="text-ink-secondary whitespace-nowrap">Ready stock</span>
              <span className="font-mono text-[13px] tabular-nums whitespace-nowrap text-ink">{metrics.displayPieces} pcs</span>
            </div>
            <div className="h-10 flex items-center justify-between gap-3">
              <span className="text-ink-secondary whitespace-nowrap">Baked today</span>
              <span className="font-mono text-[13px] tabular-nums whitespace-nowrap text-ink">{batchesToday} batches</span>
            </div>
            <div className="h-10 flex items-center justify-between gap-3">
              <span className="text-ink-secondary whitespace-nowrap">Deliveries</span>
              <span className="font-mono text-[13px] tabular-nums whitespace-nowrap text-ink">
                {metrics.activeDeliveries} active{metrics.onTimeRate !== null ? ` · ${metrics.onTimeRate}%` : ''}
              </span>
            </div>
            <div className="h-10 flex items-center justify-between gap-3">
              <span className="text-ink-secondary whitespace-nowrap">Pantry</span>
              <span
                title={`${metrics.lowStock} low stock · ${metrics.expiring} expiring · ${qaChecksToday} QA checks today`}
                className={`font-mono text-[13px] tabular-nums whitespace-nowrap ${metrics.lowStock + metrics.expiring + qaFailsToday > 0 ? 'text-negative' : 'text-positive'}`}
              >
                {metrics.lowStock} low · {metrics.expiring} exp · {qaChecksToday} QA
              </span>
            </div>
            <div className="h-10 flex items-center justify-between gap-3">
              <span className="text-ink-secondary whitespace-nowrap">Dues &amp; pay</span>
              <span className="font-mono text-[13px] tabular-nums whitespace-nowrap text-ink">
                {formatINR(supplierDue)} · {salaryPaidCount}/{teamCount}
              </span>
            </div>
          </div>
        </LedgerCard>
      </div>
    </div>
  );
}
