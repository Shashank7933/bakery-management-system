import { useMemo, useState } from 'react';
import {
  Ban,
  Download,
  MessageCircle,
  Printer,
  Receipt,
  Search,
  TrendingUp,
} from 'lucide-react';
import type { PaymentMethod } from '@bakery/shared';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { supabase } from '@/lib/supabase';
import {
  buildWhatsAppUrl,
  formatINR,
  PAYMENT_BADGE,
  toLocalDateKey,
  type SaleWithItems,
} from './types';

type DatePreset = 'today' | 'yesterday' | '7d' | 'all' | 'custom';
type PaymentFilter = 'all' | PaymentMethod | 'voided';

interface SalesHistoryTabProps {
  sales: SaleWithItems[];
  loading: boolean;
  onDisplayTotal: number;
  canManageSales: boolean;
  onPrintSale: (sale: SaleWithItems) => void;
  onReload: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

function getDateRange(preset: DatePreset, customDate: string): { start: string | null; end: string | null } {
  const now = new Date();
  const todayKey = toLocalDateKey(now);
  if (preset === 'today') return { start: todayKey, end: todayKey };
  if (preset === 'yesterday') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    const yKey = toLocalDateKey(y);
    return { start: yKey, end: yKey };
  }
  if (preset === '7d') {
    const d = new Date(now);
    d.setDate(d.getDate() - 6);
    return { start: toLocalDateKey(d), end: todayKey };
  }
  if (preset === 'custom' && customDate) return { start: customDate, end: customDate };
  return { start: null, end: null };
}

