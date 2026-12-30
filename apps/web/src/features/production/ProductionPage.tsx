import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Flame,
  PackageCheck,
  RefreshCw,
} from 'lucide-react';
import {
  daysUntilExpiry,
  formatQuantity,
  type BatchStockRow,
  type IngredientUnit,
  type Product,
  type ProductCategory,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';
import { ApprovedBakeRequestsBanner } from './ApprovedBakeRequestsBanner';

interface ProductionRecipeItem {
  ingredient_id: number;
  quantity: number | null;
  ingredients: {
    name: string;
    unit: IngredientUnit;
    track_stock: boolean;
  } | null;
}

interface ProductOption extends Product {
  recipe_items: ProductionRecipeItem[];
}

interface ProductionHistoryRow {
  id: number;
  product_id: number;
  batches_made: number;
  made_at: string;
  products: {
    name: string;
    category: ProductCategory;
    yield_pieces: number | null;
  } | null;
}

interface DeductionMovement {
  id: number;
  batch_id: number;
  quantity: number;
  batches: {
    expires_on: string | null;
    ingredients: {
      name: string;
      unit: IngredientUnit;
    } | null;
  } | null;
}

function isToday(iso: string): boolean {
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isRecipeReady(p: ProductOption): boolean {
  return p.recipe_items.length > 0 && p.recipe_items.every((ri) => ri.quantity !== null && ri.quantity > 0);
}

export function ProductionPage() {
  const { canManageProduction } = useAuth();
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [batches, setBatches] = useState<BatchStockRow[]>([]);
  const [history, setHistory] = useState<ProductionHistoryRow[]>([]);
  const [selectedProdId, setSelectedProdId] = useState<string>('');
  const [batchesMade, setBatchesMade] = useState<string>('1');
  const [targetPieces, setTargetPieces] = useState<string>('');
  const [scaleMode, setScaleMode] = useState<'batches' | 'pieces'>('batches');
  const [selectedHistoryId, setSelectedHistoryId] = useState<number | null>(null);
  const [deductions, setDeductions] = useState<DeductionMovement[]>([]);
  const [loadingDeductions, setLoadingDeductions] = useState(false);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [prodRes, batchRes, histRes] = await Promise.all([
      supabase
        .from('products')
        .select(
          'id, name, category, yield_pieces, selling_price, recipe_items(ingredient_id, quantity, ingredients(name, unit, track_stock))',
        )
        .order('category')
        .order('name'),
      supabase.from('batch_stock').select('batch_id, ingredient_id, expires_on, quantity'),
      supabase
        .from('production')
        .select('id, product_id, batches_made, made_at, products(name, category, yield_pieces)')
        .order('made_at', { ascending: false })
        .limit(30),
    ]);

    const firstError = prodRes.error || batchRes.error || histRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      const prodList = (prodRes.data ?? []) as unknown as ProductOption[];
      setProducts(prodList);
      setBatches((batchRes.data ?? []) as BatchStockRow[]);
      setHistory((histRes.data ?? []) as unknown as ProductionHistoryRow[]);

      setSelectedProdId((prev) => {
        if (prev && prodList.some((p) => String(p.id) === prev)) return prev;
        const whiteBread = prodList.find((p) => p.name === 'White Bread');
        return whiteBread ? String(whiteBread.id) : prodList[0] ? String(prodList[0].id) : '';
      });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!supabase || selectedHistoryId === null) {
      setDeductions([]);
      return;
    }

    let active = true;
    setLoadingDeductions(true);

    supabase
      .from('stock_movements')
      .select('id, batch_id, quantity, batches(expires_on, ingredients(name, unit))')
      .eq('production_id', selectedHistoryId)
      .order('id')
      .then(({ data, error: queryError }) => {
        if (!active) return;
        if (!queryError) {
          setDeductions((data ?? []) as unknown as DeductionMovement[]);
        }
        setLoadingDeductions(false);
      });

    return () => {
      active = false;
    };
  }, [selectedHistoryId]);

  const usableStockByIngredient = useMemo(() => {
    const map = new Map<number, number>();
    for (const b of batches) {
      if (b.quantity <= 0) continue;
      const d = daysUntilExpiry(b.expires_on);
      if (d !== null && d < 0) continue; // expired stock excluded just like record_production()
      map.set(b.ingredient_id, (map.get(b.ingredient_id) ?? 0) + Number(b.quantity));
    }
    return map;
  }, [batches]);

  const selectedProduct = useMemo(
    () => products.find((p) => String(p.id) === selectedProdId) ?? null,
    [products, selectedProdId],
  );

  const yieldPerBatch =
    selectedProduct?.yield_pieces && selectedProduct.yield_pieces > 0
      ? Number(selectedProduct.yield_pieces)
      : null;

  useEffect(() => {
    if (!yieldPerBatch) {
      setTargetPieces('');
      if (scaleMode === 'pieces') setScaleMode('batches');
      return;
    }
    if (scaleMode === 'batches') {
      const b = Number(batchesMade);
      setTargetPieces(Number.isFinite(b) && b > 0 ? String(Math.round(b * yieldPerBatch)) : '');
    }
  }, [yieldPerBatch, batchesMade, scaleMode]);

  const effectiveBatches = useMemo(() => {
    if (scaleMode === 'pieces' && yieldPerBatch) {
      const pcs = Number(targetPieces);
      return Number.isFinite(pcs) && pcs > 0 ? Number((pcs / yieldPerBatch).toFixed(4)) : 0;
    }
    const b = Number(batchesMade);
    return Number.isFinite(b) && b > 0 ? b : 0;
  }, [scaleMode, yieldPerBatch, targetPieces, batchesMade]);

  const validBatches = effectiveBatches > 0;

  const previewItems = useMemo(() => {
    if (!selectedProduct) return [];
    const mult = validBatches ? effectiveBatches : 0;
    return [...selectedProduct.recipe_items]
      .sort((a, b) => (a.ingredients?.name ?? '').localeCompare(b.ingredients?.name ?? ''))
      .map((ri) => {
        const name = ri.ingredients?.name ?? `Ingredient #${ri.ingredient_id}`;
        const unit = ri.ingredients?.unit ?? 'g';
        const trackStock = ri.ingredients?.track_stock ?? true;
        const needed = ri.quantity !== null ? Number(ri.quantity) * mult : null;
        const available = usableStockByIngredient.get(ri.ingredient_id) ?? 0;
        const hasEnough = !trackStock || (needed !== null && available >= needed);
        return {
          ingredient_id: ri.ingredient_id,
          name,
          unit,
          trackStock,
          needed,
          available,
          hasEnough,
        };
      });
  }, [selectedProduct, validBatches, effectiveBatches, usableStockByIngredient]);

  const selectedReady = selectedProduct ? isRecipeReady(selectedProduct) : false;
  const allStockSufficient = previewItems.every((item) => item.hasEnough);
  const estimatedPieces = useMemo(() => {
    if (!yieldPerBatch || !validBatches) return null;
    if (scaleMode === 'pieces') {
      const pcs = Number(targetPieces);
      return Number.isFinite(pcs) && pcs > 0 ? Math.round(pcs) : null;
    }
    return Math.round(yieldPerBatch * effectiveBatches);
  }, [yieldPerBatch, validBatches, scaleMode, targetPieces, effectiveBatches]);

  const stats = useMemo(() => {
    const readyCount = products.filter(isRecipeReady).length;
    let todayBatches = 0;
    let todayPieces = 0;
    for (const h of history) {
      if (isToday(h.made_at)) {
        todayBatches += Number(h.batches_made);
        if (h.products?.yield_pieces) {
          todayPieces += Math.round(Number(h.batches_made) * h.products.yield_pieces);
        }
      }
    }
    return {
      readyCount,
      totalProducts: products.length,
      todayBatches,
      todayPieces,
      totalLogged: history.length,
    };
  }, [products, history]);

  async function handleRecord(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !selectedProduct || !validBatches) return;

    setSubmitting(true);
    setError(null);
    setNotice(null);

    const { data, error: rpcError } = await supabase.rpc('record_production', {
      p_product: selectedProduct.id,
      p_batches: effectiveBatches,
    });

    setSubmitting(false);

    if (rpcError) {
      setError(rpcError.message);
      return;
    }

    const piecesMsg = estimatedPieces ? ` (~${estimatedPieces} pcs)` : '';
    setNotice(
      `Logged ${effectiveBatches} batch${effectiveBatches === 1 ? '' : 'es'} of ${selectedProduct.name}${piecesMsg}. Stock deducted earliest expiry first.`,
    );
    if (typeof data === 'number') {
      setSelectedHistoryId(data);
    }
    await loadAll();
  }

  return (
    <div className="flex flex-col gap-5 lg:h-full lg:min-h-0">
      <div className="flex flex-wrap items-start justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">Production</h1>
          <p className="text-sm text-stone-600 mt-1">
            Record baked batches and automatically deduct ingredients from the earliest-expiring usable pantry batches (FEFO).
          </p>
        </div>

        <button
          type="button"
          onClick={loadAll}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-700 text-sm font-medium px-3 py-2 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Batches Baked Today</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{stats.todayBatches}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Est. Pieces Today</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{stats.todayPieces}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Recipes Ready</p>
          <p className="text-2xl font-semibold text-emerald-700 mt-1">
            {stats.readyCount}
            <span className="text-sm font-normal text-stone-500"> / {stats.totalProducts}</span>
          </p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Recent Runs Logged</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{stats.totalLogged}</p>
        </div>
      </div>

      {notice && (
        <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-sm text-emerald-900 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-medium text-emerald-800 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      <ApprovedBakeRequestsBanner
        onSelectProduct={(prodId, pieces) => {
          setSelectedProdId(String(prodId));
          const prod = products.find((p) => p.id === prodId);
          setTargetPieces(String(pieces));
          if (prod?.yield_pieces && prod.yield_pieces > 0) {
            setBatchesMade(String(Number((pieces / prod.yield_pieces).toFixed(2))));
          }
        }}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        {/* Left pane: log production form + FEFO stock check */}
        <div className="lg:col-span-7 bg-white border border-stone-200 rounded-xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
          <div className="px-5 py-4 border-b border-stone-200 flex items-center gap-2 shrink-0">
            <Flame className="w-4 h-4 text-bakery-600" />
            <h2 className="font-semibold text-sm text-stone-900">Record Baking Batch</h2>
          </div>

          <form onSubmit={handleRecord} className="flex-1 overflow-y-auto p-5 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="prod-select" className="block text-sm font-medium text-stone-700 mb-1">
                  Product
                </label>
                <select
                  id="prod-select"
                  value={selectedProdId}
                  onChange={(e) => {
                    setSelectedProdId(e.target.value);
                    setError(null);
                    setNotice(null);
                  }}
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.category}){isRecipeReady(p) ? '' : ' — incomplete recipe'}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="batch-count" className="block text-sm font-medium text-stone-700 mb-1">
                  Batches
                </label>
                <input
                  id="batch-count"
                  type="number"
                  min="0.01"
                  step="any"
                  value={batchesMade}
                  onChange={(e) => {
                    const val = e.target.value;
                    setScaleMode('batches');
                    setBatchesMade(val);
                    if (yieldPerBatch) {
                      const b = Number(val);
                      setTargetPieces(
                        Number.isFinite(b) && b > 0 ? String(Math.round(b * yieldPerBatch)) : '',
                      );
                    }
                  }}
                  className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500 ${
                    scaleMode === 'batches' ? 'border-bakery-400 bg-bakery-50/30' : 'border-stone-300'
                  }`}
                />
              </div>

              <div>
                <label htmlFor="target-pieces" className="block text-sm font-medium text-stone-700 mb-1">
                  Target Pieces
                </label>
                <input
                  id="target-pieces"
                  type="number"
                  min="1"
                  step="1"
                  disabled={!yieldPerBatch}
                  value={targetPieces}
                  onChange={(e) => {
                    const val = e.target.value;
                    setScaleMode('pieces');
                    setTargetPieces(val);
                    if (yieldPerBatch) {
                      const pcs = Number(val);
                      setBatchesMade(
                        Number.isFinite(pcs) && pcs > 0
                          ? String(Number((pcs / yieldPerBatch).toFixed(4)))
                          : '',
                      );
                    }
                  }}
                  placeholder={yieldPerBatch ? 'e.g. 100' : 'Set yield'}
                  className={`w-full rounded-lg border px-3 py-2 text-sm disabled:bg-stone-100 disabled:text-stone-400 focus:outline-none focus:ring-2 focus:ring-bakery-500 ${
                    scaleMode === 'pieces' ? 'border-bakery-400 bg-bakery-50/30' : 'border-stone-300'
                  }`}
                />
              </div>
            </div>

            {selectedProduct && (
              <div className="bg-bakery-50 border border-bakery-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-stone-700">
                  {yieldPerBatch ? (
                    <>
                      Scaling <strong className="text-stone-900">{estimatedPieces ?? 0} pcs</strong>{' '}
                      <span className="text-stone-500">
                        ({effectiveBatches} batch{effectiveBatches === 1 ? '' : 'es'} · {yieldPerBatch} pcs/batch)
                      </span>
                    </>
                  ) : (
                    <>
                      Estimated output: <strong className="text-stone-900">Yield not set</strong>
                    </>
                  )}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                    !selectedReady
                      ? 'bg-amber-100 text-amber-800'
                      : allStockSufficient
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-red-100 text-red-800'
                  }`}
                >
                  {!selectedReady
                    ? 'Recipe quantities incomplete'
                    : allStockSufficient
                      ? 'Stock ready (FEFO)'
                      : 'Insufficient stock'}
                </span>
              </div>
            )}

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500 mb-2">
                Ingredients to deduct
              </h3>
              <div className="border border-stone-200 rounded-xl overflow-hidden">
                <table className="w-full text-sm text-left">
                  <thead className="bg-stone-50 border-b border-stone-200 text-xs text-stone-600">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Ingredient</th>
                      <th className="px-3 py-2.5 font-medium">Required</th>
                      <th className="px-3 py-2.5 font-medium">Usable Stock</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {previewItems.map((item) => (
                      <tr key={item.ingredient_id} className={!item.hasEnough ? 'bg-red-50/50' : ''}>
                        <td className="px-3 py-2 font-medium text-stone-900">{item.name}</td>
                        <td className="px-3 py-2 text-stone-700 whitespace-nowrap">
                          {item.needed !== null ? formatQuantity(item.needed, item.unit) : 'Missing qty'}
                        </td>
                        <td className="px-3 py-2 text-stone-600 whitespace-nowrap">
                          {item.trackStock ? formatQuantity(item.available, item.unit) : 'Untracked'}
                        </td>
                        <td className="px-3 py-2">
                          {!item.trackStock ? (
                            <span className="text-xs text-stone-500">Not deducted</span>
                          ) : item.needed === null ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 text-amber-800 whitespace-nowrap">
                              Missing qty
                            </span>
                          ) : item.hasEnough ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 text-emerald-800 whitespace-nowrap">
                              OK
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-red-100 text-red-800 whitespace-nowrap">
                              Short {formatQuantity(item.needed - item.available, item.unit)}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex justify-end">
              {canManageProduction ? (
                <button
                  type="submit"
                  disabled={submitting || !selectedReady || !validBatches || !allStockSufficient}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-medium px-5 py-2.5 transition-colors"
                >
                  <PackageCheck className="w-4 h-4" />
                  {submitting ? 'Recording...' : 'Record Production'}
                </button>
              ) : (
                <span className="inline-flex items-center px-3 py-1.5 rounded-full text-xs font-medium bg-stone-100 text-stone-600 border border-stone-200">
                  View only — Kitchen / Floor team records batches
                </span>
              )}
            </div>
          </form>
        </div>

        {/* Right pane: recent runs & exact deducted batches */}
        <div className="lg:col-span-5 bg-white border border-stone-200 rounded-xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
          <div className="px-5 py-4 border-b border-stone-200 flex items-center gap-2 shrink-0">
            <Clock className="w-4 h-4 text-stone-500" />
            <h2 className="font-semibold text-sm text-stone-900">Production History</h2>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
            {loading ? (
              <div className="p-5 text-sm text-stone-500">Loading history...</div>
            ) : history.length === 0 ? (
              <div className="p-8 text-center text-sm text-stone-500">
                No production runs logged yet. Record your first batch on the left to test automatic FEFO deduction.
              </div>
            ) : (
              history.map((run) => {
                const isSelected = run.id === selectedHistoryId;
                const pcs = run.products?.yield_pieces
                  ? Math.round(Number(run.batches_made) * run.products.yield_pieces)
                  : null;
                return (
                  <div key={run.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedHistoryId(isSelected ? null : run.id)}
                      className={`w-full text-left px-5 py-3 flex items-center justify-between gap-2 transition-colors ${
                        isSelected ? 'bg-bakery-50' : 'hover:bg-stone-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-stone-900 truncate">
                          {run.products?.name ?? `Product #${run.product_id}`}
                        </p>
                        <p className="text-xs text-stone-500">{formatDateTime(run.made_at)}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-semibold text-stone-900">
                          {run.batches_made} batch{Number(run.batches_made) === 1 ? '' : 'es'}
                        </p>
                        {pcs !== null && <p className="text-xs text-stone-500">~{pcs} pcs</p>}
                      </div>
                    </button>

                    {isSelected && (
                      <div className="px-5 pb-3 pt-1 bg-bakery-50/50 border-t border-bakery-100">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 mb-1.5">
                          Deducted Batches
                        </p>
                        {loadingDeductions ? (
                          <p className="text-xs text-stone-500">Loading deductions...</p>
                        ) : deductions.length === 0 ? (
                          <p className="text-xs text-stone-500">No tracked deductions recorded.</p>
                        ) : (
                          <ul className="space-y-1 text-xs">
                            {deductions.map((d) => {
                              const ing = d.batches?.ingredients;
                              return (
                                <li key={d.id} className="flex items-center justify-between gap-2">
                                  <span className="text-stone-700">
                                    {ing?.name ?? 'Ingredient'}{' '}
                                    <span className="text-stone-400">
                                      (Batch #{d.batch_id}
                                      {d.batches?.expires_on ? `, exp ${d.batches.expires_on}` : ''})
                                    </span>
                                  </span>
                                  <span className="font-medium text-red-700 whitespace-nowrap">
                                    {ing ? formatQuantity(Number(d.quantity), ing.unit) : d.quantity}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    )}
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
