import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Printer,
  RefreshCw,
  Save,
  Tag,
} from 'lucide-react';
import {
  ALLERGEN_OPTIONS,
  type Product,
  type ProductAllergen,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

export function AllergensPage() {
  const { canManageQuality } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [allergenMap, setAllergenMap] = useState<Map<number, ProductAllergen>>(new Map());
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draftAllergens, setDraftAllergens] = useState<string[]>([]);
  const [draftDays, setDraftDays] = useState('');
  const [draftStorage, setDraftStorage] = useState('');
  const [labelBatch, setLabelBatch] = useState(() => `B-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}`);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const [prodRes, allRes] = await Promise.all([
      supabase.from('products').select('id, name, category, yield_pieces, selling_price').order('category').order('name'),
      supabase.from('product_allergens').select('*'),
    ]);
    const err = prodRes.error || allRes.error;
    if (err) {
      setError(err.message);
    } else {
      const pList = (prodRes.data ?? []) as Product[];
      setProducts(pList);
      const map = new Map<number, ProductAllergen>();
      for (const row of (allRes.data ?? []) as ProductAllergen[]) {
        map.set(row.product_id, row);
      }
      setAllergenMap(map);
      setSelectedId((prev) => (prev && pList.some((p) => p.id === prev) ? prev : pList[0]?.id ?? null));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedId) ?? null,
    [products, selectedId],
  );

  useEffect(() => {
    if (!selectedId) return;
    const existing = allergenMap.get(selectedId);
    setDraftAllergens(existing?.allergens ?? []);
    setDraftDays(existing?.best_before_days ? String(existing.best_before_days) : '');
    setDraftStorage(existing?.storage_note ?? '');
  }, [selectedId, allergenMap]);

  function toggleAllergen(name: string) {
    setDraftAllergens((prev) =>
      prev.includes(name) ? prev.filter((a) => a !== name) : [...prev, name],
    );
  }

  async function handleSave() {
    if (!supabase || !selectedProduct || !canManageQuality) return;
    const daysNum = draftDays.trim() ? Number(draftDays) : null;
    if (daysNum !== null && (!Number.isInteger(daysNum) || daysNum <= 0)) {
      setError('Best Before days must be a positive whole number.');
      return;
    }
    setSaving(true);
    setError(null);
    const { error: upErr } = await supabase.from('product_allergens').upsert({
      product_id: selectedProduct.id,
      allergens: draftAllergens,
      best_before_days: daysNum,
      storage_note: draftStorage.trim() || null,
    });
    setSaving(false);
    if (upErr) {
      setError(upErr.message);
      return;
    }
    setNotice(`Saved allergen & label profile for ${selectedProduct.name}.`);
    await loadData();
  }

  const mfgDate = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const bestBeforeDate = useMemo(() => {
    const daysNum = draftDays.trim() ? Number(draftDays) : 0;
    if (!Number.isInteger(daysNum) || daysNum <= 0) return 'See pack';
    const d = new Date();
    d.setDate(d.getDate() + daysNum);
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }, [draftDays]);

  return (
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900 inline-flex items-center gap-2">
            <Tag className="w-6 h-6 text-teal-600" />
            Allergens &amp; FSSAI Labels
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Declare allergens per product and print display counter charts or batch labels (MFG / Best Before).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-xs font-medium px-3.5 py-2"
          >
            <Printer className="w-3.5 h-3.5" /> Print Matrix / Label
          </button>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 text-xs font-medium px-3 py-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {notice && (
        <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2 text-xs text-emerald-900 flex items-center justify-between print:hidden">
          <span className="inline-flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-700" /> {notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-medium hover:underline">Dismiss</button>
        </div>
      )}
      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-xs text-red-800 inline-flex items-center gap-2 print:hidden">
          <AlertTriangle className="w-4 h-4" /> {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        {/* Left: Printable Product Allergen Matrix */}
        <div className="lg:col-span-7 bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 overflow-hidden print:col-span-12">
          <div className="px-4 py-3 border-b border-stone-200 shrink-0">
            <h2 className="font-semibold text-sm text-stone-900">
              Counter Allergen Matrix ({products.length} products)
            </h2>
          </div>
          <div className="flex-1 overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-stone-50 border-b border-stone-200 sticky top-0 text-stone-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Product</th>
                  <th className="px-3 py-2.5 font-medium">Declared Allergens</th>
                  <th className="px-4 py-2.5 font-medium text-right">Best Before</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {products.map((p) => {
                  const row = allergenMap.get(p.id);
                  const list = row?.allergens ?? [];
                  return (
                    <tr
                      key={p.id}
                      onClick={() => setSelectedId(p.id)}
                      className={`cursor-pointer ${selectedId === p.id ? 'bg-teal-50/70' : 'hover:bg-stone-50'}`}
                    >
                      <td className="px-4 py-2.5 font-medium text-stone-900">{p.name}</td>
                      <td className="px-3 py-2.5">
                        {list.length === 0 ? (
                          <span className="text-stone-400 italic">Not tagged yet</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {list.map((a) => (
                              <span key={a} className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-medium text-[10px]">
                                {a}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right text-stone-600 whitespace-nowrap">
                        {row?.best_before_days ? `${row.best_before_days}d` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Editor + Live Printable Batch Label */}
        <div className="lg:col-span-5 flex flex-col gap-4 overflow-y-auto print:hidden">
          {selectedProduct && (
            <>
              <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-4">
                <div>
                  <h2 className="font-semibold text-base text-stone-900">{selectedProduct.name}</h2>
                  <p className="text-xs text-stone-500 capitalize">{selectedProduct.category} · Allergen &amp; shelf-life tags</p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {ALLERGEN_OPTIONS.map((a) => {
                    const active = draftAllergens.includes(a);
                    return (
                      <button
                        key={a}
                        type="button"
                        disabled={!canManageQuality}
                        onClick={() => toggleAllergen(a)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                          active
                            ? 'bg-amber-500 text-white border-amber-500'
                            : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                        }`}
                      >
                        {a}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">Best before (days)</label>
                    <input
                      type="number"
                      min="1"
                      disabled={!canManageQuality}
                      value={draftDays}
                      onChange={(e) => setDraftDays(e.target.value)}
                      placeholder="e.g. 3"
                      className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">Label Batch #</label>
                    <input
                      type="text"
                      value={labelBatch}
                      onChange={(e) => setLabelBatch(e.target.value)}
                      className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Storage instructions</label>
                  <input
                    type="text"
                    disabled={!canManageQuality}
                    value={draftStorage}
                    onChange={(e) => setDraftStorage(e.target.value)}
                    placeholder="e.g. Store in a cool, dry place away from sunlight"
                    className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>

                {canManageQuality && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSave}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-sm font-medium py-2.5"
                  >
                    <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Allergen Profile'}
                  </button>
                )}
              </div>

              {/* Live Packaging Label Preview */}
              <div className="bg-white border-2 border-dashed border-stone-400 rounded-2xl p-4 space-y-2">
                <p className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Live FSSAI Packaging Label Preview</p>
                <p className="text-lg font-bold text-stone-900">{selectedProduct.name}</p>
                <div className="grid grid-cols-3 gap-2 text-xs border-y border-stone-200 py-2">
                  <div><span className="text-stone-500 block text-[10px]">BATCH</span><strong>{labelBatch}</strong></div>
                  <div><span className="text-stone-500 block text-[10px]">MFG DATE</span><strong>{mfgDate}</strong></div>
                  <div><span className="text-stone-500 block text-[10px]">BEST BEFORE</span><strong>{bestBeforeDate}</strong></div>
                </div>
                <p className="text-xs font-semibold text-amber-900">
                  CONTAINS: {draftAllergens.length > 0 ? draftAllergens.join(', ').toUpperCase() : 'NONE DECLARED'}
                </p>
                {draftStorage && <p className="text-[11px] text-stone-600">{draftStorage}</p>}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
