import { useCallback, useEffect, useMemo, useState } from 'react';
import { Calculator, CheckCircle2, Save } from 'lucide-react';
import type { CashClosing } from '@bakery/shared';
import { supabase } from '@/lib/supabase';
import { formatINR, toLocalDateKey, type SaleWithItems } from './types';

interface CashClosingTabProps {
  sales: SaleWithItems[];
  canManageSales: boolean;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function CashClosingTab({ sales, canManageSales, onNotice, onError }: CashClosingTabProps) {
  const [closingDate, setClosingDate] = useState(toLocalDateKey(new Date()));
  const [openingCash, setOpeningCash] = useState('0');
  const [countedCash, setCountedCash] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<CashClosing[]>([]);
  const [loading, setLoading] = useState(true);

  const loadClosings = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const { data, error } = await supabase
      .from('cash_closings')
      .select('*')
      .order('closing_date', { ascending: false })
      .limit(30);
    if (error) {
      onError(error.message);
    } else {
      setHistory((data ?? []) as CashClosing[]);
    }
    setLoading(false);
  }, [onError]);

  useEffect(() => {
    loadClosings();
  }, [loadClosings]);

  const existingForDate = useMemo(
    () => history.find((c) => c.closing_date === closingDate) ?? null,
    [history, closingDate],
  );

  useEffect(() => {
    if (existingForDate) {
      setOpeningCash(String(existingForDate.opening_cash));
      setCountedCash(String(existingForDate.counted_cash));
      setNotes(existingForDate.notes ?? '');
    } else {
      setCountedCash('');
      setNotes('');
    }
  }, [existingForDate]);

  const dayStats = useMemo(() => {
    let cashSales = 0;
    let upiSales = 0;
    let cardSales = 0;
    let billsCount = 0;
    let voidedCount = 0;
    let voidedTotal = 0;

    for (const s of sales) {
      if (toLocalDateKey(s.sold_at) !== closingDate) continue;
      if (s.status === 'voided') {
        voidedCount++;
        voidedTotal += Number(s.total_amount);
        continue;
      }
      billsCount++;
      if (s.payment_method === 'cash') cashSales += Number(s.total_amount);
      if (s.payment_method === 'upi') upiSales += Number(s.total_amount);
      if (s.payment_method === 'card') cardSales += Number(s.total_amount);
    }

    return {
      cashSales,
      upiSales,
      cardSales,
      totalSales: cashSales + upiSales + cardSales,
      billsCount,
      voidedCount,
      voidedTotal,
    };
  }, [sales, closingDate]);

  const parsedOpening = Math.max(0, Number(openingCash) || 0);
  const expectedCash = parsedOpening + dayStats.cashSales;
  const hasCounted = countedCash.trim() !== '';
  const parsedCounted = hasCounted ? Math.max(0, Number(countedCash) || 0) : expectedCash;
  const difference = parsedCounted - expectedCash;

  async function handleSaveClosing() {
    if (!supabase || !canManageSales) return;
    if (!hasCounted) {
      onError('Enter the counted cash in drawer before saving the closing report.');
      return;
    }

    setSaving(true);
    const { error } = await supabase.from('cash_closings').upsert(
      {
        closing_date: closingDate,
        opening_cash: Number(parsedOpening.toFixed(2)),
        expected_cash: Number(expectedCash.toFixed(2)),
        counted_cash: Number(parsedCounted.toFixed(2)),
        difference: Number(difference.toFixed(2)),
        cash_sales: Number(dayStats.cashSales.toFixed(2)),
        upi_sales: Number(dayStats.upiSales.toFixed(2)),
        card_sales: Number(dayStats.cardSales.toFixed(2)),
        voided_count: dayStats.voidedCount,
        voided_total: Number(dayStats.voidedTotal.toFixed(2)),
        bills_count: dayStats.billsCount,
        notes: notes.trim() || null,
        closed_at: new Date().toISOString(),
      },
      { onConflict: 'closing_date' },
    );
    setSaving(false);

    if (error) {
      onError(error.message);
      return;
    }

    onNotice(`Cash closing saved for ${closingDate}.`);
    await loadClosings();
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
      {/* Left: Z-Report Calculator */}
      <div className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl p-5 flex flex-col gap-4 lg:overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-stone-900 inline-flex items-center gap-2">
              <Calculator className="w-4 h-4 text-bakery-600" />
              End-of-Day Closing (Z-Report)
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Compare expected cash drawer balance against physical cash counted.
            </p>
          </div>
          {existingForDate && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-semibold">
              <CheckCircle2 className="w-3 h-3" /> Closed
            </span>
          )}
        </div>

        <label className="block text-xs font-medium text-stone-700">
          Closing Date
          <input
            type="date"
            value={closingDate}
            onChange={(e) => setClosingDate(e.target.value)}
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
          />
        </label>

        {/* Day Totals */}
        <div className="bg-stone-50 border border-stone-200 rounded-xl p-3.5 space-y-2 text-xs">
          <div className="flex justify-between text-stone-600">
            <span>Completed bills</span>
            <span className="font-semibold text-stone-900">{dayStats.billsCount}</span>
          </div>
          <div className="flex justify-between text-stone-600">
            <span>Cash sales</span>
            <span className="font-semibold text-emerald-700">{formatINR(dayStats.cashSales)}</span>
          </div>
          <div className="flex justify-between text-stone-600">
            <span>UPI sales</span>
            <span className="font-semibold text-indigo-700">{formatINR(dayStats.upiSales)}</span>
          </div>
          <div className="flex justify-between text-stone-600">
            <span>Card sales</span>
            <span className="font-semibold text-sky-700">{formatINR(dayStats.cardSales)}</span>
          </div>
          <div className="flex justify-between pt-2 border-t border-stone-200 text-sm font-semibold text-stone-900">
            <span>Total Sales</span>
            <span>{formatINR(dayStats.totalSales)}</span>
          </div>
          {dayStats.voidedCount > 0 && (
            <div className="flex justify-between text-red-600">
              <span>Voided ({dayStats.voidedCount} bills)</span>
              <span>{formatINR(dayStats.voidedTotal)}</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 min-w-0 text-xs font-medium text-stone-700">
            <span className="truncate">Opening Float (₹)</span>
            <input
              type="number"
              min="0"
              step="any"
              disabled={!canManageSales}
              value={openingCash}
              onChange={(e) => setOpeningCash(e.target.value)}
              className="w-full min-w-0 rounded-lg border border-stone-300 px-3 py-2 text-sm disabled:bg-stone-50 focus:outline-none focus:ring-2 focus:ring-bakery-500"
            />
          </label>
          <label className="flex flex-col gap-1 min-w-0 text-xs font-medium text-stone-700">
            <span className="truncate">Counted Cash (₹)</span>
            <input
              type="number"
              min="0"
              step="any"
              disabled={!canManageSales}
              value={countedCash}
              onChange={(e) => setCountedCash(e.target.value)}
              placeholder={String(expectedCash)}
              className="w-full min-w-0 rounded-lg border border-stone-300 px-3 py-2 text-sm disabled:bg-stone-50 focus:outline-none focus:ring-2 focus:ring-bakery-500"
            />
          </label>
        </div>

        <div className="rounded-xl border border-stone-200 p-3.5 space-y-1.5 text-sm">
          <div className="flex justify-between text-stone-600">
            <span>Expected in Drawer</span>
            <span className="font-semibold text-stone-900">{formatINR(expectedCash)}</span>
          </div>
          {hasCounted && (
            <div
              className={`flex justify-between font-semibold ${
                Math.abs(difference) < 0.01
                  ? 'text-emerald-700'
                  : difference > 0
                    ? 'text-amber-700'
                    : 'text-red-700'
              }`}
            >
              <span>
                {Math.abs(difference) < 0.01
                  ? 'Balanced'
                  : difference > 0
                    ? 'Cash Over'
                    : 'Cash Short'}
              </span>
              <span>
                {difference > 0 ? '+' : ''}
                {formatINR(difference)}
              </span>
            </div>
          )}
        </div>

        <label className="block text-xs font-medium text-stone-700">
          Closing Notes (optional)
          <input
            type="text"
            disabled={!canManageSales}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. ₹200 milk expense from drawer"
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm disabled:bg-stone-50 focus:outline-none focus:ring-2 focus:ring-bakery-500"
          />
        </label>

        {canManageSales && (
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveClosing}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-bakery-600 hover:bg-bakery-700 disabled:opacity-50 text-white font-semibold text-sm py-2.5"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : existingForDate ? 'Update Closing Report' : 'Save Closing Report'}
          </button>
        )}
      </div>

      {/* Right: Closing History Table */}
      <div className="lg:col-span-7 bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
        <div className="px-5 py-3.5 border-b border-stone-200 shrink-0">
          <h3 className="font-semibold text-sm text-stone-900">Recent Daily Closings</h3>
        </div>

        <div className="flex-1 overflow-auto">
          {loading ? (
            <div className="p-6 text-sm text-stone-500">Loading closing reports...</div>
          ) : history.length === 0 ? (
            <div className="p-8 text-center text-sm text-stone-500">
              No daily closings saved yet. Enter today&apos;s opening float and counted cash to save your first Z-report.
            </div>
          ) : (
            <table className="w-full text-xs text-left">
              <thead className="bg-stone-50 text-stone-500 uppercase sticky top-0 border-b border-stone-200">
                <tr>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-3 py-2.5 text-right">Bills</th>
                  <th className="px-3 py-2.5 text-right">Cash</th>
                  <th className="px-3 py-2.5 text-right">UPI / Card</th>
                  <th className="px-3 py-2.5 text-right">Expected</th>
                  <th className="px-3 py-2.5 text-right">Counted</th>
                  <th className="px-4 py-2.5 text-right">Diff</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {history.map((c) => {
                  const diff = Number(c.difference);
                  return (
                    <tr
                      key={c.id}
                      onClick={() => setClosingDate(c.closing_date)}
                      className={`cursor-pointer hover:bg-stone-50 ${
                        c.closing_date === closingDate ? 'bg-bakery-50' : ''
                      }`}
                    >
                      <td className="px-4 py-3 font-medium text-stone-900 whitespace-nowrap">
                        {c.closing_date}
                      </td>
                      <td className="px-3 py-3 text-right text-stone-700">{c.bills_count}</td>
                      <td className="px-3 py-3 text-right text-emerald-700 font-medium">
                        {formatINR(Number(c.cash_sales))}
                      </td>
                      <td className="px-3 py-3 text-right text-stone-700">
                        {formatINR(Number(c.upi_sales) + Number(c.card_sales))}
                      </td>
                      <td className="px-3 py-3 text-right text-stone-700">
                        {formatINR(Number(c.expected_cash))}
                      </td>
                      <td className="px-3 py-3 text-right font-medium text-stone-900">
                        {formatINR(Number(c.counted_cash))}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-semibold whitespace-nowrap ${
                          Math.abs(diff) < 0.01
                            ? 'text-emerald-700'
                            : diff > 0
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {Math.abs(diff) < 0.01 ? '₹0' : `${diff > 0 ? '+' : ''}${formatINR(diff)}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
