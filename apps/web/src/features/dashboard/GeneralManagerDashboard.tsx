import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  ClipboardList,
  Cookie,
  Croissant,
  IndianRupee,
  Package,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  daysUntilExpiry,
  EXPIRY_WARNING_DAYS,
  formatQuantity,
  type BakeRequest,
  type IngredientUnit,
  type PantryRow,
  type ProductCategory,
  type PurchaseRequest,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

interface GmSalesSummary {
  today_revenue: number;
  today_bills: number;
  today_pieces: number;
  cash_sales: number;
  upi_sales: number;
  card_sales: number;
}

interface GmProductRow {
  product_id: number;
  name: string;
  category: ProductCategory;
  selling_price: number | null;
  produced_pieces: number;
  sold_pieces: number;
  on_display: number;
}

interface GmBakeRequestRow extends BakeRequest {
  products: { name: string; category: ProductCategory } | null;
}

interface GmPurchaseRequestRow extends PurchaseRequest {
  ingredients: { name: string; unit: IngredientUnit } | null;
  suppliers: { name: string } | null;
}

function formatINR(value: number): string {
  return `₹${Number(value).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function GeneralManagerDashboard() {
  const { profile } = useAuth();

  const [pantry, setPantry] = useState<PantryRow[]>([]);
  const [products, setProducts] = useState<GmProductRow[]>([]);
  const [bakeRequests, setBakeRequests] = useState<GmBakeRequestRow[]>([]);
  const [purchaseRequests, setPurchaseRequests] = useState<GmPurchaseRequestRow[]>([]);
  const [busyReqId, setBusyReqId] = useState<number | null>(null);
  const [busyPrId, setBusyPrId] = useState<number | null>(null);
  const [reqNotice, setReqNotice] = useState<string | null>(null);
  const [sales, setSales] = useState<GmSalesSummary>({
    today_revenue: 0,
    today_bills: 0,
    today_pieces: 0,
    cash_sales: 0,
    upi_sales: 0,
    card_sales: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [pantryFilter, setPantryFilter] = useState<'all' | 'low' | 'expiring'>('all');
  const [pantrySearch, setPantrySearch] = useState('');
  const [productFilter, setProductFilter] = useState<'all' | ProductCategory>('all');
  const [productSearch, setProductSearch] = useState('');

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);

    const [pantryRes, gmRes, reqRes, prRes] = await Promise.all([
      supabase.from('pantry').select('id, name, unit, in_stock, is_low, next_expiry').order('name'),
      supabase.rpc('get_gm_dashboard_summary', {
        p_day_start: start.toISOString(),
        p_day_end: end.toISOString(),
      }),
      supabase
        .from('bake_requests')
        .select('*, products(name, category)')
        .in('status', ['pending_gm', 'approved', 'baking'])
        .order('created_at', { ascending: false }),
      supabase
        .from('purchase_requests')
        .select('*, ingredients(name, unit), suppliers(name)')
        .eq('status', 'pending_gm')
        .order('created_at', { ascending: false }),
    ]);

    const firstError = pantryRes.error || gmRes.error || reqRes.error || prRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      setPantry((pantryRes.data ?? []) as PantryRow[]);
      setBakeRequests((reqRes.data ?? []) as unknown as GmBakeRequestRow[]);
      setPurchaseRequests((prRes.data ?? []) as unknown as GmPurchaseRequestRow[]);
      const payload = (gmRes.data ?? {}) as {
        sales?: Partial<GmSalesSummary>;
        products?: GmProductRow[];
      };
      setSales({
        today_revenue: Number(payload.sales?.today_revenue ?? 0),
        today_bills: Number(payload.sales?.today_bills ?? 0),
        today_pieces: Number(payload.sales?.today_pieces ?? 0),
        cash_sales: Number(payload.sales?.cash_sales ?? 0),
        upi_sales: Number(payload.sales?.upi_sales ?? 0),
        card_sales: Number(payload.sales?.card_sales ?? 0),
      });
      setProducts(Array.isArray(payload.products) ? payload.products : []);
      setLastUpdated(new Date());
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleBakeDecision(req: GmBakeRequestRow, decision: 'approved' | 'rejected') {
    if (!supabase) return;
    setBusyReqId(req.id);
    setError(null);
    setReqNotice(null);
    const { error: updErr } = await supabase
      .from('bake_requests')
      .update({ status: decision })
      .eq('id', req.id);
    setBusyReqId(null);
    if (updErr) {
      setError(updErr.message);
      return;
    }
    setReqNotice(
      decision === 'approved'
        ? `Approved ${req.products?.name ?? 'request'} (${req.quantity_requested} pcs) — sent to Kitchen.`
        : `Rejected bake request for ${req.products?.name ?? 'product'}.`,
    );
    await loadData();
  }

  async function handlePurchaseDecision(req: GmPurchaseRequestRow, action: 'approve' | 'reject') {
    if (!supabase) return;
    setBusyPrId(req.id);
    setError(null);
    setReqNotice(null);
    const fn = action === 'approve' ? 'approve_purchase_request' : 'reject_purchase_request';
    const { error: rpcErr } = await supabase.rpc(fn, { p_id: req.id, p_gm_note: null });
    setBusyPrId(null);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setReqNotice(
      action === 'approve'
        ? `Approved purchase request #${req.id} (${req.ingredients?.name ?? 'ingredient'}) — Pantry can now receive it.`
        : `Rejected purchase request #${req.id}.`,
    );
    await loadData();
  }

  const pendingRequests = useMemo(
    () => bakeRequests.filter((r) => r.status === 'pending_gm'),
    [bakeRequests],
  );

  const pantryStats = useMemo(() => {
    const stocked = pantry.filter((p) => p.in_stock > 0).length;
    const low = pantry.filter((p) => p.is_low).length;
    const expiring = pantry.filter((p) => {
      const d = daysUntilExpiry(p.next_expiry);
      return d !== null && d <= EXPIRY_WARNING_DAYS;
    }).length;
    return { total: pantry.length, stocked, low, expiring };
  }, [pantry]);

  const productStats = useMemo(() => {
    const totalRemaining = products.reduce((s, p) => s + Math.max(0, Number(p.on_display)), 0);
    const inStockProducts = products.filter((p) => Number(p.on_display) > 0).length;
    const breadLeft = products
      .filter((p) => p.category === 'bread')
      .reduce((s, p) => s + Math.max(0, Number(p.on_display)), 0);
    const biscuitLeft = products
      .filter((p) => p.category === 'biscuit')
      .reduce((s, p) => s + Math.max(0, Number(p.on_display)), 0);
    return {
      totalProducts: products.length,
      inStockProducts,
      totalRemaining,
      breadLeft,
      biscuitLeft,
    };
  }, [products]);

  const filteredPantry = useMemo(() => {
    const q = pantrySearch.trim().toLowerCase();
    return pantry.filter((p) => {
      if (pantryFilter === 'low' && !p.is_low) return false;
      if (pantryFilter === 'expiring') {
        const d = daysUntilExpiry(p.next_expiry);
        if (d === null || d > EXPIRY_WARNING_DAYS) return false;
      }
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [pantry, pantryFilter, pantrySearch]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return [...products]
      .filter((p) => {
        if (productFilter !== 'all' && p.category !== productFilter) return false;
        if (q && !p.name.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => Number(b.on_display) - Number(a.on_display) || a.name.localeCompare(b.name));
  }, [products, productFilter, productSearch]);

  return (
    <div className="flex flex-col gap-5 lg:h-full lg:min-h-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">
            Welcome{profile?.full_name ? `, ${profile.full_name}` : ''}
          </h1>
          <p className="text-sm text-stone-500 mt-0.5">
            General Manager overview — remaining pantry stock, remaining products &amp; today&apos;s sales
            {lastUpdated && (
              <span className="text-stone-400">
                {' '}
                · Updated {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-700 text-sm font-medium px-3.5 py-2 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800 inline-flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          Could not load General Manager summary: {error}
        </div>
      )}

      {reqNotice && (
        <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 text-sm text-emerald-900 flex items-center justify-between gap-2">
          <span>{reqNotice}</span>
          <button type="button" onClick={() => setReqNotice(null)} className="text-xs font-medium hover:underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Pending Counter Bake Requests (GM sorts/approves before Kitchen sees them) */}
      {pendingRequests.length > 0 && (
        <div className="shrink-0 bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-amber-950 inline-flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-700" />
              Counter Bake Requests Waiting for Your Approval ({pendingRequests.length})
            </h2>
            <span className="text-[11px] text-amber-800">
              Approved requests go straight to Production / Kitchen
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {pendingRequests.map((req) => (
              <div
                key={req.id}
                className="bg-white border border-amber-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-stone-900 truncate">
                    {req.products?.name ?? `Product #${req.product_id}`}{' '}
                    <span className="text-bakery-700">· {req.quantity_requested} pcs</span>
                  </p>
                  <p className="text-[11px] text-stone-500 truncate">
                    From {req.requested_by_name ?? 'Counter'}
                    {req.note ? ` · ${req.note}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busyReqId === req.id}
                    onClick={() => handleBakeDecision(req, 'approved')}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-2.5 py-1.5 text-xs font-semibold text-white"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busyReqId === req.id}
                    onClick={() => handleBakeDecision(req, 'rejected')}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 px-2 py-1.5 text-xs font-medium text-stone-700"
                    title="Reject request"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Pending Pantry Purchase Requests */}
      {purchaseRequests.length > 0 && (
        <div className="shrink-0 bg-sky-50 border border-sky-200 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-sky-950 inline-flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-sky-700" />
              Pantry Purchase Requests Waiting for Approval ({purchaseRequests.length})
            </h2>
            <Link to="/purchase-requests" className="text-[11px] font-medium text-sky-800 hover:underline">
              Open Purchase Requests →
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {purchaseRequests.map((req) => (
              <div
                key={req.id}
                className="bg-white border border-sky-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-stone-900 truncate">
                    {req.ingredients?.name ?? `Ingredient #${req.ingredient_id}`}{' '}
                    <span className="text-bakery-700">
                      · {req.ingredients ? formatQuantity(Number(req.quantity), req.ingredients.unit) : req.quantity}
                    </span>
                  </p>
                  <p className="text-[11px] text-stone-500 truncate">
                    {req.suppliers?.name ?? 'Any supplier'}
                    {req.estimated_cost !== null ? ` · ₹${Number(req.estimated_cost).toLocaleString('en-IN')}` : ''}
                    {req.urgency !== 'normal' ? ` · ${req.urgency.toUpperCase()}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busyPrId === req.id}
                    onClick={() => handlePurchaseDecision(req, 'approve')}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-2.5 py-1.5 text-xs font-semibold text-white"
                  >
                    <Check className="w-3.5 h-3.5" /> Approve
                  </button>
                  <button
                    type="button"
                    disabled={busyPrId === req.id}
                    onClick={() => handlePurchaseDecision(req, 'reject')}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 px-2 py-1.5 text-xs font-medium text-stone-700"
                    title="Reject request"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Focused 3-KPI Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 shrink-0">
        {/* 1. Remaining Pantry Stock */}
        <Link
          to="/pantry"
          className="bg-white border border-stone-200 hover:border-bakery-400 rounded-2xl p-5 transition-colors flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
              Remaining Pantry Stock
            </span>
            <div className="w-9 h-9 rounded-xl bg-bakery-100 text-bakery-700 flex items-center justify-center">
              <Package className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-3xl font-semibold text-stone-900">
              {pantryStats.stocked}
              <span className="text-base font-normal text-stone-500"> / {pantryStats.total} items</span>
            </p>
            <div className="flex flex-wrap gap-1.5 mt-2 text-xs font-medium">
              <span
                className={`px-2 py-0.5 rounded-full ${
                  pantryStats.low > 0
                    ? 'bg-red-100 text-red-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {pantryStats.low} low stock
              </span>
              <span
                className={`px-2 py-0.5 rounded-full ${
                  pantryStats.expiring > 0
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-stone-100 text-stone-600'
                }`}
              >
                {pantryStats.expiring} expiring ≤{EXPIRY_WARNING_DAYS}d
              </span>
            </div>
          </div>
        </Link>

        {/* 2. Remaining Products */}
        <Link
          to="/products"
          className="bg-white border border-stone-200 hover:border-bakery-400 rounded-2xl p-5 transition-colors flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
              Remaining Products
            </span>
            <div className="w-9 h-9 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center">
              <Croissant className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-3xl font-semibold text-stone-900">
              {productStats.totalRemaining}
              <span className="text-base font-normal text-stone-500"> pcs</span>
            </p>
            <div className="flex flex-wrap gap-1.5 mt-2 text-xs font-medium">
              <span className="px-2 py-0.5 rounded-full bg-bakery-100 text-bakery-900">
                Breads: {productStats.breadLeft} pcs
              </span>
              <span className="px-2 py-0.5 rounded-full bg-violet-100 text-violet-800">
                Biscuits: {productStats.biscuitLeft} pcs
              </span>
              <span className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-700">
                {productStats.inStockProducts} / {productStats.totalProducts} available
              </span>
            </div>
          </div>
        </Link>

        {/* 3. Today's Sales (read-only snapshot) */}
        <div className="bg-white border border-stone-200 rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
              Today&apos;s Sales
            </span>
            <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <IndianRupee className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-3xl font-semibold text-emerald-700">
              {formatINR(sales.today_revenue)}
            </p>
            <p className="text-xs text-stone-500 mt-1">
              {sales.today_bills} bill{sales.today_bills === 1 ? '' : 's'} · {sales.today_pieces} pcs sold today
            </p>
            <div className="flex flex-wrap gap-1.5 mt-2 text-[11px] font-medium">
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                Cash {formatINR(sales.cash_sales)}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200">
                UPI {formatINR(sales.upi_sales)}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200">
                Card {formatINR(sales.card_sales)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Split Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        {/* Left: Remaining Pantry Stock Table */}
        <div className="bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
          <div className="px-4 py-3 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
              <Package className="w-4 h-4 text-bakery-600" />
              Remaining Pantry Stock
            </h2>
            <Link
              to="/pantry"
              className="inline-flex items-center gap-1 text-xs font-medium text-bakery-700 hover:underline"
            >
              Open Pantry <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="px-4 py-2.5 border-b border-stone-100 flex flex-wrap items-center gap-2 shrink-0 bg-stone-50/60">
            <div className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 text-[11px] font-medium">
              {(
                [
                  ['all', `All (${pantryStats.total})`],
                  ['low', `Low (${pantryStats.low})`],
                  ['expiring', `Expiring (${pantryStats.expiring})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPantryFilter(key)}
                  className={`px-2 py-1 rounded-md transition-colors ${
                    pantryFilter === key
                      ? 'bg-bakery-100 text-bakery-900'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="relative flex-1 min-w-[140px]">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={pantrySearch}
                onChange={(e) => setPantrySearch(e.target.value)}
                placeholder="Search ingredient..."
                className="w-full rounded-lg border border-stone-300 bg-white pl-8 pr-2.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-bakery-500"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
            {loading ? (
              <div className="p-6 text-sm text-stone-500">Loading pantry stock...</div>
            ) : filteredPantry.length === 0 ? (
              <div className="p-6 text-center text-sm text-stone-500">No matching ingredients.</div>
            ) : (
              filteredPantry.map((item) => {
                const days = daysUntilExpiry(item.next_expiry);
                const isExpired = days !== null && days < 0;
                const isExpiring = days !== null && days >= 0 && days <= EXPIRY_WARNING_DAYS;
                return (
                  <div
                    key={item.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-stone-900 truncate">{item.name}</p>
                      <p className="text-[11px] text-stone-500">
                        {item.next_expiry ? `Next expiry: ${item.next_expiry}` : 'No expiry date'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-semibold text-stone-900 whitespace-nowrap">
                        {formatQuantity(item.in_stock, item.unit)}
                      </span>
                      {isExpired ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-100 text-red-800">
                          Expired
                        </span>
                      ) : item.is_low ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-100 text-red-800">
                          Low
                        </span>
                      ) : isExpiring ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800">
                          {days}d left
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                          OK
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Remaining Products Table */}
        <div className="bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
          <div className="px-4 py-3 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
              <Croissant className="w-4 h-4 text-violet-600" />
              Remaining Products (On Display)
            </h2>
            <Link
              to="/products"
              className="inline-flex items-center gap-1 text-xs font-medium text-bakery-700 hover:underline"
            >
              Open Products <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="px-4 py-2.5 border-b border-stone-100 flex flex-wrap items-center gap-2 shrink-0 bg-stone-50/60">
            <div className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 text-[11px] font-medium">
              {(
                [
                  ['all', `All (${productStats.totalProducts})`],
                  ['bread', 'Breads'],
                  ['biscuit', 'Biscuits'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setProductFilter(key)}
                  className={`px-2 py-1 rounded-md transition-colors ${
                    productFilter === key
                      ? 'bg-bakery-100 text-bakery-900'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="relative flex-1 min-w-[140px]">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Search product..."
                className="w-full rounded-lg border border-stone-300 bg-white pl-8 pr-2.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-bakery-500"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
            {loading ? (
              <div className="p-6 text-sm text-stone-500">Loading product stock...</div>
            ) : filteredProducts.length === 0 ? (
              <div className="p-6 text-center text-sm text-stone-500">No matching products.</div>
            ) : (
              filteredProducts.map((item) => {
                const isBread = item.category === 'bread';
                const Icon = isBread ? Croissant : Cookie;
                const left = Number(item.on_display);
                return (
                  <div
                    key={item.product_id}
                    className="px-4 py-2.5 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                          isBread ? 'bg-bakery-100 text-bakery-700' : 'bg-violet-100 text-violet-700'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium text-stone-900 truncate">{item.name}</p>
                        <p className="text-[11px] text-stone-500">
                          Baked: {item.produced_pieces} · Sold: {item.sold_pieces}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 ${
                        left > 5
                          ? 'bg-emerald-100 text-emerald-800'
                          : left > 0
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-stone-100 text-stone-500'
                      }`}
                    >
                      {left} pcs left
                    </span>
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
