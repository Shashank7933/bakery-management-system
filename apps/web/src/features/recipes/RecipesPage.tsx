import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Plus,
  RotateCcw,
  Save,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import {
  formatQuantity,
  type Ingredient,
  type IngredientUnit,
  type Product,
  type ProductCategory,
  type RecipeChangeItemSnapshot,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

interface RecipeItemRow {
  product_id: number;
  ingredient_id: number;
  quantity: number | null;
  note: string | null;
  ingredients: {
    id: number;
    name: string;
    unit: IngredientUnit;
    track_stock: boolean;
  } | null;
}

interface ProductWithRecipes extends Product {
  recipe_items: RecipeItemRow[];
}

interface DraftRow {
  ingredient_id: number;
  name: string;
  unit: IngredientUnit;
  track_stock: boolean;
  quantity: string;
  note: string;
  isNew?: boolean;
}

type RecipeFilter = 'all' | 'incomplete' | 'ready';

function isProductReady(product: ProductWithRecipes): boolean {
  return (
    product.recipe_items.length > 0 &&
    product.recipe_items.every((ri) => ri.quantity !== null && ri.quantity > 0)
  );
}

function countMissing(product: ProductWithRecipes): number {
  return product.recipe_items.filter((ri) => ri.quantity === null || ri.quantity <= 0).length;
}

export function RecipesPage() {
  const { role, canManageCatalog: isOwner } = useAuth();
  const canProposeEdit = role === 'kitchen_manager';
  const canEditFields = isOwner || canProposeEdit;
  const [searchParams, setSearchParams] = useSearchParams();

  const [products, setProducts] = useState<ProductWithRecipes[]>([]);
  const [allIngredients, setAllIngredients] = useState<Ingredient[]>([]);
  const [pendingProductIds, setPendingProductIds] = useState<Set<number>>(new Set());
  const [changeReason, setChangeReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<RecipeFilter>('all');
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const [yieldDraft, setYieldDraft] = useState('');
  const [draftRows, setDraftRows] = useState<DraftRow[]>([]);
  const [removedIds, setRemovedIds] = useState<number[]>([]);
  const [addIngredientId, setAddIngredientId] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [prodRes, ingRes, pendingRes] = await Promise.all([
      supabase
        .from('products')
        .select(
          'id, name, category, yield_pieces, selling_price, recipe_items(product_id, ingredient_id, quantity, note, ingredients(id, name, unit, track_stock))',
        )
        .order('category')
        .order('name'),
      supabase
        .from('ingredients')
        .select('id, name, unit, low_stock_level, track_stock')
        .order('name'),
      supabase
        .from('recipe_change_requests')
        .select('product_id')
        .eq('status', 'pending_gm'),
    ]);

    const firstError = prodRes.error || ingRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      const list = (prodRes.data ?? []) as unknown as ProductWithRecipes[];
      setProducts(list);
      setAllIngredients((ingRes.data ?? []) as Ingredient[]);
      setPendingProductIds(
        new Set(((pendingRes.data ?? []) as { product_id: number }[]).map((r) => r.product_id)),
      );

      const paramId = Number(searchParams.get('product'));
      setSelectedId((prev) => {
        if (prev && list.some((p) => p.id === prev)) return prev;
        if (Number.isInteger(paramId) && list.some((p) => p.id === paramId)) return paramId;
        const whiteBread = list.find((p) => p.name === 'White Bread');
        return whiteBread?.id ?? list[0]?.id ?? null;
      });
    }
    setLoading(false);
  }, [searchParams]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedId) ?? null,
    [products, selectedId],
  );

  const resetDraftFromProduct = useCallback((product: ProductWithRecipes | null) => {
    if (!product) {
      setYieldDraft('');
      setDraftRows([]);
      setRemovedIds([]);
      setAddIngredientId('');
      setDirty(false);
      return;
    }

    setYieldDraft(product.yield_pieces !== null ? String(product.yield_pieces) : '');
    const sorted = [...product.recipe_items].sort((a, b) =>
      (a.ingredients?.name ?? '').localeCompare(b.ingredients?.name ?? ''),
    );
    setDraftRows(
      sorted.map((ri) => ({
        ingredient_id: ri.ingredient_id,
        name: ri.ingredients?.name ?? `Ingredient #${ri.ingredient_id}`,
        unit: ri.ingredients?.unit ?? 'g',
        track_stock: ri.ingredients?.track_stock ?? true,
        quantity: ri.quantity !== null ? String(ri.quantity) : '',
        note: ri.note ?? '',
      })),
    );
    setRemovedIds([]);
    setAddIngredientId('');
    setDirty(false);
  }, []);

  useEffect(() => {
    resetDraftFromProduct(selectedProduct);
  }, [selectedProduct, resetDraftFromProduct]);

  const stats = useMemo(() => {
    let ready = 0;
    let missingEntries = 0;
    for (const p of products) {
      if (isProductReady(p)) ready++;
      missingEntries += countMissing(p);
    }
    return {
      total: products.length,
      ready,
      incomplete: products.length - ready,
      missingEntries,
    };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const ready = isProductReady(p);
      if (filter === 'ready' && !ready) return false;
      if (filter === 'incomplete' && ready) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q);
    });
  }, [products, filter, search]);

  const availableToAdd = useMemo(() => {
    const existing = new Set(draftRows.map((r) => r.ingredient_id));
    return allIngredients.filter((ing) => !existing.has(ing.id));
  }, [allIngredients, draftRows]);

  function handleSelectProduct(id: number) {
    if (dirty) {
      const ok = window.confirm('You have unsaved recipe changes. Discard them?');
      if (!ok) return;
    }
    setNotice(null);
    setError(null);
    setSelectedId(id);
    setSearchParams({ product: String(id) }, { replace: true });
  }

  function updateRow(ingredientId: number, patch: Partial<Pick<DraftRow, 'quantity' | 'note'>>) {
    setDraftRows((prev) =>
      prev.map((row) => (row.ingredient_id === ingredientId ? { ...row, ...patch } : row)),
    );
    setDirty(true);
    setNotice(null);
  }

  function handleRemoveRow(ingredientId: number) {
    const row = draftRows.find((r) => r.ingredient_id === ingredientId);
    if (!row) return;
    setDraftRows((prev) => prev.filter((r) => r.ingredient_id !== ingredientId));
    if (!row.isNew) {
      setRemovedIds((prev) => (prev.includes(ingredientId) ? prev : [...prev, ingredientId]));
    }
    setDirty(true);
    setNotice(null);
  }

  function handleAddIngredient() {
    const ingId = Number(addIngredientId);
    const ing = allIngredients.find((i) => i.id === ingId);
    if (!ing) return;

    setDraftRows((prev) => [
      ...prev,
      {
        ingredient_id: ing.id,
        name: ing.name,
        unit: ing.unit,
        track_stock: ing.track_stock,
        quantity: '',
        note: '',
        isNew: !removedIds.includes(ing.id),
      },
    ]);
    setRemovedIds((prev) => prev.filter((id) => id !== ing.id));
    setAddIngredientId('');
    setDirty(true);
    setNotice(null);
  }

  async function handleSave() {
    if (!supabase || !selectedProduct || !canEditFields) return;

    const yieldTrim = yieldDraft.trim();
    const yieldVal = yieldTrim ? Number(yieldTrim) : null;
    if (yieldVal !== null && (!Number.isInteger(yieldVal) || yieldVal <= 0)) {
      setError('Batch yield must be a positive whole number.');
      return;
    }

    for (const row of draftRows) {
      const qTrim = row.quantity.trim();
      if (qTrim) {
        const qVal = Number(qTrim);
        if (!Number.isFinite(qVal) || qVal <= 0) {
          setError(`Quantity for ${row.name} must be greater than 0 (or leave blank).`);
          return;
        }
      }
    }

    setSaving(true);
    setError(null);
    setNotice(null);

    // Kitchen Manager proposes changes → saved for General Manager approval
    if (!isOwner && canProposeEdit) {
      const proposedItems: RecipeChangeItemSnapshot[] = draftRows.map((row) => ({
        ingredient_id: row.ingredient_id,
        name: row.name,
        unit: row.unit,
        quantity: row.quantity.trim() ? Number(row.quantity) : null,
        note: row.note.trim() || null,
      }));

      const { error: reqError } = await supabase.from('recipe_change_requests').insert({
        product_id: selectedProduct.id,
        product_name: selectedProduct.name,
        proposed_yield: yieldVal,
        proposed_items: proposedItems,
        reason: changeReason.trim() || null,
      });

      setSaving(false);
      if (reqError) {
        setError(reqError.message);
        return;
      }

      setChangeReason('');
      setDirty(false);
      resetDraftFromProduct(selectedProduct);
      setNotice(
        `Submitted recipe changes for ${selectedProduct.name} to the General Manager for approval.`,
      );
      await loadData();
      return;
    }

    const { error: prodError } = await supabase
      .from('products')
      .update({ yield_pieces: yieldVal })
      .eq('id', selectedProduct.id);

    if (prodError) {
      setError(prodError.message);
      setSaving(false);
      return;
    }

    if (removedIds.length > 0) {
      const { error: delError } = await supabase
        .from('recipe_items')
        .delete()
        .eq('product_id', selectedProduct.id)
        .in('ingredient_id', removedIds);

      if (delError) {
        setError(delError.message);
        setSaving(false);
        return;
      }
    }

    if (draftRows.length > 0) {
      const payload = draftRows.map((row) => ({
        product_id: selectedProduct.id,
        ingredient_id: row.ingredient_id,
        quantity: row.quantity.trim() ? Number(row.quantity) : null,
        note: row.note.trim() || null,
      }));

      const { error: upsertError } = await supabase
        .from('recipe_items')
        .upsert(payload, { onConflict: 'product_id,ingredient_id' });

      if (upsertError) {
        setError(upsertError.message);
        setSaving(false);
        return;
      }
    }

    setSaving(false);
    setDirty(false);
    setNotice(`Saved recipe for ${selectedProduct.name}.`);
    await loadData();
  }

  const draftMissingCount = draftRows.filter(
    (r) => !r.quantity.trim() || Number(r.quantity) <= 0,
  ).length;
  const draftReady = draftRows.length > 0 && draftMissingCount === 0;

  function categoryBadge(cat: ProductCategory) {
    return (
      <span
        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium capitalize whitespace-nowrap ${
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
          <h1 className="text-2xl font-semibold text-stone-900">Recipes</h1>
          <p className="text-sm text-stone-600 mt-1">
            Set batch yields and ingredient quantities per batch so{' '}
            <code className="font-mono text-xs bg-stone-100 px-1 py-0.5 rounded">record_production()</code>{' '}
            can deduct pantry stock automatically.
          </p>
        </div>

        {!canEditFields ? (
          <span className="inline-flex items-center px-3 py-1.5 rounded-full text-xs font-medium bg-stone-100 text-stone-600 border border-stone-200">
            View only — Owner / Admin edits recipes
          </span>
        ) : !isOwner && canProposeEdit ? (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-amber-50 text-amber-900 border border-amber-200">
            <ClipboardCheck className="w-3.5 h-3.5" />
            Edits require General Manager approval
          </span>
        ) : null}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Total Recipes</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{stats.total}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Ready for Deduction</p>
          <p className="text-2xl font-semibold text-emerald-700 mt-1">{stats.ready}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Incomplete Recipes</p>
          <p className={`text-2xl font-semibold mt-1 ${stats.incomplete > 0 ? 'text-amber-700' : 'text-stone-900'}`}>
            {stats.incomplete}
          </p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Missing Quantities</p>
          <p className={`text-2xl font-semibold mt-1 ${stats.missingEntries > 0 ? 'text-red-700' : 'text-stone-900'}`}>
            {stats.missingEntries}
          </p>
        </div>
      </div>

      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        {/* Left pane: product selector */}
        <div className="lg:col-span-4 bg-white border border-stone-200 rounded-xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
          <div className="p-3 border-b border-stone-200 space-y-2.5 shrink-0">
            <div className="relative">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search recipes..."
                className="w-full rounded-lg border border-stone-300 bg-white pl-9 pr-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
              />
            </div>

            <div className="flex gap-1">
              {(
                [
                  { id: 'all', label: `All (${stats.total})` },
                  { id: 'incomplete', label: `Needs qty (${stats.incomplete})` },
                  { id: 'ready', label: `Ready (${stats.ready})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`flex-1 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    filter === tab.id
                      ? 'bg-bakery-100 text-bakery-900'
                      : 'text-stone-600 hover:bg-stone-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
            {loading ? (
              <div className="p-5 text-sm text-stone-500">Loading recipes...</div>
            ) : filteredProducts.length === 0 ? (
              <div className="p-5 text-sm text-stone-500 text-center">No matching recipes.</div>
            ) : (
              filteredProducts.map((product) => {
                const missing = countMissing(product);
                const ready = isProductReady(product);
                const selected = product.id === selectedId;
                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => handleSelectProduct(product.id)}
                    className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors ${
                      selected ? 'bg-bakery-50 border-l-2 border-bakery-600' : 'hover:bg-stone-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-stone-900 truncate">{product.name}</p>
                      <p className="text-xs text-stone-500 capitalize">
                        {product.category} · {product.recipe_items.length} items
                      </p>
                    </div>
                    {ready ? (
                      <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 text-emerald-800 whitespace-nowrap">
                        <CheckCircle2 className="w-3 h-3" /> Ready
                      </span>
                    ) : (
                      <span className="shrink-0 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 text-amber-800 whitespace-nowrap">
                        {missing} missing
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right pane: recipe editor */}
        <div className="lg:col-span-8 bg-white border border-stone-200 rounded-xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
          {!selectedProduct ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-sm text-stone-500">
              <BookOpen className="w-8 h-8 text-stone-300 mb-2" />
              Select a product on the left to view or edit its recipe.
            </div>
          ) : (
            <>
              <div className="px-5 py-4 border-b border-stone-200 flex flex-wrap items-center justify-between gap-4 shrink-0">
                <div>
                  <div className="flex items-center gap-2">
                    {categoryBadge(selectedProduct.category)}
                    {draftReady ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 text-emerald-800">
                        <CheckCircle2 className="w-3 h-3" /> Ready for auto-deduction
                      </span>
                    ) : (
                      <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 text-amber-800">
                        {draftMissingCount} qty missing
                      </span>
                    )}
                  </div>
                  <h2 className="text-xl font-semibold text-stone-900 mt-1.5">
                    {selectedProduct.name}
                  </h2>
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="batch-yield" className="text-xs font-medium text-stone-600 whitespace-nowrap">
                    Yield / batch (pcs)
                  </label>
                  {canEditFields ? (
                    <input
                      id="batch-yield"
                      type="number"
                      min="1"
                      step="1"
                      value={yieldDraft}
                      onChange={(e) => {
                        setYieldDraft(e.target.value);
                        setDirty(true);
                        setNotice(null);
                      }}
                      placeholder="e.g. 40"
                      className="w-24 rounded-lg border border-stone-300 px-2.5 py-1.5 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-bakery-500"
                    />
                  ) : (
                    <span className="text-sm font-semibold text-stone-900 bg-stone-100 px-3 py-1 rounded-lg">
                      {selectedProduct.yield_pieces ? `${selectedProduct.yield_pieces} pcs` : 'Not set'}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {pendingProductIds.has(selectedProduct.id) && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 text-xs text-amber-900 flex items-center gap-2">
                    <ClipboardCheck className="w-4 h-4 shrink-0 text-amber-700" />
                    <span>
                      This recipe has a pending change proposal waiting for General Manager approval
                      — check <strong>Recipe Approvals</strong> to review.
                    </span>
                  </div>
                )}
                {draftRows.length === 0 ? (
                  <p className="text-sm text-stone-500 bg-stone-50 rounded-lg p-4">
                    No ingredients linked to this recipe yet.
                  </p>
                ) : (
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs uppercase tracking-wide text-stone-500 border-b border-stone-200">
                      <tr>
                        <th className="pb-2.5 pr-3 font-medium">Ingredient</th>
                        <th className="pb-2.5 px-3 font-medium w-44">Qty per batch</th>
                        <th className="pb-2.5 px-3 font-medium">Note</th>
                        {canEditFields && <th className="pb-2.5 pl-2 w-10" />}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {draftRows.map((row) => {
                        const isMissing = !row.quantity.trim() || Number(row.quantity) <= 0;
                        return (
                          <tr key={row.ingredient_id} className={isMissing ? 'bg-amber-50/40' : ''}>
                            <td className="py-2.5 pr-3">
                              <span className="font-medium text-stone-900">{row.name}</span>
                              {!row.track_stock && (
                                <span className="ml-2 text-[11px] text-stone-500 bg-stone-100 px-1.5 py-0.5 rounded">
                                  untracked
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              {canEditFields ? (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    min="0.01"
                                    step="any"
                                    value={row.quantity}
                                    onChange={(e) =>
                                      updateRow(row.ingredient_id, { quantity: e.target.value })
                                    }
                                    placeholder="0"
                                    className={`w-28 rounded-lg border px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500 ${
                                      isMissing
                                        ? 'border-amber-300 bg-white'
                                        : 'border-stone-300 bg-white'
                                    }`}
                                  />
                                  <span className="text-xs font-medium text-stone-500 w-7">
                                    {row.unit}
                                  </span>
                                </div>
                              ) : row.quantity.trim() ? (
                                <span className="font-medium text-stone-800">
                                  {formatQuantity(Number(row.quantity), row.unit)}
                                </span>
                              ) : (
                                <span className="text-xs text-amber-700">missing ({row.unit})</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              {canEditFields ? (
                                <input
                                  type="text"
                                  value={row.note}
                                  onChange={(e) =>
                                    updateRow(row.ingredient_id, { note: e.target.value })
                                  }
                                  placeholder="Optional note"
                                  className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-700 focus:outline-none focus:ring-2 focus:ring-bakery-500"
                                />
                              ) : (
                                <span className="text-xs text-stone-500">{row.note || '—'}</span>
                              )}
                            </td>
                            {canEditFields && (
                              <td className="py-2.5 pl-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveRow(row.ingredient_id)}
                                  aria-label={`Remove ${row.name}`}
                                  className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}

                {canEditFields && (
                  <div className="bg-stone-50 border border-stone-200 rounded-xl p-3 flex flex-wrap items-center gap-2">
                    <select
                      value={addIngredientId}
                      onChange={(e) => setAddIngredientId(e.target.value)}
                      className="flex-1 min-w-48 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
                    >
                      <option value="">Add an ingredient to this recipe...</option>
                      {availableToAdd.map((ing) => (
                        <option key={ing.id} value={ing.id}>
                          {ing.name} ({ing.unit})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!addIngredientId}
                      onClick={handleAddIngredient}
                      className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-40 px-3 py-1.5 text-sm font-medium text-stone-700"
                    >
                      <Plus className="w-4 h-4" /> Add
                    </button>
                  </div>
                )}
              </div>

              {canEditFields && (
                <div className="px-5 py-3 border-t border-stone-200 bg-stone-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
                  {!isOwner && canProposeEdit ? (
                    <input
                      type="text"
                      value={changeReason}
                      onChange={(e) => setChangeReason(e.target.value)}
                      placeholder="Reason for recipe change (optional, shown to General Manager)"
                      className="flex-1 min-w-52 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-bakery-500"
                    />
                  ) : (
                    <p className="text-xs text-stone-600">
                      {dirty ? (
                        <span className="font-medium text-amber-800">Unsaved changes</span>
                      ) : (
                        'All changes saved. Leave water quantified too so record_production() passes.'
                      )}
                    </p>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!dirty || saving}
                      onClick={() => {
                        setChangeReason('');
                        resetDraftFromProduct(selectedProduct);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-40 px-3 py-1.5 text-sm font-medium text-stone-700"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Reset
                    </button>
                    <button
                      type="button"
                      disabled={!dirty || saving}
                      onClick={handleSave}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 disabled:opacity-40 px-4 py-1.5 text-sm font-medium text-white"
                    >
                      {!isOwner && canProposeEdit ? (
                        <>
                          <Send className="w-4 h-4" />
                          {saving ? 'Submitting...' : 'Submit for GM Approval'}
                        </>
                      ) : (
                        <>
                          <Save className="w-4 h-4" />
                          {saving ? 'Saving...' : 'Save Recipe'}
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
