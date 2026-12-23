import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Download, Flame, RefreshCw, Trash2 } from 'lucide-react';
import { formatQuantity, type IngredientUnit, type MovementReason, type ProductCategory } from '@bakery/shared';
import { supabase } from '@/lib/supabase';

type RangeKey = 'today' | '7d' | '30d' | 'all';

interface ProductionReportRow {
  id: number;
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

function formatINR(value: number): string {
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function inRange(iso: string, range: RangeKey): boolean {
  if (range === 'all') return true;
  const date = new Date(iso);
  const now = new Date();
  if (range === 'today') {
    return (
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate()
    );
  }
  const days = range === '7d' ? 7 : 30;
  return now.getTime() - date.getTime() <= days * 24 * 60 * 60 * 1000;
}

function csvCell(val: string | number): string {
  const s = String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function ReportsPage() {
  const [range, setRange] = useState<RangeKey>('30d');
  const [production, setProduction] = useState<ProductionReportRow[]>([]);
  const [movements, setMovements] = useState<MovementReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [prodRes, moveRes] = await Promise.all([
      supabase
        .from('production')
        .select('id, batches_made, made_at, products(name, category, yield_pieces)')
        .order('made_at', { ascending: false })
        .limit(500),
      supabase
        .from('stock_movements')
        .select('id, quantity, reason, created_at, batches(cost_per_unit, ingredients(id, name, unit))')
        .order('created_at', { ascending: false })
        .limit(1000),
    ]);

    const firstError = prodRes.error || moveRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      setProduction((prodRes.data ?? []) as unknown as ProductionReportRow[]);
      setMovements((moveRes.data ?? []) as unknown as MovementReportRow[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredProduction = useMemo(
    () => production.filter((p) => inRange(p.made_at, range)),
    [production, range],
  );
  const filteredMovements = useMemo(
    () => movements.filter((m) => inRange(m.created_at, range)),
    [movements, range],
  );

  const summary = useMemo(() => {
    let totalBatches = 0;
    let totalPieces = 0;
    const byProduct = new Map<string, { batches: number; pieces: number; category: ProductCategory }>();

    for (const row of filteredProduction) {
      const name = row.products?.name ?? 'Unknown';
      const batches = Number(row.batches_made);
      const pieces = row.products?.yield_pieces ? Math.round(batches * row.products.yield_pieces) : 0;
      totalBatches += batches;
      totalPieces += pieces;
      const existing = byProduct.get(name) ?? {
        batches: 0,
        pieces: 0,
        category: row.products?.category ?? 'bread',
      };
      existing.batches += batches;
      existing.pieces += pieces;
      byProduct.set(name, existing);
    }

    let purchaseSpend = 0;
    let wasteCount = 0;
    const byIngredient = new Map<
      string,
      { unit: IngredientUnit; purchased: number; used: number; wasted: number }
    >();

    for (const m of filteredMovements) {
      const ing = m.batches?.ingredients;
      const qty = Number(m.quantity);
      if (m.reason === 'purchase' && qty > 0 && m.batches?.cost_per_unit !== null && m.batches?.cost_per_unit !== undefined) {
        purchaseSpend += qty * Number(m.batches.cost_per_unit);
      }
      if (m.reason === 'waste') wasteCount++;

      if (!ing) continue;
      const entry = byIngredient.get(ing.name) ?? {
        unit: ing.unit,
        purchased: 0,
        used: 0,
        wasted: 0,
      };
      if (m.reason === 'purchase' && qty > 0) entry.purchased += qty;
      if (m.reason === 'production' && qty < 0) entry.used += Math.abs(qty);
      if (m.reason === 'waste' && qty < 0) entry.wasted += Math.abs(qty);
      byIngredient.set(ing.name, entry);
    }

    const productRows = [...byProduct.entries()]
      .map(([name, val]) => ({ name, ...val }))
      .sort((a, b) => b.pieces - a.pieces);

    const usageRows = [...byIngredient.entries()]
      .map(([name, val]) => ({ name, ...val }))
      .filter((r) => r.used > 0 || r.wasted > 0 || r.purchased > 0)
      .sort((a, b) => b.used - a.used || b.wasted - a.wasted || b.purchased - a.purchased);

    const wasteAndCorrections = filteredMovements.filter(
      (m) => m.reason === 'waste' || m.reason === 'correction',
    );

    return {
      totalBatches,
      totalPieces,
      purchaseSpend,
      wasteCount,
      productRows,
      usageRows,
      wasteAndCorrections,
    };
  }, [filteredProduction, filteredMovements]);

  function handleExportCsv() {
    const lines: string[] = [
      'type,date,item,reason,quantity,unit',
      ...filteredMovements.map((m) => {
        const ing = m.batches?.ingredients;
        return [
          'movement',
          m.created_at,
          ing?.name ?? 'Unknown',
          m.reason,
          m.quantity,
          ing?.unit ?? '',
        ]
          .map(csvCell)
          .join(',');
      }),
      ...filteredProduction.map((p) => {
        const pcs = p.products?.yield_pieces
          ? Math.round(Number(p.batches_made) * p.products.yield_pieces)
          : '';
        return ['production', p.made_at, p.products?.name ?? 'Unknown', 'baked', p.batches_made, pcs ? `batches (${pcs} pcs)` : 'batches']
          .map(csvCell)
          .join(',');
      }),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bakery-report-${range}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">Reports</h1>
          <p className="text-sm text-stone-500 mt-0.5">
            Production output, ingredient usage, purchase spend, and waste summary.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-stone-200 bg-white p-1">
            {(
              [
                { id: 'today', label: 'Today' },
                { id: '7d', label: '7d' },
                { id: '30d', label: '30d' },
                { id: 'all', label: 'All' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  range === opt.id ? 'bg-bakery-100 text-bakery-900' : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-700 text-sm font-medium px-3 py-1.5"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 disabled:opacity-50 text-white text-sm font-medium px-3.5 py-1.5"
          >
            <Download className="w-4 h-4" /> Export CSV
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Batches Baked</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{summary.totalBatches}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Est. Pieces Produced</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{summary.totalPieces}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Purchase Spend</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{formatINR(summary.purchaseSpend)}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Waste Logs</p>
          <p className={`text-2xl font-semibold mt-1 ${summary.wasteCount > 0 ? 'text-red-700' : 'text-stone-900'}`}>
            {summary.wasteCount}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-stone-200 flex items-center gap-2">
            <Flame className="w-4 h-4 text-bakery-600" />
            <h2 className="font-semibold text-sm text-stone-900">Production Summary</h2>
          </div>

          {loading ? (
            <div className="p-5 text-sm text-stone-500">Loading...</div>
          ) : summary.productRows.length === 0 ? (
            <div className="p-6 text-center text-sm text-stone-500">No production recorded in this period.</div>
          ) : (
            <div className="divide-y divide-stone-100">
              {summary.productRows.map((row) => {
                const share = summary.totalPieces > 0 ? Math.round((row.pieces / summary.totalPieces) * 100) : 0;
                return (
                  <div key={row.name} className="px-5 py-3 space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-stone-900">{row.name}</span>
                      <span className="text-stone-700">
                        {row.batches} batch{row.batches === 1 ? '' : 'es'} · <strong>{row.pieces} pcs</strong>
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-stone-100 overflow-hidden">
                      <div className="h-full rounded-full bg-bakery-500" style={{ width: `${share}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-stone-200 flex items-center gap-2">
            <Trash2 className="w-4 h-4 text-stone-500" />
            <h2 className="font-semibold text-sm text-stone-900">Waste &amp; Stock Corrections</h2>
          </div>

          {loading ? (
            <div className="p-5 text-sm text-stone-500">Loading...</div>
          ) : summary.wasteAndCorrections.length === 0 ? (
            <div className="p-6 text-center text-sm text-emerald-800 bg-emerald-50/40">
              No waste or manual stock corrections logged in this period.
            </div>
          ) : (
            <ul className="divide-y divide-stone-100">
              {summary.wasteAndCorrections.map((m) => {
                const ing = m.batches?.ingredients;
                return (
                  <li key={m.id} className="px-5 py-3 flex items-center justify-between text-sm">
                    <div>
                      <p className="font-medium text-stone-900">{ing?.name ?? 'Ingredient'}</p>
                      <p className="text-xs text-stone-500">
                        {new Date(m.created_at).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-stone-800">
                        {ing ? formatQuantity(Number(m.quantity), ing.unit) : m.quantity}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium capitalize ${
                          m.reason === 'waste' ? 'bg-red-100 text-red-800' : 'bg-sky-100 text-sky-900'
                        }`}
                      >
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

      <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-stone-200">
          <h2 className="font-semibold text-sm text-stone-900">Ingredient Usage Breakdown</h2>
        </div>

        {loading ? (
          <div className="p-5 text-sm text-stone-500">Loading...</div>
        ) : summary.usageRows.length === 0 ? (
          <div className="p-6 text-center text-sm text-stone-500">No ingredient activity in this period.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-stone-50 border-b border-stone-200 text-xs text-stone-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Ingredient</th>
                  <th className="px-4 py-3 font-medium text-right">Purchased</th>
                  <th className="px-4 py-3 font-medium text-right">Used (Baking)</th>
                  <th className="px-5 py-3 font-medium text-right">Wasted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {summary.usageRows.map((row) => (
                  <tr key={row.name} className="hover:bg-stone-50">
                    <td className="px-5 py-3 font-medium text-stone-900">{row.name}</td>
                    <td className="px-4 py-3 text-right text-emerald-700 whitespace-nowrap">
                      {row.purchased > 0 ? formatQuantity(row.purchased, row.unit) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right text-bakery-900 font-medium whitespace-nowrap">
                      {row.used > 0 ? formatQuantity(row.used, row.unit) : '—'}
                    </td>
                    <td className="px-5 py-3 text-right text-red-700 whitespace-nowrap">
                      {row.wasted > 0 ? formatQuantity(row.wasted, row.unit) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
