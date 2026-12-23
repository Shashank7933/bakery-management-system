import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight, Calculator, RefreshCw, Search } from 'lucide-react';
import { formatQuantity, type IngredientUnit, type Product, type ProductCategory } from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

interface CostRecipeItem {
  ingredient_id: number;
  quantity: number | null;
  ingredients: {
    name: string;
    unit: IngredientUnit;
    track_stock: boolean;
  } | null;
}

interface CostProduct extends Product {
  recipe_items: CostRecipeItem[];
}

interface BatchCostRow {
  id: number;
  ingredient_id: number;
  received_on: string;
  cost_per_unit: number | null;
}

interface BreakdownRow {
  ingredient_id: number;
  name: string;
  unit: IngredientUnit;
  track_stock: boolean;
  quantity: number | null;
  unitCost: number | null;
  lineCost: number | null;
}

interface ComputedProductCost {
  product: CostProduct;
  batchCost: number;
  costPerPiece: number | null;
  sellingPrice: number | null;
  profitPerPiece: number | null;
  marginPct: number | null;
  missingCostCount: number;
  breakdown: BreakdownRow[];
}

type CostFilter = 'all' | 'bread' | 'biscuit' | 'low_margin';

function formatINR(value: number): string {
  return `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function CostingPage() {
  const { canManageCatalog: isOwner } = useAuth();
  const [products, setProducts] = useState<CostProduct[]>([]);
  const [latestCostMap, setLatestCostMap] = useState<Map<number, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CostFilter>('all');
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [prodRes, batchRes] = await Promise.all([
      supabase
        .from('products')
        .select(
          'id, name, category, yield_pieces, selling_price, recipe_items(ingredient_id, quantity, ingredients(name, unit, track_stock))',
        )
        .order('category')
        .order('name'),
      supabase
        .from('batches')
        .select('id, ingredient_id, received_on, cost_per_unit')
        .not('cost_per_unit', 'is', null)
        .order('received_on', { ascending: false })
        .order('id', { ascending: false }),
    ]);

    const firstError = prodRes.error || batchRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      const prodList = (prodRes.data ?? []) as unknown as CostProduct[];
      const costs = new Map<number, number>();
      for (const b of (batchRes.data ?? []) as BatchCostRow[]) {
        if (b.cost_per_unit !== null && !costs.has(b.ingredient_id)) {
          costs.set(b.ingredient_id, Number(b.cost_per_unit));
        }
      }
      setProducts(prodList);
      setLatestCostMap(costs);
      setSelectedId((prev) => {
        if (prev && prodList.some((p) => p.id === prev)) return prev;
        const whiteBread = prodList.find((p) => p.name === 'White Bread');
        return whiteBread?.id ?? prodList[0]?.id ?? null;
      });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const computed = useMemo<ComputedProductCost[]>(() => {
    return products.map((product) => {
      let batchCost = 0;
      let missingCostCount = 0;

      const breakdown: BreakdownRow[] = [...product.recipe_items]
        .map((ri) => {
          const name = ri.ingredients?.name ?? `Ingredient #${ri.ingredient_id}`;
          const unit = ri.ingredients?.unit ?? 'g';
          const track_stock = ri.ingredients?.track_stock ?? true;
          const quantity = ri.quantity !== null ? Number(ri.quantity) : null;
          const unitCost = track_stock ? (latestCostMap.get(ri.ingredient_id) ?? null) : 0;

          let lineCost: number | null = null;
          if (!track_stock) {
            lineCost = 0;
          } else if (quantity !== null && unitCost !== null) {
            lineCost = quantity * unitCost;
            batchCost += lineCost;
          } else {
            missingCostCount++;
          }

          return { ingredient_id: ri.ingredient_id, name, unit, track_stock, quantity, unitCost, lineCost };
        })
        .sort((a, b) => (b.lineCost ?? 0) - (a.lineCost ?? 0));

      const yieldPieces = product.yield_pieces !== null ? Number(product.yield_pieces) : null;
      const sellingPrice = product.selling_price !== null ? Number(product.selling_price) : null;
      const costPerPiece = yieldPieces && yieldPieces > 0 ? batchCost / yieldPieces : null;
      const profitPerPiece =
        costPerPiece !== null && sellingPrice !== null ? sellingPrice - costPerPiece : null;
      const marginPct =
        profitPerPiece !== null && sellingPrice !== null && sellingPrice > 0
          ? (profitPerPiece / sellingPrice) * 100
          : null;

      return {
        product,
        batchCost,
        costPerPiece,
        sellingPrice,
        profitPerPiece,
        marginPct,
        missingCostCount,
        breakdown,
      };
    });
  }, [products, latestCostMap]);

  const stats = useMemo(() => {
    const withMargin = computed.filter((c) => c.marginPct !== null);
    const avgMargin =
      withMargin.length > 0
        ? withMargin.reduce((sum, c) => sum + (c.marginPct ?? 0), 0) / withMargin.length
        : null;
    const sortedByMargin = [...withMargin].sort((a, b) => (b.marginPct ?? 0) - (a.marginPct ?? 0));
    const lowMarginCount = withMargin.filter((c) => (c.marginPct ?? 0) < 25).length;
    return {
      avgMargin,
      costedCount: withMargin.length,
      total: computed.length,
      best: sortedByMargin[0] ?? null,
      lowest: sortedByMargin[sortedByMargin.length - 1] ?? null,
      lowMarginCount,
    };
  }, [computed]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return computed.filter((c) => {
      if (filter === 'bread' && c.product.category !== 'bread') return false;
      if (filter === 'biscuit' && c.product.category !== 'biscuit') return false;
      if (filter === 'low_margin' && (c.marginPct === null || c.marginPct >= 25)) return false;
      if (!q) return true;
      return c.product.name.toLowerCase().includes(q);
    });
  }, [computed, filter, search]);

  const selected = useMemo(
    () => computed.find((c) => c.product.id === selectedId) ?? null,
    [computed, selectedId],
  );

  function marginBadge(margin: number | null) {
    if (margin === null) {
      return <span className="text-xs text-stone-400">—</span>;
    }
    const style =
      margin >= 30
        ? 'bg-emerald-100 text-emerald-800'
        : margin >= 10
          ? 'bg-amber-100 text-amber-800'
          : 'bg-red-100 text-red-800';
    return (
      <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${style}`}>
        {margin.toFixed(1)}%
      </span>
    );
  }

  function categoryBadge(cat: ProductCategory) {
    return (
      <span
        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium capitalize ${
          cat === 'bread' ? 'bg-bakery-100 text-bakery-900' : 'bg-violet-100 text-violet-900'
        }`}
      >
        {cat}
      </span>
    );
  }

  return (
    <div className="flex flex-col gap-5 lg:h-full lg:min-h-0">
      <div className="flex flex-wrap items-start justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">Costing &amp; Margins</h1>
          <p className="text-sm text-stone-600 mt-1">
            Batch ingredient costs calculated from your latest purchase prices and current recipe quantities.
          </p>
        </div>

        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-700 text-sm font-medium px-3 py-2 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Average Margin</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">
            {stats.avgMargin !== null ? `${stats.avgMargin.toFixed(1)}%` : '—'}
          </p>
          <p className="text-xs text-stone-500 mt-0.5">{stats.costedCount} / {stats.total} costed</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Highest Margin</p>
          <p className="text-lg font-semibold text-emerald-700 mt-1 truncate">
            {stats.best ? `${stats.best.marginPct?.toFixed(1)}%` : '—'}
          </p>
          <p className="text-xs text-stone-500 truncate">{stats.best?.product.name ?? 'No data'}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Lowest Margin</p>
          <p className={`text-lg font-semibold mt-1 truncate ${stats.lowest && (stats.lowest.marginPct ?? 0) < 25 ? 'text-red-700' : 'text-stone-900'}`}>
            {stats.lowest ? `${stats.lowest.marginPct?.toFixed(1)}%` : '—'}
          </p>
          <p className="text-xs text-stone-500 truncate">{stats.lowest?.product.name ?? 'No data'}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Low Margin (&lt;25%)</p>
          <p className={`text-2xl font-semibold mt-1 ${stats.lowMarginCount > 0 ? 'text-amber-700' : 'text-stone-900'}`}>
            {stats.lowMarginCount}
          </p>
        </div>
      </div>

      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="inline-flex rounded-lg border border-stone-200 bg-white p-1">
          {(
            [
              { id: 'all', label: `All (${stats.total})` },
              { id: 'bread', label: 'Breads' },
              { id: 'biscuit', label: 'Biscuits' },
              { id: 'low_margin', label: `Low margin (${stats.lowMarginCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                filter === tab.id ? 'bg-bakery-100 text-bakery-900' : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search product..."
            className="w-full rounded-lg border border-stone-300 bg-white pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        {/* Left: Product margin table */}
        <div className="lg:col-span-7 bg-white border border-stone-200 rounded-xl overflow-hidden flex flex-col lg:min-h-0 lg:h-full">
          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="p-6 text-sm text-stone-500">Calculating margins...</div>
            ) : filtered.length === 0 ? (
              <div className="p-6 text-sm text-stone-500 text-center">No products match your filter.</div>
            ) : (
              <table className="w-full text-sm text-left">
                <thead className="bg-stone-50 border-b border-stone-200 text-xs text-stone-600 sticky top-0">
                  <tr>
                    <th className="px-4 py-3 font-medium">Product</th>
                    <th className="px-3 py-3 font-medium text-right">Batch Cost</th>
                    <th className="px-3 py-3 font-medium text-right">Cost / pc</th>
                    <th className="px-3 py-3 font-medium text-right">Price</th>
                    <th className="px-4 py-3 font-medium text-right">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filtered.map((item) => {
                    const isSelected = item.product.id === selectedId;
                    return (
                      <tr
                        key={item.product.id}
                        onClick={() => setSelectedId(item.product.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-bakery-50' : 'hover:bg-stone-50'
                        }`}
                      >
                        <td className="px-4 py-3">
                          <p className="font-medium text-stone-900">{item.product.name}</p>
                          <p className="text-xs text-stone-500 capitalize">
                            {item.product.category}
                            {item.product.yield_pieces ? ` · ${item.product.yield_pieces} pcs` : ''}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-right text-stone-700 whitespace-nowrap">
                          {formatINR(item.batchCost)}
                        </td>
                        <td className="px-3 py-3 text-right text-stone-700 whitespace-nowrap">
                          {item.costPerPiece !== null ? formatINR(item.costPerPiece) : '—'}
                        </td>
                        <td className="px-3 py-3 text-right font-medium text-stone-900 whitespace-nowrap">
                          {item.sellingPrice !== null ? formatINR(item.sellingPrice) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right">{marginBadge(item.marginPct)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Right: Cost breakdown */}
        <div className="lg:col-span-5 bg-white border border-stone-200 rounded-xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
          {!selected ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-sm text-stone-500">
              <Calculator className="w-8 h-8 text-stone-300 mb-2" />
              Select a product to inspect its ingredient cost breakdown.
            </div>
          ) : (
            <>
              <div className="px-5 py-4 border-b border-stone-200 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  {categoryBadge(selected.product.category)}
                  {marginBadge(selected.marginPct)}
                </div>
                <h2 className="text-lg font-semibold text-stone-900 mt-1.5">{selected.product.name}</h2>

                <div className="grid grid-cols-3 gap-2 mt-3 text-center">
                  <div className="bg-stone-50 rounded-lg p-2">
                    <p className="text-[11px] text-stone-500">Cost / pc</p>
                    <p className="text-sm font-semibold text-stone-900 mt-0.5">
                      {selected.costPerPiece !== null ? formatINR(selected.costPerPiece) : '—'}
                    </p>
                  </div>
                  <div className="bg-stone-50 rounded-lg p-2">
                    <p className="text-[11px] text-stone-500">Price / pc</p>
                    <p className="text-sm font-semibold text-stone-900 mt-0.5">
                      {selected.sellingPrice !== null ? formatINR(selected.sellingPrice) : '—'}
                    </p>
                  </div>
                  <div className="bg-bakery-50 rounded-lg p-2">
                    <p className="text-[11px] text-stone-600">Profit / pc</p>
                    <p className={`text-sm font-semibold mt-0.5 ${selected.profitPerPiece !== null && selected.profitPerPiece < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                      {selected.profitPerPiece !== null ? formatINR(selected.profitPerPiece) : '—'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                    Cost Breakdown (Batch: {formatINR(selected.batchCost)})
                  </h3>
                  {isOwner && (
                    <Link
                      to={`/recipes?product=${selected.product.id}`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-bakery-700 hover:underline"
                    >
                      Edit recipe <ArrowRight className="w-3 h-3" />
                    </Link>
                  )}
                </div>

                <ul className="space-y-2.5">
                  {selected.breakdown.map((row) => {
                    const share =
                      selected.batchCost > 0 && row.lineCost !== null
                        ? Math.round((row.lineCost / selected.batchCost) * 100)
                        : 0;
                    return (
                      <li key={row.ingredient_id} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <div className="min-w-0">
                            <span className="font-medium text-stone-900">{row.name}</span>
                            <span className="ml-1.5 text-xs text-stone-500">
                              {row.quantity !== null ? formatQuantity(row.quantity, row.unit) : 'qty unset'}
                            </span>
                          </div>
                          <span className="font-medium text-stone-800 whitespace-nowrap text-xs">
                            {!row.track_stock
                              ? 'Untracked'
                              : row.lineCost !== null
                                ? `${formatINR(row.lineCost)} (${share}%)`
                                : 'No cost'}
                          </span>
                        </div>
                        {row.track_stock && row.lineCost !== null && (
                          <div className="h-1.5 rounded-full bg-stone-100 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-bakery-500"
                              style={{ width: `${share}%` }}
                            />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
