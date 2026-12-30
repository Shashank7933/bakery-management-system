import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Download,
  MessageCircle,
  Printer,
  Receipt,
  RefreshCw,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import type { PaymentMethod, Profile } from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';
import { ThermalReceiptPrint } from '@/features/sales/ReceiptPrint';
import {
  buildWhatsAppUrl,
  formatINR,
  PAYMENT_BADGE,
  toLocalDateKey,
  type SaleWithItems,
} from '@/features/sales/types';

type DateRange = 'today' | 'yesterday' | '7d' | 'month' | 'all';

function getDateBounds(range: DateRange): { start: string | null; end: string | null } {
  const now = new Date();
  const todayKey = toLocalDateKey(now);
  if (range === 'today') return { start: todayKey, end: todayKey };
  if (range === 'yesterday') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    const yKey = toLocalDateKey(y);
    return { start: yKey, end: yKey };
  }
  if (range === '7d') {
    const d = new Date(now);
    d.setDate(d.getDate() - 6);
    return { start: toLocalDateKey(d), end: todayKey };
  }
  if (range === 'month') {
    const m = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    return { start: m, end: todayKey };
  }
  return { start: null, end: null };
}

export function MySalesPage() {
  const { user, profile, role } = useAuth();
  const canCompareCashiers = role === 'owner' || role === 'admin' || role === 'accounts_manager';

  const [sales, setSales] = useState<SaleWithItems[]>([]);
  const [cashiers, setCashiers] = useState<Profile[]>([]);
  const [selectedCashierId, setSelectedCashierId] = useState<string>(canCompareCashiers ? 'all' : 'mine');
  const [range, setRange] = useState<DateRange>(canCompareCashiers ? 'month' : 'today');
  const [selectedSaleId, setSelectedSaleId] = useState<number | null>(null);
  const [printTarget, setPrintTarget] = useState<SaleWithItems | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase || !user) return;
    setLoading(true);
    setError(null);

    let salesQuery = supabase
      .from('sales')
      .select(
        'id, customer_name, customer_phone, payment_method, subtotal, discount, discount_reason, total_amount, amount_received, change_given, status, void_reason, voided_at, voided_by, sold_at, sold_by, sale_items(id, product_id, quantity, unit_price, line_total, products(name))',
      )
      .order('sold_at', { ascending: false })
      .limit(300);

    // Always fetch full sales for monitoring roles so the per-cashier breakdown stays live.
    if (!canCompareCashiers) {
      salesQuery = salesQuery.eq('sold_by', user.id);
    }

    const salesRes = await salesQuery;
    if (salesRes.error) {
      setError(salesRes.error.message);
      setLoading(false);
      return;
    }

    setSales((salesRes.data ?? []) as unknown as SaleWithItems[]);

    if (canCompareCashiers) {
      const profRes = await supabase
        .from('profiles')
        .select('id, full_name, role')
        .in('role', ['counter_manager', 'manager'])
        .order('full_name');
      if (!profRes.error) {
        setCashiers((profRes.data ?? []) as Profile[]);
      }
    }

    setLoading(false);
  }, [user, canCompareCashiers]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const rangeSales = useMemo(() => {
    const { start, end } = getDateBounds(range);
    return sales.filter((s) => {
      const key = toLocalDateKey(s.sold_at);
      if (start && key < start) return false;
      if (end && key > end) return false;
      return true;
    });
  }, [sales, range]);

  const counterManagerIds = useMemo(() => new Set(cashiers.map((c) => c.id)), [cashiers]);

  const filteredSales = useMemo(() => {
    if (!canCompareCashiers) return rangeSales;
    const counterOnly = rangeSales.filter((s) => s.sold_by && counterManagerIds.has(s.sold_by));
    if (selectedCashierId === 'all') return counterOnly;
    return counterOnly.filter((s) => s.sold_by === selectedCashierId);
  }, [rangeSales, canCompareCashiers, counterManagerIds, selectedCashierId]);

  const cashierNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of cashiers) {
      map.set(c.id, c.full_name || 'Counter Manager');
    }
    if (!canCompareCashiers && user?.id && profile?.full_name) {
      map.set(user.id, profile.full_name);
    }
    return map;
  }, [cashiers, canCompareCashiers, user?.id, profile?.full_name]);

  const cashierBreakdown = useMemo(() => {
    if (!canCompareCashiers) return [];
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        role: string;
        revenue: number;
        bills: number;
        pieces: number;
        discounts: number;
        voided: number;
        voidedAmount: number;
        cash: number;
        upi: number;
        card: number;
      }
    >();

    for (const c of cashiers) {
      map.set(c.id, {
        id: c.id,
        name: c.full_name || 'Counter Manager',
        role: 'counter manager',
        revenue: 0,
        bills: 0,
        pieces: 0,
        discounts: 0,
        voided: 0,
        voidedAmount: 0,
        cash: 0,
        upi: 0,
        card: 0,
      });
    }

    for (const s of rangeSales) {
      if (!s.sold_by || !map.has(s.sold_by)) continue;
      const entry = map.get(s.sold_by)!;
      if (s.status === 'voided') {
        entry.voided++;
        entry.voidedAmount += Number(s.total_amount);
        continue;
      }
      entry.bills++;
      entry.revenue += Number(s.total_amount);
      entry.discounts += Number(s.discount ?? 0);
      entry[s.payment_method] += Number(s.total_amount);
      entry.pieces += s.sale_items.reduce((sum, i) => sum + Number(i.quantity), 0);
    }

    return Array.from(map.values()).sort(
      (a, b) => b.revenue - a.revenue || b.bills - a.bills || a.name.localeCompare(b.name),
    );
  }, [canCompareCashiers, cashiers, rangeSales]);

  const totalRangeRevenue = useMemo(
    () => cashierBreakdown.reduce((sum, c) => sum + c.revenue, 0),
    [cashierBreakdown],
  );

  function exportMonitorCsv() {
    const header = ['Counter Manager', 'Role', 'Bills', 'Pieces Sold', 'Cash (INR)', 'UPI (INR)', 'Card (INR)', 'Discounts', 'Voided Bills', 'Voided Value', 'Total Revenue (INR)'];
    const lines = [
      header.join(','),
      ...cashierBreakdown.map((c) =>
        [
          `"${c.name.replace(/"/g, '""')}"`,
          c.role,
          c.bills,
          c.pieces,
          c.cash,
          c.upi,
          c.card,
          c.discounts,
          c.voided,
          c.voidedAmount,
          c.revenue,
        ].join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `counter-sales-monitor-${range}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const summary = useMemo(() => {
    let revenue = 0;
    let bills = 0;
    let pieces = 0;
    let voided = 0;
    const byPayment: Record<PaymentMethod, number> = { cash: 0, upi: 0, card: 0 };
    const items = new Map<string, { name: string; qty: number; rev: number }>();

    for (const s of filteredSales) {
      if (s.status === 'voided') {
        voided++;
        continue;
      }
      bills++;
      revenue += Number(s.total_amount);
      byPayment[s.payment_method] += Number(s.total_amount);
      for (const item of s.sale_items) {
        const q = Number(item.quantity);
        pieces += q;
        const name = item.products?.name ?? `Product #${item.product_id}`;
        const prev = items.get(name) ?? { name, qty: 0, rev: 0 };
        prev.qty += q;
        prev.rev += Number(item.line_total);
        items.set(name, prev);
      }
    }

    const avgBill = bills > 0 ? revenue / bills : 0;
    const topItems = Array.from(items.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);

    return { revenue, bills, pieces, voided, avgBill, byPayment, topItems };
  }, [filteredSales]);

  const selectedSale = useMemo(
    () =>
      filteredSales.find((s) => s.id === selectedSaleId) ??
      filteredSales[0] ??
      null,
    [filteredSales, selectedSaleId],
  );

  const activeCashierLabel =
    !canCompareCashiers || selectedCashierId === 'mine'
      ? profile?.full_name || 'My Shift'
      : selectedCashierId === 'all'
        ? 'All Counter Managers'
        : cashierNameMap.get(selectedCashierId) ?? 'Counter Manager';

  const maxQty = summary.topItems[0]?.qty ?? 1;

  function handlePrint(sale: SaleWithItems) {
    setPrintTarget(sale);
    setTimeout(() => window.print(), 60);
  }

  return (
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900 inline-flex items-center gap-2">
            {canCompareCashiers ? (
              <Users className="w-6 h-6 text-emerald-600" />
            ) : (
              <UserCheck className="w-6 h-6 text-bakery-600" />
            )}
            {canCompareCashiers ? 'Counter Sales Monitor' : 'My Sales'}
          </h1>
          <p className="text-sm text-stone-500 mt-0.5">
            {canCompareCashiers ? (
              <>
                Live monitoring across every counter manager — currently viewing{' '}
                <strong className="text-stone-700">{activeCashierLabel}</strong>.
              </>
            ) : (
              <>
                Personal shift report for <strong className="text-stone-700">{activeCashierLabel}</strong> —
                every bill billed under this login.
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canCompareCashiers && (
            <button
              type="button"
              onClick={exportMonitorCsv}
              disabled={cashierBreakdown.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-40 text-stone-700 text-xs font-medium px-3 py-2"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
          )}

          {canCompareCashiers && (
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-700">
              <Users className="w-3.5 h-3.5 text-stone-400" />
              <select
                value={selectedCashierId}
                onChange={(e) => setSelectedCashierId(e.target.value)}
                className="bg-transparent focus:outline-none font-medium"
              >
                <option value="all">All Counter Managers</option>
                {cashiers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name || 'Counter Manager'}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="inline-flex rounded-lg border border-stone-200 bg-white p-1 text-xs font-medium">
            {(
              [
                ['today', 'Today'],
                ['yesterday', 'Yesterday'],
                ['7d', '7d'],
                ['month', 'Month'],
                ['all', 'All Time'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setRange(k)}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  range === k ? 'bg-bakery-100 text-bakery-900' : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-700 text-sm font-medium px-3 py-2"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800 inline-flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {/* Per-Counter-Manager Live Monitor Cards (Accounts / Admin / Owner only) */}
      {canCompareCashiers && (
        <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden shrink-0">
          <div className="px-4 py-2.5 border-b border-stone-200 flex items-center justify-between gap-2 bg-stone-50/70">
            <span className="text-xs font-semibold text-stone-800 inline-flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-emerald-600" />
              Sales by Counter Manager ({cashierBreakdown.length})
            </span>
            {selectedCashierId !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedCashierId('all')}
                className="text-xs font-medium text-emerald-700 hover:underline"
              >
                Show All Counters
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-stone-100 text-stone-500">
                <tr>
                  <th className="px-4 py-2 font-medium">Counter Manager</th>
                  <th className="px-3 py-2 font-medium text-right">Bills</th>
                  <th className="px-3 py-2 font-medium text-right">Pieces</th>
                  <th className="px-3 py-2 font-medium text-right">Cash</th>
                  <th className="px-3 py-2 font-medium text-right">UPI</th>
                  <th className="px-3 py-2 font-medium text-right">Card</th>
                  <th className="px-3 py-2 font-medium text-right">Disc. / Voids</th>
                  <th className="px-4 py-2 font-medium text-right">Total Sales</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {cashierBreakdown.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-4 text-center text-stone-500">
                      No counter manager sales recorded in this period.
                    </td>
                  </tr>
                ) : (
                  cashierBreakdown.map((c) => {
                    const share = totalRangeRevenue > 0 ? Math.round((c.revenue / totalRangeRevenue) * 100) : 0;
                    const active = selectedCashierId === c.id;
                    return (
                      <tr
                        key={c.id}
                        onClick={() => setSelectedCashierId(active ? 'all' : c.id)}
                        className={`cursor-pointer transition-colors ${active ? 'bg-emerald-50' : 'hover:bg-stone-50'}`}
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-stone-900">{c.name}</span>
                            <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-stone-100 text-stone-600">{c.role}</span>
                          </div>
                          <div className="mt-1 w-32 h-1.5 rounded-full bg-stone-100 overflow-hidden">
                            <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${share}%` }} />
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium text-stone-800">{c.bills}</td>
                        <td className="px-3 py-2.5 text-right text-stone-600">{c.pieces}</td>
                        <td className="px-3 py-2.5 text-right text-emerald-700">{formatINR(c.cash)}</td>
                        <td className="px-3 py-2.5 text-right text-indigo-700">{formatINR(c.upi)}</td>
                        <td className="px-3 py-2.5 text-right text-sky-700">{formatINR(c.card)}</td>
                        <td className="px-3 py-2.5 text-right text-stone-600">
                          {c.discounts > 0 ? `−${formatINR(c.discounts)}` : '—'}
                          {c.voided > 0 && <span className="text-red-600 ml-1">({c.voided} void)</span>}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <span className="font-bold text-stone-900">{formatINR(c.revenue)}</span>
                          <span className="text-[10px] text-stone-400 ml-1">{share}%</span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Revenue</p>
          <p className="text-2xl font-semibold text-emerald-700 mt-0.5">{formatINR(summary.revenue)}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Bills Completed</p>
          <p className="text-2xl font-semibold text-stone-900 mt-0.5">
            {summary.bills}
            {summary.voided > 0 && (
              <span className="text-xs font-medium text-red-600 ml-2">{summary.voided} void</span>
            )}
          </p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Pieces Sold</p>
          <p className="text-2xl font-semibold text-stone-900 mt-0.5">{summary.pieces} pcs</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Avg Bill Value</p>
          <p className="text-2xl font-semibold text-bakery-700 mt-0.5">{formatINR(summary.avgBill)}</p>
        </div>
      </div>

      {/* Main Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        {/* Left: Bills + Top Items */}
        <div className="lg:col-span-7 flex flex-col gap-3 lg:min-h-0 lg:h-full overflow-hidden">
          <div className="bg-white border border-stone-200 rounded-2xl flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <span className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
                <Receipt className="w-4 h-4 text-bakery-600" />
                Bills ({filteredSales.length})
              </span>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-medium">
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  Cash {formatINR(summary.byPayment.cash)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                  UPI {formatINR(summary.byPayment.upi)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800">
                  Card {formatINR(summary.byPayment.card)}
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {loading ? (
                <div className="p-6 text-sm text-stone-500">Loading personal sales...</div>
              ) : filteredSales.length === 0 ? (
                <div className="p-8 text-center text-sm text-stone-500">
                  No bills recorded under this login for the selected period yet.
                </div>
              ) : (
                filteredSales.map((s) => {
                  const isVoid = s.status === 'voided';
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedSaleId(s.id)}
                      className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 transition-colors ${
                        selectedSale?.id === s.id ? 'bg-bakery-50' : 'hover:bg-stone-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className={`font-medium text-sm truncate ${isVoid ? 'line-through text-stone-400' : 'text-stone-900'}`}>
                          Bill #{s.id}
                          {s.customer_name ? ` · ${s.customer_name}` : ''}
                        </p>
                        <p className="text-xs text-stone-500 mt-0.5">
                          {new Date(s.sold_at).toLocaleString('en-IN')} ·{' '}
                          {s.sale_items.reduce((sum, i) => sum + Number(i.quantity), 0)} pcs
                          {canCompareCashiers && s.sold_by && cashierNameMap.get(s.sold_by) && (
                            <> · by {cashierNameMap.get(s.sold_by)}</>
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {isVoid ? (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase bg-red-100 text-red-700">
                            Voided
                          </span>
                        ) : (
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase ${PAYMENT_BADGE[s.payment_method]}`}>
                            {s.payment_method}
                          </span>
                        )}
                        <span className={`font-semibold text-sm ${isVoid ? 'line-through text-stone-400' : 'text-stone-900'}`}>
                          {formatINR(Number(s.total_amount))}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {summary.topItems.length > 0 && (
            <div className="bg-white border border-stone-200 rounded-2xl p-4 shrink-0">
              <p className="text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5 mb-2.5">
                <TrendingUp className="w-3.5 h-3.5 text-bakery-600" />
                Top Items Sold ({range === 'all' ? 'All Time' : range})
              </p>
              <div className="space-y-2">
                {summary.topItems.map((item) => (
                  <div key={item.name} className="flex items-center gap-3 text-xs">
                    <span className="w-32 truncate text-stone-700 font-medium">{item.name}</span>
                    <div className="flex-1 h-2 bg-stone-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-bakery-500 rounded-full"
                        style={{ width: `${Math.round((item.qty / maxQty) * 100)}%` }}
                      />
                    </div>
                    <span className="w-12 text-right font-semibold text-stone-900">{item.qty} pcs</span>
                    <span className="w-20 text-right text-stone-500 hidden sm:inline">
                      {formatINR(item.rev)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Receipt Detail */}
        <div className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl p-5 lg:overflow-y-auto">
          {!selectedSale ? (
            <div className="py-12 text-center text-sm text-stone-400">
              Select a bill on the left to inspect or reprint its receipt.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold text-stone-900">Bill #{selectedSale.id}</h2>
                  <p className="text-xs text-stone-500 mt-0.5">
                    {new Date(selectedSale.sold_at).toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handlePrint(selectedSale)}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print
                  </button>
                  <a
                    href={buildWhatsAppUrl(selectedSale)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 text-xs font-medium text-emerald-800"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                  </a>
                </div>
              </div>

              <ul className="divide-y divide-stone-100 border border-stone-200 rounded-xl">
                {selectedSale.sale_items.map((item) => (
                  <li key={item.id} className="px-3.5 py-2.5 flex items-center justify-between text-sm">
                    <div>
                      <p className="font-medium text-stone-900">{item.products?.name ?? 'Product'}</p>
                      <p className="text-xs text-stone-500">
                        {item.quantity} × {formatINR(Number(item.unit_price))}
                      </p>
                    </div>
                    <span className="font-medium text-stone-900">
                      {formatINR(Number(item.line_total))}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="space-y-1.5 text-sm pt-2 border-t border-stone-200">
                <div className="flex justify-between text-stone-600">
                  <span>Subtotal</span>
                  <span>{formatINR(Number(selectedSale.subtotal))}</span>
                </div>
                {Number(selectedSale.discount) > 0 && (
                  <div className="flex justify-between text-stone-600">
                    <span>Discount</span>
                    <span>−{formatINR(Number(selectedSale.discount))}</span>
                  </div>
                )}
                <div className="flex justify-between font-semibold text-base text-stone-900 pt-1">
                  <span>Total ({selectedSale.payment_method.toUpperCase()})</span>
                  <span>{formatINR(Number(selectedSale.total_amount))}</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {printTarget && <ThermalReceiptPrint sale={printTarget} />}
    </div>
  );
}
