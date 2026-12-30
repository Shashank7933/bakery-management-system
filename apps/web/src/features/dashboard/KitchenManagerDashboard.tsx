import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  Clock,
  Flame,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  daysUntilExpiry,
  EXPIRY_WARNING_DAYS,
  formatQuantity,
  type BakeRequest,
  type BatchStockRow,
  type Ingredient,
  type IngredientUnit,
  type PantryRow,
  type ProductCategory,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { WasteModal } from '@/features/pantry/PantryModals';
import { supabase } from '@/lib/supabase';

interface KitchenRequestRow extends BakeRequest {
  products: { name: string; category: ProductCategory; yield_pieces: number | null } | null;
}

interface RecentBakeRow {
  id: number;
  batches_made: number;
  made_at: string;
  products: { name: string; yield_pieces: number | null } | null;
}

interface RecentWasteRow {
  id: number;
  quantity: number;
  created_at: string;
  batches: {
    ingredients: { name: string; unit: IngredientUnit } | null;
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

export function KitchenManagerDashboard() {
  const { profile } = useAuth();

  const [requests, setRequests] = useState<KitchenRequestRow[]>([]);
  const [recentBakes, setRecentBakes] = useState<RecentBakeRow[]>([]);
  const [wasteLogs, setWasteLogs] = useState<RecentWasteRow[]>([]);
  const [pantry, setPantry] = useState<PantryRow[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [batches, setBatches] = useState<BatchStockRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyReqId, setBusyReqId] = useState<number | null>(null);
  const [showWasteModal, setShowWasteModal] = useState(false);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [reqRes, bakeRes, wasteRes, pantryRes, ingRes, batchRes] = await Promise.all([
      supabase
        .from('bake_requests')
        .select('*, products(name, category, yield_pieces)')
        .in('status', ['approved', 'baking'])
        .order('approved_at', { ascending: false }),
      supabase
        .from('production')
        .select('id, batches_made, made_at, products(name, yield_pieces)')
        .order('made_at', { ascending: false })
        .limit(15),
      supabase
        .from('stock_movements')
        .select('id, quantity, created_at, batches(ingredients(name, unit))')
        .eq('reason', 'waste')
        .order('created_at', { ascending: false })
        .limit(15),
      supabase.from('pantry').select('id, name, unit, in_stock, is_low, next_expiry').order('name'),
      supabase.from('ingredients').select('id, name, unit, low_stock_level, track_stock').order('name'),
      supabase.from('batch_stock').select('batch_id, ingredient_id, expires_on, quantity'),
    ]);

    const firstError =
      reqRes.error || bakeRes.error || wasteRes.error || pantryRes.error || ingRes.error || batchRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      setRequests((reqRes.data ?? []) as unknown as KitchenRequestRow[]);
      setRecentBakes((bakeRes.data ?? []) as unknown as RecentBakeRow[]);
      setWasteLogs((wasteRes.data ?? []) as unknown as RecentWasteRow[]);
      setPantry((pantryRes.data ?? []) as PantryRow[]);
      setIngredients((ingRes.data ?? []) as Ingredient[]);
      setBatches((batchRes.data ?? []) as BatchStockRow[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function updateRequestStatus(id: number, nextStatus: 'baking' | 'done') {
    if (!supabase) return;
    setBusyReqId(id);
    setError(null);
    setNotice(null);
    const { error: updErr } = await supabase
      .from('bake_requests')
      .update({ status: nextStatus })
      .eq('id', id);
    setBusyReqId(null);
    if (updErr) {
      setError(updErr.message);
      return;
    }
    setNotice(
      nextStatus === 'baking'
        ? `Started baking request #${id}.`
        : `Marked bake request #${id} as Done!`,
    );
    await loadData();
  }

  const stats = useMemo(() => {
    const todayBakes = recentBakes.filter((b) => isToday(b.made_at));
    const todayBatches = todayBakes.reduce((s, b) => s + Number(b.batches_made), 0);
    const todayPieces = todayBakes.reduce(
      (s, b) => s + Math.round(Number(b.batches_made) * Number(b.products?.yield_pieces ?? 0)),
      0,
    );
    const todayWasteCount = wasteLogs.filter((w) => isToday(w.created_at)).length;
    const bakingNow = requests.filter((r) => r.status === 'baking').length;
    const lowIngredients = pantry.filter((p) => p.is_low);
    const expiringIngredients = pantry.filter((p) => {
      const d = daysUntilExpiry(p.next_expiry);
      return d !== null && d <= EXPIRY_WARNING_DAYS;
    });

    return {
      todayBatches,
      todayPieces,
      todayWasteCount,
      bakingNow,
      pendingApproved: requests.length,
      lowIngredients,
      expiringIngredients,
    };
  }, [recentBakes, wasteLogs, requests, pantry]);

  return (
    <div className="flex flex-col gap-5 lg:h-full lg:min-h-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">
            Welcome{profile?.full_name ? `, ${profile.full_name}` : ''}
          </h1>
          <p className="text-sm text-stone-500 mt-0.5">
            Kitchen &amp; Production hub — active bake queue, batch tracking &amp; wastage logging.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowWasteModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 hover:bg-red-100 text-red-800 text-sm font-medium px-3.5 py-2 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            Log Waste
          </button>
          <Link
            to="/production"
            className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 text-white text-sm font-medium px-3.5 py-2 transition-colors"
          >
            <Flame className="w-4 h-4" />
            Log Baking Batch
          </Link>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-700 text-sm font-medium px-3 py-2"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {notice && (
        <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 text-sm text-emerald-900 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs font-medium hover:underline">
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800 inline-flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {/* 4 Focused KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <Link
          to="/bake-requests"
          className="bg-white border border-stone-200 hover:border-bakery-400 rounded-2xl p-4 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Active Bake Queue</span>
            <Bell className={`w-4 h-4 ${stats.pendingApproved > 0 ? 'text-bakery-600' : 'text-stone-400'}`} />
          </div>
          <p className="text-2xl font-semibold text-stone-900 mt-1.5">
            {stats.pendingApproved}
            <span className="text-xs font-normal text-stone-500 ml-1.5">
              ({stats.bakingNow} baking)
            </span>
          </p>
          <p className="text-xs text-stone-500 mt-1">Approved by General Manager</p>
        </Link>

        <Link
          to="/production"
          className="bg-white border border-stone-200 hover:border-bakery-400 rounded-2xl p-4 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Baked Today</span>
            <Flame className="w-4 h-4 text-bakery-600" />
          </div>
          <p className="text-2xl font-semibold text-stone-900 mt-1.5">
            {stats.todayBatches}
            <span className="text-sm font-normal text-stone-500"> batches</span>
          </p>
          <p className="text-xs text-stone-500 mt-1">~{stats.todayPieces} pcs output today</p>
        </Link>

        <button
          type="button"
          onClick={() => setShowWasteModal(true)}
          className="text-left bg-white border border-stone-200 hover:border-red-300 rounded-2xl p-4 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Wastage Today</span>
            <Trash2 className={`w-4 h-4 ${stats.todayWasteCount > 0 ? 'text-red-600' : 'text-stone-400'}`} />
          </div>
          <p className={`text-2xl font-semibold mt-1.5 ${stats.todayWasteCount > 0 ? 'text-red-700' : 'text-stone-900'}`}>
            {stats.todayWasteCount}
            <span className="text-sm font-normal text-stone-500"> logs</span>
          </p>
          <p className="text-xs text-stone-500 mt-1">Tap to log new ingredient waste</p>
        </button>

        <Link
          to="/pantry"
          className="bg-white border border-stone-200 hover:border-amber-300 rounded-2xl p-4 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Ingredient Alerts</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-semibold text-amber-700 mt-1.5">
            {stats.lowIngredients.length + stats.expiringIngredients.length}
          </p>
          <p className="text-xs text-stone-500 mt-1">
            {stats.lowIngredients.length} low · {stats.expiringIngredients.length} expiring ≤{EXPIRY_WARNING_DAYS}d
          </p>
        </Link>
      </div>

      {/* Bottom 2-Column Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        {/* Left: GM-Approved Active Bake Queue */}
        <div className="bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
          <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between shrink-0">
            <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
              <Bell className="w-4 h-4 text-bakery-600" />
              Active Bake Queue (GM-Approved)
            </h2>
            <Link
              to="/bake-requests"
              className="inline-flex items-center gap-1 text-xs font-medium text-bakery-700 hover:underline"
            >
              Open Bake Requests <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
            {loading ? (
              <div className="p-6 text-sm text-stone-500">Loading bake queue...</div>
            ) : requests.length === 0 ? (
              <div className="p-8 text-center text-sm text-stone-400">
                No pending GM-approved bake requests right now.
              </div>
            ) : (
              requests.map((req) => (
                <div
                  key={req.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-stone-900 truncate">
                      {req.products?.name ?? `Product #${req.product_id}`}{' '}
                      <span className="text-bakery-700">· {req.quantity_requested} pcs</span>
                    </p>
                    <p className="text-[11px] text-stone-500 mt-0.5 truncate">
                      {req.status === 'baking' ? 'Baking in progress' : 'Approved by GM'}
                      {req.note ? ` · ${req.note}` : ''}
                    </p>
                  </div>

                  {req.status === 'approved' ? (
                    <button
                      type="button"
                      disabled={busyReqId === req.id}
                      onClick={() => updateRequestStatus(req.id, 'baking')}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white shrink-0"
                    >
                      <Flame className="w-3.5 h-3.5" /> Start Baking
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyReqId === req.id}
                      onClick={() => updateRequestStatus(req.id, 'done')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white shrink-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Mark Done
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right: Recent Waste Logs & Recent Baking Runs */}
        <div className="flex flex-col gap-4 lg:min-h-0 lg:h-full overflow-hidden">
          <div className="bg-white border border-stone-200 rounded-2xl flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="px-5 py-3 border-b border-stone-200 flex items-center justify-between shrink-0">
              <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
                <Flame className="w-4 h-4 text-bakery-600" />
                Recent Baking Batches
              </h2>
              <Link to="/production" className="text-xs font-medium text-bakery-700 hover:underline">
                View all
              </Link>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {recentBakes.length === 0 ? (
                <div className="p-5 text-center text-xs text-stone-400">No baking batches logged yet.</div>
              ) : (
                recentBakes.slice(0, 6).map((b) => (
                  <div key={b.id} className="px-5 py-2.5 flex items-center justify-between text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-stone-900 truncate">
                        {b.products?.name ?? 'Product'}
                      </p>
                      <p className="text-stone-400">
                        {new Date(b.made_at).toLocaleString('en-IN', {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                    <span className="font-semibold text-bakery-800 whitespace-nowrap">
                      {b.batches_made} batch{Number(b.batches_made) === 1 ? '' : 'es'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-white border border-stone-200 rounded-2xl flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="px-5 py-3 border-b border-stone-200 flex items-center justify-between shrink-0">
              <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-red-500" />
                Recent Wastage Logs
              </h2>
              <button
                type="button"
                onClick={() => setShowWasteModal(true)}
                className="text-xs font-medium text-red-700 hover:underline"
              >
                + Log Waste
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {wasteLogs.length === 0 ? (
                <div className="p-5 text-center text-xs text-stone-400">
                  No wastage logged yet — clean kitchen!
                </div>
              ) : (
                wasteLogs.slice(0, 6).map((w) => {
                  const ing = w.batches?.ingredients;
                  return (
                    <div key={w.id} className="px-5 py-2.5 flex items-center justify-between text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-stone-900 truncate">
                          {ing?.name ?? 'Ingredient'}
                        </p>
                        <p className="text-stone-400">
                          {new Date(w.created_at).toLocaleString('en-IN', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-semibold whitespace-nowrap">
                        {ing ? formatQuantity(Math.abs(w.quantity), ing.unit) : w.quantity}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {showWasteModal && (
        <WasteModal
          ingredients={ingredients}
          batches={batches}
          onClose={() => setShowWasteModal(false)}
          onSaved={async (msg) => {
            setShowWasteModal(false);
            setNotice(msg);
            await loadData();
          }}
        />
      )}
    </div>
  );
}
