import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Croissant,
  Flame,
  Package,
  RefreshCw,
  Trash2,
  Truck,
  Users,
} from 'lucide-react';
import {
  daysUntilExpiry,
  EXPIRY_WARNING_DAYS,
  formatQuantity,
  ROLE_META,
  type BatchStockRow,
  type IngredientUnit,
  type MovementReason,
  type PantryRow,
  type ProductCategory,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';
const AccountsManagerDashboard = lazy(() => import('./AccountsManagerDashboard').then((m) => ({ default: m.AccountsManagerDashboard })));
const AdminDashboard = lazy(() => import('./AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const CounterManagerDashboard = lazy(() => import('./CounterManagerDashboard').then((m) => ({ default: m.CounterManagerDashboard })));
const DeliveryManagerDashboard = lazy(() => import('./DeliveryManagerDashboard').then((m) => ({ default: m.DeliveryManagerDashboard })));
const GeneralManagerDashboard = lazy(() => import('./GeneralManagerDashboard').then((m) => ({ default: m.GeneralManagerDashboard })));
const KitchenManagerDashboard = lazy(() => import('./KitchenManagerDashboard').then((m) => ({ default: m.KitchenManagerDashboard })));
const OwnerDashboard = lazy(() => import('./OwnerDashboard').then((m) => ({ default: m.OwnerDashboard })));
const PantryManagerDashboard = lazy(() => import('./PantryManagerDashboard').then((m) => ({ default: m.PantryManagerDashboard })));
const QualityManagerDashboard = lazy(() => import('./QualityManagerDashboard').then((m) => ({ default: m.QualityManagerDashboard })));
const StaffDashboard = lazy(() => import('./StaffDashboard').then((m) => ({ default: m.StaffDashboard })));

interface DashboardProduct {
  id: number;
  name: string;
  category: ProductCategory;
  yield_pieces: number | null;
  selling_price: number | null;
  recipe_items: { quantity: number | null }[];
}

interface RecentMovement {
  id: number;
  quantity: number;
  reason: MovementReason;
  created_at: string;
  batches: {
    ingredients: {
      name: string;
      unit: IngredientUnit;
    } | null;
  } | null;
}

interface RecentProduction {
  id: number;
  batches_made: number;
  made_at: string;
  products: {
    name: string;
    category: ProductCategory;
  } | null;
}

const reasonMeta: Record<MovementReason, { label: string; style: string }> = {
  purchase: { label: 'Stock In', style: 'bg-emerald-100 text-emerald-800' },
  production: { label: 'Production', style: 'bg-bakery-100 text-bakery-900' },
  waste: { label: 'Waste', style: 'bg-red-100 text-red-800' },
  correction: { label: 'Correction', style: 'bg-sky-100 text-sky-900' },
};

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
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

function DashboardFallback() {
  return (
    <div className="min-h-[40vh] flex items-center justify-center text-sm text-ink-muted">
      Loading dashboard...
    </div>
  );
}

export function DashboardPage() {
  const { role } = useAuth();
  let view = <StandardDashboardPage />;
  if (role === 'owner') view = <OwnerDashboard />;
  else if (role === 'admin') view = <AdminDashboard />;
  else if (role === 'general_manager') view = <GeneralManagerDashboard />;
  else if (role === 'counter_manager') view = <CounterManagerDashboard />;
  else if (role === 'kitchen_manager') view = <KitchenManagerDashboard />;
  else if (role === 'pantry_manager') view = <PantryManagerDashboard />;
  else if (role === 'quality_manager') view = <QualityManagerDashboard />;
  else if (role === 'accounts_manager') view = <AccountsManagerDashboard />;
  else if (role === 'delivery_manager') view = <DeliveryManagerDashboard />;
  else if (role === 'staff') view = <StaffDashboard />;
  return <Suspense fallback={<DashboardFallback />}>{view}</Suspense>;
}

function StandardDashboardPage() {
  const { role, canManageTeam: isOwner, canManageSuppliers: isManagerOrOwner } = useAuth();

  const [pantry, setPantry] = useState<PantryRow[]>([]);
  const [batches, setBatches] = useState<BatchStockRow[]>([]);
  const [products, setProducts] = useState<DashboardProduct[]>([]);
  const [movements, setMovements] = useState<RecentMovement[]>([]);
  const [production, setProduction] = useState<RecentProduction[]>([]);
  const [supplierCount, setSupplierCount] = useState(0);
  const [memberCount, setMemberCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [pantryRes, batchRes, prodRes, moveRes, bakeRes, supRes, profRes] = await Promise.all([
      supabase.from('pantry').select('id, name, unit, in_stock, is_low, next_expiry').order('name'),
      supabase.from('batch_stock').select('batch_id, ingredient_id, expires_on, quantity'),
      supabase
        .from('products')
        .select('id, name, category, yield_pieces, selling_price, recipe_items(quantity)'),
      supabase
        .from('stock_movements')
        .select('id, quantity, reason, created_at, batches(ingredients(name, unit))')
        .order('created_at', { ascending: false })
        .limit(8),
      supabase
        .from('production')
        .select('id, batches_made, made_at, products(name, category)')
        .order('made_at', { ascending: false })
        .limit(10),
      supabase.from('suppliers').select('id', { count: 'exact', head: true }),
      supabase.from('profiles').select('id', { count: 'exact', head: true }),
    ]);

    const firstError =
      pantryRes.error || batchRes.error || prodRes.error || moveRes.error || bakeRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      setPantry((pantryRes.data ?? []) as PantryRow[]);
      setBatches((batchRes.data ?? []) as BatchStockRow[]);
      setProducts((prodRes.data ?? []) as unknown as DashboardProduct[]);
      setMovements((moveRes.data ?? []) as unknown as RecentMovement[]);
      setProduction((bakeRes.data ?? []) as unknown as RecentProduction[]);
      setSupplierCount(supRes.count ?? 0);
      setMemberCount(profRes.count ?? 0);
      setLastUpdated(new Date());
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const metrics = useMemo(() => {
    const trackedIngredients = pantry.length;
    const inStockIngredients = pantry.filter((p) => p.in_stock > 0).length;
    const lowStockItems = pantry.filter((p) => p.is_low);
    const expiringItems = pantry
      .filter((p) => {
        const d = daysUntilExpiry(p.next_expiry);
        return d !== null && d <= EXPIRY_WARNING_DAYS;
      })
      .sort((a, b) => (a.next_expiry ?? '').localeCompare(b.next_expiry ?? ''));

    const activeBatches = batches.filter((b) => b.quantity > 0);
    const expiredBatches = activeBatches.filter((b) => {
      const d = daysUntilExpiry(b.expires_on);
      return d !== null && d < 0;
    });

    const breads = products.filter((p) => p.category === 'bread').length;
    const biscuits = products.filter((p) => p.category === 'biscuit').length;
    const readyRecipes = products.filter(
      (p) => p.recipe_items.length > 0 && p.recipe_items.every((ri) => ri.quantity !== null),
    ).length;
    const pricedProducts = products.filter((p) => p.selling_price !== null).length;
    const yieldSetProducts = products.filter((p) => p.yield_pieces !== null).length;

    const todayBatches = production
      .filter((row) => isToday(row.made_at))
      .reduce((sum, row) => sum + Number(row.batches_made), 0);

    const todayWasteEntries = movements.filter(
      (m) => m.reason === 'waste' && isToday(m.created_at),
    ).length;

    const recipePct = products.length > 0 ? Math.round((readyRecipes / products.length) * 100) : 0;
    const stockPct =
      trackedIngredients > 0 ? Math.round((inStockIngredients / trackedIngredients) * 100) : 0;

    return {
      trackedIngredients,
      inStockIngredients,
      lowStockItems,
      expiringItems,
      activeBatchesCount: activeBatches.length,
      expiredBatchesCount: expiredBatches.length,
      totalProducts: products.length,
      breads,
      biscuits,
      readyRecipes,
      pricedProducts,
      yieldSetProducts,
      todayBatches,
      todayWasteEntries,
      recipePct,
      stockPct,
    };
  }, [pantry, batches, products, production, movements]);

  const checklist = [
    {
      done: metrics.inStockIngredients > 0,
      label: 'Add opening stock batches in Pantry',
      detail: `${metrics.inStockIngredients} / ${metrics.trackedIngredients} ingredients stocked`,
      to: '/pantry',
    },
    {
      done: metrics.readyRecipes > 0,
      label: 'Enter recipe quantities for auto-deduction',
      detail: `${metrics.readyRecipes} / ${metrics.totalProducts} recipes ready`,
      to: '/products',
    },
    {
      done: metrics.pricedProducts > 0,
      label: 'Set selling prices & batch yields',
      detail: `${metrics.pricedProducts} priced · ${metrics.yieldSetProducts} with yield`,
      to: '/products',
    },
    ...(isManagerOrOwner
      ? [
          {
            done: supplierCount > 0,
            label: 'Add bakery suppliers',
            detail: `${supplierCount} suppliers added`,
            to: '/suppliers',
          },
        ]
      : []),
  ];

  const completedSteps = checklist.filter((c) => c.done).length;

  return (
    <div className="space-y-6 pb-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">
            Bakery overview
          </h1>
          <p className="text-sm text-stone-600 mt-1">
            Signed in as{' '}
            <span className="font-medium text-stone-900">
              {role ? ROLE_META[role].label : 'Member'}
            </span>
            {lastUpdated && (
              <span className="text-stone-400">
                {' '}
                · Updated {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/pantry"
            className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 text-white text-sm font-medium px-3.5 py-2 transition-colors"
          >
            <ArrowDownToLine className="w-4 h-4" /> Stock In / Pantry
          </Link>
          <button
            type="button"
            onClick={loadDashboard}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-700 text-sm font-medium px-3 py-2 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800">
          Could not load live dashboard data: {error}
        </div>
      )}

      {/* Primary KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Link
          to="/pantry"
          className="bg-white border border-stone-200 hover:border-bakery-400 rounded-xl p-4 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Stocked Ingredients</span>
            <Package className="w-4 h-4 text-bakery-600" />
          </div>
          <p className="text-2xl font-semibold text-stone-900 mt-2">
            {metrics.inStockIngredients}
            <span className="text-sm font-normal text-stone-500"> / {metrics.trackedIngredients}</span>
          </p>
          <p className="text-xs text-stone-500 mt-1">{metrics.activeBatchesCount} active batches</p>
        </Link>

        <Link
          to="/pantry"
          className="bg-white border border-stone-200 hover:border-red-300 rounded-xl p-4 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Low Stock Alerts</span>
            <AlertTriangle className={`w-4 h-4 ${metrics.lowStockItems.length > 0 ? 'text-red-600' : 'text-emerald-600'}`} />
          </div>
          <p className={`text-2xl font-semibold mt-2 ${metrics.lowStockItems.length > 0 ? 'text-red-700' : 'text-stone-900'}`}>
            {metrics.lowStockItems.length}
          </p>
          <p className="text-xs text-stone-500 mt-1">
            {metrics.expiredBatchesCount > 0
              ? `${metrics.expiredBatchesCount} expired batch${metrics.expiredBatchesCount > 1 ? 'es' : ''}`
              : 'No expired batches'}
          </p>
        </Link>

        <Link
          to="/pantry"
          className="bg-white border border-stone-200 hover:border-amber-300 rounded-xl p-4 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Expiring Within {EXPIRY_WARNING_DAYS}d</span>
            <Clock className={`w-4 h-4 ${metrics.expiringItems.length > 0 ? 'text-amber-600' : 'text-stone-400'}`} />
          </div>
          <p className={`text-2xl font-semibold mt-2 ${metrics.expiringItems.length > 0 ? 'text-amber-700' : 'text-stone-900'}`}>
            {metrics.expiringItems.length}
          </p>
          <p className="text-xs text-stone-500 mt-1">
            {metrics.todayWasteEntries} waste log{metrics.todayWasteEntries === 1 ? '' : 's'} today
          </p>
        </Link>

        <Link
          to="/production"
          className="bg-white border border-stone-200 hover:border-bakery-400 rounded-xl p-4 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Baked Today</span>
            <Flame className="w-4 h-4 text-bakery-600" />
          </div>
          <p className="text-2xl font-semibold text-stone-900 mt-2">
            {metrics.todayBatches}
            <span className="text-sm font-normal text-stone-500"> batches</span>
          </p>
          <p className="text-xs text-stone-500 mt-1">
            {metrics.readyRecipes} / {metrics.totalProducts} recipes ready
          </p>
        </Link>
      </div>

      {/* Middle Row: Readiness & Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white border border-stone-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-stone-900">Catalog &amp; Pantry Readiness</h2>
              <p className="text-xs text-stone-500 mt-0.5">
                Progress toward full automatic stock deduction and daily costing.
              </p>
            </div>
            <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-bakery-100 text-bakery-900 whitespace-nowrap">
              {completedSteps} / {checklist.length} setup steps
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-stone-50 rounded-xl p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-stone-700">Pantry stocked</span>
                <span className="font-semibold text-stone-900">{metrics.stockPct}%</span>
              </div>
              <div className="h-2 rounded-full bg-stone-200 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-600 transition-colors"
                  style={{ width: `${metrics.stockPct}%` }}
                />
              </div>
              <p className="text-xs text-stone-500">
                {metrics.inStockIngredients} of {metrics.trackedIngredients} tracked items have stock
              </p>
            </div>

            <div className="bg-stone-50 rounded-xl p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-stone-700">Recipes quantified</span>
                <span className="font-semibold text-stone-900">{metrics.recipePct}%</span>
              </div>
              <div className="h-2 rounded-full bg-stone-200 overflow-hidden">
                <div
                  className="h-full rounded-full bg-bakery-600 transition-colors"
                  style={{ width: `${metrics.recipePct}%` }}
                />
              </div>
              <p className="text-xs text-stone-500">
                {metrics.breads} breads · {metrics.biscuits} biscuits &amp; cookies
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            {checklist.map((step) => (
              <Link
                key={step.label}
                to={step.to}
                className="flex items-start gap-2.5 p-3 rounded-xl border border-stone-200 hover:border-bakery-400 transition-colors"
              >
                <CheckCircle2
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    step.done ? 'text-emerald-600' : 'text-stone-300'
                  }`}
                />
                <div className="min-w-0">
                  <p className={`text-sm font-medium ${step.done ? 'text-stone-500 line-through' : 'text-stone-900'}`}>
                    {step.label}
                  </p>
                  <p className="text-xs text-stone-500 mt-0.5">{step.detail}</p>
                </div>
              </Link>
            ))}
          </div>
        </div>

        {/* Operations Snapshot */}
        <div className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <h2 className="font-semibold text-stone-900">Bakery Snapshot</h2>

            <div className="divide-y divide-stone-100 text-sm">
              <div className="py-2.5 flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-stone-600">
                  <Croissant className="w-4 h-4 text-bakery-600" /> Breads &amp; Buns
                </span>
                <span className="font-semibold text-stone-900">{metrics.breads}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-stone-600">
                  <BookOpen className="w-4 h-4 text-violet-600" /> Biscuits &amp; Cookies
                </span>
                <span className="font-semibold text-stone-900">{metrics.biscuits}</span>
              </div>
              {isManagerOrOwner && (
                <div className="py-2.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-stone-600">
                    <Truck className="w-4 h-4 text-sky-600" /> Suppliers
                  </span>
                  <span className="font-semibold text-stone-900">{supplierCount}</span>
                </div>
              )}
              {isOwner && (
                <div className="py-2.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-stone-600">
                    <Users className="w-4 h-4 text-emerald-600" /> Team Accounts
                  </span>
                  <span className="font-semibold text-stone-900">{memberCount}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Link
              to="/products"
              className="inline-flex items-center justify-between px-3 py-2 rounded-lg bg-stone-50 hover:bg-bakery-50 text-sm font-medium text-stone-800 transition-colors"
            >
              <span>Browse {metrics.totalProducts} Products</span>
              <ArrowRight className="w-4 h-4 text-bakery-700" />
            </Link>
            {isOwner && (
              <Link
                to="/settings"
                className="inline-flex items-center justify-between px-3 py-2 rounded-lg bg-stone-50 hover:bg-bakery-50 text-sm font-medium text-stone-800 transition-colors"
              >
                <span>Manage Team &amp; Roles</span>
                <ArrowRight className="w-4 h-4 text-bakery-700" />
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Alerts + Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
            <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600" />
              Low Stock &amp; Expiry Watchlist
            </h2>
            <Link to="/pantry" className="text-xs font-medium text-bakery-700 hover:underline">
              View all
            </Link>
          </div>

          {loading ? (
            <div className="p-5 text-sm text-stone-500">Checking stock alerts...</div>
          ) : metrics.expiringItems.length === 0 && metrics.lowStockItems.length === 0 ? (
            <div className="p-6 text-center text-sm text-emerald-800 bg-emerald-50/40">
              All tracked ingredients are stocked and fresh.
            </div>
          ) : (
            <ul className="divide-y divide-stone-100">
              {metrics.expiringItems.slice(0, 3).map((item) => {
                const days = daysUntilExpiry(item.next_expiry);
                return (
                  <li key={`exp-${item.id}`} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-stone-900 truncate">{item.name}</p>
                      <p className="text-xs text-stone-500">
                        {formatQuantity(item.in_stock, item.unit)} · Exp {item.next_expiry}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${
                        days !== null && days < 0
                          ? 'bg-red-100 text-red-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {days !== null && days < 0 ? 'Expired' : days === 0 ? 'Today' : `${days}d left`}
                    </span>
                  </li>
                );
              })}
              {metrics.lowStockItems.slice(0, 6 - Math.min(metrics.expiringItems.length, 3)).map((item) => (
                <li key={`low-${item.id}`} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-stone-900 truncate">{item.name}</p>
                    <p className="text-xs text-stone-500">
                      In stock: {formatQuantity(item.in_stock, item.unit)}
                    </p>
                  </div>
                  <span className="shrink-0 px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800 whitespace-nowrap">
                    Low stock
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
            <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-stone-500" />
              Recent Stock Activity
            </h2>
            <Link to="/pantry" className="text-xs font-medium text-bakery-700 hover:underline">
              Open Pantry
            </Link>
          </div>

          {loading ? (
            <div className="p-5 text-sm text-stone-500">Loading recent activity...</div>
          ) : movements.length === 0 ? (
            <div className="p-6 text-center text-sm text-stone-500">
              No stock movements yet. Log your first <strong>Stock In</strong> batch in Pantry and it will appear here in real time.
            </div>
          ) : (
            <ul className="divide-y divide-stone-100">
              {movements.map((move) => {
                const ing = move.batches?.ingredients;
                const meta = reasonMeta[move.reason];
                return (
                  <li key={move.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-stone-900 truncate">
                        {ing?.name ?? 'Ingredient'}
                      </p>
                      <p className="text-xs text-stone-500">{formatDateTime(move.created_at)}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-medium text-stone-700 whitespace-nowrap">
                        {move.quantity > 0 ? '+' : ''}
                        {ing ? formatQuantity(move.quantity, ing.unit) : move.quantity}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${meta.style}`}>
                        {meta.label}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