function csvCell(value: string | number | null | undefined): string {
  const s = String(value ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function SalesHistoryTab({
  sales,
  loading,
  onDisplayTotal,
  canManageSales,
  onPrintSale,
  onReload,
  onNotice,
  onError,
}: SalesHistoryTabProps) {
  const [datePreset, setDatePreset] = useState<DatePreset>('today');
  const [customDate, setCustomDate] = useState(toLocalDateKey(new Date()));
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('all');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 200);
  const [selectedSaleId, setSelectedSaleId] = useState<number | null>(sales[0]?.id ?? null);

  const [voidingSaleId, setVoidingSaleId] = useState<number | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidBusy, setVoidBusy] = useState(false);

  const filteredSales = useMemo(() => {
    const { start, end } = getDateRange(datePreset, customDate);
    const q = debouncedSearch.trim().toLowerCase();

    return sales.filter((s) => {
      const key = toLocalDateKey(s.sold_at);
      if (start && key < start) return false;
      if (end && key > end) return false;

      if (paymentFilter === 'voided' && s.status !== 'voided') return false;
      if (paymentFilter !== 'all' && paymentFilter !== 'voided') {
        if (s.status === 'voided') return false;
        if (s.payment_method !== paymentFilter) return false;
      }

      if (q) {
        const hay = [
          `#${s.id}`,
          String(s.id),
          s.customer_name ?? '',
          s.customer_phone ?? '',
          s.sale_items.map((i) => i.products?.name ?? '').join(' '),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [sales, datePreset, customDate, paymentFilter, debouncedSearch]);

  const summary = useMemo(() => {
    let revenue = 0;
    let bills = 0;
    let pieces = 0;
    let voidedCount = 0;
    const byPayment: Record<PaymentMethod, number> = { cash: 0, upi: 0, card: 0 };
    const itemTotals = new Map<string, { name: string; qty: number; revenue: number }>();

    const { start, end } = getDateRange(datePreset, customDate);
    for (const s of sales) {
      const key = toLocalDateKey(s.sold_at);
      if (start && key < start) continue;
      if (end && key > end) continue;

      if (s.status === 'voided') {
        voidedCount++;
        continue;
      }
      bills++;
      revenue += Number(s.total_amount);
      byPayment[s.payment_method] += Number(s.total_amount);
      for (const item of s.sale_items) {
        const qty = Number(item.quantity);
        pieces += qty;
        const name = item.products?.name ?? `Product #${item.product_id}`;
        const prev = itemTotals.get(name) ?? { name, qty: 0, revenue: 0 };
        prev.qty += qty;
        prev.revenue += Number(item.line_total);
        itemTotals.set(name, prev);
      }
    }

    const topItems = Array.from(itemTotals.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);

    return { revenue, bills, pieces, voidedCount, byPayment, topItems };
  }, [sales, datePreset, customDate]);

  const selectedSale = useMemo(
    () =>
      filteredSales.find((s) => s.id === selectedSaleId) ??
      sales.find((s) => s.id === selectedSaleId) ??
      filteredSales[0] ??
      null,
    [filteredSales, sales, selectedSaleId],
  );

  function exportCsv() {
    const header = [
      'Bill ID',
      'Date & Time',
      'Status',
      'Customer',
      'Phone',
      'Items',
      'Pieces',
      'Payment',
      'Subtotal',
      'Discount',
      'Discount Reason',
      'Total',
      'Void Reason',
    ];
    const rows = filteredSales.map((s) => [
      s.id,
      new Date(s.sold_at).toLocaleString('en-IN'),
      s.status ?? 'completed',
      s.customer_name ?? '',
      s.customer_phone ?? '',
      s.sale_items.map((i) => `${i.products?.name ?? 'Item'} x${i.quantity}`).join('; '),
      s.sale_items.reduce((sum, i) => sum + Number(i.quantity), 0),
      s.payment_method.toUpperCase(),
      Number(s.subtotal).toFixed(2),
      Number(s.discount).toFixed(2),
      s.discount_reason ?? '',
      Number(s.total_amount).toFixed(2),
      s.void_reason ?? '',
    ]);
    const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `counter-sales-${datePreset}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function confirmVoidSale() {
    if (!supabase || voidingSaleId === null) return;
    if (!voidReason.trim()) {
      onError('Please enter a reason to void this bill.');
      return;
    }

    setVoidBusy(true);
    const { error } = await supabase.rpc('void_sale', {
      p_sale_id: voidingSaleId,
      p_reason: voidReason.trim(),
    });
    setVoidBusy(false);

    if (error) {
      onError(error.message);
      return;
    }

    const id = voidingSaleId;
    setVoidingSaleId(null);
    setVoidReason('');
    onNotice(`Bill #${id} voided. Pieces restored to display stock.`);
    await onReload();
  }

  const maxTopQty = summary.topItems[0]?.qty ?? 1;

  return (
    <div className="flex flex-col gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Sales Revenue</p>
          <p className="text-xl font-semibold text-emerald-700 mt-0.5">{formatINR(summary.revenue)}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Completed Bills</p>
          <p className="text-xl font-semibold text-stone-900 mt-0.5">
            {summary.bills}
            {summary.voidedCount > 0 && (
              <span className="text-xs font-medium text-red-600 ml-2">
                {summary.voidedCount} void
              </span>
            )}
          </p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Pieces Sold</p>
          <p className="text-xl font-semibold text-stone-900 mt-0.5">{summary.pieces}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">On Display Stock</p>
          <p className="text-xl font-semibold text-bakery-700 mt-0.5">{onDisplayTotal} pcs</p>
        </div>
      </div>

      {/* Filters & Actions */}
      <div className="bg-white border border-stone-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-0.5">
            {(
              [
                ['today', 'Today'],
                ['yesterday', 'Yesterday'],
                ['7d', '7d'],
                ['all', 'All'],
                ['custom', 'Date'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setDatePreset(k)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  datePreset === k ? 'bg-white text-bakery-900 shadow-sm' : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {datePreset === 'custom' && (
            <input
              type="date"
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-bakery-500"
            />
          )}

          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value as PaymentFilter)}
            className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 focus:outline-none focus:ring-2 focus:ring-bakery-500"
          >
            <option value="all">All payments</option>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="voided">Voided only</option>
          </select>
        </div>

        <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
          <div className="relative flex-1 sm:w-52">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Bill #, name, phone..."
              className="w-full rounded-lg border border-stone-300 pl-8 pr-2.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-bakery-500"
            />
          </div>

          <button
            type="button"
            onClick={exportCsv}
            disabled={filteredSales.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 disabled:opacity-45 px-2.5 py-1 text-xs font-medium text-stone-700 shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
        </div>
      </div>

      {/* Main Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        {/* Left: Bills + Top Sellers */}
        <div className="lg:col-span-7 flex flex-col gap-3 lg:min-h-0 lg:h-full overflow-hidden">
          <div className="bg-white border border-stone-200 rounded-2xl flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <span className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
                <Receipt className="w-4 h-4 text-bakery-600" />
                Bills ({filteredSales.length})
              </span>
              <div className="flex flex-wrap gap-1.5 text-xs font-medium">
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
                <div className="p-6 text-sm text-stone-500">Loading sales history...</div>
              ) : filteredSales.length === 0 ? (
                <div className="p-8 text-center text-sm text-stone-500">
                  No bills match this date or filter.
                </div>
              ) : (
                filteredSales.map((s) => {
                  const isVoid = s.status === 'voided';
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSelectedSaleId(s.id);
                        setVoidingSaleId(null);
                      }}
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
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {isVoid ? (
                          <span className="px-2 py-0.5 rounded-full text-xs font-semibold uppercase bg-red-100 text-red-700">
                            Voided
                          </span>
                        ) : (
                          <span className={`px-2 py-0.5 rounded-full text-xs font-semibold uppercase ${PAYMENT_BADGE[s.payment_method]}`}>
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

          {/* Top Sellers Bar Card */}
          {summary.topItems.length > 0 && (
            <div className="bg-white border border-stone-200 rounded-2xl p-4 shrink-0">
              <p className="text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5 mb-2.5">
                <TrendingUp className="w-3.5 h-3.5 text-bakery-600" />
                Top Selling Items (selected period)
              </p>
              <div className="space-y-2">
                {summary.topItems.map((item) => (
                  <div key={item.name} className="flex items-center gap-3 text-xs">
                    <span className="w-32 truncate text-stone-700 font-medium">{item.name}</span>
                    <div className="flex-1 h-2 bg-stone-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-bakery-500 rounded-full"
                        style={{ width: `${Math.round((item.qty / maxTopQty) * 100)}%` }}
                      />
                    </div>
                    <span className="w-12 text-right font-semibold text-stone-900">{item.qty} pcs</span>
                    <span className="w-20 text-right text-stone-500 hidden sm:inline">
                      {formatINR(item.revenue)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Selected Bill Receipt Detail */}
        <div className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl p-5 lg:overflow-y-auto">
          {!selectedSale ? (
            <div className="py-12 text-center text-sm text-stone-500">
              Select a bill to inspect its receipt, print, share, or void.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-semibold text-stone-900">Bill #{selectedSale.id}</h2>
                    {selectedSale.status === 'voided' && (
                      <span className="px-2 py-0.5 rounded-full text-xs font-semibold uppercase bg-red-100 text-red-700">
                        Voided
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-stone-500 mt-0.5">
                    {new Date(selectedSale.sold_at).toLocaleString('en-IN')}
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onPrintSale(selectedSale)}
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

              {selectedSale.status === 'voided' && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-800">
                  <p className="font-semibold">Bill Voided — pieces restored to display stock</p>
                  {selectedSale.void_reason && <p className="mt-0.5">Reason: {selectedSale.void_reason}</p>}
                  {selectedSale.voided_at && (
                    <p className="mt-0.5 text-red-600">
                      {new Date(selectedSale.voided_at).toLocaleString('en-IN')}
                    </p>
                  )}
                </div>
              )}

              {(selectedSale.customer_name || selectedSale.customer_phone) && (
                <div className="bg-stone-50 rounded-xl p-3 text-xs text-stone-700">
                  <p className="font-medium text-stone-900">
                    {selectedSale.customer_name || 'Walk-in customer'}
                  </p>
                  {selectedSale.customer_phone && <p className="mt-0.5">{selectedSale.customer_phone}</p>}
                </div>
              )}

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
                    <span>
                      Discount
                      {selectedSale.discount_reason ? ` (${selectedSale.discount_reason})` : ''}
                    </span>
                    <span>−{formatINR(Number(selectedSale.discount))}</span>
                  </div>
                )}
                <div className="flex justify-between font-semibold text-base text-stone-900 pt-1">
                  <span>Total ({selectedSale.payment_method.toUpperCase()})</span>
                  <span>{formatINR(Number(selectedSale.total_amount))}</span>
                </div>
                {selectedSale.payment_method === 'cash' && selectedSale.amount_received != null && (
                  <>
                    <div className="flex justify-between text-xs text-stone-500">
                      <span>Cash Received</span>
                      <span>{formatINR(Number(selectedSale.amount_received))}</span>
                    </div>
                    <div className="flex justify-between text-xs font-medium text-emerald-700">
                      <span>Change Returned</span>
                      <span>{formatINR(Number(selectedSale.change_given ?? 0))}</span>
                    </div>
                  </>
                )}
              </div>

              {canManageSales && selectedSale.status !== 'voided' && (
                <div className="pt-3 border-t border-stone-200">
                  {voidingSaleId === selectedSale.id ? (
                    <div className="bg-red-50 border border-red-200 rounded-xl p-3 space-y-2.5">
                      <p className="text-xs font-semibold text-red-900">
                        Void / Refund Bill #{selectedSale.id}?
                      </p>
                      <input
                        type="text"
                        value={voidReason}
                        onChange={(e) => setVoidReason(e.target.value)}
                        placeholder="Reason (e.g. wrong item billed, customer returned)"
                        className="w-full rounded-lg border border-red-300 bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-red-400"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={voidBusy}
                          onClick={confirmVoidSale}
                          className="flex-1 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold py-1.5"
                        >
                          {voidBusy ? 'Voiding...' : 'Confirm Void'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setVoidingSaleId(null);
                            setVoidReason('');
                          }}
                          className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setVoidingSaleId(selectedSale.id);
                        setVoidReason('');
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:text-red-700 hover:underline"
                    >
                      <Ban className="w-3.5 h-3.5" /> Void / Refund this bill
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
