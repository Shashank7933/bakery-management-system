import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Cookie,
  Croissant,
  Flame,
  LayoutGrid,
  List,
  Receipt,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  canRequestBake,
  type BakeRequest,
  type FinishedStockRow,
  type ProductCategory,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

type StockFilter = 'all' | 'in_stock' | 'low' | 'out';
type ViewMode = 'grid' | 'list';

function formatINR(value: number): string {
  return `₹${Number(value).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function DisplayStockPage() {
  const { role, canManageSales } = useAuth();
  const allowRequest = canRequestBake(role);

  const [rows, setRows] = useState<FinishedStockRow[]>([]);
  const [requests, setRequests] = useState<BakeRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyProductId, setBusyProductId] = useState<number | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ProductCategory>('all');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');

  const loadStock = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [stockRes, reqRes] = await Promise.all([
      supabase.rpc('get_ready_stock_summary'),
      supabase
        .from('bake_requests')
        .select('*')
        .in('status', ['pending_gm', 'approved', 'baking'])
        .order('created_at', { ascending: false }),
    ]);

    const firstError = stockRes.error || reqRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      setRows((stockRes.data ?? []) as FinishedStockRow[]);
      setRequests((reqRes.data ?? []) as BakeRequest[]);
      setLastUpdated(new Date());
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadStock();
  }, [loadStock]);

  const activeRequestByProduct = useMemo(() => {
    const map = new Map<number, BakeRequest>();
    for (const req of requests) {
      if (!map.has(req.product_id)) {
        map.set(req.product_id, req);
      }
    }
    return map;
  }, [requests]);

  async function handleToggleRequest(product: FinishedStockRow) {
    if (!supabase || !allowRequest) return;
    const existing = activeRequestByProduct.get(product.product_id);

    setBusyProductId(product.product_id);
    setError(null);
    setNotice(null);

    if (existing && existing.status === 'pending_gm') {
      const { error: updErr } = await supabase
        .from('bake_requests')
        .update({ status: 'cancelled' })
        .eq('id', existing.id);
      setBusyProductId(null);
      if (updErr) {
        setError(updErr.message);
        return;
      }
      setNotice(`Cancelled bake request for ${product.name}.`);
      await loadStock();
      return;
    }

    if (existing) {
      setBusyProductId(null);
      setNotice(`${product.name} is already ${existing.status === 'baking' ? 'being baked' : 'approved for the kitchen'}.`);
      return;
    }

    const qty = Math.max(1, Number(product.yield_pieces) || 20);
    const { error: insErr } = await supabase.from('bake_requests').insert({
      product_id: product.product_id,
      quantity_requested: qty,
      note:
        Number(product.on_display) <= 0
          ? 'Out of stock on display counter'
          : `Low on display (${product.on_display} pcs left)`,
    });
    setBusyProductId(null);

    if (insErr) {
      setError(insErr.message);
      return;
    }

    setNotice(`Sent request for ${product.name} (${qty} pcs) to the General Manager for approval.`);
    await loadStock();
  }

  const kpis = useMemo(() => {
    let totalPieces = 0;
    let inStockCount = 0;
    let lowCount = 0;
    let outCount = 0;

    for (const r of rows) {
      const qty = Number(r.on_display);
      if (qty > 0) {
        totalPieces += qty;
        inStockCount++;
        if (qty <= 5) lowCount++;
      } else {
        outCount++;
      }
    }

    return {
      totalProducts: rows.length,
      totalPieces,
      inStockCount,
      lowCount,
      outCount,
      pendingGm: requests.filter((r) => r.status === 'pending_gm').length,
      inKitchen: requests.filter((r) => r.status === 'approved' || r.status === 'baking').length,
    };
  }, [rows, requests]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...rows]
      .filter((r) => {
        const qty = Number(r.on_display);
        if (stockFilter === 'in_stock' && qty <= 0) return false;
        if (stockFilter === 'low' && (qty <= 0 || qty > 5)) return false;
        if (stockFilter === 'out' && qty > 0) return false;
        if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
        if (q && !r.name.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => Number(b.on_display) - Number(a.on_display) || a.name.localeCompare(b.name));
  }, [rows, stockFilter, categoryFilter, search]);

  function renderRequestButton(product: FinishedStockRow, compact = false) {
    if (!allowRequest) return null;
    const req = activeRequestByProduct.get(product.product_id);
    const isBusy = busyProductId === product.product_id;

    if (req?.status === 'pending_gm') {
      return (
        <button
          type="button"
          disabled={isBusy}
          onClick={() => handleToggleRequest(product)}
          title="Waiting for GM approval — click to cancel"
          className={`${compact ? 'px-2.5 py-1' : 'w-full py-1.5'} inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-[11px] font-semibold text-amber-900 transition-colors`}
        >
          <Bell className="w-3 h-3 shrink-0" />
          Pending GM (Cancel)
        </button>
      );
    }

    if (req?.status === 'approved' || req?.status === 'baking') {
      return (
        <span
          className={`${compact ? 'px-2.5 py-1' : 'w-full py-1.5'} inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-[11px] font-semibold text-emerald-800`}
        >
          <Flame className="w-3 h-3 shrink-0" />
          {req.status === 'baking' ? 'Baking Now' : 'Sent to Kitchen'}
        </span>
      );
    }

    const isLowOrOut = Number(product.on_display) <= 5;
    return (
      <button
        type="button"
        disabled={isBusy}
        onClick={() => handleToggleRequest(product)}
        className={`${compact ? 'px-2.5 py-1' : 'w-full py-1.5'} inline-flex items-center justify-center gap-1.5 rounded-lg border text-[11px] font-semibold transition-colors disabled:opacity-50 ${
          isLowOrOut
            ? 'border-bakery-300 bg-bakery-50 hover:bg-bakery-100 text-bakery-900'
            : 'border-stone-200 bg-white hover:bg-stone-50 text-stone-600'
        }`}
      >
        <Bell className="w-3 h-3 shrink-0" />
        Request Bake
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">Display Stock (Remaining to Sell)</h1>
          <p className="text-sm text-stone-500 mt-0.5">
            Live counter quantities{allowRequest ? <> — toggle <strong>Request Bake</strong> to alert the General Manager for low items</> : ' — ready-to-pack stock'}
            {lastUpdated && (
              <span className="text-stone-400">
                {' '}
                · Updated {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {canManageSales && (
            <Link
              to="/sales"
              className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 text-white text-sm font-medium px-3.5 py-2 transition-colors"
            >
              <Receipt className="w-4 h-4" />
              Open POS Billing
            </Link>
          )}
          <button
            type="button"
            onClick={loadStock}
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
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button type="button" onClick={() => setError(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Active Requests Summary Banner */}
      {(kpis.pendingGm > 0 || kpis.inKitchen > 0) && (
        <div className="shrink-0 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 text-xs text-amber-950 flex flex-wrap items-center gap-3">
          <Bell className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            <strong>{kpis.pendingGm}</strong> waiting for General Manager approval
            {kpis.inKitchen > 0 && (
              <>
                {' '}
                · <strong>{kpis.inKitchen}</strong> approved &amp; sent to Kitchen
              </>
            )}
          </span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Total Pieces Remaining</p>
          <p className="text-2xl font-semibold text-bakery-700 mt-0.5">{kpis.totalPieces} pcs</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Available Products</p>
          <p className="text-2xl font-semibold text-emerald-700 mt-0.5">
            {kpis.inStockCount}
            <span className="text-sm font-normal text-stone-500"> / {kpis.totalProducts}</span>
          </p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Running Low (1–5 pcs)</p>
          <p className={`text-2xl font-semibold mt-0.5 ${kpis.lowCount > 0 ? 'text-amber-700' : 'text-stone-900'}`}>
            {kpis.lowCount}
          </p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Out of Stock (0 left)</p>
          <p className="text-2xl font-semibold text-stone-900 mt-0.5">{kpis.outCount}</p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-stone-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-0.5 text-xs font-medium">
            {(
              [
                ['all', `All (${kpis.totalProducts})`],
                ['in_stock', `In Stock (${kpis.inStockCount})`],
                ['low', `Low (${kpis.lowCount})`],
                ['out', `0 Left (${kpis.outCount})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStockFilter(k)}
                className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap ${
                  stockFilter === k
                    ? 'bg-white text-bakery-900 shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-0.5 text-xs font-medium">
            {(
              [
                ['all', 'All Types'],
                ['bread', 'Breads'],
                ['biscuit', 'Biscuits'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setCategoryFilter(k)}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  categoryFilter === k
                    ? 'bg-white text-bakery-900 shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
          <div className="relative flex-1 sm:w-52">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product..."
              className="w-full rounded-lg border border-stone-300 bg-white pl-8 pr-2.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-bakery-500"
            />
          </div>

          <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              title="Card view"
              className={`p-1 rounded-md ${
                viewMode === 'grid' ? 'bg-white text-bakery-900 shadow-sm' : 'text-stone-500'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              title="List view"
              className={`p-1 rounded-md ${
                viewMode === 'list' ? 'bg-white text-bakery-900 shadow-sm' : 'text-stone-500'
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Products Area */}
      <div className="flex-1 overflow-y-auto pr-1 pb-2 min-h-0">
        {loading ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-8 text-sm text-stone-500">
            Loading display counter stock...
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-sm text-stone-500">
            No products match this filter.
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
            {filtered.map((p) => {
              const isBread = p.category === 'bread';
              const Icon = isBread ? Croissant : Cookie;
              const left = Number(p.on_display);
              const badgeStyle =
                left > 5
                  ? 'bg-emerald-100 text-emerald-800'
                  : left > 0
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-stone-100 text-stone-500';
              return (
                <div
                  key={p.product_id}
                  className="bg-white border border-stone-200 rounded-2xl p-4 flex flex-col justify-between gap-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isBread ? 'bg-bakery-100 text-bakery-700' : 'bg-violet-100 text-violet-700'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${badgeStyle}`}>
                      {left > 0 ? `${left} left` : '0 left'}
                    </span>
                  </div>

                  <div>
                    <p className="font-semibold text-sm text-stone-900 line-clamp-2">{p.name}</p>
                    <p className="text-[11px] text-stone-500 mt-0.5 capitalize">
                      {p.category} · {p.selling_price !== null ? formatINR(Number(p.selling_price)) : 'No price'}
                    </p>
                  </div>

                  <div className="pt-2 border-t border-stone-100 flex items-center justify-between text-[11px] text-stone-500">
                    <span>Baked: {p.produced_pieces}</span>
                    <span>Sold: {p.sold_pieces}</span>
                  </div>

                  {renderRequestButton(p)}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
            <table className="w-full text-sm text-left">
              <thead className="bg-stone-50 text-[11px] uppercase text-stone-500 border-b border-stone-200 sticky top-0">
                <tr>
                  <th className="px-4 py-2.5">Product</th>
                  <th className="px-3 py-2.5 capitalize">Type</th>
                  <th className="px-3 py-2.5 text-right">Sell Price</th>
                  <th className="px-3 py-2.5 text-right">Baked</th>
                  <th className="px-3 py-2.5 text-right">Sold</th>
                  <th className="px-3 py-2.5 text-right">Remaining</th>
                  {allowRequest && <th className="px-4 py-2.5 text-right">Request</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filtered.map((p) => {
                  const left = Number(p.on_display);
                  const badgeStyle =
                    left > 5
                      ? 'bg-emerald-100 text-emerald-800'
                      : left > 0
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-stone-100 text-stone-500';
                  return (
                    <tr key={p.product_id} className="hover:bg-stone-50">
                      <td className="px-4 py-3 font-medium text-stone-900">{p.name}</td>
                      <td className="px-3 py-3 text-xs text-stone-500 capitalize">{p.category}</td>
                      <td className="px-3 py-3 text-right text-stone-700">
                        {p.selling_price !== null ? formatINR(Number(p.selling_price)) : '—'}
                      </td>
                      <td className="px-3 py-3 text-right text-stone-600">{p.produced_pieces}</td>
                      <td className="px-3 py-3 text-right text-stone-600">{p.sold_pieces}</td>
                      <td className="px-3 py-3 text-right">
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${badgeStyle}`}>
                          {left} pcs
                        </span>
                      </td>
                      {allowRequest && (
                        <td className="px-4 py-3 text-right">{renderRequestButton(p, true)}</td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
