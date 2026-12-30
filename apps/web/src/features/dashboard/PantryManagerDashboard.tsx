import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Flame,
  MessageCircle,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import {
  daysUntilExpiry,
  EXPIRY_WARNING_DAYS,
  formatQuantity,
  type BakeQueueShortageRow,
  type BatchStockRow,
  type Ingredient,
  type IngredientUnit,
  type MovementReason,
  type PantryRow,
  type PurchaseRequest,
  type Supplier,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { StockInModal, WasteModal } from '@/features/pantry/PantryModals';
import { StockCountModal } from '@/features/pantry/StockCountModal';
import { NewPurchaseRequestModal } from '@/features/purchases/PurchaseRequestsPage';
import { supabase } from '@/lib/supabase';

interface RecentMovement {
  id: number;
  quantity: number;
  reason: MovementReason;
  note: string | null;
  created_at: string;
  batches: {
    cost_per_unit: number | null;
    ingredients: { name: string; unit: IngredientUnit } | null;
  } | null;
}

interface ActivePurchaseRequestRow extends PurchaseRequest {
  ingredients: { name: string; unit: IngredientUnit } | null;
  suppliers: { name: string } | null;
}

const reasonMeta: Record<MovementReason, { label: string; style: string }> = {
  purchase: { label: 'Stock In', style: 'bg-emerald-100 text-emerald-800' },
  production: { label: 'Production', style: 'bg-bakery-100 text-bakery-900' },
  waste: { label: 'Waste', style: 'bg-red-100 text-red-800' },
  correction: { label: 'Count Adj.', style: 'bg-sky-100 text-sky-900' },
};

function formatINR(value: number): string {
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export function PantryManagerDashboard() {
  const { profile, user } = useAuth();

  const [pantry, setPantry] = useState<PantryRow[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [batches, setBatches] = useState<BatchStockRow[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [movements, setMovements] = useState<RecentMovement[]>([]);
  const [activePrs, setActivePrs] = useState<ActivePurchaseRequestRow[]>([]);
  const [shortages, setShortages] = useState<BakeQueueShortageRow[]>([]);
  const [deliveries7d, setDeliveries7d] = useState(0);
  const [wasteValue7d, setWasteValue7d] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyBatchId, setBusyBatchId] = useState<number | null>(null);

  const [stockInIngId, setStockInIngId] = useState<number | null | 'any'>(null);
  const [wasteTargetId, setWasteTargetId] = useState<number | null | 'any'>(null);
  const [showCountPicker, setShowCountPicker] = useState(false);
  const [countIngId, setCountIngId] = useState<number | null>(null);
  const [prModal, setPrModal] = useState<{ ingId?: number | null; qtyBase?: number | null } | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const sevenIso = sevenDaysAgo.toISOString();

    const [pantryRes, ingRes, batchRes, supRes, moveRes, prRes, waste7Res, pur7Res, queueRes] =
      await Promise.all([
        supabase.from('pantry').select('id, name, unit, in_stock, is_low, next_expiry').order('name'),
        supabase.from('ingredients').select('id, name, unit, low_stock_level, track_stock').order('name'),
        supabase.from('batch_stock').select('batch_id, ingredient_id, expires_on, quantity, is_quarantined, quarantine_reason'),
        supabase.from('suppliers').select('id, name, phone').order('name'),
        supabase
          .from('stock_movements')
          .select('id, quantity, reason, note, created_at, batches(cost_per_unit, ingredients(name, unit))')
          .order('created_at', { ascending: false })
          .limit(12),
        supabase
          .from('purchase_requests')
          .select('*, ingredients(name, unit), suppliers(name)')
          .in('status', ['pending_gm', 'approved'])
          .order('created_at', { ascending: false }),
        supabase
          .from('stock_movements')
          .select('quantity, batches(cost_per_unit)')
          .eq('reason', 'waste')
          .gte('created_at', sevenIso),
        supabase
          .from('stock_movements')
          .select('id', { count: 'exact', head: true })
          .eq('reason', 'purchase')
          .gt('quantity', 0)
          .gte('created_at', sevenIso),
        supabase.rpc('get_bake_queue_ingredient_shortages'),
      ]);

    const firstErr =
      pantryRes.error || ingRes.error || batchRes.error || supRes.error || moveRes.error || prRes.error;
    if (firstErr) {
      setError(firstErr.message);
    } else {
      setPantry((pantryRes.data ?? []) as PantryRow[]);
      setIngredients((ingRes.data ?? []) as Ingredient[]);
      setBatches((batchRes.data ?? []) as BatchStockRow[]);
      setSuppliers((supRes.data ?? []) as Supplier[]);
      setMovements((moveRes.data ?? []) as unknown as RecentMovement[]);
      setActivePrs((prRes.data ?? []) as unknown as ActivePurchaseRequestRow[]);
      setDeliveries7d(pur7Res.count ?? 0);

      let wVal = 0;
      for (const w of (waste7Res.data ?? []) as unknown as { quantity: number; batches: { cost_per_unit: number | null } | null }[]) {
        if (w.batches?.cost_per_unit !== null && w.batches?.cost_per_unit !== undefined) {
          wVal += Math.abs(Number(w.quantity)) * Number(w.batches.cost_per_unit);
        }
      }
      setWasteValue7d(wVal);
      if (!queueRes.error) {
        setShortages((queueRes.data ?? []) as BakeQueueShortageRow[]);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const ingredientMap = useMemo(() => {
    const m = new Map<number, Ingredient>();
    for (const i of ingredients) m.set(i.id, i);
    return m;
  }, [ingredients]);

  const pantryMap = useMemo(() => {
    const m = new Map<number, PantryRow>();
    for (const p of pantry) m.set(p.id, p);
    return m;
  }, [pantry]);

  const stats = useMemo(() => {
    const lowItems = pantry
      .filter((r) => r.is_low)
      .map((r) => {
        const threshold = Number(ingredientMap.get(r.id)?.low_stock_level ?? 0);
        return { ...r, threshold, shortage: Math.max(0, threshold - Number(r.in_stock)) };
      });

    const activeBatches = batches.filter((b) => b.quantity > 0);
    const quarantinedBatches = activeBatches.filter((b) => Boolean(b.is_quarantined));
    const usableBatches = activeBatches.filter((b) => !b.is_quarantined);
    const expiredUsable = usableBatches
      .filter((b) => {
        const d = daysUntilExpiry(b.expires_on);
        return d !== null && d < 0;
      })
      .sort((a, b) => (a.expires_on ?? '').localeCompare(b.expires_on ?? ''));

    const expiringSoon = usableBatches
      .filter((b) => {
        const d = daysUntilExpiry(b.expires_on);
        return d !== null && d >= 0 && d <= EXPIRY_WARNING_DAYS;
      })
      .sort((a, b) => (a.expires_on ?? '').localeCompare(b.expires_on ?? ''));

    const bakeShortages = shortages.filter((s) => Number(s.shortage_qty) > 0);
    const pendingPrCount = activePrs.filter((p) => p.status === 'pending_gm').length;
    const approvedPrCount = activePrs.filter((p) => p.status === 'approved').length;

    return {
      lowItems,
      quarantinedBatches,
      expiredUsable,
      expiringSoon,
      activeCount: usableBatches.length,
      bakeShortages,
      pendingPrCount,
      approvedPrCount,
    };
  }, [pantry, batches, ingredientMap, shortages, activePrs]);

  async function handleToggleQuarantine(batchId: number, ingName: string, quarantine: boolean) {
    if (!supabase) return;
    setBusyBatchId(batchId);
    setError(null);
    const { error: rpcErr } = await supabase.rpc('quarantine_batch', {
      p_batch_id: batchId,
      p_quarantine: quarantine,
      p_reason: quarantine ? 'Expired — quarantined from Pantry Dashboard' : null,
    });
    setBusyBatchId(null);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setNotice(
      quarantine
        ? `Quarantined ${ingName} Batch #${batchId} — locked out of Kitchen FEFO.`
        : `Released ${ingName} Batch #${batchId} back into usable stock.`,
    );
    await loadData();
  }

  function handleShareWhatsApp() {
    const today = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    const lines = [
      `Bakery Reorder List (${today})`,
      '--------------------------------',
      ...stats.lowItems.map(
        (item, idx) =>
          `${idx + 1}. ${item.name} — Usable: ${formatQuantity(item.in_stock, item.unit)} (Alert: ${formatQuantity(item.threshold, item.unit)}${item.shortage > 0 ? `, need >= ${formatQuantity(item.shortage, item.unit)}` : ''})`,
      ),
    ];
    window.open(`https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`, '_blank', 'noopener,noreferrer');
  }

  const countIngredient = countIngId !== null ? ingredientMap.get(countIngId) ?? null : null;
  const countPantryRow = countIngId !== null ? pantryMap.get(countIngId) ?? null : null;

  return (
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      {/* Row 1: Single-line Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-stone-900 truncate">
            Welcome{profile?.full_name ? `, ${profile.full_name}` : ''}
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Pantry &amp; Stores cockpit — FEFO expiry control, GM purchase approvals &amp; stock counts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setStockInIngId('any')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 text-white text-xs font-medium px-3 py-2 transition-colors whitespace-nowrap"
          >
            <ArrowDownToLine className="w-3.5 h-3.5" /> Stock In
          </button>
          <button
            type="button"
            onClick={() => setWasteTargetId('any')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-800 text-xs font-medium px-3 py-2 transition-colors whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" /> Log Waste
          </button>
          <button
            type="button"
            onClick={() => setShowCountPicker(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-medium px-3 py-2 transition-colors whitespace-nowrap"
          >
            <ClipboardCheck className="w-3.5 h-3.5 text-bakery-600" /> Stock Count
          </button>
          <button
            type="button"
            onClick={() => setPrModal({})}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-medium px-3 py-2 transition-colors whitespace-nowrap"
          >
            <ClipboardList className="w-3.5 h-3.5 text-amber-600" /> Request Purchase
          </button>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            title="Refresh"
            className="inline-flex items-center justify-center rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-700 p-2 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {notice && (
        <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2 text-xs text-emerald-900 flex items-center justify-between gap-2 print:hidden">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="font-medium hover:underline">
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-xs text-red-800 inline-flex items-center gap-2 print:hidden">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {/* Row 2: 4 Compact KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0 print:hidden">
        <Link
          to="/purchases"
          className="bg-white border border-stone-200 hover:border-red-300 rounded-2xl p-3.5 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Low Stock / Reorder</span>
            <ShoppingBag className={`w-4 h-4 ${stats.lowItems.length > 0 ? 'text-red-600' : 'text-emerald-600'}`} />
          </div>
          <p className={`text-2xl font-semibold mt-1 ${stats.lowItems.length > 0 ? 'text-red-700' : 'text-stone-900'}`}>
            {stats.lowItems.length}
          </p>
          <p className="text-[11px] text-stone-500 mt-0.5">
            {stats.pendingPrCount} pending GM · {stats.approvedPrCount} to receive
          </p>
        </Link>

        <Link
          to="/pantry"
          className="bg-white border border-stone-200 hover:border-red-300 rounded-2xl p-3.5 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Expired / Quarantined</span>
            <ShieldAlert className={`w-4 h-4 ${stats.expiredUsable.length > 0 ? 'text-red-600' : 'text-stone-400'}`} />
          </div>
          <p className={`text-2xl font-semibold mt-1 ${stats.expiredUsable.length > 0 ? 'text-red-700' : 'text-stone-900'}`}>
            {stats.expiredUsable.length}
            <span className="text-xs font-normal text-stone-500 ml-1.5">
              ({stats.quarantinedBatches.length} locked)
            </span>
          </p>
          <p className="text-[11px] text-stone-500 mt-0.5">{stats.activeCount} usable active batches</p>
        </Link>

        <Link
          to="/pantry"
          className="bg-white border border-stone-200 hover:border-amber-300 rounded-2xl p-3.5 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Expiring Within {EXPIRY_WARNING_DAYS}d</span>
            <Clock className={`w-4 h-4 ${stats.expiringSoon.length > 0 ? 'text-amber-600' : 'text-stone-400'}`} />
          </div>
          <p className={`text-2xl font-semibold mt-1 ${stats.expiringSoon.length > 0 ? 'text-amber-700' : 'text-stone-900'}`}>
            {stats.expiringSoon.length}
          </p>
          <p className="text-[11px] text-stone-500 mt-0.5">Prioritize FEFO usage or waste</p>
        </Link>

        <div className="bg-white border border-stone-200 rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Waste Value (7d)</span>
            <Trash2 className="w-4 h-4 text-red-500" />
          </div>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{formatINR(wasteValue7d)}</p>
          <p className="text-[11px] text-stone-500 mt-0.5">{deliveries7d} deliveries received (7d)</p>
        </div>
      </div>

      {/* Row 3: Bake Queue Ingredient Alert Strip */}
      {stats.bakeShortages.length > 0 ? (
        <div className="shrink-0 bg-amber-50 border border-amber-300 rounded-2xl px-4 py-3 space-y-2 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-amber-950 inline-flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 text-amber-700" />
              Ingredients Short for Approved Bake Queue ({stats.bakeShortages.length})
            </h2>
            <span className="text-[11px] text-amber-800">Usable stock only (excludes expired &amp; quarantined)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {stats.bakeShortages.map((s) => (
              <div key={s.ingredient_id} className="bg-white border border-amber-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-stone-900 truncate">{s.ingredient_name}</p>
                  <p className="text-[11px] text-red-700">
                    Short {formatQuantity(Number(s.shortage_qty), s.unit)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPrModal({ ingId: s.ingredient_id, qtyBase: Number(s.shortage_qty) })}
                  className="shrink-0 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-medium px-2.5 py-1"
                >
                  Request
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : shortages.length > 0 ? (
        <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2 text-xs text-emerald-900 inline-flex items-center gap-2 print:hidden">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          All <strong>{shortages.length}</strong> ingredients for the approved bake queue are covered by usable stock.
        </div>
      ) : null}

      {/* Row 4: Pinned Single-Viewport 2×2 Stores Cockpit */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        {/* LEFT COLUMN */}
        <div className="flex flex-col gap-4 lg:min-h-0 lg:h-full overflow-hidden">
          {/* Top-Left: Low Stock & Reorder (printable!) */}
          <div className="bg-white border border-stone-200 rounded-2xl flex flex-col flex-1 min-h-0 overflow-hidden print:border-0">
            <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between gap-2 shrink-0">
              <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-red-600" />
                Low Stock &amp; Reorder ({stats.lowItems.length})
              </h2>
              {stats.lowItems.length > 0 && (
                <div className="flex items-center gap-1.5 print:hidden">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 text-[11px] font-medium px-2 py-1"
                  >
                    <Printer className="w-3 h-3" /> Print
                  </button>
                  <button
                    type="button"
                    onClick={handleShareWhatsApp}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-medium px-2 py-1"
                  >
                    <MessageCircle className="w-3 h-3" /> WhatsApp
                  </button>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {loading ? (
                <div className="p-4 text-xs text-stone-500">Checking stock levels...</div>
              ) : stats.lowItems.length === 0 ? (
                <div className="p-5 text-center text-xs text-emerald-800 bg-emerald-50/40">
                  Every tracked ingredient is above its reorder threshold.
                </div>
              ) : (
                stats.lowItems.map((item) => (
                  <div key={item.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-stone-900 truncate">{item.name}</p>
                      <p className="text-[11px] text-stone-600">
                        Usable: <strong className="text-red-700">{formatQuantity(item.in_stock, item.unit)}</strong>
                        {' · '}Alert: {formatQuantity(item.threshold, item.unit)}
                        {item.shortage > 0 && (
                          <span className="text-red-600"> (short {formatQuantity(item.shortage, item.unit)})</span>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 print:hidden">
                      <button
                        type="button"
                        onClick={() => setPrModal({ ingId: item.id, qtyBase: item.shortage || item.threshold || 1 })}
                        className="rounded-lg bg-bakery-600 hover:bg-bakery-700 text-white text-[11px] font-medium px-2.5 py-1.5 whitespace-nowrap"
                      >
                        Send to GM
                      </button>
                      <button
                        type="button"
                        onClick={() => setStockInIngId(item.id)}
                        className="rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 text-[11px] font-medium px-2.5 py-1.5 whitespace-nowrap"
                      >
                        Stock In
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Bottom-Left: Purchase Requests Queue */}
          <div className="bg-white border border-stone-200 rounded-2xl flex flex-col flex-1 min-h-0 overflow-hidden print:hidden">
            <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between gap-2 shrink-0">
              <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-amber-600" />
                Purchase Requests ({activePrs.length})
              </h2>
              <Link
                to="/purchase-requests"
                className="inline-flex items-center gap-1 text-xs font-medium text-bakery-700 hover:underline"
              >
                Open All <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {loading ? (
                <div className="p-4 text-xs text-stone-500">Loading purchase requests...</div>
              ) : activePrs.length === 0 ? (
                <div className="p-5 flex flex-col items-center justify-center text-center gap-2">
                  <p className="text-xs text-stone-500">
                    No active purchase requests awaiting GM approval or delivery.
                  </p>
                  <button
                    type="button"
                    onClick={() => setPrModal({})}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium px-3 py-1.5"
                  >
                    + New Purchase Request
                  </button>
                </div>
              ) : (
                activePrs.map((req) => (
                  <div key={req.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-stone-900 truncate">
                        #{req.id} · {req.ingredients?.name ?? 'Ingredient'}{' '}
                        <span className="text-bakery-700">
                          ({req.ingredients ? formatQuantity(Number(req.quantity), req.ingredients.unit) : req.quantity})
                        </span>
                      </p>
                      <p className="text-[11px] text-stone-500 truncate">
                        {req.suppliers?.name ?? 'Any supplier'}
                        {req.estimated_cost !== null ? ` · ${formatINR(Number(req.estimated_cost))}` : ''}
                      </p>
                    </div>
                    <Link
                      to="/purchase-requests"
                      className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap ${
                        req.status === 'approved'
                          ? 'bg-sky-100 text-sky-900 hover:bg-sky-200'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {req.status === 'approved' ? 'Receive →' : 'Pending GM'}
                    </Link>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN */}
        <div className="flex flex-col gap-4 lg:min-h-0 lg:h-full overflow-hidden print:hidden">
          {/* Top-Right: Expired, Quarantined & Expiring Soon (FEFO) */}
          <div className="bg-white border border-stone-200 rounded-2xl flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between shrink-0">
              <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-600" />
                FEFO Expiry &amp; Quarantine
              </h2>
              <Link to="/pantry" className="text-xs font-medium text-bakery-700 hover:underline">
                Open Pantry
              </Link>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {loading ? (
                <div className="p-4 text-xs text-stone-500">Scanning batch expiries...</div>
              ) : stats.expiredUsable.length === 0 &&
                stats.quarantinedBatches.length === 0 &&
                stats.expiringSoon.length === 0 ? (
                <div className="p-5 text-center text-xs text-emerald-800 bg-emerald-50/40">
                  Zero expired, quarantined, or expiring batches.
                </div>
              ) : (
                <>
                  {stats.expiredUsable.map((b) => {
                    const ing = ingredientMap.get(b.ingredient_id);
                    return (
                      <div key={`exp-${b.batch_id}`} className="px-4 py-2.5 bg-red-50/50 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-xs text-stone-900 truncate">
                            {ing?.name ?? `Ingredient #${b.ingredient_id}`}{' '}
                            <span className="font-mono text-stone-400">#{b.batch_id}</span>
                          </p>
                          <p className="text-[11px] text-red-700">
                            {ing ? formatQuantity(b.quantity, ing.unit) : b.quantity} · Expired {b.expires_on}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busyBatchId === b.batch_id}
                            onClick={() => handleToggleQuarantine(b.batch_id, ing?.name ?? 'ingredient', true)}
                            className="rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-[11px] font-medium px-2.5 py-1"
                          >
                            {busyBatchId === b.batch_id ? '...' : 'Quarantine'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setWasteTargetId(b.ingredient_id)}
                            className="rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-700 text-[11px] font-medium px-2 py-1"
                          >
                            Waste
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {stats.quarantinedBatches.map((b) => {
                    const ing = ingredientMap.get(b.ingredient_id);
                    return (
                      <div key={`q-${b.batch_id}`} className="px-4 py-2.5 bg-rose-50/30 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-xs text-stone-900 truncate">
                            {ing?.name ?? `Ingredient #${b.ingredient_id}`}{' '}
                            <span className="font-mono text-stone-400">#{b.batch_id}</span>{' '}
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-red-100 text-red-800 ml-1">Locked</span>
                          </p>
                          <p className="text-[11px] text-stone-500 truncate">
                            {ing ? formatQuantity(b.quantity, ing.unit) : b.quantity} · {b.quarantine_reason ?? 'Quarantined'}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyBatchId === b.batch_id}
                          onClick={() => handleToggleQuarantine(b.batch_id, ing?.name ?? 'ingredient', false)}
                          className="shrink-0 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-800 text-[11px] font-medium px-2.5 py-1"
                        >
                          Release
                        </button>
                      </div>
                    );
                  })}
                  {stats.expiringSoon.slice(0, 8).map((b) => {
                    const ing = ingredientMap.get(b.ingredient_id);
                    const d = daysUntilExpiry(b.expires_on);
                    return (
                      <div key={`soon-${b.batch_id}`} className="px-4 py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium text-xs text-stone-900 truncate">
                            {ing?.name ?? `Ingredient #${b.ingredient_id}`}{' '}
                            <span className="font-mono text-stone-400">#{b.batch_id}</span>
                          </p>
                          <p className="text-[11px] text-stone-500">
                            {ing ? formatQuantity(b.quantity, ing.unit) : b.quantity} · Exp {b.expires_on}
                          </p>
                        </div>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 text-amber-800 whitespace-nowrap">
                          {d === 0 ? 'Today' : `${d}d left`}
                        </span>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          </div>

          {/* Bottom-Right: Recent Stock Activity & Audit Notes */}
          <div className="bg-white border border-stone-200 rounded-2xl flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between shrink-0">
              <h2 className="font-semibold text-sm text-stone-900">Recent Stock Activity</h2>
              <button
                type="button"
                onClick={() => setShowCountPicker(true)}
                className="text-xs font-medium text-bakery-700 hover:underline"
              >
                + Stock Count
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {movements.length === 0 ? (
                <div className="p-5 text-xs text-stone-500 text-center">No stock movements logged yet.</div>
              ) : (
                movements.map((m) => {
                  const ing = m.batches?.ingredients;
                  const meta = reasonMeta[m.reason];
                  return (
                    <div key={m.id} className="px-4 py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-stone-900 truncate">
                          {ing?.name ?? 'Ingredient'}
                          {m.note && (
                            <span className="font-normal text-[11px] text-stone-500 ml-1.5">— {m.note}</span>
                          )}
                        </p>
                        <p className="text-[10px] text-stone-400">
                          {new Date(m.created_at).toLocaleString('en-IN', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-semibold text-stone-700 whitespace-nowrap">
                          {m.quantity > 0 ? '+' : ''}
                          {ing ? formatQuantity(m.quantity, ing.unit) : m.quantity}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap ${meta.style}`}>
                          {meta.label}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Quick Stock Count Ingredient Picker */}
      {showCountPicker && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-sm shadow-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h2 className="font-semibold text-sm text-stone-900">Select Ingredient to Count</h2>
              <button
                type="button"
                onClick={() => setShowCountPicker(false)}
                className="text-xs text-stone-500 hover:text-stone-900"
              >
                Close
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-stone-100">
              {pantry.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => {
                    setShowCountPicker(false);
                    setCountIngId(row.id);
                  }}
                  className="w-full px-5 py-2.5 flex items-center justify-between text-left hover:bg-bakery-50 text-sm"
                >
                  <span className="font-medium text-stone-900">{row.name}</span>
                  <span className="text-xs text-stone-500">{formatQuantity(row.in_stock, row.unit)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {stockInIngId !== null && (
        <StockInModal
          ingredients={ingredients}
          suppliers={suppliers}
          initialIngredientId={stockInIngId === 'any' ? null : stockInIngId}
          onClose={() => setStockInIngId(null)}
          onSaved={async (msg) => {
            setStockInIngId(null);
            setNotice(msg);
            await loadData();
          }}
        />
      )}

      {wasteTargetId !== null && (
        <WasteModal
          ingredients={ingredients}
          batches={batches}
          initialIngredientId={wasteTargetId === 'any' ? null : wasteTargetId}
          onClose={() => setWasteTargetId(null)}
          onSaved={async (msg) => {
            setWasteTargetId(null);
            setNotice(msg);
            await loadData();
          }}
        />
      )}

      {countIngredient && countPantryRow && (
        <StockCountModal
          ingredient={countIngredient}
          systemUsableQty={countPantryRow.in_stock}
          onClose={() => setCountIngId(null)}
          onSaved={async (msg) => {
            setCountIngId(null);
            setNotice(msg);
            await loadData();
          }}
        />
      )}

      {prModal !== null && (
        <NewPurchaseRequestModal
          ingredients={ingredients.filter((i) => i.track_stock)}
          suppliers={suppliers}
          requestedByName={profile?.full_name ?? user?.email ?? 'Pantry Manager'}
          initialIngredientId={prModal.ingId ?? null}
          initialQtyBase={prModal.qtyBase ?? null}
          onClose={() => setPrModal(null)}
          onSaved={async (msg) => {
            setPrModal(null);
            setNotice(msg);
            await loadData();
          }}
        />
      )}
    </div>
  );
}
