import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpDown,
  Cookie,
  Croissant,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { ProductCategory } from '@bakery/shared';
import { supabase } from '@/lib/supabase';

interface RawMarginRow {
  product_id: number;
  name: string;
  category: ProductCategory;
  selling_price: number | null;
  cost_per_piece: number | null;
  missing_cost_items: number;
  units_sold: number;
  revenue: number;
}

interface MarginRow extends RawMarginRow {
  profit_per_piece: number | null;
  margin_pct: number | null;
  est_cost_total: number;
  est_gross_profit: number;
}

type RangePreset = 'today' | '7d' | '30d' | 'all';
type CategoryFilter = 'all' | 'bread' | 'biscuit' | 'low_margin';
type SortKey = 'margin_desc' | 'margin_asc' | 'profit_desc' | 'revenue_desc' | 'name';

const LOW_MARGIN_THRESHOLD = 30;

function formatINR(value: number): string {
  return `₹${Number(value).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getRangeBounds(preset: RangePreset): { start: string | null; end: string | null } {
  if (preset === 'all') return { start: null, end: null };
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  if (preset === '7d') start.setDate(start.getDate() - 6);
  if (preset === '30d') start.setDate(start.getDate() - 29);
  return { start: start.toISOString(), end: end.toISOString() };
}

export function MarginReportsPage() {
  const [rawRows, setRawRows] = useState<RawMarginRow[]>([]);
  const [range, setRange] = useState<RangePreset>('30d');
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [sortBy, setSortBy] = useState<SortKey>('margin_desc');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const { start, end } = getRangeBounds(range);
    const { data, error: rpcError } = await supabase.rpc('get_margin_report', {
      p_start: start,
      p_end: end,
    });

    if (rpcError) {
      setError(rpcError.message);
    } else {
      const payload = (data ?? {}) as { products?: RawMarginRow[] };
      setRawRows(Array.isArray(payload.products) ? payload.products : []);
    }
    setLoading(false);
  }, [range]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const rows = useMemo<MarginRow[]>(() => {
    return rawRows.map((r) => {
      const price = r.selling_price !== null ? Number(r.selling_price) : null;
      const cost = r.cost_per_piece !== null ? Number(r.cost_per_piece) : null;
      const units = Number(r.units_sold ?? 0);
      const revenue = Number(r.revenue ?? 0);
      const profitPerPiece = price !== null && cost !== null ? price - cost : null;
      const marginPct =
        price !== null && price > 0 && cost !== null ? ((price - cost) / price) * 100 : null;
      const estCostTotal = cost !== null ? cost * units : 0;
      const estGrossProfit = revenue - estCostTotal;
      return {
        ...r,
        selling_price: price,
        cost_per_piece: cost,
        units_sold: units,
        revenue,
        profit_per_piece: profitPerPiece,
        margin_pct: marginPct,
        est_cost_total: estCostTotal,
        est_gross_profit: estGrossProfit,
      };
    });
  }, [rawRows]);

  const kpis = useMemo(() => {
    const priced = rows.filter((r) => r.margin_pct !== null);
    const avgMargin =
      priced.length > 0
        ? priced.reduce((s, r) => s + (r.margin_pct ?? 0), 0) / priced.length
        : 0;

    const breads = priced.filter((r) => r.category === 'bread');
    const biscuits = priced.filter((r) => r.category === 'biscuit');
    const breadAvg =
      breads.length > 0
        ? breads.reduce((s, r) => s + (r.margin_pct ?? 0), 0) / breads.length
        : 0;
    const biscuitAvg =
      biscuits.length > 0
        ? biscuits.reduce((s, r) => s + (r.margin_pct ?? 0), 0) / biscuits.length
        : 0;

    const highest = [...priced].sort((a, b) => (b.margin_pct ?? 0) - (a.margin_pct ?? 0))[0] ?? null;
    const lowest = [...priced].sort((a, b) => (a.margin_pct ?? 0) - (b.margin_pct ?? 0))[0] ?? null;
    const lowCount = priced.filter((r) => (r.margin_pct ?? 0) < LOW_MARGIN_THRESHOLD).length;

    const totalRevenue = rows.reduce((s, r) => s + r.revenue, 0);
    const totalEstProfit = rows.reduce((s, r) => s + (r.units_sold > 0 ? r.est_gross_profit : 0), 0);
    const totalUnitsSold = rows.reduce((s, r) => s + r.units_sold, 0);
    const periodMarginPct = totalRevenue > 0 ? (totalEstProfit / totalRevenue) * 100 : 0;

    return {
      avgMargin,
      breadAvg,
      biscuitAvg,
      highest,
      lowest,
      lowCount,
      totalRevenue,
      totalEstProfit,
      totalUnitsSold,
      periodMarginPct,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (filter === 'bread' && r.category !== 'bread') return false;
      if (filter === 'biscuit' && r.category !== 'biscuit') return false;
      if (filter === 'low_margin' && (r.margin_pct === null || r.margin_pct >= LOW_MARGIN_THRESHOLD)) {
        return false;
      }
      if (q && !r.name.toLowerCase().includes(q)) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'margin_desc') return (b.margin_pct ?? -999) - (a.margin_pct ?? -999);
      if (sortBy === 'margin_asc') return (a.margin_pct ?? 999) - (b.margin_pct ?? 999);
      if (sortBy === 'profit_desc') return (b.profit_per_piece ?? -999) - (a.profit_per_piece ?? -999);
      if (sortBy === 'revenue_desc') return b.revenue - a.revenue;
      return a.name.localeCompare(b.name);
    });
  }, [rows, filter, search, sortBy]);

  return (
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">Profit Margin Reports</h1>
          <p className="text-sm text-stone-500 mt-0.5">
            High-level product margins, category averages &amp; sales profit overview (read-only).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-stone-200 bg-white p-1 text-xs font-medium">
            {(
              [
                ['today', 'Today'],
                ['7d', '7d'],
                ['30d', '30d'],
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
            onClick={loadReport}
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

      {/* High-Level KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Avg Catalog Margin</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">
            {kpis.avgMargin.toFixed(1)}%
          </p>
          <p className="text-[11px] text-stone-500 mt-1">
            Breads {kpis.breadAvg.toFixed(1)}% · Biscuits {kpis.biscuitAvg.toFixed(1)}%
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs">Highest Margin</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-semibold text-emerald-700 mt-1">
            {kpis.highest?.margin_pct !== null && kpis.highest
              ? `${kpis.highest.margin_pct.toFixed(1)}%`
              : '—'}
          </p>
          <p className="text-[11px] text-stone-500 mt-1 truncate">
            {kpis.highest?.name ?? 'No data'}
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs">Low Margin (&lt;{LOW_MARGIN_THRESHOLD}%)</span>
            <AlertTriangle
              className={`w-4 h-4 ${kpis.lowCount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}
            />
          </div>
          <p className={`text-2xl font-semibold mt-1 ${kpis.lowCount > 0 ? 'text-amber-700' : 'text-stone-900'}`}>
            {kpis.lowCount}
            <span className="text-sm font-normal text-stone-500"> items</span>
          </p>
          <p className="text-[11px] text-stone-500 mt-1 truncate">
            Lowest: {kpis.lowest ? `${kpis.lowest.name} (${kpis.lowest.margin_pct?.toFixed(1)}%)` : '—'}
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs">Period Est. Gross Profit</span>
            <TrendingDown className="w-4 h-4 text-bakery-600 rotate-180" />
          </div>
          <p className="text-2xl font-semibold text-bakery-700 mt-1">
            {formatINR(kpis.totalEstProfit)}
          </p>
          <p className="text-[11px] text-stone-500 mt-1">
            {formatINR(kpis.totalRevenue)} rev · {kpis.totalUnitsSold} pcs ({kpis.periodMarginPct.toFixed(1)}%)
          </p>
        </div>
      </div>

      {/* Category Margin Comparison Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl px-4 py-3 flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-bakery-100 text-bakery-700 flex items-center justify-center shrink-0">
            <Croissant className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex justify-between text-xs font-medium mb-1">
              <span className="text-stone-700">Breads &amp; Buns Avg Margin</span>
              <span className="text-stone-900 font-semibold">{kpis.breadAvg.toFixed(1)}%</span>
            </div>
            <div className="h-2 rounded-full bg-stone-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-bakery-500"
                style={{ width: `${Math.min(100, Math.max(0, kpis.breadAvg))}%` }}
              />
            </div>
          </div>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl px-4 py-3 flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
            <Cookie className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex justify-between text-xs font-medium mb-1">
              <span className="text-stone-700">Biscuits &amp; Cookies Avg Margin</span>
              <span className="text-stone-900 font-semibold">{kpis.biscuitAvg.toFixed(1)}%</span>
            </div>
            <div className="h-2 rounded-full bg-stone-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-violet-500"
                style={{ width: `${Math.min(100, Math.max(0, kpis.biscuitAvg))}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Main Margin Table */}
      <div className="bg-white border border-stone-200 rounded-2xl flex flex-col lg:flex-1 lg:min-h-0 overflow-hidden">
        <div className="px-4 py-3 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-stone-50/60">
          <div className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 text-xs font-medium">
            {(
              [
                ['all', 'All'],
                ['bread', 'Breads'],
                ['biscuit', 'Biscuits'],
                ['low_margin', `Low (<${LOW_MARGIN_THRESHOLD}%)`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  filter === key ? 'bg-bakery-100 text-bakery-900' : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search product..."
                className="w-44 rounded-lg border border-stone-300 bg-white pl-8 pr-2.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-bakery-500"
              />
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs text-stone-700">
              <ArrowUpDown className="w-3.5 h-3.5 text-stone-400" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                className="bg-transparent focus:outline-none font-medium"
              >
                <option value="margin_desc">Margin: High → Low</option>
                <option value="margin_asc">Margin: Low → High</option>
                <option value="profit_desc">Profit / pc: High → Low</option>
                <option value="revenue_desc">Revenue: High → Low</option>
                <option value="name">Name (A → Z)</option>
              </select>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          {loading ? (
            <div className="p-8 text-sm text-stone-500">Calculating profit margins...</div>
          ) : filteredRows.length === 0 ? (
            <div className="p-8 text-center text-sm text-stone-500">
              No products match this filter.
            </div>
          ) : (
            <table className="w-full text-sm text-left">
              <thead className="bg-stone-50 text-[11px] uppercase text-stone-500 border-b border-stone-200 sticky top-0">
                <tr>
                  <th className="px-4 py-2.5">Product</th>
                  <th className="px-3 py-2.5 text-right">Sell Price</th>
                  <th className="px-3 py-2.5 text-right">Est. Cost</th>
                  <th className="px-3 py-2.5 text-right">Profit / pc</th>
                  <th className="px-3 py-2.5 w-44">Margin %</th>
                  <th className="px-3 py-2.5 text-right">Sold</th>
                  <th className="px-4 py-2.5 text-right">Est. Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredRows.map((r) => {
                  const pct = r.margin_pct;
                  const barColor =
                    pct === null
                      ? 'bg-stone-200'
                      : pct < LOW_MARGIN_THRESHOLD
                        ? 'bg-amber-500'
                        : pct >= 55
                          ? 'bg-emerald-500'
                          : 'bg-bakery-500';
                  const badgeTone =
                    pct === null
                      ? 'text-stone-400'
                      : pct < LOW_MARGIN_THRESHOLD
                        ? 'text-amber-700'
                        : pct >= 55
                          ? 'text-emerald-700'
                          : 'text-stone-900';

                  return (
                    <tr key={r.product_id} className="hover:bg-stone-50">
                      <td className="px-4 py-3">
                        <p className="font-medium text-stone-900">{r.name}</p>
                        <p className="text-[11px] text-stone-500 capitalize">
                          {r.category}
                          {r.missing_cost_items > 0 && ' · Incomplete cost data'}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-right font-medium text-stone-900 whitespace-nowrap">
                        {r.selling_price !== null ? formatINR(r.selling_price) : '—'}
                      </td>
                      <td className="px-3 py-3 text-right text-stone-600 whitespace-nowrap">
                        {r.cost_per_piece !== null ? formatINR(r.cost_per_piece) : '—'}
                      </td>
                      <td className="px-3 py-3 text-right font-medium text-stone-900 whitespace-nowrap">
                        {r.profit_per_piece !== null ? formatINR(r.profit_per_piece) : '—'}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-stone-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${barColor}`}
                              style={{ width: `${Math.min(100, Math.max(0, pct ?? 0))}%` }}
                            />
                          </div>
                          <span className={`w-12 text-right text-xs font-semibold ${badgeTone}`}>
                            {pct !== null ? `${pct.toFixed(1)}%` : '—'}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right text-stone-700 whitespace-nowrap">
                        {r.units_sold > 0 ? `${r.units_sold} pcs` : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-emerald-700 whitespace-nowrap">
                        {r.units_sold > 0 ? formatINR(r.est_gross_profit) : '—'}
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
