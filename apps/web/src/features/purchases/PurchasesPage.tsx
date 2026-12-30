import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  CheckCircle2,
  ClipboardList,
  MessageCircle,
  Printer,
  RefreshCw,
  Search,
  ShoppingBag,
} from 'lucide-react';
import {
  formatQuantity,
  type Ingredient,
  type IngredientUnit,
  type PantryRow,
  type Supplier,
} from '@bakery/shared';
import { StockInModal } from '@/features/pantry/PantryModals';
import { NewPurchaseRequestModal } from '@/features/purchases/PurchaseRequestsPage';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

interface PurchaseMovementRow {
  id: number;
  quantity: number;
  created_at: string;
  batches: {
    id: number;
    received_on: string;
    expires_on: string | null;
    cost_per_unit: number | null;
    ingredients: {
      name: string;
      unit: IngredientUnit;
    } | null;
    suppliers: {
      name: string;
    } | null;
  } | null;
}

function formatINR(value: number): string {
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function formatShortDate(dateStr: string | null): string {
  if (!dateStr) return '—';
  return new Date(`${dateStr}T00:00:00`).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function isWithinDays(dateStr: string, days: number): boolean {
  const target = new Date(`${dateStr}T00:00:00`);
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const diff = (now.getTime() - target.getTime()) / (1000 * 60 * 60 * 24);
  return diff >= 0 && diff <= days;
}

export function PurchasesPage() {
  const { canManagePantry, canRequestPurchase, profile, user } = useAuth();
  const [pantry, setPantry] = useState<PantryRow[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<PurchaseMovementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [modalIngId, setModalIngId] = useState<number | null | 'any'>(null);
  const [prTarget, setPrTarget] = useState<{ ingId: number; qtyBase: number } | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [pantryRes, ingRes, supRes, moveRes] = await Promise.all([
      supabase.from('pantry').select('id, name, unit, in_stock, is_low, next_expiry').order('name'),
      supabase.from('ingredients').select('id, name, unit, low_stock_level, track_stock').order('name'),
      supabase.from('suppliers').select('id, name, phone').order('name'),
      supabase
        .from('stock_movements')
        .select(
          'id, quantity, created_at, batches(id, received_on, expires_on, cost_per_unit, ingredients(name, unit), suppliers(name))',
        )
        .eq('reason', 'purchase')
        .gt('quantity', 0)
        .order('created_at', { ascending: false })
        .limit(100),
    ]);

    const firstError = pantryRes.error || ingRes.error || supRes.error || moveRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      setPantry((pantryRes.data ?? []) as PantryRow[]);
      setIngredients((ingRes.data ?? []) as Ingredient[]);
      setSuppliers((supRes.data ?? []) as Supplier[]);
      setPurchases((moveRes.data ?? []) as unknown as PurchaseMovementRow[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const ingredientMap = useMemo(() => {
    const map = new Map<number, Ingredient>();
    for (const ing of ingredients) map.set(ing.id, ing);
    return map;
  }, [ingredients]);

  const reorderItems = useMemo(() => {
    return pantry
      .filter((row) => row.is_low)
      .map((row) => {
        const threshold = Number(ingredientMap.get(row.id)?.low_stock_level ?? 0);
        const shortage = Math.max(0, threshold - Number(row.in_stock));
        return { ...row, threshold, shortage };
      });
  }, [pantry, ingredientMap]);

  const filteredPurchases = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return purchases;
    return purchases.filter((p) => {
      const ingName = p.batches?.ingredients?.name.toLowerCase() ?? '';
      const supName = p.batches?.suppliers?.name.toLowerCase() ?? '';
      return ingName.includes(q) || supName.includes(q);
    });
  }, [purchases, search]);

  const stats = useMemo(() => {
    let totalSpend = 0;
    let last7Days = 0;
    for (const p of purchases) {
      const cost = p.batches?.cost_per_unit;
      if (cost !== null && cost !== undefined) {
        totalSpend += Number(cost) * Number(p.quantity);
      }
      if (p.batches?.received_on && isWithinDays(p.batches.received_on, 7)) {
        last7Days++;
      }
    }
    return {
      reorderCount: reorderItems.length,
      deliveries: purchases.length,
      totalSpend,
      last7Days,
    };
  }, [purchases, reorderItems]);

  async function handleSaved(message: string) {
    setModalIngId(null);
    setNotice(message);
    await loadData();
  }

  function handleShareWhatsApp() {
    const today = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    const lines = [
      `Bakery Reorder Checklist (${today})`,
      '--------------------------------',
      ...reorderItems.map(
        (item, idx) =>
          `${idx + 1}. ${item.name} — In stock: ${formatQuantity(item.in_stock, item.unit)} (Alert: ${formatQuantity(item.threshold, item.unit)}${item.shortage > 0 ? `, need >= ${formatQuantity(item.shortage, item.unit)}` : ''})`,
      ),
    ];
    const url = `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  return (
    <div className="flex flex-col gap-5 lg:h-full lg:min-h-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 shrink-0 print:hidden">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">Purchases</h1>
          <p className="text-sm text-stone-500 mt-0.5">
            Reorder low-stock ingredients and review incoming deliveries linked to suppliers.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-700 text-sm font-medium px-3 py-2"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          {canManagePantry && (
            <button
              type="button"
              onClick={() => setModalIngId('any')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 text-white text-sm font-medium px-4 py-2"
            >
              <ArrowDownToLine className="w-4 h-4" /> Record Purchase
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Items to Reorder</p>
          <p className={`text-2xl font-semibold mt-1 ${stats.reorderCount > 0 ? 'text-red-700' : 'text-stone-900'}`}>
            {stats.reorderCount}
          </p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Total Deliveries</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{stats.deliveries}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Deliveries (7d)</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{stats.last7Days}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Est. Purchase Spend</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{formatINR(stats.totalSpend)}</p>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        {/* Left: Reorder List (printable!) */}
        <div className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden print:border-0 print:col-span-12">
          <div className="px-5 py-4 border-b border-stone-200 shrink-0 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-semibold text-sm text-stone-900">Reorder List</h2>
              <p className="text-xs text-stone-500 mt-0.5">
                Low-stock ingredients below threshold ({reorderItems.length}).
              </p>
            </div>
            {reorderItems.length > 0 && (
              <div className="flex items-center gap-1.5 print:hidden">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 text-xs font-medium px-2.5 py-1.5"
                >
                  <Printer className="w-3.5 h-3.5" /> Print
                </button>
                <button
                  type="button"
                  onClick={handleShareWhatsApp}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-medium px-2.5 py-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                </button>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {loading ? (
              <p className="text-sm text-stone-500 p-2">Checking stock levels...</p>
            ) : reorderItems.length === 0 ? (
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-6 text-center text-sm text-emerald-900">
                Everything is stocked above its reorder threshold.
              </div>
            ) : (
              reorderItems.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-red-200/70 bg-red-50/40 p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-stone-900">{item.name}</p>
                    <p className="text-xs text-stone-600 mt-1">
                      In stock: <strong className="text-red-700">{formatQuantity(item.in_stock, item.unit)}</strong>
                      {' · '}
                      Alert: {formatQuantity(item.threshold, item.unit)}
                    </p>
                    {item.shortage > 0 && (
                      <p className="text-[11px] text-red-700 mt-0.5">
                        At least {formatQuantity(item.shortage, item.unit)} below alert
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col gap-1.5 shrink-0 print:hidden">
                    {canRequestPurchase && (
                      <button
                        type="button"
                        onClick={() => setPrTarget({ ingId: item.id, qtyBase: item.shortage || item.threshold || 1 })}
                        className="inline-flex items-center justify-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium px-3 py-1.5 transition-colors"
                      >
                        <ClipboardList className="w-3 h-3" /> Send to GM
                      </button>
                    )}
                    {canManagePantry && (
                      <button
                        type="button"
                        onClick={() => setModalIngId(item.id)}
                        className="rounded-lg bg-bakery-600 hover:bg-bakery-700 text-white text-xs font-medium px-3 py-1.5 transition-colors"
                      >
                        Reorder Now
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right: Purchase History */}
        <div className="lg:col-span-7 bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden print:hidden">
          <div className="px-5 py-3.5 border-b border-stone-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-bakery-600" />
              Purchase History
            </h2>

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter ingredient or supplier..."
                className="w-full rounded-lg border border-stone-300 bg-white pl-9 pr-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="p-6 text-sm text-stone-500">Loading purchase history...</div>
            ) : filteredPurchases.length === 0 ? (
              <div className="p-8 text-center text-sm text-stone-500">No purchase entries match your search.</div>
            ) : (
              <table className="w-full text-sm text-left">
                <thead className="bg-stone-50 border-b border-stone-200 text-xs text-stone-500 sticky top-0">
                  <tr>
                    <th className="px-5 py-3 font-medium">Ingredient</th>
                    <th className="px-4 py-3 font-medium">Received</th>
                    <th className="px-4 py-3 font-medium">Qty</th>
                    <th className="px-5 py-3 font-medium text-right">Line Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filteredPurchases.map((p) => {
                    const ing = p.batches?.ingredients;
                    const sup = p.batches?.suppliers;
                    const cost =
                      p.batches?.cost_per_unit !== null && p.batches?.cost_per_unit !== undefined
                        ? Number(p.batches.cost_per_unit) * Number(p.quantity)
                        : null;
                    return (
                      <tr key={p.id} className="hover:bg-stone-50">
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-stone-900">{ing?.name ?? 'Ingredient'}</p>
                          <p className="text-xs text-stone-500 mt-0.5">
                            {sup?.name ?? 'No supplier'}
                            {p.batches?.expires_on ? ` · Exp ${formatShortDate(p.batches.expires_on)}` : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-stone-600 whitespace-nowrap">
                          {formatShortDate(p.batches?.received_on ?? null)}
                        </td>
                        <td className="px-4 py-3.5 font-medium text-stone-800 whitespace-nowrap">
                          {ing ? formatQuantity(Number(p.quantity), ing.unit) : p.quantity}
                        </td>
                        <td className="px-5 py-3.5 text-right font-medium text-stone-900 whitespace-nowrap">
                          {cost !== null ? formatINR(cost) : '—'}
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

      {modalIngId !== null && (
        <StockInModal
          ingredients={ingredients}
          suppliers={suppliers}
          initialIngredientId={modalIngId === 'any' ? null : modalIngId}
          onClose={() => setModalIngId(null)}
          onSaved={handleSaved}
        />
      )}
      {prTarget !== null && (
        <NewPurchaseRequestModal
          ingredients={ingredients.filter((i) => i.track_stock)}
          suppliers={suppliers}
          requestedByName={profile?.full_name ?? user?.email ?? 'Pantry Manager'}
          initialIngredientId={prTarget.ingId}
          initialQtyBase={prTarget.qtyBase}
          onClose={() => setPrTarget(null)}
          onSaved={async (msg) => {
            setPrTarget(null);
            setNotice(msg);
            await loadData();
          }}
        />
      )}
    </div>
  );
}
