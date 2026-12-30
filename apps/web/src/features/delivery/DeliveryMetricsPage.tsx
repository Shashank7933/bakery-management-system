import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowUpRight,
  Download,
  Gauge,
  RefreshCw,
} from 'lucide-react';
import type { DeliveryOrder, DeliveryPaymentMode, DeliverySlot } from '@bakery/shared';
import { supabase } from '@/lib/supabase';

type RangeKey = 'today' | '7d' | '30d' | 'month' | 'all';

function localDateStr(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base);
  next.setDate(next.getDate() + days);
  return next;
}

function formatINR(value: number): string {
  return `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function formatDuration(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes) || minutes < 0) return '—';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatShortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function slotDeadlineMs(deliveryDate: string, slot: DeliverySlot): number {
  const hour = slot === 'morning' ? '12:00:00' : slot === 'afternoon' ? '17:00:00' : '21:00:00';
  return new Date(`${deliveryDate}T${hour}+05:30`).getTime();
}

function isOnTime(order: DeliveryOrder): boolean | null {
  if (order.status !== 'delivered' || !order.delivered_at) return null;
  const deliveredMs = new Date(order.delivered_at).getTime();
  return deliveredMs <= slotDeadlineMs(order.delivery_date, order.delivery_slot);
}

function minutesBetween(startIso: string | null, endIso: string | null): number | null {
  if (!startIso || !endIso) return null;
  const diff = (new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000;
  return diff >= 0 ? diff : null;
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

const slotLabels: Record<DeliverySlot, string> = {
  morning: 'Morning (by 12 PM)',
  afternoon: 'Afternoon (by 5 PM)',
  evening: 'Evening (by 9 PM)',
};

const paymentLabels: Record<DeliveryPaymentMode, string> = {
  cod: 'COD',
  upi: 'UPI',
  paid: 'Prepaid',
  credit: 'Credit (B2B)',
};

export function DeliveryMetricsPage() {
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [range, setRange] = useState<RangeKey>('30d');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const { data, error: fetchErr } = await supabase
      .from('delivery_orders')
      .select('*')
      .order('delivery_date', { ascending: false })
      .order('id', { ascending: false });
    if (fetchErr) {
      setError(fetchErr.message);
    } else {
      setOrders((data ?? []) as DeliveryOrder[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const now = new Date();
    const today = localDateStr(now);
    const startStr =
      range === 'today'
        ? today
        : range === '7d'
          ? localDateStr(addDays(now, -6))
          : range === '30d'
            ? localDateStr(addDays(now, -29))
            : range === 'month'
              ? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
              : null;

    return orders.filter((o) => {
      if (!startStr) return true;
      return o.delivery_date >= startStr && o.delivery_date <= today;
    });
  }, [orders, range]);

  const summary = useMemo(() => {
    const delivered = filtered.filter((o) => o.status === 'delivered');
    const failed = filtered.filter((o) => o.status === 'failed');
    const cancelled = filtered.filter((o) => o.status === 'cancelled');
    const completedAttempts = delivered.length + failed.length;
    const successRate = completedAttempts > 0 ? Math.round((delivered.length / completedAttempts) * 100) : null;

    const onTimeChecks = delivered.map(isOnTime).filter((v): v is boolean => v !== null);
    const onTimeCount = onTimeChecks.filter(Boolean).length;
    const onTimeRate = onTimeChecks.length > 0 ? Math.round((onTimeCount / onTimeChecks.length) * 100) : null;

    const fulfillMins = delivered
      .map((o) => minutesBetween(o.created_at, o.delivered_at))
      .filter((v): v is number => v !== null);
    const packToDispatchMins = filtered
      .map((o) => minutesBetween(o.packed_at, o.dispatched_at))
      .filter((v): v is number => v !== null);
    const transitMins = delivered
      .map((o) => minutesBetween(o.dispatched_at, o.delivered_at))
      .filter((v): v is number => v !== null);

    const deliveredValue = delivered.reduce((s, o) => s + Number(o.total_amount), 0);
    const codDelivered = delivered.filter((o) => o.payment_mode === 'cod');
    const codTotal = codDelivered.reduce((s, o) => s + Number(o.cod_collected_amount || o.total_amount), 0);
    const codHandedOver = codDelivered
      .filter((o) => o.cod_handed_over)
      .reduce((s, o) => s + Number(o.cod_collected_amount || o.total_amount), 0);
    const codPending = Math.max(0, codTotal - codHandedOver);

    return {
      totalOrders: filtered.length,
      deliveredCount: delivered.length,
      failedCount: failed.length,
      cancelledCount: cancelled.length,
      successRate,
      onTimeRate,
      onTimeCount,
      onTimeTotal: onTimeChecks.length,
      avgFulfill: average(fulfillMins),
      avgPackToDispatch: average(packToDispatchMins),
      avgTransit: average(transitMins),
      deliveredValue,
      codTotal,
      codHandedOver,
      codPending,
      codHandoverPct: codTotal > 0 ? Math.round((codHandedOver / codTotal) * 100) : null,
      failedOrders: failed,
    };
  }, [filtered]);

  const drivers = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        total: number;
        delivered: number;
        failed: number;
        onTimeOk: number;
        onTimeAll: number;
        times: number[];
        value: number;
        codPending: number;
      }
    >();

    for (const o of filtered) {
      const name = o.driver_name?.trim() || 'Unassigned';
      if (!map.has(name)) {
        map.set(name, {
          name,
          total: 0,
          delivered: 0,
          failed: 0,
          onTimeOk: 0,
          onTimeAll: 0,
          times: [],
          value: 0,
          codPending: 0,
        });
      }
      const d = map.get(name)!;
      d.total++;
      if (o.status === 'delivered') {
        d.delivered++;
        d.value += Number(o.total_amount);
        const ot = isOnTime(o);
        if (ot !== null) {
          d.onTimeAll++;
          if (ot) d.onTimeOk++;
        }
        const mins = minutesBetween(o.dispatched_at || o.created_at, o.delivered_at);
        if (mins !== null) d.times.push(mins);
        if (o.payment_mode === 'cod' && !o.cod_handed_over) {
          d.codPending += Number(o.cod_collected_amount || o.total_amount);
        }
      } else if (o.status === 'failed') {
        d.failed++;
      }
    }

    return Array.from(map.values()).sort((a, b) => b.delivered - a.delivered || b.value - a.value);
  }, [filtered]);

  const bySlot = useMemo(() => {
    return (['morning', 'afternoon', 'evening'] as DeliverySlot[]).map((slot) => {
      const rows = filtered.filter((o) => o.delivery_slot === slot);
      const del = rows.filter((o) => o.status === 'delivered');
      const otChecks = del.map(isOnTime).filter((v): v is boolean => v !== null);
      const otPct = otChecks.length > 0 ? Math.round((otChecks.filter(Boolean).length / otChecks.length) * 100) : null;
      return {
        slot,
        label: slotLabels[slot],
        total: rows.length,
        delivered: del.length,
        value: del.reduce((s, o) => s + Number(o.total_amount), 0),
        onTimePct: otPct,
      };
    });
  }, [filtered]);

  const byType = useMemo(() => {
    const wholesale = filtered.filter((o) => o.order_type === 'wholesale');
    const home = filtered.filter((o) => o.order_type === 'home');
    return {
      wholesale: {
        count: wholesale.length,
        value: wholesale.filter((o) => o.status === 'delivered').reduce((s, o) => s + Number(o.total_amount), 0),
      },
      home: {
        count: home.length,
        value: home.filter((o) => o.status === 'delivered').reduce((s, o) => s + Number(o.total_amount), 0),
      },
    };
  }, [filtered]);

  const byPayment = useMemo(() => {
    return (['cod', 'upi', 'paid', 'credit'] as DeliveryPaymentMode[]).map((mode) => {
      const rows = filtered.filter((o) => o.status === 'delivered' && o.payment_mode === mode);
      return {
        mode,
        label: paymentLabels[mode],
        count: rows.length,
        value: rows.reduce((s, o) => s + Number(o.total_amount), 0),
      };
    });
  }, [filtered]);

  const topProducts = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; revenue: number }>();
    for (const o of filtered) {
      if (o.status !== 'delivered') continue;
      for (const it of o.items ?? []) {
        const key = it.name || String(it.product_id);
        const cur = map.get(key) ?? { name: it.name || 'Product', qty: 0, revenue: 0 };
        cur.qty += Number(it.quantity) || 0;
        cur.revenue += Number(it.line_total) || 0;
        map.set(key, cur);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.qty - a.qty).slice(0, 6);
  }, [filtered]);

  function exportCsv() {
    const header = ['Driver', 'Total Orders', 'Delivered', 'Failed', 'Success %', 'On-Time %', 'Avg Drop Time (min)', 'Delivered Value (INR)', 'COD Pending (INR)'];
    const lines = [
      header.join(','),
      ...drivers.map((d) => {
        const attempts = d.delivered + d.failed;
        const succ = attempts > 0 ? Math.round((d.delivered / attempts) * 100) : '';
        const ot = d.onTimeAll > 0 ? Math.round((d.onTimeOk / d.onTimeAll) * 100) : '';
        const avg = average(d.times);
        return [
          `"${d.name.replace(/"/g, '""')}"`,
          d.total,
          d.delivered,
          d.failed,
          succ,
          ot,
          avg !== null ? Math.round(avg) : '',
          d.value,
          d.codPending,
        ].join(',');
      }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `delivery-metrics-${range}-${localDateStr()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6 pb-4">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-stone-400">Delivery Analytics</p>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900 mt-0.5 inline-flex items-center gap-2">
            <Gauge className="w-6 h-6 text-violet-600" />
            Delivery Performance Metrics
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 bg-stone-100 p-1 rounded-xl text-xs font-medium">
            {(
              [
                ['today', 'Today'],
                ['7d', '7d'],
                ['30d', '30d'],
                ['month', 'Month'],
                ['all', 'All'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setRange(k)}
                className={`px-2.5 py-1 rounded-lg transition-colors ${
                  range === k ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <Link
            to="/deliveries"
            className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-medium px-3 py-2"
          >
            Orders <ArrowUpRight className="w-3.5 h-3.5 text-stone-400" />
          </Link>
          <button
            type="button"
            onClick={exportCsv}
            disabled={drivers.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white text-xs font-medium px-3 py-2"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            title="Refresh"
            className="rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-500 p-2"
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

      {/* 4 Minimal KPI Tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-stone-200/80 rounded-2xl p-5">
          <p className="text-xs text-stone-400">Success Rate</p>
          <p className="text-2xl font-semibold tracking-tight text-emerald-700 mt-2">
            {summary.successRate !== null ? `${summary.successRate}%` : '—'}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            {summary.deliveredCount} delivered · {summary.failedCount} failed
          </p>
        </div>

        <div className="bg-white border border-stone-200/80 rounded-2xl p-5">
          <p className="text-xs text-stone-400">On-Time Rate</p>
          <p className={`text-2xl font-semibold tracking-tight mt-2 ${summary.onTimeRate !== null && summary.onTimeRate < 85 ? 'text-amber-700' : 'text-stone-900'}`}>
            {summary.onTimeRate !== null ? `${summary.onTimeRate}%` : '—'}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            {summary.onTimeTotal > 0
              ? `${summary.onTimeCount} / ${summary.onTimeTotal} within slot`
              : 'Measured on slot deadline'}
          </p>
        </div>

        <div className="bg-white border border-stone-200/80 rounded-2xl p-5">
          <p className="text-xs text-stone-400">Avg Fulfillment Time</p>
          <p className="text-2xl font-semibold tracking-tight text-violet-700 mt-2">
            {formatDuration(summary.avgFulfill)}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            Transit {formatDuration(summary.avgTransit)} · Pack→Van {formatDuration(summary.avgPackToDispatch)}
          </p>
        </div>

        <div className="bg-white border border-stone-200/80 rounded-2xl p-5">
          <p className="text-xs text-stone-400">Delivered Value</p>
          <p className="text-2xl font-semibold tracking-tight text-stone-900 mt-2">
            {formatINR(summary.deliveredValue)}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            {summary.codHandoverPct !== null
              ? `COD handover ${summary.codHandoverPct}% (${formatINR(summary.codPending)} due)`
              : `${summary.totalOrders} total orders`}
          </p>
        </div>
      </div>

      {/* Driver Performance Leaderboard */}
      <section className="bg-white border border-stone-200/80 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-stone-100 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-stone-900">Driver Performance</h2>
          <span className="text-xs text-stone-400">{drivers.length} driver{drivers.length === 1 ? '' : 's'}</span>
        </div>
        {drivers.length === 0 ? (
          <div className="p-8 text-center text-sm text-stone-400">
            No delivery orders in this date range yet. Create and dispatch orders in{' '}
            <Link to="/deliveries" className="text-stone-700 underline hover:text-stone-900">Orders &amp; Dispatch</Link>{' '}
            to populate live metrics.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-stone-50 text-stone-500 border-b border-stone-100">
                <tr>
                  <th className="px-6 py-3 font-medium">Driver</th>
                  <th className="px-3 py-3 font-medium text-right">Drops</th>
                  <th className="px-3 py-3 font-medium text-right">Delivered</th>
                  <th className="px-3 py-3 font-medium text-right">Failed</th>
                  <th className="px-3 py-3 font-medium text-right">Success</th>
                  <th className="px-3 py-3 font-medium text-right">On-Time</th>
                  <th className="px-3 py-3 font-medium text-right">Avg Time</th>
                  <th className="px-3 py-3 font-medium text-right">Value</th>
                  <th className="px-6 py-3 font-medium text-right">COD Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {drivers.map((d) => {
                  const attempts = d.delivered + d.failed;
                  const succ = attempts > 0 ? Math.round((d.delivered / attempts) * 100) : null;
                  const ot = d.onTimeAll > 0 ? Math.round((d.onTimeOk / d.onTimeAll) * 100) : null;
                  return (
                    <tr key={d.name} className="hover:bg-stone-50">
                      <td className="px-6 py-3 font-semibold text-stone-900">{d.name}</td>
                      <td className="px-3 py-3 text-right text-stone-600">{d.total}</td>
                      <td className="px-3 py-3 text-right text-emerald-700 font-medium">{d.delivered}</td>
                      <td className="px-3 py-3 text-right text-red-600">{d.failed}</td>
                      <td className="px-3 py-3 text-right font-medium text-stone-800">{succ !== null ? `${succ}%` : '—'}</td>
                      <td className="px-3 py-3 text-right text-stone-700">{ot !== null ? `${ot}%` : '—'}</td>
                      <td className="px-3 py-3 text-right text-stone-600">{formatDuration(average(d.times))}</td>
                      <td className="px-3 py-3 text-right font-semibold text-stone-900">{formatINR(d.value)}</td>
                      <td className={`px-6 py-3 text-right font-medium ${d.codPending > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {d.codPending > 0 ? formatINR(d.codPending) : '₹0'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 3 Spacious Breakdown Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Slots & Order Types */}
        <section className="bg-white border border-stone-200/80 rounded-2xl p-6 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-stone-900 mb-3">By Delivery Slot</h2>
            <div className="space-y-3">
              {bySlot.map((s) => {
                const pct = summary.totalOrders > 0 ? Math.round((s.total / summary.totalOrders) * 100) : 0;
                return (
                  <div key={s.slot} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-stone-700">{s.label}</span>
                      <span className="text-stone-500">
                        {s.delivered}/{s.total} · {s.onTimePct !== null ? `${s.onTimePct}% OT` : '—'}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-stone-100 overflow-hidden">
                      <div className="h-full rounded-full bg-violet-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-stone-100 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-stone-50 p-3">
              <p className="text-stone-400">Wholesale / B2B</p>
              <p className="font-semibold text-stone-900 mt-1">{byType.wholesale.count} orders</p>
              <p className="text-[11px] text-stone-500">{formatINR(byType.wholesale.value)}</p>
            </div>
            <div className="rounded-xl bg-stone-50 p-3">
              <p className="text-stone-400">Home Delivery</p>
              <p className="font-semibold text-stone-900 mt-1">{byType.home.count} orders</p>
              <p className="text-[11px] text-stone-500">{formatINR(byType.home.value)}</p>
            </div>
          </div>
        </section>

        {/* Payment & COD */}
        <section className="bg-white border border-stone-200/80 rounded-2xl p-6 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-stone-900 mb-3">Payment Mix (Delivered)</h2>
            <div className="space-y-2.5 text-xs">
              {byPayment.map((p) => (
                <div key={p.mode} className="flex items-center justify-between">
                  <span className="text-stone-600">{p.label} <span className="text-stone-400">({p.count})</span></span>
                  <span className="font-semibold text-stone-900">{formatINR(p.value)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-stone-100 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-stone-500">COD Collected</span>
              <span className="font-medium text-stone-900">{formatINR(summary.codTotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-500">Handed to Accounts</span>
              <span className="font-medium text-emerald-700">{formatINR(summary.codHandedOver)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-500">Pending Handover</span>
              <span className={`font-semibold ${summary.codPending > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                {formatINR(summary.codPending)}
              </span>
            </div>
          </div>
        </section>

        {/* Top Delivered Products */}
        <section className="bg-white border border-stone-200/80 rounded-2xl p-6 flex flex-col justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-stone-900 mb-3">Top Delivered Items</h2>
            {topProducts.length === 0 ? (
              <p className="text-xs text-stone-400">No delivered items in this period yet.</p>
            ) : (
              <div className="space-y-2.5 text-xs">
                {topProducts.map((item) => (
                  <div key={item.name} className="flex items-center justify-between">
                    <span className="text-stone-700 truncate pr-2">{item.name}</span>
                    <span className="text-stone-500 whitespace-nowrap">
                      <strong className="text-stone-900">{item.qty}</strong> pcs · {formatINR(item.revenue)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-stone-100 flex items-center justify-between text-xs text-stone-400">
            <span>Cancelled orders</span>
            <span className="font-medium text-stone-700">{summary.cancelledCount}</span>
          </div>
        </section>
      </div>

      {/* Failed Drops Log */}
      {summary.failedOrders.length > 0 && (
        <section className="bg-white border border-red-200/80 rounded-2xl p-6 space-y-3">
          <h2 className="text-sm font-semibold text-red-900">Failed Drops ({summary.failedOrders.length})</h2>
          <div className="divide-y divide-stone-100 text-xs">
            {summary.failedOrders.map((o) => (
              <div key={o.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-stone-900">
                    DEL-{String(o.id).padStart(4, '0')} · {o.customer_name}
                  </p>
                  <p className="text-stone-500">
                    {formatShortDate(o.delivery_date)} · {o.driver_name || 'Unassigned'}
                    {o.failure_reason ? ` · Reason: ${o.failure_reason}` : ''}
                  </p>
                </div>
                <span className="font-semibold text-red-700">{formatINR(o.total_amount)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
