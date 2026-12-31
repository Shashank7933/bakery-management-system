import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Download,
  Flame,
  IndianRupee,
  Printer,
  RefreshCw,
  ShoppingBag,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import {
  formatQuantity,
  ROLE_META,
  type ExpenseCategory,
  type ExpenseRecord,
  type IngredientUnit,
  type MovementReason,
  type ProductCategory,
  type Profile,
  type SalaryRecord,
  type UserRole,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { SlidingTabs } from '@/components/ui/Motion';
import { supabase } from '@/lib/supabase';

type RangeKey = 'today' | '7d' | '30d' | 'month' | 'all' | 'custom';
type ReportTab = 'pnl' | 'sales' | 'production' | 'expenses' | 'waste';

interface ProductionReportRow {
  id: number;
  product_id: number;
  batches_made: number;
  made_at: string;
  products: {
    name: string;
    category: ProductCategory;
    yield_pieces: number | null;
  } | null;
}

interface MovementReportRow {
  id: number;
  quantity: number;
  reason: MovementReason;
  note: string | null;
  created_at: string;
  batches: {
    cost_per_unit: number | null;
    ingredients: {
      id: number;
      name: string;
      unit: IngredientUnit;
    } | null;
  } | null;
}

interface SaleReportRow {
  id: number;
  payment_method: 'cash' | 'upi' | 'card';
  total_amount: number;
  discount: number;
  status: string;
  sold_at: string;
  sold_by: string | null;
  sale_items: {
    product_id: number;
    quantity: number;
    line_total: number;
    products: { name: string; category: ProductCategory } | null;
  }[];
}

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

const EXP_CAT_LABELS: Record<ExpenseCategory, string> = {
  rent: 'Rent',
  electricity: 'Electricity',
  gas: 'Oven Gas / Fuel',
  packaging: 'Packaging & Boxes',
  transport: 'Transport / Delivery',
  repairs: 'Equipment Repairs',
  marketing: 'Marketing',
  misc: 'Miscellaneous',
};

function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getBounds(range: RangeKey, customStart: string, customEnd: string): { start: string; end: string; unbounded: boolean } {
  const now = new Date();
  const today = toDateKey(now);
  if (range === 'today') return { start: today, end: today, unbounded: false };
  if (range === '7d') {
    const d = new Date(now);
    d.setDate(d.getDate() - 6);
    return { start: toDateKey(d), end: today, unbounded: false };
  }
  if (range === '30d') {
    const d = new Date(now);
    d.setDate(d.getDate() - 29);
    return { start: toDateKey(d), end: today, unbounded: false };
  }
  if (range === 'month') {
    return { start: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`, end: today, unbounded: false };
  }
  if (range === 'custom') {
    return { start: customStart || '2020-01-01', end: customEnd || today, unbounded: false };
  }
  return { start: '2020-01-01', end: today, unbounded: true };
}

function isoInBounds(iso: string, start: string, end: string, unbounded: boolean): boolean {
  if (unbounded) return true;
  const key = toDateKey(new Date(iso));
  return key >= start && key <= end;
}

function dateInBounds(dateStr: string, start: string, end: string, unbounded: boolean): boolean {
  if (unbounded) return true;
  return dateStr >= start && dateStr <= end;
}

function formatINR(value: number): string {
  return `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function csvCell(val: string | number): string {
  const s = String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function downloadCsv(filename: string, lines: string[]) {
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function getRoleShort(roleStr: string | null): string {
  if (!roleStr) return 'Team';
  return ROLE_META[roleStr as UserRole]?.shortLabel ?? roleStr.replace('_', ' ');
}

export function ReportsPage() {
  const { canManageAccounts, canViewSales } = useAuth();
  const [tab, setTab] = useState<ReportTab>(canManageAccounts ? 'pnl' : canViewSales ? 'sales' : 'production');
  const [tabDir, setTabDir] = useState<'left' | 'right'>('right');
  const [range, setRange] = useState<RangeKey>('month');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return toDateKey(d);
  });
  const [customEnd, setCustomEnd] = useState(() => toDateKey(new Date()));

  const [production, setProduction] = useState<ProductionReportRow[]>([]);
  const [movements, setMovements] = useState<MovementReportRow[]>([]);
  const [sales, setSales] = useState<SaleReportRow[]>([]);
  const [cashiers, setCashiers] = useState<Profile[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [salaries, setSalaries] = useState<SalaryRecord[]>([]);
  const [pnl, setPnl] = useState<PnlSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const bounds = useMemo(() => getBounds(range, customStart, customEnd), [range, customStart, customEnd]);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [prodRes, moveRes, salesRes, profRes, expRes, salRes, pnlRes] = await Promise.all([
      supabase
        .from('production')
        .select('id, product_id, batches_made, made_at, products(name, category, yield_pieces)')
        .order('made_at', { ascending: false })
        .limit(800),
      supabase
        .from('stock_movements')
        .select('id, quantity, reason, note, created_at, batches(cost_per_unit, ingredients(id, name, unit))')
        .order('created_at', { ascending: false })
        .limit(1500),
      canViewSales
        ? supabase
            .from('sales')
            .select('id, payment_method, total_amount, discount, status, sold_at, sold_by, sale_items(product_id, quantity, line_total, products(name, category))')
            .order('sold_at', { ascending: false })
            .limit(800)
        : Promise.resolve({ data: [], error: null }),
      canViewSales
        ? supabase.from('profiles').select('id, full_name, role').in('role', ['counter_manager', 'manager']).order('full_name')
        : Promise.resolve({ data: [], error: null }),
      canManageAccounts
        ? supabase.from('expenses').select('*').order('expense_date', { ascending: false }).limit(500)
        : Promise.resolve({ data: [], error: null }),
      canManageAccounts
        ? supabase.from('salary_records').select('*').order('pay_month', { ascending: false }).limit(300)
        : Promise.resolve({ data: [], error: null }),
      canManageAccounts
        ? supabase.rpc('get_accounts_pnl_summary', { p_start: bounds.start, p_end: bounds.end })
        : Promise.resolve({ data: null, error: null }),
    ]);

    const firstError = prodRes.error || moveRes.error || salesRes.error || expRes.error || salRes.error || pnlRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      setProduction((prodRes.data ?? []) as unknown as ProductionReportRow[]);
      setMovements((moveRes.data ?? []) as unknown as MovementReportRow[]);
      setSales((salesRes.data ?? []) as unknown as SaleReportRow[]);
      setCashiers((profRes.data ?? []) as Profile[]);
      setExpenses((expRes.data ?? []) as ExpenseRecord[]);
      setSalaries((salRes.data ?? []) as SalaryRecord[]);
      setPnl((pnlRes.data as PnlSummary) ?? null);
    }
    setLoading(false);
  }, [canManageAccounts, canViewSales, bounds.start, bounds.end]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredProd = useMemo(
    () => production.filter((p) => isoInBounds(p.made_at, bounds.start, bounds.end, bounds.unbounded)),
    [production, bounds],
  );
  const filteredMoves = useMemo(
    () => movements.filter((m) => isoInBounds(m.created_at, bounds.start, bounds.end, bounds.unbounded)),
    [movements, bounds],
  );
  const filteredSales = useMemo(
    () => sales.filter((s) => isoInBounds(s.sold_at, bounds.start, bounds.end, bounds.unbounded)),
    [sales, bounds],
  );
  const filteredExpenses = useMemo(
    () => expenses.filter((e) => dateInBounds(e.expense_date, bounds.start, bounds.end, bounds.unbounded)),
    [expenses, bounds],
  );
  const filteredSalaries = useMemo(() => {
    if (bounds.unbounded) return salaries;
    const ms = bounds.start.slice(0, 7);
    const me = bounds.end.slice(0, 7);
    return salaries.filter((s) => s.pay_month >= ms && s.pay_month <= me);
  }, [salaries, bounds]);

  // Production & Ingredient Usage & Waste Cost
  const prodStats = useMemo(() => {
    let totalBatches = 0;
    let totalPieces = 0;
    const byProduct = new Map<string, { batches: number; pieces: number; category: ProductCategory }>();
    for (const p of filteredProd) {
      const name = p.products?.name ?? 'Unknown';
      const batches = Number(p.batches_made);
      const pieces = p.products?.yield_pieces ? Math.round(batches * p.products.yield_pieces) : 0;
      totalBatches += batches;
      totalPieces += pieces;
      const prev = byProduct.get(name) ?? { batches: 0, pieces: 0, category: p.products?.category ?? 'bread' };
      prev.batches += batches;
      prev.pieces += pieces;
      byProduct.set(name, prev);
    }

    let purchaseSpend = 0;
    let wasteCount = 0;
    let wasteCost = 0;
    const byIng = new Map<string, { unit: IngredientUnit; purchased: number; used: number; wasted: number; adjusted: number }>();
    const wasteByIng = new Map<string, { unit: IngredientUnit; qty: number; cost: number }>();

    for (const m of filteredMoves) {
      const ing = m.batches?.ingredients;
      const qty = Number(m.quantity);
      const cpu = m.batches?.cost_per_unit !== null && m.batches?.cost_per_unit !== undefined ? Number(m.batches.cost_per_unit) : 0;
      if (m.reason === 'purchase' && qty > 0) purchaseSpend += qty * cpu;
      if (m.reason === 'waste') {
        wasteCount++;
        const absQ = Math.abs(qty);
        wasteCost += absQ * cpu;
        if (ing) {
          const w = wasteByIng.get(ing.name) ?? { unit: ing.unit, qty: 0, cost: 0 };
          w.qty += absQ;
          w.cost += absQ * cpu;
          wasteByIng.set(ing.name, w);
        }
      }
      if (!ing) continue;
      const entry = byIng.get(ing.name) ?? { unit: ing.unit, purchased: 0, used: 0, wasted: 0, adjusted: 0 };
      if (m.reason === 'purchase' && qty > 0) entry.purchased += qty;
      if (m.reason === 'production' && qty < 0) entry.used += Math.abs(qty);
      if (m.reason === 'waste' && qty < 0) entry.wasted += Math.abs(qty);
      if (m.reason === 'correction') entry.adjusted += qty;
      byIng.set(ing.name, entry);
    }

    const productRows = [...byProduct.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.pieces - a.pieces);
    const usageRows = [...byIng.entries()]
      .map(([name, v]) => ({ name, ...v }))
      .filter((r) => r.used > 0 || r.wasted > 0 || r.purchased > 0 || r.adjusted !== 0)
      .sort((a, b) => b.used - a.used || b.wasted - a.wasted || b.purchased - a.purchased);
    const wasteRankRows = [...wasteByIng.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.cost - a.cost || b.qty - a.qty);
    const wasteAndCorrections = filteredMoves.filter((m) => m.reason === 'waste' || m.reason === 'correction');

    return { totalBatches, totalPieces, purchaseSpend, wasteCount, wasteCost, productRows, usageRows, wasteRankRows, wasteAndCorrections };
  }, [filteredProd, filteredMoves]);

  // Sales & Sell-Through + Counter Manager Ranking
  const salesStats = useMemo(() => {
    let revenue = 0;
    let bills = 0;
    let voided = 0;
    let soldPieces = 0;
    const byPayment = { cash: 0, upi: 0, card: 0 };
    const prodMap = new Map<string, { baked: number; sold: number; revenue: number }>();

    for (const p of filteredProd) {
      const name = p.products?.name ?? `Product #${p.product_id}`;
      const pcs = p.products?.yield_pieces ? Math.round(Number(p.batches_made) * p.products.yield_pieces) : 0;
      const cur = prodMap.get(name) ?? { baked: 0, sold: 0, revenue: 0 };
      cur.baked += pcs;
      prodMap.set(name, cur);
    }

    const cmIds = new Set(cashiers.map((c) => c.id));
    const cmMap = new Map<string, { name: string; bills: number; pieces: number; revenue: number }>();
    for (const c of cashiers) {
      cmMap.set(c.id, { name: c.full_name || 'Counter Manager', bills: 0, pieces: 0, revenue: 0 });
    }

    for (const s of filteredSales) {
      if (s.status === 'voided') {
        voided++;
        continue;
      }
      bills++;
      const amt = Number(s.total_amount);
      revenue += amt;
      byPayment[s.payment_method] += amt;
      const sPieces = s.sale_items.reduce((sum, i) => sum + Number(i.quantity), 0);
      soldPieces += sPieces;

      for (const item of s.sale_items) {
        const name = item.products?.name ?? `Product #${item.product_id}`;
        const cur = prodMap.get(name) ?? { baked: 0, sold: 0, revenue: 0 };
        cur.sold += Number(item.quantity);
        cur.revenue += Number(item.line_total);
        prodMap.set(name, cur);
      }

      if (s.sold_by && cmIds.has(s.sold_by)) {
        const cm = cmMap.get(s.sold_by)!;
        cm.bills++;
        cm.pieces += sPieces;
        cm.revenue += amt;
      }
    }

    const sellThroughRows = [...prodMap.entries()]
      .map(([name, v]) => ({
        name,
        ...v,
        unsold: Math.max(0, v.baked - v.sold),
        pct: v.baked > 0 ? Math.min(100, Math.round((v.sold / v.baked) * 100)) : null,
      }))
      .sort((a, b) => b.revenue - a.revenue || b.baked - a.baked);

    const counterRows = [...cmMap.values()].sort((a, b) => b.revenue - a.revenue || b.bills - a.bills);
    return { revenue, bills, voided, soldPieces, byPayment, sellThroughRows, counterRows };
  }, [filteredSales, filteredProd, cashiers]);

  // Expenses by Dept & Category + Payroll
  const expStats = useMemo(() => {
    let approvedTotal = 0;
    let pendingTotal = 0;
    const byDept = new Map<string, number>();
    const byCat = new Map<ExpenseCategory, number>();

    for (const e of filteredExpenses) {
      const a = Number(e.amount);
      if (e.approval_status === 'pending') {
        pendingTotal += a;
        continue;
      }
      if (e.approval_status !== 'approved') continue;
      approvedTotal += a;
      const dept = getRoleShort(e.submitted_by_role);
      byDept.set(dept, (byDept.get(dept) ?? 0) + a);
      byCat.set(e.category, (byCat.get(e.category) ?? 0) + a);
    }

    const deptRows = [...byDept.entries()].map(([dept, amount]) => ({ dept, amount })).sort((a, b) => b.amount - a.amount);
    const catRows = [...byCat.entries()].map(([cat, amount]) => ({ cat, label: EXP_CAT_LABELS[cat], amount })).sort((a, b) => b.amount - a.amount);

    let payrollPaid = 0;
    let payrollDue = 0;
    for (const s of filteredSalaries) {
      const net = Math.max(0, Number(s.base_salary) + Number(s.bonus) - Number(s.deductions));
      if (s.status === 'paid') payrollPaid += net;
      else {
        payrollPaid += Number(s.advances_paid);
        payrollDue += Math.max(0, net - Number(s.advances_paid));
      }
    }

    return { approvedTotal, pendingTotal, deptRows, catRows, payrollPaid, payrollDue };
  }, [filteredExpenses, filteredSalaries]);

  function handleExportCurrentTab() {
    const suffix = bounds.unbounded ? 'all' : `${bounds.start}_to_${bounds.end}`;
    if (tab === 'pnl' && pnl) {
      downloadCsv(`bakery-pnl-${suffix}.csv`, [
        'Line Item,Amount (INR)',
        `Period,${bounds.unbounded ? 'All Time' : `${bounds.start} to ${bounds.end}`}`,
        `Sales Revenue (${pnl.bills} bills),${pnl.revenue}`,
        `Cash Sales,${pnl.cash_sales}`,
        `UPI Sales,${pnl.upi_sales}`,
        `Card Sales,${pnl.card_sales}`,
        `Voided Bills Value,${pnl.voided_total}`,
        `Less: Ingredient Purchases,${pnl.purchases}`,
        `Less: Approved Expenses,${pnl.expenses}`,
        `Less: Salaries & Advances,${pnl.salaries}`,
        `Estimated Net Profit,${pnl.net_profit}`,
        `Memo: Waste Value Lost,${prodStats.wasteCost.toFixed(2)}`,
        `Memo: Supplier Payments,${pnl.supplier_payments}`,
      ]);
      return;
    }
    if (tab === 'sales') {
      downloadCsv(`bakery-sellthrough-${suffix}.csv`, [
        'Product,Baked (pcs),Sold (pcs),Unsold (pcs),Sell-Through %,Revenue (INR)',
        ...salesStats.sellThroughRows.map((r) => [csvCell(r.name), r.baked, r.sold, r.unsold, r.pct, r.revenue].join(',')),
      ]);
      return;
    }
    if (tab === 'production') {
      downloadCsv(`bakery-usage-${suffix}.csv`, [
        'Ingredient,Unit,Purchased,Used (Baking),Wasted,Count Adj.',
        ...prodStats.usageRows.map((r) => [csvCell(r.name), r.unit, r.purchased, r.used, r.wasted, r.adjusted].join(',')),
      ]);
      return;
    }
    if (tab === 'expenses') {
      downloadCsv(`bakery-expenses-dept-${suffix}.csv`, [
        'Date,Status,Department,Staff,Category,Title,Amount (INR)',
        ...filteredExpenses.map((e) =>
          [e.expense_date, e.approval_status, getRoleShort(e.submitted_by_role), csvCell(e.logged_by_name ?? ''), EXP_CAT_LABELS[e.category], csvCell(e.title), e.amount].join(','),
        ),
      ]);
      return;
    }
    downloadCsv(`bakery-waste-audit-${suffix}.csv`, [
      'Date,Ingredient,Reason,Quantity,Unit,Est. Cost (INR),Audit Note',
      ...prodStats.wasteAndCorrections.map((m) => {
        const ing = m.batches?.ingredients;
        const cpu = Number(m.batches?.cost_per_unit ?? 0);
        const cost = m.reason === 'waste' ? (Math.abs(Number(m.quantity)) * cpu).toFixed(2) : '';
        return [m.created_at, csvCell(ing?.name ?? ''), m.reason, m.quantity, ing?.unit ?? '', cost, csvCell(m.note ?? '')].join(',');
      }),
    ]);
  }

  const availableTabs: { id: ReportTab; label: string; icon: typeof BarChart3 }[] = [
    ...(canManageAccounts ? [{ id: 'pnl' as const, label: 'P&L Overview', icon: IndianRupee }] : []),
    ...(canViewSales ? [{ id: 'sales' as const, label: 'Sales & Sell-Through', icon: ShoppingBag }] : []),
    { id: 'production', label: 'Production & Usage', icon: Flame },
    ...(canManageAccounts ? [{ id: 'expenses' as const, label: 'Expenses & Payroll', icon: Wallet }] : []),
    { id: 'waste', label: 'Waste & Audit', icon: Trash2 },
  ];

  return (
    <div className="space-y-5 pb-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900 inline-flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-bakery-600" />
            Reports &amp; Analytics
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            P&amp;L, sell-through, department expenses, payroll, ingredient usage &amp; waste audit.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap rounded-lg border border-stone-200 bg-white p-0.5 text-xs font-medium">
            {(
              [
                ['today', 'Today'],
                ['7d', '7d'],
                ['30d', '30d'],
                ['month', 'Month'],
                ['all', 'All'],
                ['custom', 'Custom'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setRange(k)}
                className={`px-2.5 py-1 rounded-md transition-colors ${range === k ? 'bg-bakery-100 text-bakery-900' : 'text-stone-600 hover:text-stone-900'}`}
              >
                {label}
              </button>
            ))}
          </div>

          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 text-xs font-medium px-3 py-1.5">
            <Printer className="w-3.5 h-3.5" /> Print
          </button>
          <button type="button" onClick={handleExportCurrentTab} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 disabled:opacity-50 text-white text-xs font-medium px-3 py-1.5">
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button type="button" onClick={loadData} disabled={loading} className="inline-flex items-center rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 p-1.5">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Custom Date Picker */}
      {range === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 bg-white border border-stone-200 rounded-xl px-4 py-2.5 text-xs print:hidden">
          <span className="font-medium text-stone-600">From:</span>
          <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs" />
          <span className="font-medium text-stone-600 ml-2">To:</span>
          <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs" />
        </div>
      )}

      {/* Print Header */}
      <div className="hidden print:block border-b border-stone-300 pb-2">
        <h1 className="text-xl font-semibold">Bakery Management — Report ({bounds.unbounded ? 'All Time' : `${bounds.start} to ${bounds.end}`})</h1>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-xs text-red-800 inline-flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {/* Tabs with sliding active indicator + directional panel slide */}
      <div className="print:hidden">
        <SlidingTabs
          tabs={availableTabs.map(({ id, label, icon: Icon }) => ({
            id,
            label: (
              <>
                <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                <span>{label}</span>
              </>
            ),
          }))}
          activeId={tab}
          onChange={(nextId, dir) => {
            setTabDir(dir);
            setTab(nextId);
          }}
        />
      </div>

      <div key={tab} className={`space-y-4 ${tabDir === 'left' ? 'ledger-slide-left' : 'ledger-slide-right'}`}>

      {/* TAB 1: P&L Overview */}
      {tab === 'pnl' && canManageAccounts && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-stone-200 rounded-xl p-4">
              <p className="text-xs text-stone-500">Sales Revenue</p>
              <p className="text-2xl font-semibold text-emerald-700 mt-1">{formatINR(pnl?.revenue ?? 0)}</p>
              <p className="text-xs text-stone-500 mt-0.5">{pnl?.bills ?? 0} bills · {formatINR(pnl?.voided_total ?? 0)} voided</p>
            </div>
            <div className="bg-white border border-stone-200 rounded-xl p-4">
              <p className="text-xs text-stone-500">Purchases + Expenses</p>
              <p className="text-2xl font-semibold text-stone-900 mt-1">{formatINR((pnl?.purchases ?? 0) + (pnl?.expenses ?? 0))}</p>
              <p className="text-xs text-stone-500 mt-0.5">
                Buy {formatINR(pnl?.purchases ?? 0)} · Exp {formatINR(pnl?.expenses ?? 0)}
              </p>
            </div>
            <div className="bg-white border border-stone-200 rounded-xl p-4">
              <p className="text-xs text-stone-500">Salaries &amp; Advances</p>
              <p className="text-2xl font-semibold text-stone-900 mt-1">{formatINR(pnl?.salaries ?? 0)}</p>
              <p className="text-xs text-stone-500 mt-0.5">Supplier paid: {formatINR(pnl?.supplier_payments ?? 0)}</p>
            </div>
            <div className="bg-white border border-stone-200 rounded-xl p-4">
              <p className="text-xs text-stone-500">Est. Net Profit</p>
              <p className={`text-2xl font-semibold mt-1 ${(pnl?.net_profit ?? 0) >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                {formatINR(pnl?.net_profit ?? 0)}
              </p>
              <p className="text-xs text-red-600 mt-0.5">Waste lost: {formatINR(prodStats.wasteCost)}</p>
            </div>
          </div>

          <div className="bg-white border border-stone-200 rounded-2xl p-5 max-w-2xl">
            <h2 className="font-semibold text-sm text-stone-900 mb-3 inline-flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-600" />
              Profit &amp; Loss Statement ({bounds.unbounded ? 'All Time' : `${bounds.start} → ${bounds.end}`})
            </h2>
            <div className="divide-y divide-stone-100 text-sm">
              <div className="py-2.5 flex justify-between"><span className="text-stone-600">Cash Sales</span><span className="font-medium text-emerald-700">{formatINR(pnl?.cash_sales ?? 0)}</span></div>
              <div className="py-2.5 flex justify-between"><span className="text-stone-600">UPI Sales</span><span className="font-medium text-indigo-700">{formatINR(pnl?.upi_sales ?? 0)}</span></div>
              <div className="py-2.5 flex justify-between"><span className="text-stone-600">Card Sales</span><span className="font-medium text-sky-700">{formatINR(pnl?.card_sales ?? 0)}</span></div>
              <div className="py-2.5 flex justify-between font-semibold bg-stone-50 px-2 rounded"><span>Total Revenue</span><span className="text-emerald-700">{formatINR(pnl?.revenue ?? 0)}</span></div>
              <div className="py-2.5 flex justify-between"><span className="text-stone-600">Less: Ingredient Purchases</span><span className="text-red-700">−{formatINR(pnl?.purchases ?? 0)}</span></div>
              <div className="py-2.5 flex justify-between"><span className="text-stone-600">Less: Approved Operating Expenses</span><span className="text-red-700">−{formatINR(pnl?.expenses ?? 0)}</span></div>
              <div className="py-2.5 flex justify-between"><span className="text-stone-600">Less: Salaries &amp; Advances</span><span className="text-red-700">−{formatINR(pnl?.salaries ?? 0)}</span></div>
              <div className="pt-3 flex justify-between text-base font-semibold">
                <span>Estimated Net Profit</span>
                <span className={(pnl?.net_profit ?? 0) >= 0 ? 'text-emerald-700' : 'text-red-700'}>{formatINR(pnl?.net_profit ?? 0)}</span>
              </div>
              {(pnl?.pending_expenses ?? 0) > 0 && (
                <p className="pt-2 text-xs text-amber-800">
                  Note: {formatINR(pnl?.pending_expenses ?? 0)} in pending department expenses are excluded until approved in Expenses.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Sales & Sell-Through */}
      {tab === 'sales' && canViewSales && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-stone-200 rounded-xl p-4"><p className="text-xs text-stone-500">Revenue</p><p className="text-2xl font-semibold text-emerald-700 mt-1">{formatINR(salesStats.revenue)}</p></div>
            <div className="bg-white border border-stone-200 rounded-xl p-4"><p className="text-xs text-stone-500">Bills Completed</p><p className="text-2xl font-semibold text-stone-900 mt-1">{salesStats.bills}</p></div>
            <div className="bg-white border border-stone-200 rounded-xl p-4"><p className="text-xs text-stone-500">Pieces Sold</p><p className="text-2xl font-semibold text-stone-900 mt-1">{salesStats.soldPieces}</p></div>
            <div className="bg-white border border-stone-200 rounded-xl p-4"><p className="text-xs text-stone-500">Voided Bills</p><p className="text-2xl font-semibold text-red-700 mt-1">{salesStats.voided}</p></div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-white border border-stone-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3 border-b border-stone-200"><h2 className="font-semibold text-sm text-stone-900">Product Sell-Through (Baked vs Sold)</h2></div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-stone-50 border-b border-stone-200 text-stone-500">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Product</th>
                      <th className="px-3 py-2.5 font-medium text-right">Baked</th>
                      <th className="px-3 py-2.5 font-medium text-right">Sold</th>
                      <th className="px-3 py-2.5 font-medium text-right">Unsold</th>
                      <th className="px-3 py-2.5 font-medium">Sell-Through</th>
                      <th className="px-4 py-2.5 font-medium text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {salesStats.sellThroughRows.length === 0 ? (
                      <tr><td colSpan={6} className="px-4 py-6 text-center text-stone-500">No baking or sales recorded in this period.</td></tr>
                    ) : (
                      salesStats.sellThroughRows.map((r) => (
                        <tr key={r.name} className="hover:bg-stone-50">
                          <td className="px-4 py-2.5 font-medium text-stone-900">{r.name}</td>
                          <td className="px-3 py-2.5 text-right text-stone-700">{r.baked}</td>
                          <td className="px-3 py-2.5 text-right font-semibold text-emerald-700">{r.sold}</td>
                          <td className="px-3 py-2.5 text-right text-stone-500">{r.unsold}</td>
                          <td className="px-3 py-2.5">
                            {r.pct === null ? (
                              <span className="text-xs font-mono text-stone-400">—</span>
                            ) : (
                              <div className="flex items-center gap-2">
                                <div className="w-16 h-1.5 rounded-full bg-stone-100 overflow-hidden"><div className="h-full rounded-full bg-bakery-500" style={{ width: `${r.pct}%` }} /></div>
                                <span className="font-mono font-medium text-stone-700">{r.pct}%</span>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-semibold text-stone-900">{formatINR(r.revenue)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3 border-b border-stone-200 flex items-center gap-2"><Users className="w-4 h-4 text-emerald-600" /><h2 className="font-semibold text-sm text-stone-900">Counter Managers</h2></div>
              <div className="divide-y divide-stone-100 text-xs">
                {salesStats.counterRows.length === 0 ? (
                  <div className="p-5 text-center text-stone-500">No counter manager accounts found.</div>
                ) : (
                  salesStats.counterRows.map((c) => (
                    <div key={c.name} className="px-4 py-3 flex items-center justify-between">
                      <div><p className="font-semibold text-stone-900">{c.name}</p><p className="text-xs text-stone-500">{c.bills} bills · {c.pieces} pcs</p></div>
                      <span className="font-semibold text-emerald-700">{formatINR(c.revenue)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Production & Usage */}
      {tab === 'production' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-stone-200 rounded-xl p-4"><p className="text-xs text-stone-500">Batches Baked</p><p className="text-2xl font-semibold text-stone-900 mt-1">{prodStats.totalBatches}</p></div>
            <div className="bg-white border border-stone-200 rounded-xl p-4"><p className="text-xs text-stone-500">Est. Pieces Produced</p><p className="text-2xl font-semibold text-stone-900 mt-1">{prodStats.totalPieces}</p></div>
            <div className="bg-white border border-stone-200 rounded-xl p-4"><p className="text-xs text-stone-500">Purchase Spend</p><p className="text-2xl font-semibold text-stone-900 mt-1">{formatINR(prodStats.purchaseSpend)}</p></div>
            <div className="bg-white border border-stone-200 rounded-xl p-4"><p className="text-xs text-stone-500">Waste Logs</p><p className={`text-2xl font-semibold mt-1 ${prodStats.wasteCount > 0 ? 'text-red-700' : 'text-stone-900'}`}>{prodStats.wasteCount}</p></div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3 border-b border-stone-200 flex items-center gap-2"><Flame className="w-4 h-4 text-bakery-600" /><h2 className="font-semibold text-sm text-stone-900">Production Summary</h2></div>
              {prodStats.productRows.length === 0 ? (
                <div className="p-6 text-center text-xs text-stone-500">No production recorded in this period.</div>
              ) : (
                <div className="divide-y divide-stone-100">
                  {prodStats.productRows.map((row) => {
                    const share = prodStats.totalPieces > 0 ? Math.round((row.pieces / prodStats.totalPieces) * 100) : 0;
                    return (
                      <div key={row.name} className="px-5 py-3 space-y-1.5 text-xs">
                        <div className="flex justify-between"><span className="font-medium text-stone-900">{row.name}</span><span>{row.batches} batch{row.batches === 1 ? '' : 'es'} · <strong>{row.pieces} pcs</strong></span></div>
                        <div className="h-1.5 rounded-full bg-stone-100 overflow-hidden"><div className="h-full rounded-full bg-bakery-500" style={{ width: `${share}%` }} /></div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3 border-b border-stone-200"><h2 className="font-semibold text-sm text-stone-900">Ingredient Usage Breakdown</h2></div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-stone-50 border-b border-stone-200 text-stone-500">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Ingredient</th>
                      <th className="px-3 py-2.5 font-medium text-right">Purchased</th>
                      <th className="px-3 py-2.5 font-medium text-right">Used</th>
                      <th className="px-3 py-2.5 font-medium text-right">Wasted</th>
                      <th className="px-4 py-2.5 font-medium text-right">Adj.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {prodStats.usageRows.length === 0 ? (
                      <tr><td colSpan={5} className="px-4 py-6 text-center text-stone-500">No ingredient activity in this period.</td></tr>
                    ) : (
                      prodStats.usageRows.map((row) => (
                        <tr key={row.name} className="hover:bg-stone-50">
                          <td className="px-4 py-2.5 font-medium text-stone-900">{row.name}</td>
                          <td className="px-3 py-2.5 text-right text-emerald-700 whitespace-nowrap">{row.purchased > 0 ? formatQuantity(row.purchased, row.unit) : '—'}</td>
                          <td className="px-3 py-2.5 text-right text-bakery-900 font-medium whitespace-nowrap">{row.used > 0 ? formatQuantity(row.used, row.unit) : '—'}</td>
                          <td className="px-3 py-2.5 text-right text-red-700 whitespace-nowrap">{row.wasted > 0 ? formatQuantity(row.wasted, row.unit) : '—'}</td>
                          <td className="px-4 py-2.5 text-right text-sky-800 whitespace-nowrap">{row.adjusted !== 0 ? `${row.adjusted > 0 ? '+' : ''}${formatQuantity(row.adjusted, row.unit)}` : '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Expenses & Payroll */}
      {tab === 'expenses' && canManageAccounts && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-stone-200 rounded-xl p-4"><p className="text-xs text-stone-500">Approved Expenses</p><p className="text-2xl font-semibold text-emerald-700 mt-1">{formatINR(expStats.approvedTotal)}</p></div>
            <div className="bg-white border border-stone-200 rounded-xl p-4"><p className="text-xs text-stone-500">Pending Approval</p><p className="text-2xl font-semibold text-amber-700 mt-1">{formatINR(expStats.pendingTotal)}</p></div>
            <div className="bg-white border border-stone-200 rounded-xl p-4"><p className="text-xs text-stone-500">Payroll Paid / Adv.</p><p className="text-2xl font-semibold text-stone-900 mt-1">{formatINR(expStats.payrollPaid)}</p></div>
            <div className="bg-white border border-stone-200 rounded-xl p-4"><p className="text-xs text-stone-500">Payroll Balance Due</p><p className="text-2xl font-semibold text-amber-700 mt-1">{formatINR(expStats.payrollDue)}</p></div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3 border-b border-stone-200"><h2 className="font-semibold text-sm text-stone-900">Expenses by Department</h2></div>
              {expStats.deptRows.length === 0 ? (
                <div className="p-6 text-center text-xs text-stone-500">No approved expenses in this period.</div>
              ) : (
                <div className="divide-y divide-stone-100 text-xs">
                  {expStats.deptRows.map((d) => {
                    const pct = expStats.approvedTotal > 0 ? Math.round((d.amount / expStats.approvedTotal) * 100) : 0;
                    return (
                      <div key={d.dept} className="px-5 py-3 space-y-1">
                        <div className="flex justify-between"><span className="font-semibold text-stone-900">{d.dept}</span><span className="font-semibold text-stone-900">{formatINR(d.amount)} <span className="font-normal text-stone-400">({pct}%)</span></span></div>
                        <div className="h-1.5 rounded-full bg-stone-100 overflow-hidden"><div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} /></div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3 border-b border-stone-200"><h2 className="font-semibold text-sm text-stone-900">Expenses by Category</h2></div>
              {expStats.catRows.length === 0 ? (
                <div className="p-6 text-center text-xs text-stone-500">No approved expenses in this period.</div>
              ) : (
                <div className="divide-y divide-stone-100 text-xs">
                  {expStats.catRows.map((c) => {
                    const pct = expStats.approvedTotal > 0 ? Math.round((c.amount / expStats.approvedTotal) * 100) : 0;
                    return (
                      <div key={c.cat} className="px-5 py-3 space-y-1">
                        <div className="flex justify-between"><span className="font-medium text-stone-900">{c.label}</span><span className="font-semibold text-stone-900">{formatINR(c.amount)} <span className="font-normal text-stone-400">({pct}%)</span></span></div>
                        <div className="h-1.5 rounded-full bg-stone-100 overflow-hidden"><div className="h-full bg-sky-500 rounded-full" style={{ width: `${pct}%` }} /></div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: Waste & Audit */}
      {tab === 'waste' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="bg-white border border-stone-200 rounded-xl p-4"><p className="text-xs text-stone-500">Waste Value Lost</p><p className="text-2xl font-semibold text-red-700 mt-1">{formatINR(prodStats.wasteCost)}</p></div>
            <div className="bg-white border border-stone-200 rounded-xl p-4"><p className="text-xs text-stone-500">Waste Entries</p><p className="text-2xl font-semibold text-stone-900 mt-1">{prodStats.wasteCount}</p></div>
            <div className="bg-white border border-stone-200 rounded-xl p-4"><p className="text-xs text-stone-500">Waste + Corrections</p><p className="text-2xl font-semibold text-stone-900 mt-1">{prodStats.wasteAndCorrections.length}</p></div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3 border-b border-stone-200"><h2 className="font-semibold text-sm text-stone-900">Top Wasted Ingredients (by ₹ Cost)</h2></div>
              {prodStats.wasteRankRows.length === 0 ? (
                <div className="p-6 text-center text-xs text-emerald-800 bg-emerald-50/40">No ingredient waste in this period.</div>
              ) : (
                <div className="divide-y divide-stone-100 text-xs">
                  {prodStats.wasteRankRows.map((w) => (
                    <div key={w.name} className="px-5 py-3 flex justify-between items-center">
                      <div><p className="font-semibold text-stone-900">{w.name}</p><p className="text-xs text-stone-500">{formatQuantity(w.qty, w.unit)} wasted</p></div>
                      <span className="font-semibold text-red-700">{formatINR(w.cost)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3 border-b border-stone-200 flex items-center gap-2"><Trash2 className="w-4 h-4 text-stone-500" /><h2 className="font-semibold text-sm text-stone-900">Waste &amp; Stock Count Audit Log</h2></div>
              {prodStats.wasteAndCorrections.length === 0 ? (
                <div className="p-6 text-center text-xs text-emerald-800 bg-emerald-50/40">No waste or stock corrections logged in this period.</div>
              ) : (
                <ul className="divide-y divide-stone-100 text-xs">
                  {prodStats.wasteAndCorrections.map((m) => {
                    const ing = m.batches?.ingredients;
                    const cpu = Number(m.batches?.cost_per_unit ?? 0);
                    return (
                      <li key={m.id} className="px-5 py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-stone-900">{ing?.name ?? 'Ingredient'}</p>
                          <p className="text-xs text-stone-500">{new Date(m.created_at).toLocaleString('en-IN')}</p>
                          {m.note && <p className="text-xs text-sky-900 bg-sky-50 rounded px-2 py-0.5 mt-1 inline-block">Reason: {m.note}</p>}
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-semibold text-stone-800 block">{ing ? formatQuantity(Number(m.quantity), ing.unit) : m.quantity}</span>
                          {m.reason === 'waste' && cpu > 0 && (
                            <span className="text-xs text-red-700 font-medium block">{formatINR(Math.abs(Number(m.quantity)) * cpu)}</span>
                          )}
                          <span className={`mt-0.5 inline-block px-2 py-0.5 rounded-full text-xs font-medium capitalize ${m.reason === 'waste' ? 'bg-red-100 text-red-800' : 'bg-sky-100 text-sky-900'}`}>
                            {m.reason}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
