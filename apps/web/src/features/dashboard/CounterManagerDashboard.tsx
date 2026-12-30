import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  IndianRupee,
  Receipt,
  RefreshCw,
  Store,
  UserCheck,
} from 'lucide-react';
import type { BakeRequest, FinishedStockRow, PaymentMethod } from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';
import {
  formatINR,
  PAYMENT_BADGE,
  toLocalDateKey,
  type SaleWithItems,
} from '@/features/sales/types';

export function CounterManagerDashboard() {
  const { user, profile } = useAuth();

  const [mySales, setMySales] = useState<SaleWithItems[]>([]);
  const [displayStock, setDisplayStock] = useState<FinishedStockRow[]>([]);
  const [requests, setRequests] = useState<BakeRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase || !user) return;
    setLoading(true);
    setError(null);

    const [salesRes, stockRes, reqRes] = await Promise.all([
      supabase
        .from('sales')
        .select(
          'id, customer_name, customer_phone, payment_method, subtotal, discount, discount_reason, total_amount, amount_received, change_given, status, void_reason, voided_at, voided_by, sold_at, sold_by, sale_items(id, product_id, quantity, unit_price, line_total, products(name))',
        )
        .eq('sold_by', user.id)
        .order('sold_at', { ascending: false })
        .limit(100),
      supabase
        .from('finished_stock')
        .select(
          'product_id, name, category, selling_price, yield_pieces, produced_pieces, sold_pieces, on_display',
        )
        .order('on_display', { ascending: true })
        .order('name'),
      supabase
        .from('bake_requests')
        .select('*')
        .in('status', ['pending_gm', 'approved', 'baking']),
    ]);

    const firstError = salesRes.error || stockRes.error || reqRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      setMySales((salesRes.data ?? []) as unknown as SaleWithItems[]);
      setDisplayStock((stockRes.data ?? []) as FinishedStockRow[]);
      setRequests((reqRes.data ?? []) as BakeRequest[]);
      setLastUpdated(new Date());
    }
    setLoading(false);
  }, [user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const stats = useMemo(() => {
    const todayKey = toLocalDateKey(new Date());
    const todayBills = mySales.filter((s) => toLocalDateKey(s.sold_at) === todayKey);
    const completedToday = todayBills.filter((s) => s.status !== 'voided');

    let revenue = 0;
    let pieces = 0;
    const byPayment: Record<PaymentMethod, number> = { cash: 0, upi: 0, card: 0 };

    for (const s of completedToday) {
      revenue += Number(s.total_amount);
      byPayment[s.payment_method] += Number(s.total_amount);
      pieces += s.sale_items.reduce((sum, i) => sum + Number(i.quantity), 0);
    }

    const totalRemaining = displayStock.reduce(
      (sum, r) => sum + Math.max(0, Number(r.on_display)),
      0,
    );
    const inStockProducts = displayStock.filter((r) => Number(r.on_display) > 0).length;
    const lowOrOutProducts = displayStock.filter((r) => Number(r.on_display) <= 5);
    const pendingGm = requests.filter((r) => r.status === 'pending_gm').length;
    const approvedKitchen = requests.filter(
      (r) => r.status === 'approved' || r.status === 'baking',
    ).length;

    return {
      revenue,
      billsCount: completedToday.length,
      pieces,
      byPayment,
      recentToday: todayBills.slice(0, 6),
      totalRemaining,
      inStockProducts,
      totalProducts: displayStock.length,
      lowOrOutProducts,
      pendingGm,
      approvedKitchen,
    };
  }, [mySales, displayStock, requests]);

  return (
    <div className="flex flex-col gap-5 lg:h-full lg:min-h-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">
            Welcome{profile?.full_name ? `, ${profile.full_name}` : ''}
          </h1>
          <p className="text-sm text-stone-500 mt-0.5">
            Counter Manager shift overview — your sales, live display stock &amp; bake requests
            {lastUpdated && (
              <span className="text-stone-400">
                {' '}
                · Updated {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/sales"
            className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 text-white text-sm font-medium px-3.5 py-2 transition-colors"
          >
            <Receipt className="w-4 h-4" />
            Open POS Billing
          </Link>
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
          <AlertTriangle className="w-4 h-4 shrink-0" />
          Could not load counter dashboard: {error}
        </div>
      )}

      {/* 4 Focused KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <Link
          to="/my-sales"
          className="bg-white border border-stone-200 hover:border-bakery-400 rounded-2xl p-4 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">My Sales Today</span>
            <IndianRupee className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-semibold text-emerald-700 mt-1.5">
            {formatINR(stats.revenue)}
          </p>
          <p className="text-xs text-stone-500 mt-1">
            {stats.billsCount} bill{stats.billsCount === 1 ? '' : 's'} · {stats.pieces} pcs
          </p>
        </Link>

        <Link
          to="/my-sales"
          className="bg-white border border-stone-200 hover:border-bakery-400 rounded-2xl p-4 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Payment Split (Mine)</span>
            <UserCheck className="w-4 h-4 text-bakery-600" />
          </div>
          <div className="mt-2 space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="text-stone-500">Cash</span>
              <span className="font-semibold text-emerald-700">{formatINR(stats.byPayment.cash)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-500">UPI</span>
              <span className="font-semibold text-indigo-700">{formatINR(stats.byPayment.upi)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-500">Card</span>
              <span className="font-semibold text-sky-700">{formatINR(stats.byPayment.card)}</span>
            </div>
          </div>
        </Link>

        <Link
          to="/display-stock"
          className="bg-white border border-stone-200 hover:border-bakery-400 rounded-2xl p-4 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Display Stock Left</span>
            <Store className="w-4 h-4 text-violet-600" />
          </div>
          <p className="text-2xl font-semibold text-stone-900 mt-1.5">
            {stats.totalRemaining}
            <span className="text-sm font-normal text-stone-500"> pcs</span>
          </p>
          <p className="text-xs text-stone-500 mt-1">
            {stats.inStockProducts} / {stats.totalProducts} products available
          </p>
        </Link>

        <Link
          to="/display-stock"
          className="bg-white border border-stone-200 hover:border-amber-300 rounded-2xl p-4 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Bake Requests</span>
            <Bell className={`w-4 h-4 ${stats.pendingGm > 0 ? 'text-amber-600' : 'text-stone-400'}`} />
          </div>
          <p className="text-2xl font-semibold text-stone-900 mt-1.5">
            {stats.pendingGm}
            <span className="text-xs font-normal text-stone-500 ml-1">pending GM</span>
          </p>
          <p className="text-xs text-stone-500 mt-1">
            {stats.approvedKitchen} approved for Kitchen
          </p>
        </Link>
      </div>

      {/* Bottom 2-Column Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        {/* Left: Low / Out on Display */}
        <div className="bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
          <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between shrink-0">
            <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              Low or Out on Display ({stats.lowOrOutProducts.length})
            </h2>
            <Link
              to="/display-stock"
              className="inline-flex items-center gap-1 text-xs font-medium text-bakery-700 hover:underline"
            >
              Request Bake <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
            {loading ? (
              <div className="p-6 text-sm text-stone-500">Checking counter display...</div>
            ) : stats.lowOrOutProducts.length === 0 ? (
              <div className="p-8 text-center text-sm text-emerald-700 bg-emerald-50/40">
                All products are well stocked on the display counter!
              </div>
            ) : (
              stats.lowOrOutProducts.map((p) => {
                const qty = Number(p.on_display);
                return (
                  <div
                    key={p.product_id}
                    className="px-5 py-3 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-stone-900 truncate">{p.name}</p>
                      <p className="text-[11px] text-stone-500 capitalize">{p.category}</p>
                    </div>
                    <span
                      className={`shrink-0 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                        qty <= 0
                          ? 'bg-red-100 text-red-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {qty <= 0 ? '0 left' : `${qty} left`}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: My Recent Bills Today */}
        <div className="bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
          <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between shrink-0">
            <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
              <Receipt className="w-4 h-4 text-bakery-600" />
              My Bills Today
            </h2>
            <Link
              to="/my-sales"
              className="inline-flex items-center gap-1 text-xs font-medium text-bakery-700 hover:underline"
            >
              Open My Sales <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
            {loading ? (
              <div className="p-6 text-sm text-stone-500">Loading your bills...</div>
            ) : stats.recentToday.length === 0 ? (
              <div className="p-8 text-center text-sm text-stone-500 space-y-2">
                <p>You haven&apos;t billed any orders under this login today.</p>
                <Link
                  to="/sales"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-bakery-700 hover:underline"
                >
                  Start first bill in POS <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ) : (
              stats.recentToday.map((s) => {
                const isVoid = s.status === 'voided';
                return (
                  <div
                    key={s.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className={`font-medium truncate ${isVoid ? 'line-through text-stone-400' : 'text-stone-900'}`}>
                        Bill #{s.id}
                        {s.customer_name ? ` · ${s.customer_name}` : ''}
                      </p>
                      <p className="text-[11px] text-stone-500">
                        {new Date(s.sold_at).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}{' '}
                        · {s.sale_items.reduce((sum, i) => sum + Number(i.quantity), 0)} pcs
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                          isVoid ? 'bg-red-100 text-red-700' : PAYMENT_BADGE[s.payment_method]
                        }`}
                      >
                        {isVoid ? 'Void' : s.payment_method}
                      </span>
                      <span className={`font-semibold text-sm ${isVoid ? 'line-through text-stone-400' : 'text-stone-900'}`}>
                        {formatINR(Number(s.total_amount))}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
