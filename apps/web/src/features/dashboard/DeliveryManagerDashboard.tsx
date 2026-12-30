import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowUpRight, Plus, RefreshCw } from 'lucide-react';
import type { DeliveryCustomer, DeliveryOrder, DeliverySlot, FinishedStockRow } from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatINR(value: number): string {
  return `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function slotDeadlineMs(deliveryDate: string, slot: DeliverySlot): number {
  const hour = slot === 'morning' ? '12:00:00' : slot === 'afternoon' ? '17:00:00' : '21:00:00';
  return new Date(`${deliveryDate}T${hour}+05:30`).getTime();
}

function statusBadge(status: DeliveryOrder['status']): { label: string; style: string } {
  if (status === 'packed') return { label: 'Packed', style: 'text-sky-700 bg-sky-50' };
  if (status === 'out_for_delivery') return { label: 'Out', style: 'text-violet-700 bg-violet-50' };
  return { label: 'Pending', style: 'text-amber-700 bg-amber-50' };
}

export function DeliveryManagerDashboard() {
  const { profile } = useAuth();
  const today = localToday();
  const dateLabel = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [customers, setCustomers] = useState<Pick<DeliveryCustomer, 'id' | 'standing_active' | 'standing_items'>[]>([]);
  const [readyStock, setReadyStock] = useState<FinishedStockRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const [ordRes, custRes, stockRes] = await Promise.all([
      supabase
        .from('delivery_orders')
        .select('*')
        .order('delivery_date', { ascending: true })
        .order('id', { ascending: false })
        .limit(200),
      supabase
        .from('delivery_customers')
        .select('id, standing_active, standing_items'),
      supabase.rpc('get_ready_stock_summary'),
    ]);
    const err = ordRes.error || custRes.error || stockRes.error;
    if (err) {
      setError(err.message);
    } else {
      setOrders((ordRes.data ?? []) as DeliveryOrder[]);
      setCustomers((custRes.data ?? []) as Pick<DeliveryCustomer, 'id' | 'standing_active' | 'standing_items'>[]);
      setReadyStock((stockRes.data ?? []) as FinishedStockRow[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const metrics = useMemo(() => {
    const active = orders.filter((o) => o.status === 'pending' || o.status === 'packed' || o.status === 'out_for_delivery');
    const toPack = orders.filter((o) => o.status === 'pending' || o.status === 'packed').length;
    const outNow = orders.filter((o) => o.status === 'out_for_delivery').length;
    const delivered = orders.filter((o) => o.status === 'delivered');
    const failed = orders.filter((o) => o.status === 'failed');
    const deliveredToday = delivered.filter((o) => o.delivery_date === today).length;

    const attempts = delivered.length + failed.length;
    const successRate = attempts > 0 ? Math.round((delivered.length / attempts) * 100) : null;

    const onTimeChecks = delivered
      .filter((o) => o.delivered_at)
      .map((o) => new Date(o.delivered_at!).getTime() <= slotDeadlineMs(o.delivery_date, o.delivery_slot));
    const onTimeRate =
      onTimeChecks.length > 0
        ? Math.round((onTimeChecks.filter(Boolean).length / onTimeChecks.length) * 100)
        : null;

    const codDue = delivered.filter((o) => o.payment_mode === 'cod' && !o.cod_handed_over);
    const codDueAmount = codDue.reduce((s, o) => s + Number(o.cod_collected_amount || o.total_amount), 0);

    const cratesPending = orders
      .filter((o) => o.status !== 'cancelled')
      .reduce((s, o) => s + Math.max(0, Number(o.crates_out || 0) - Number(o.crates_returned || 0)), 0);

    const standingCount = customers.filter(
      (c) => c.standing_active && Array.isArray(c.standing_items) && c.standing_items.length > 0,
    ).length;

    const availableStock = readyStock.filter((r) => Number(r.on_display) > 0);
    const totalPieces = availableStock.reduce((s, r) => s + Number(r.on_display), 0);

    return {
      active,
      toPack,
      outNow,
      deliveredToday,
      successRate,
      onTimeRate,
      codDue,
      codDueAmount,
      cratesPending,
      standingCount,
      customerCount: customers.length,
      availableStock,
      totalPieces,
    };
  }, [orders, customers, readyStock, today]);

  return (
    <div className="space-y-8 py-2">
      {/* Minimal Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-stone-400">{dateLabel}</p>
          <h1 className="text-3xl font-semibold tracking-tight text-stone-900 mt-1">
            {profile?.full_name ? `Hi, ${profile.full_name.replace(/^Demo\s+/i, '')}` : 'Delivery Overview'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/delivery-metrics"
            className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-medium px-3.5 py-2 transition-colors"
          >
            Metrics <ArrowUpRight className="w-3.5 h-3.5 text-stone-400" />
          </Link>
          <Link
            to="/delivery-customers"
            className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-medium px-3.5 py-2 transition-colors"
          >
            B2B Clients <ArrowUpRight className="w-3.5 h-3.5 text-stone-400" />
          </Link>
          <Link
            to="/deliveries"
            className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-medium px-3.5 py-2 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" /> Dispatch
          </Link>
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
        <Link to="/deliveries" className="bg-white border border-stone-200/80 hover:border-stone-300 rounded-2xl p-5 transition-colors">
          <p className="text-xs text-stone-400">To Pack</p>
          <p className="text-2xl font-semibold tracking-tight text-stone-900 mt-2">{metrics.toPack}</p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            {metrics.outNow > 0 ? `${metrics.outNow} out for delivery` : 'Morning & slot queue'}
          </p>
        </Link>

        <Link to="/delivery-metrics" className="bg-white border border-stone-200/80 hover:border-stone-300 rounded-2xl p-5 transition-colors">
          <p className="text-xs text-stone-400">On-Time Rate</p>
          <p className={`text-2xl font-semibold tracking-tight mt-2 ${metrics.onTimeRate !== null && metrics.onTimeRate < 85 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {metrics.onTimeRate !== null ? `${metrics.onTimeRate}%` : '—'}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            {metrics.successRate !== null
              ? `${metrics.successRate}% success · ${metrics.deliveredToday} today`
              : `${metrics.deliveredToday} delivered today`}
          </p>
        </Link>

        <Link to="/delivery-customers" className="bg-white border border-stone-200/80 hover:border-stone-300 rounded-2xl p-5 transition-colors">
          <p className="text-xs text-stone-400">Crates Pending</p>
          <p className={`text-2xl font-semibold tracking-tight mt-2 ${metrics.cratesPending > 0 ? 'text-amber-700' : 'text-stone-900'}`}>
            {metrics.cratesPending}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            {metrics.standingCount} daily standing · {metrics.customerCount} B2B
          </p>
        </Link>

        <Link to="/deliveries" className="bg-white border border-stone-200/80 hover:border-stone-300 rounded-2xl p-5 transition-colors">
          <p className="text-xs text-stone-400">COD to Handover</p>
          <p className={`text-2xl font-semibold tracking-tight mt-2 ${metrics.codDueAmount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {formatINR(metrics.codDueAmount)}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            {metrics.codDue.length > 0
              ? `${metrics.codDue.length} pending Accounts check`
              : 'All settled'}
          </p>
        </Link>
      </div>

      {/* 3 Spacious Minimal Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* 1. Active Dispatch Queue */}
        <section className="bg-white border border-stone-200/80 rounded-2xl p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-stone-900">Dispatch Queue</h2>
              <Link to="/deliveries" className="text-xs text-stone-400 hover:text-stone-900 inline-flex items-center gap-0.5">
                All <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            {metrics.active.length === 0 ? (
              <p className="text-sm text-stone-400">No active orders waiting to go out.</p>
            ) : (
              <div className="space-y-3">
                {metrics.active.slice(0, 4).map((o) => {
                  const b = statusBadge(o.status);
                  return (
                    <div key={o.id} className="flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-stone-900 truncate">{o.customer_name}</p>
                        <p className="text-[11px] text-stone-400 capitalize truncate">
                          {o.route_area ? `${o.route_area} · ` : ''}{o.delivery_slot} · {formatINR(o.total_amount)}
                        </p>
                      </div>
                      <span className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold ${b.style}`}>
                        {b.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-stone-100 flex items-center justify-between text-xs text-stone-400">
            <span>Active runs</span>
            <span className="font-medium text-stone-700">{metrics.active.length}</span>
          </div>
        </section>

        {/* 2. Ready to Pack */}
        <section className="bg-white border border-stone-200/80 rounded-2xl p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-stone-900">Ready to Pack</h2>
              <Link to="/display-stock" className="text-xs text-stone-400 hover:text-stone-900 inline-flex items-center gap-0.5">
                Stock <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            {metrics.availableStock.length === 0 ? (
              <p className="text-sm text-stone-400">No finished pieces on display yet.</p>
            ) : (
              <div className="space-y-3">
                {metrics.availableStock.slice(0, 5).map((item) => (
                  <div key={item.product_id} className="flex items-center justify-between text-sm">
                    <span className="text-stone-700 truncate pr-2">{item.name}</span>
                    <span className="font-semibold text-stone-900 whitespace-nowrap">{item.on_display} pcs</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-stone-100 flex items-center justify-between text-xs text-stone-400">
            <span>Total available</span>
            <span className="font-medium text-stone-700">{metrics.totalPieces} pcs</span>
          </div>
        </section>

        {/* 3. Standing Orders, Crates & COD */}
        <section className="bg-white border border-stone-200/80 rounded-2xl p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-sm font-semibold text-stone-900">Daily Summary</h2>
              <Link to="/delivery-metrics" className="text-xs text-stone-400 hover:text-stone-900 inline-flex items-center gap-0.5">
                Metrics <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-stone-500">Standing daily orders</span>
              <span className="font-semibold text-stone-900">{metrics.standingCount}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-stone-500">Crates pending return</span>
              <span className={`font-semibold ${metrics.cratesPending > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                {metrics.cratesPending}
              </span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-stone-500">Unverified COD drops</span>
              <span className={`font-semibold ${metrics.codDue.length > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                {metrics.codDue.length}
              </span>
            </div>
          </div>

          <div className="pt-4 border-t border-stone-100 flex items-center gap-2">
            <Link to="/deliveries" className="flex-1 text-center rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-medium py-2 transition-colors">
              Loading Sheet
            </Link>
            <Link to="/expenses" className="flex-1 text-center rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-medium py-2 transition-colors">
              + Fuel / Exp
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
