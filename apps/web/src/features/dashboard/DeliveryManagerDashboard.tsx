import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Plus, RefreshCw } from 'lucide-react';
import type { DeliveryCustomer, DeliveryOrder, DeliverySlot, FinishedStockRow } from '@bakery/shared';
import {
  btnIcon,
  btnPrimary,
  btnSecondary,
  LedgerCard,
  PageHeader,
  StatTile,
  TicketChip,
} from '@/components/ui/Ledger';
import { supabase } from '@/lib/supabase';

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatINR(value: number): string {
  return `₹${Math.round(Number(value)).toLocaleString('en-IN')}`;
}

function slotDeadlineMs(deliveryDate: string, slot: DeliverySlot): number {
  const hour = slot === 'morning' ? '12:00:00' : slot === 'afternoon' ? '17:00:00' : '21:00:00';
  return new Date(`${deliveryDate}T${hour}+05:30`).getTime();
}

export function DeliveryManagerDashboard() {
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
      supabase.from('delivery_customers').select('id, standing_active, standing_items'),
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
      onTimeChecks.length > 0 ? Math.round((onTimeChecks.filter(Boolean).length / onTimeChecks.length) * 100) : null;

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
    <div className="space-y-6">
      <PageHeader
        meta={<span>Dispatch desk · {dateLabel}</span>}
        title="Orders & routes"
        actions={
          <>
            <Link to="/delivery-metrics" className={btnSecondary}>Metrics</Link>
            <Link to="/delivery-customers" className={btnSecondary}>B2B clients</Link>
            <Link to="/deliveries" className={btnPrimary}>
              <Plus className="w-4 h-4" strokeWidth={1.5} />
              Dispatch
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
          label="To pack"
          value={metrics.toPack}
          meta={metrics.outNow > 0 ? `${metrics.outNow} out for delivery` : 'Morning & slot queue'}
          to="/deliveries"
        />
        <StatTile
          label="On-time rate"
          value={metrics.onTimeRate !== null ? `${metrics.onTimeRate}%` : '—'}
          meta={
            metrics.successRate !== null
              ? `${metrics.successRate}% success · ${metrics.deliveredToday} today`
              : `${metrics.deliveredToday} delivered today`
          }
          tone={metrics.onTimeRate !== null && metrics.onTimeRate < 85 ? 'warning' : 'positive'}
          to="/delivery-metrics"
        />
        <StatTile
          label="Crates pending"
          value={metrics.cratesPending}
          meta={`${metrics.standingCount} daily standing · ${metrics.customerCount} B2B`}
          tone={metrics.cratesPending > 0 ? 'warning' : 'neutral'}
          to="/delivery-customers"
        />
        <StatTile
          label="COD to handover"
          value={formatINR(metrics.codDueAmount)}
          meta={metrics.codDue.length > 0 ? `${metrics.codDue.length} pending Accounts check` : 'All settled'}
          tone={metrics.codDueAmount > 0 ? 'warning' : 'positive'}
          to="/deliveries"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <LedgerCard
          title="Dispatch queue"
          actionLabel="All orders"
          actionTo="/deliveries"
          footer={
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>Active runs</span>
              <span className="font-mono tabular-nums text-ink">{metrics.active.length}</span>
            </div>
          }
        >
          {metrics.active.length === 0 ? (
            <p className="text-sm text-ink-muted">No active orders waiting to go out</p>
          ) : (
            <div className="divide-y divide-line">
              {metrics.active.slice(0, 5).map((o) => (
                <div key={o.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <TicketChip code={`DEL-${String(o.id).padStart(4, '0')}`} />
                      <p className="font-medium text-ink truncate">{o.customer_name}</p>
                    </div>
                    <p className="text-xs text-ink-muted capitalize mt-1 tabular-nums">
                      {o.route_area ? `${o.route_area} · ` : ''}{o.delivery_slot} · {formatINR(o.total_amount)}
                    </p>
                  </div>
                  <TicketChip
                    code={o.status === 'out_for_delivery' ? 'Out' : o.status === 'packed' ? 'Packed' : 'Pending'}
                    tone={o.status === 'out_for_delivery' ? 'accent' : o.status === 'packed' ? 'positive' : 'warning'}
                    showDot
                  />
                </div>
              ))}
            </div>
          )}
        </LedgerCard>

        <LedgerCard
          title="Ready to pack"
          actionLabel="Display stock"
          actionTo="/display-stock"
          footer={
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>Total available</span>
              <span className="font-mono tabular-nums text-ink">{metrics.totalPieces} pcs</span>
            </div>
          }
        >
          {metrics.availableStock.length === 0 ? (
            <p className="text-sm text-ink-muted">No finished pieces on display yet</p>
          ) : (
            <div className="divide-y divide-line text-sm">
              {metrics.availableStock.slice(0, 5).map((item) => (
                <div key={item.product_id} className="py-2.5 flex items-center justify-between">
                  <span className="text-ink truncate pr-2">{item.name}</span>
                  <span className="font-mono text-[13px] tabular-nums text-ink whitespace-nowrap">
                    {item.on_display} pcs
                  </span>
                </div>
              ))}
            </div>
          )}
        </LedgerCard>

        <LedgerCard
          title="Daily summary"
          actionLabel="Metrics"
          actionTo="/delivery-metrics"
          footer={
            <div className="flex items-center gap-2">
              <Link to="/deliveries" className={`${btnSecondary} flex-1`}>Loading sheet</Link>
              <Link to="/expenses" className={`${btnSecondary} flex-1`}>Log fuel</Link>
            </div>
          }
        >
          <div className="divide-y divide-line text-sm">
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-ink-secondary">Standing daily orders</span>
              <span className="font-mono text-[13px] tabular-nums text-ink">{metrics.standingCount}</span>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-ink-secondary">Crates pending return</span>
              <span className={`font-mono text-[13px] tabular-nums ${metrics.cratesPending > 0 ? 'text-warning' : 'text-positive'}`}>
                {metrics.cratesPending}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-ink-secondary">Unverified COD drops</span>
              <span className={`font-mono text-[13px] tabular-nums ${metrics.codDue.length > 0 ? 'text-warning' : 'text-positive'}`}>
                {metrics.codDue.length}
              </span>
            </div>
          </div>
        </LedgerCard>
      </div>
    </div>
  );
}
