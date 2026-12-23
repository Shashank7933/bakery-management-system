import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Cookie,
  Croissant,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { formatQuantity, type IngredientUnit, type Product, type ProductCategory } from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

interface ProductRecipeItem {
  ingredient_id: number;
  quantity: number | null;
  note: string | null;
  ingredients: {
    name: string;
    unit: IngredientUnit;
  } | null;
}

interface ProductWithRecipes extends Product {
  recipe_items: ProductRecipeItem[];
}

type CategoryFilter = 'all' | ProductCategory;

interface FormState {
  name: string;
  category: ProductCategory;
  yield_pieces: string;
  selling_price: string;
}

const emptyForm: FormState = {
  name: '',
  category: 'bread',
  yield_pieces: '',
  selling_price: '',
};

export function ProductsPage() {
  const { canManageCatalog: isOwner } = useAuth();
  const [products, setProducts] = useState<ProductWithRecipes[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductWithRecipes | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadProducts = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const { data, error: queryError } = await supabase
      .from('products')
      .select(
        'id, name, category, yield_pieces, selling_price, recipe_items(ingredient_id, quantity, note, ingredients(name, unit))',
      )
      .order('category')
      .order('name');

    if (queryError) {
      setError(queryError.message);
    } else {
      setProducts((data ?? []) as unknown as ProductWithRecipes[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const counts = useMemo(() => {
    let bread = 0;
    let biscuit = 0;
    let ready = 0;
    for (const p of products) {
      if (p.category === 'bread') bread++;
      else biscuit++;
      const hasItems = p.recipe_items.length > 0;
      const allQuantified = hasItems && p.recipe_items.every((item) => item.quantity !== null);
      if (allQuantified) ready++;
    }
    return { total: products.length, bread, biscuit, ready };
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (!q) return true;
      if (p.name.toLowerCase().includes(q)) return true;
      return p.recipe_items.some((ri) => ri.ingredients?.name.toLowerCase().includes(q));
    });
  }, [products, categoryFilter, search]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedId) ?? null,
    [products, selectedId],
  );

  function openAddModal() {
    setEditingProduct(null);
    setForm(emptyForm);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(product: ProductWithRecipes) {
    setEditingProduct(product);
    setForm({
      name: product.name,
      category: product.category,
      yield_pieces: product.yield_pieces !== null ? String(product.yield_pieces) : '',
      selling_price: product.selling_price !== null ? String(product.selling_price) : '',
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;

    const name = form.name.trim();
    if (!name) {
      setFormError('Product name is required.');
      return;
    }

    const yieldVal = form.yield_pieces.trim() ? Number(form.yield_pieces) : null;
    if (yieldVal !== null && (!Number.isInteger(yieldVal) || yieldVal <= 0)) {
      setFormError('Batch yield must be a positive whole number.');
      return;
    }

    const priceVal = form.selling_price.trim() ? Number(form.selling_price) : null;
    if (priceVal !== null && (Number.isNaN(priceVal) || priceVal < 0)) {
      setFormError('Selling price must be 0 or greater.');
      return;
    }

    setSaving(true);
    setFormError(null);

    const payload = {
      name,
      category: form.category,
      yield_pieces: yieldVal,
      selling_price: priceVal,
    };

    const { error: writeError } = editingProduct
      ? await supabase.from('products').update(payload).eq('id', editingProduct.id)
      : await supabase.from('products').insert(payload);

    if (writeError) {
      setFormError(writeError.message);
      setSaving(false);
      return;
    }

    setSaving(false);
    setModalOpen(false);
    await loadProducts();
  }

  async function handleDelete(product: ProductWithRecipes) {
    if (!supabase) return;
    const confirmed = window.confirm(`Delete "${product.name}" and its recipe links?`);
    if (!confirmed) return;

    const { error: deleteError } = await supabase.from('products').delete().eq('id', product.id);
    if (deleteError) {
      setError(deleteError.message);
      return;
    }
    if (selectedId === product.id) setSelectedId(null);
    await loadProducts();
  }

  function isRecipeReady(product: ProductWithRecipes) {
    return (
      product.recipe_items.length > 0 &&
      product.recipe_items.every((item) => item.quantity !== null)
    );
  }

  return (
    <div className="flex flex-col gap-5 lg:h-full lg:min-h-0">
      <div className="flex flex-wrap items-start justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">Products</h1>
          <p className="text-sm text-stone-600 mt-1">
            Browse breads, biscuits, and cookies with their linked recipe ingredients, batch yields, and selling prices.
          </p>
        </div>

        {isOwner ? (
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 text-white text-sm font-medium px-4 py-2 transition-colors"
          >
            <Plus className="w-4 h-4" /> Add product
          </button>
        ) : (
          <span className="inline-flex items-center px-3 py-1.5 rounded-full text-xs font-medium bg-stone-100 text-stone-600 border border-stone-200">
            View only — Owner / Admin manages catalog
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Total Products</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{counts.total}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Breads &amp; Buns</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{counts.bread}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Biscuits &amp; Cookies</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{counts.biscuit}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Recipes Quantified</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">
            {counts.ready} <span className="text-sm font-normal text-stone-500">/ {counts.total}</span>
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="inline-flex rounded-lg border border-stone-200 bg-white p-1">
          {(
            [
              { id: 'all', label: `All (${counts.total})` },
              { id: 'bread', label: `Breads (${counts.bread})` },
              { id: 'biscuit', label: `Biscuits (${counts.biscuit})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                categoryFilter === tab.id
                  ? 'bg-bakery-100 text-bakery-900'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-72">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product or ingredient..."
              className="w-full rounded-lg border border-stone-300 bg-white pl-9 pr-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-bakery-500 focus:border-bakery-500"
            />
          </div>

          <div className="inline-flex rounded-lg border border-stone-200 bg-white p-1 shrink-0" role="group" aria-label="View mode">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              title="Grid view"
              className={`p-1.5 rounded-md transition-colors ${
                viewMode === 'grid'
                  ? 'bg-bakery-100 text-bakery-900'
                  : 'text-stone-500 hover:text-stone-900'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List view"
              title="List view"
              className={`p-1.5 rounded-md transition-colors ${
                viewMode === 'list'
                  ? 'bg-bakery-100 text-bakery-900'
                  : 'text-stone-500 hover:text-stone-900'
              }`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800">
          Could not load products: {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        <div className="lg:col-span-2 lg:overflow-y-auto lg:min-h-0 lg:pr-1 pb-2">
          {loading ? (
            <div className="bg-white border border-stone-200 rounded-xl p-8 text-sm text-stone-500">
              Loading products...
            </div>
          ) : filtered.length === 0 ? (
            <div className="bg-white border border-stone-200 rounded-xl p-8 text-center text-sm text-stone-500">
              No products match your filter.
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {filtered.map((product) => {
                const ready = isRecipeReady(product);
                const isSelected = selectedId === product.id;
                const isBread = product.category === 'bread';
                const Icon = isBread ? Croissant : Cookie;

                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => setSelectedId(product.id)}
                    className={`group aspect-square text-left rounded-2xl border p-4 flex flex-col justify-between transition-all ${
                      isSelected
                        ? 'bg-bakery-50 border-bakery-500 ring-2 ring-bakery-500/20 shadow-sm'
                        : 'bg-white border-stone-200 hover:border-bakery-400 hover:shadow-sm'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 w-full">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          isBread
                            ? 'bg-bakery-100 text-bakery-700'
                            : 'bg-violet-100 text-violet-700'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      {ready ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 text-emerald-800 whitespace-nowrap">
                          <CheckCircle2 className="w-3 h-3" /> Ready
                        </span>
                      ) : (
                        <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 text-amber-800 whitespace-nowrap">
                          Needs qty
                        </span>
                      )}
                    </div>

                    <div className="my-auto py-2">
                      <h3 className="font-semibold text-sm sm:text-base text-stone-900 leading-snug line-clamp-2">
                        {product.name}
                      </h3>
                      <p className="text-xs text-stone-500 capitalize mt-1">
                        {product.category} · {product.recipe_items.length} items
                      </p>
                    </div>

                    <div className="flex items-end justify-between gap-2 pt-2 border-t border-stone-100 w-full text-xs">
                      <div>
                        <p className="font-semibold text-stone-900">
                          {product.selling_price !== null
                            ? `₹${Number(product.selling_price).toFixed(2)}`
                            : 'No price'}
                        </p>
                        <p className="text-stone-500">
                          {product.yield_pieces ? `${product.yield_pieces} pcs` : 'Yield unset'}
                        </p>
                      </div>
                      <ChevronRight
                        className={`w-4 h-4 shrink-0 transition-transform ${
                          isSelected
                            ? 'text-bakery-700 translate-x-0.5'
                            : 'text-stone-300 group-hover:text-bakery-600 group-hover:translate-x-0.5'
                        }`}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
              <table className="w-full text-sm text-left">
                <thead className="bg-stone-50 border-b border-stone-200 text-stone-600">
                  <tr>
                    <th className="px-4 py-3 font-medium">Product</th>
                    <th className="px-4 py-3 font-medium">Category</th>
                    <th className="px-4 py-3 font-medium">Yield / Price</th>
                    <th className="px-4 py-3 font-medium">Recipe</th>
                    <th className="px-4 py-3 font-medium w-8" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filtered.map((product) => {
                    const ready = isRecipeReady(product);
                    const isSelected = selectedId === product.id;

                    return (
                      <tr
                        key={product.id}
                        onClick={() => setSelectedId(product.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-bakery-50' : 'hover:bg-stone-50'
                        }`}
                      >
                        <td className="px-4 py-3 font-medium text-stone-900">{product.name}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium capitalize ${
                              product.category === 'bread'
                                ? 'bg-bakery-100 text-bakery-900'
                                : 'bg-violet-100 text-violet-900'
                            }`}
                          >
                            {product.category}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-stone-600 whitespace-nowrap">
                          <div>{product.yield_pieces ? `${product.yield_pieces} pcs` : '—'}</div>
                          <div className="text-xs text-stone-500">
                            {product.selling_price !== null
                              ? `₹${Number(product.selling_price).toFixed(2)}`
                              : 'No price'}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2 whitespace-nowrap">
                            <span className="text-stone-700">{product.recipe_items.length} items</span>
                            {ready ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 text-emerald-800 whitespace-nowrap">
                                <CheckCircle2 className="w-3 h-3" /> Ready
                              </span>
                            ) : (
                              <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 text-amber-800 whitespace-nowrap">
                                Needs qty
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-stone-400">
                          <ChevronRight className="w-4 h-4" />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-5 lg:overflow-y-auto lg:max-h-full lg:self-start lg:w-full">
          {!selectedProduct ? (
            <div className="text-center py-8 text-sm text-stone-500">
              <Croissant className="w-8 h-8 text-stone-300 mx-auto mb-2" />
              Select a product to inspect its ingredients, batch yield, and recipe status.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span
                    className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium capitalize ${
                      selectedProduct.category === 'bread'
                        ? 'bg-bakery-100 text-bakery-900'
                        : 'bg-violet-100 text-violet-900'
                    }`}
                  >
                    {selectedProduct.category}
                  </span>
                  <h2 className="text-lg font-semibold text-stone-900 mt-1.5">{selectedProduct.name}</h2>
                </div>
                {isOwner && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(selectedProduct)}
                      aria-label="Edit product"
                      className="p-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(selectedProduct)}
                      aria-label="Delete product"
                      className="p-1.5 rounded-lg border border-stone-200 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="bg-stone-50 rounded-lg p-3">
                  <p className="text-xs text-stone-500">Batch Yield</p>
                  <p className="font-medium text-stone-900 mt-0.5">
                    {selectedProduct.yield_pieces ? `${selectedProduct.yield_pieces} pcs` : 'Not set'}
                  </p>
                </div>
                <div className="bg-stone-50 rounded-lg p-3">
                  <p className="text-xs text-stone-500">Selling Price</p>
                  <p className="font-medium text-stone-900 mt-0.5">
                    {selectedProduct.selling_price !== null
                      ? `₹${Number(selectedProduct.selling_price).toFixed(2)}`
                      : 'Not set'}
                  </p>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                    Ingredients ({selectedProduct.recipe_items.length})
                  </h3>
                  <Link
                    to={`/recipes?product=${selectedProduct.id}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-bakery-700 hover:underline"
                  >
                    {isOwner ? 'Edit quantities' : 'Open recipe'} <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
                {selectedProduct.recipe_items.length === 0 ? (
                  <p className="text-sm text-stone-500">No ingredients linked yet.</p>
                ) : (
                  <ul className="divide-y divide-stone-100 border border-stone-200 rounded-lg">
                    {selectedProduct.recipe_items.map((item) => {
                      const ingName = item.ingredients?.name ?? `Ingredient #${item.ingredient_id}`;
                      const unit = item.ingredients?.unit ?? 'g';
                      return (
                        <li key={item.ingredient_id} className="px-3 py-2 flex items-center justify-between gap-2 text-sm">
                          <div>
                            <span className="text-stone-900">{ingName}</span>
                            {item.note && (
                              <span className="ml-1.5 text-xs text-stone-500">({item.note})</span>
                            )}
                          </div>
                          <span className={item.quantity !== null ? 'text-stone-700 font-medium' : 'text-amber-700 text-xs'}>
                            {item.quantity !== null ? formatQuantity(item.quantity, unit) : `qty missing (${unit})`}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-md shadow-lg">
            <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
              <h2 className="font-semibold text-stone-900">
                {editingProduct ? 'Edit Product' : 'Add Product'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-stone-400 hover:text-stone-700"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">Product name</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Multigrain Toast"
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">Category</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as ProductCategory }))}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-bakery-500"
                >
                  <option value="bread">Bread</option>
                  <option value="biscuit">Biscuit / Cookie</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-stone-700 mb-1">Yield (pcs/batch)</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={form.yield_pieces}
                    onChange={(e) => setForm((f) => ({ ...f, yield_pieces: e.target.value }))}
                    placeholder="e.g. 40"
                    className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-stone-700 mb-1">Selling price (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.selling_price}
                    onChange={(e) => setForm((f) => ({ ...f, selling_price: e.target.value }))}
                    placeholder="e.g. 45"
                    className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
                  />
                </div>
              </div>

              {formError && (
                <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-800">
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-bakery-600 hover:bg-bakery-700 disabled:opacity-50 px-4 py-2 text-sm font-medium text-white"
                >
                  {saving ? 'Saving...' : editingProduct ? 'Save changes' : 'Create product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
