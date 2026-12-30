import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowUpRight, Plus, RefreshCw } from 'lucide-react';
import {
  daysUntilExpiry,
  EXPIRY_WARNING_DAYS,
  type DeliverySlot,
  type FinishedStockRow,
  type PantryRow,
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

interface DeliveryMiniRow {
  status: string;
  payment_mode: string;
  cod_handed_over: boolean;
  cod_collected_amount: number;
  total_amount: number;
  crates_out: number;
  crates_returned: number;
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
  const abs = Math.abs(num).toLocaleString('en-IN', { maximumFractionDigits: 2 });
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

export function OwnerDashboard() {
  const { profile, role } = useAuth();
  const isAdmin = role === 'admin';
  const now = new Date();
  const todayStr = localToday();
  const monthStartStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const monthLabel = now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const headingName = profile?.full_name
    ? `Hi, ${profile.full_name.replace(/^Demo\s+/i, '')}`
    : isAdmin
      ? 'Admin Overview'
      : 'Owner Overview';

  const [todayPnl, setTodayPnl] = useState<PnlSummary | null>(null);
  const [mtdPnl, setMtdPnl] = useState<PnlSummary | null>(null);
  const [pendingExpenses, setPendingExpenses] = useState(0);
  const [openComplaints, setOpenComplaints] = useState(0);
  const [deliveries, setDeliveries] = useState<DeliveryMiniRow[]>([]);
  const [supplierDue, setSupplierDue] = useState(0);
  const [salaryPaidCount, setSalaryPaidCount] = useState(0);
  const [teamCount, setTeamCount] = useState(0);

  // Admin-only operational state
  const [pantry, setPantry] = useState<PantryRow[]>([]);
  const [readyStock, setReadyStock] = useState<FinishedStockRow[]>([]);
  const [pendingBake, setPendingBake] = useState(0);
  const [pendingRecipe, setPendingRecipe] = useState(0);
  const [pendingPurchase, setPendingPurchase] = useState(0);
  const [batchesToday, setBatchesToday] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const payMonth = todayStr.slice(0, 7);

    const basePromises = [
      supabase.rpc('get_accounts_pnl_summary', { p_start: todayStr, p_end: todayStr }),
      supabase.rpc('get_accounts_pnl_summary', { p_start: monthStartStr, p_end: todayStr }),
      supabase.from('expenses').select('id', { count: 'exact', head: true }).eq('approval_status', 'pending'),
      supabase.from('complaints').select('id', { count: 'exact', head: true }).in('status', ['open', 'in_progress']),
      supabase
        .from('delivery_orders')
        .select('status, payment_mode, cod_handed_over, cod_collected_amount, total_amount, crates_out, crates_returned, delivery_date, delivery_slot, delivered_at'),
      supabase.from('batches').select('supplier_id, cost_per_unit, stock_movements(quantity, reason)'),
      supabase.from('supplier_payments').select('amount'),
      supabase.from('salary_records').select('status').eq('pay_month', payMonth),
      supabase.from('profiles').select('id', { count: 'exact', head: true }),
    ] as const;

    const adminPromises = isAdmin
      ? ([
          supabase.from('pantry').select('id, name, unit, in_stock, is_low, next_expiry'),
          supabase.rpc('get_ready_stock_summary'),
          supabase.from('bake_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending_gm'),
          supabase.from('recipe_change_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending_gm'),
          supabase.from('purchase_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending_gm'),
          supabase.from('production').select('batches_made, made_at').order('made_at', { ascending: false }).limit(50),
        ] as const)
      : null;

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
    ] = await Promise.all(basePromises);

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

    const purchasedTotal = ((batRes.data ?? []) as unknown as BatchSpendRow[]).reduce((sum, b) => {
      if (b.supplier_id === null || b.cost_per_unit === null) return sum;
      const qty = (b.stock_movements ?? [])
        .filter((m) => m.reason === 'purchase' && m.quantity > 0)
        .reduce((s, m) => s + Number(m.quantity), 0);
      return sum + qty * Number(b.cost_per_unit);
    }, 0);
    const paidTotal = ((supPayRes.data ?? []) as { amount: number }[]).reduce(
      (s, p) => s + Number(p.amount),
      0,
    );
    setSupplierDue(Math.max(0, purchasedTotal - paidTotal));

    const sals = (salRes.data ?? []) as { status: string }[];
    setSalaryPaidCount(sals.filter((s) => s.status === 'paid').length);
    setTeamCount(profRes.count ?? 0);

    if (adminPromises) {
      const [pantryRes, stockRes, bakeReqRes, recReqRes, purReqRes, prodRes] = await Promise.all(adminPromises);
      setPantry((pantryRes.data ?? []) as PantryRow[]);
      setReadyStock((stockRes.data ?? []) as FinishedStockRow[]);
      setPendingBake(bakeReqRes.count ?? 0);
      setPendingRecipe(recReqRes.count ?? 0);
      setPendingPurchase(purReqRes.count ?? 0);
      const todayProd = ((prodRes.data ?? []) as { batches_made: number; made_at: string }[])
        .filter((r) => isToday(r.made_at))
        .reduce((s, r) => s + Number(r.batches_made), 0);
      setBatchesToday(todayProd);
    }

    setLoading(false);
  }, [todayStr, monthStartStr, isAdmin]);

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

    // Admin-only metrics
    const lowStock = pantry.filter((p) => p.is_low).length;
    const expiring = pantry.filter((p) => {
      const d = daysUntilExpiry(p.next_expiry);
      return d !== null && d <= EXPIRY_WARNING_DAYS;
    }).length;
    const displayPieces = readyStock.reduce((s, r) => s + Math.max(0, Number(r.on_display)), 0);
    const adminApprovals =
      pendingBake + pendingRecipe + pendingPurchase + pendingExpenses + openComplaints + codPendingRows.length;

    return {
      activeDeliveries,
      deliveredMtdValue,
      codDueCount: codPendingRows.length,
      codPendingAmount,
      onTimeRate,
      outflow,
      openIssues,
      lowStock,
      expiring,
      displayPieces,
      adminApprovals,
    };
  }, [
    deliveries,
    monthStartStr,
    todayStr,
    mtdPnl,
    openComplaints,
    pendingExpenses,
    pantry,
    readyStock,
    pendingBake,
    pendingRecipe,
    pendingPurchase,
  ]);

  const net = mtdPnl?.net_profit ?? 0;

  return (
    <div className="space-y-8 py-2">
      {/* Calm Minimal Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-stone-400">{monthLabel}</p>
          <h1 className="text-3xl font-semibold tracking-tight text-stone-900 mt-1">{headingName}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/reports"
            className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-medium px-3.5 py-2 transition-colors"
          >
            Reports <ArrowUpRight className="w-3.5 h-3.5 text-stone-400" />
          </Link>
          <Link
            to="/settings"
            className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-medium px-3.5 py-2 transition-colors"
          >
            Team ({teamCount}) <ArrowUpRight className="w-3.5 h-3.5 text-stone-400" />
          </Link>
          {isAdmin && (
            <Link
              to="/sales"
              className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-medium px-3.5 py-2 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" /> POS Sale
            </Link>
          )}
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

      {/* 4 Pure Executive KPI Tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Link to="/reports" className="bg-white border border-stone-200/80 hover:border-stone-300 rounded-2xl p-5 transition-colors">
          <p className="text-xs text-stone-400">Net Profit (MTD)</p>
          <p className={`text-2xl font-semibold tracking-tight mt-2 ${net >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
            {formatINR(net)}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            In {formatINR(mtdPnl?.revenue ?? 0)} · Out {formatINR(metrics.outflow)}
          </p>
        </Link>

        <Link to="/my-sales" className="bg-white border border-stone-200/80 hover:border-stone-300 rounded-2xl p-5 transition-colors">
          <p className="text-xs text-stone-400">Today&apos;s Sales</p>
          <p className="text-2xl font-semibold tracking-tight text-stone-900 mt-2">
            {formatINR(todayPnl?.revenue ?? 0)}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            {todayPnl?.bills ?? 0} bill{todayPnl?.bills === 1 ? '' : 's'} · MTD {formatINR(mtdPnl?.revenue ?? 0)}
          </p>
        </Link>

        <Link to="/delivery-metrics" className="bg-white border border-stone-200/80 hover:border-stone-300 rounded-2xl p-5 transition-colors">
          <p className="text-xs text-stone-400">Delivery On-Time</p>
          <p className={`text-2xl font-semibold tracking-tight mt-2 ${metrics.onTimeRate !== null && metrics.onTimeRate < 85 ? 'text-amber-700' : 'text-stone-900'}`}>
            {metrics.onTimeRate !== null ? `${metrics.onTimeRate}%` : '—'}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            {metrics.activeDeliveries} active · {formatINR(metrics.codPendingAmount)} COD due
          </p>
        </Link>

        <Link to="/complaints" className="bg-white border border-stone-200/80 hover:border-stone-300 rounded-2xl p-5 transition-colors">
          <p className="text-xs text-stone-400">{isAdmin ? 'Action Needed' : 'Open Issues'}</p>
          <p className={`text-2xl font-semibold tracking-tight mt-2 ${(isAdmin ? metrics.adminApprovals : metrics.openIssues) > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {isAdmin ? metrics.adminApprovals : metrics.openIssues}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            {isAdmin
              ? `${metrics.lowStock} low · ${metrics.expiring} expiring`
              : `${openComplaints} complaints · ${pendingExpenses} expenses`}
          </p>
        </Link>
      </div>

      {/* 3 Spacious Minimal Columns — strictly aligned to each role's actual tabs */}
      {!isAdmin ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* 1. Money (MTD) */}
          <section className="bg-white border border-stone-200/80 rounded-2xl p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-stone-900">Money (MTD)</h2>
                <Link to="/reports" className="text-xs text-stone-400 hover:text-stone-900 inline-flex items-center gap-0.5">
                  P&amp;L <ArrowUpRight className="w-3.5 h-3.5" />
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

          {/* 2. People & Escalations */}
          <section className="bg-white border border-stone-200/80 rounded-2xl p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-stone-900">People &amp; Issues</h2>
                <Link to="/salaries" className="text-xs text-stone-400 hover:text-stone-900 inline-flex items-center gap-0.5">
                  Payroll <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </div>
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-stone-500">Team logins</span>
                  <span className="font-semibold text-stone-900">{teamCount}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-stone-500">Salaries delivered</span>
                  <span className="font-semibold text-emerald-700">{salaryPaidCount} / {teamCount}</span>
                </div>
                <Link to="/expenses" className="flex items-center justify-between hover:text-stone-950">
                  <span className="text-stone-500">Pending expenses</span>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${pendingExpenses > 0 ? 'bg-amber-100 text-amber-800' : 'bg-stone-100 text-stone-400'}`}>
                    {pendingExpenses}
                  </span>
                </Link>
                <Link to="/complaints" className="flex items-center justify-between hover:text-stone-950">
                  <span className="text-stone-500">Open complaints</span>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${openComplaints > 0 ? 'bg-amber-100 text-amber-800' : 'bg-stone-100 text-stone-400'}`}>
                    {openComplaints}
                  </span>
                </Link>
              </div>
            </div>

            <div className="pt-4 border-t border-stone-100 flex items-center gap-2">
              <Link to="/salaries" className="flex-1 text-center rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-medium py-2 transition-colors">
                Salaries
              </Link>
              <Link to="/complaints" className="flex-1 text-center rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-medium py-2 transition-colors">
                Complaints
              </Link>
            </div>
          </section>

          {/* 3. Sales & Delivery Health */}
          <section className="bg-white border border-stone-200/80 rounded-2xl p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-stone-900">Sales &amp; Delivery</h2>
                <Link to="/my-sales" className="text-xs text-stone-400 hover:text-stone-900 inline-flex items-center gap-0.5">
                  Monitor <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </div>
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-stone-500">Counter revenue (MTD)</span>
                  <span className="font-semibold text-stone-900">{formatINR(mtdPnl?.revenue ?? 0)}</span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-stone-400">
                  <span>Cash {formatINR(mtdPnl?.cash_sales ?? 0)}</span>
                  <span>UPI {formatINR(mtdPnl?.upi_sales ?? 0)}</span>
                  <span>Card {formatINR(mtdPnl?.card_sales ?? 0)}</span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-stone-100">
                  <span className="text-stone-500">Delivered value (MTD)</span>
                  <span className="font-semibold text-stone-900">{formatINR(metrics.deliveredMtdValue)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-stone-500">COD pending handover</span>
                  <span className={`font-semibold ${metrics.codPendingAmount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                    {formatINR(metrics.codPendingAmount)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-stone-500">Supplier dues</span>
                  <span className="font-medium text-stone-700">{formatINR(supplierDue)}</span>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-stone-100 flex items-center gap-2">
              <Link to="/margins" className="flex-1 text-center rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-medium py-2 transition-colors">
                Margins
              </Link>
              <Link to="/delivery-metrics" className="flex-1 text-center rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-medium py-2 transition-colors">
                Delivery
              </Link>
            </div>
          </section>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Main Admin keeps full operational approvals & pulse */}
          <section className="bg-white border border-stone-200/80 rounded-2xl p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-stone-900">Financial Snapshot</h2>
                <Link to="/reports" className="text-xs text-stone-400 hover:text-stone-900 inline-flex items-center gap-0.5">
                  P&amp;L <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </div>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between"><span className="text-stone-500">Revenue</span><span className="font-medium text-stone-900">{formatINR(mtdPnl?.revenue ?? 0)}</span></div>
                <div className="flex justify-between"><span className="text-stone-500">Purchases</span><span className="text-stone-600">−{formatINR(mtdPnl?.purchases ?? 0)}</span></div>
                <div className="flex justify-between"><span className="text-stone-500">Expenses</span><span className="text-stone-600">−{formatINR(mtdPnl?.expenses ?? 0)}</span></div>
                <div className="flex justify-between"><span className="text-stone-500">Salaries</span><span className="text-stone-600">−{formatINR(mtdPnl?.salaries ?? 0)}</span></div>
              </div>
            </div>
            <div className="pt-4 border-t border-stone-100 flex items-center justify-between">
              <span className="text-xs font-medium text-stone-500">Net Profit</span>
              <span className={`text-lg font-semibold ${net >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{formatINR(net)}</span>
            </div>
          </section>

          <section className="bg-white border border-stone-200/80 rounded-2xl p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-stone-900">Approvals &amp; Queues</h2>
                <span className="text-xs text-stone-400">{metrics.adminApprovals} open</span>
              </div>
              <div className="space-y-2.5 text-xs">
                {[
                  { label: 'Bake Requests', count: pendingBake, to: '/bake-requests' },
                  { label: 'Recipe Changes', count: pendingRecipe, to: '/recipe-approvals' },
                  { label: 'Purchase Requests', count: pendingPurchase, to: '/purchase-requests' },
                  { label: 'Expense Approvals', count: pendingExpenses, to: '/expenses' },
                  { label: 'Open Complaints', count: openComplaints, to: '/complaints' },
                  { label: 'COD Handovers', count: metrics.codDueCount, to: '/deliveries' },
                ].map((row) => (
                  <Link key={row.label} to={row.to} className="flex items-center justify-between py-1 hover:text-stone-950">
                    <span className="text-stone-600">{row.label}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${row.count > 0 ? 'bg-amber-100 text-amber-800' : 'bg-stone-100 text-stone-400'}`}>{row.count}</span>
                  </Link>
                ))}
              </div>
            </div>
            <div className="pt-4 border-t border-stone-100 flex items-center gap-2">
              <Link to="/expenses" className="flex-1 text-center rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-medium py-2">Expenses</Link>
              <Link to="/complaints" className="flex-1 text-center rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-medium py-2">Complaints</Link>
            </div>
          </section>

          <section className="bg-white border border-stone-200/80 rounded-2xl p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-stone-900">Operations Pulse</h2>
                <Link to="/display-stock" className="text-xs text-stone-400 hover:text-stone-900 inline-flex items-center gap-0.5">Display <ArrowUpRight className="w-3.5 h-3.5" /></Link>
              </div>
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between"><span className="text-stone-500">Ready on display</span><span className="font-semibold text-stone-900">{metrics.displayPieces} pcs</span></div>
                <div className="flex items-center justify-between"><span className="text-stone-500">Baked today</span><span className="font-semibold text-stone-900">{batchesToday} batches</span></div>
                <div className="flex items-center justify-between"><span className="text-stone-500">Active deliveries</span><span className="font-semibold text-stone-900">{metrics.activeDeliveries}</span></div>
                <div className="flex items-center justify-between"><span className="text-stone-500">Pantry warnings</span><span className={`font-semibold ${metrics.lowStock + metrics.expiring > 0 ? 'text-red-700' : 'text-emerald-700'}`}>{metrics.lowStock} low · {metrics.expiring} exp</span></div>
                <div className="flex items-center justify-between"><span className="text-stone-500">Supplier dues</span><span className="font-medium text-stone-700">{formatINR(supplierDue)}</span></div>
              </div>
            </div>
            <div className="pt-4 border-t border-stone-100 flex items-center gap-2">
              <Link to="/pantry" className="flex-1 text-center rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-medium py-2">Pantry</Link>
              <Link to="/salaries" className="flex-1 text-center rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-medium py-2">Salaries</Link>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
