import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowUpRight, RefreshCw } from 'lucide-react';
import {
  daysUntilExpiry,
  EXPIRY_WARNING_DAYS,
  type BakeRequest,
  type PantryRow,
  type ProductCategory,
  type SalaryRecord,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

interface BakeQueueRow extends BakeRequest {
  products: { name: string; category: ProductCategory } | null;
}

interface ProductionMiniRow {
  id: number;
  batches_made: number;
  made_at: string;
  products: { name: string } | null;
}

function isToday(iso: string): boolean {
  const d = new Date(iso);
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

function formatINR(value: number): string {
  return `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export function StaffDashboard() {
  const { profile, user } = useAuth();
  const dateLabel = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  const [requests, setRequests] = useState<BakeQueueRow[]>([]);
  const [production, setProduction] = useState<ProductionMiniRow[]>([]);
  const [pantry, setPantry] = useState<PantryRow[]>([]);
  const [latestSalary, setLatestSalary] = useState<SalaryRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const [reqRes, prodRes, pantryRes, salRes] = await Promise.all([
      supabase
        .from('bake_requests')
        .select('*, products(name, category)')
        .in('status', ['approved', 'baking'])
        .order('created_at', { ascending: false })
        .limit(10),
      supabase
        .from('production')
        .select('id, batches_made, made_at, products(name)')
        .order('made_at', { ascending: false })
        .limit(10),
      supabase.from('pantry').select('id, name, unit, in_stock, is_low, next_expiry'),
      user?.id
        ? supabase
            .from('salary_records')
            .select('*')
            .eq('profile_id', user.id)
            .order('pay_month', { ascending: false })
            .limit(1)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const err = reqRes.error || prodRes.error || pantryRes.error || salRes.error;
    if (err) {
      setError(err.message);
    } else {
      setRequests((reqRes.data ?? []) as unknown as BakeQueueRow[]);
      setProduction((prodRes.data ?? []) as unknown as ProductionMiniRow[]);
      setPantry((pantryRes.data ?? []) as PantryRow[]);
      setLatestSalary(((salRes.data ?? []) as SalaryRecord[])[0] ?? null);
    }
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const metrics = useMemo(() => {
    const todayRuns = production.filter((p) => isToday(p.made_at));
    const todayBatches = todayRuns.reduce((s, p) => s + Number(p.batches_made), 0);
    const lowCount = pantry.filter((p) => p.is_low).length;
    const expCount = pantry.filter((p) => {
      const d = daysUntilExpiry(p.next_expiry);
      return d !== null && d <= EXPIRY_WARNING_DAYS;
    }).length;
    const salaryNet = latestSalary
      ? Math.max(0, Number(latestSalary.base_salary) + Number(latestSalary.bonus) - Number(latestSalary.deductions))
      : 0;
    return { todayRuns, todayBatches, lowCount, expCount, salaryNet };
  }, [production, pantry, latestSalary]);

  return (
    <div className="space-y-8 py-2">
      {/* Minimal Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <p className="text-xs font-medium uppercase tracking-wider text-stone-400">{dateLabel}</p>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-stone-100 text-stone-500">
              Read-Only
            </span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-stone-900 mt-1">
            {profile?.full_name ? `Hi, ${profile.full_name.replace(/^Demo\s+/i, '')}` : 'Floor Overview'}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/recipes"
            className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-medium px-3.5 py-2 transition-colors"
          >
            Recipes <ArrowUpRight className="w-3.5 h-3.5 text-stone-400" />
          </Link>
          <Link
            to="/bake-requests"
            className="inline-flex items-center gap-1 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-medium px-3.5 py-2 transition-colors"
          >
            Bake Requests
          </Link>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            title="Refresh"
            className="rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-500 p-2 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-xs text-red-800 inline-flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {/* 4 Calm Minimal KPI Tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Link to="/bake-requests" className="bg-white border border-stone-200/80 hover:border-stone-300 rounded-2xl p-5 transition-colors">
          <p className="text-xs text-stone-400">Approved Bake Queue</p>
          <p className={`text-2xl font-semibold tracking-tight mt-2 ${requests.length > 0 ? 'text-sky-700' : 'text-stone-900'}`}>
            {requests.length}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">Requests from management</p>
        </Link>

        <Link to="/production" className="bg-white border border-stone-200/80 hover:border-stone-300 rounded-2xl p-5 transition-colors">
          <p className="text-xs text-stone-400">Baked Today</p>
          <p className="text-2xl font-semibold tracking-tight text-stone-900 mt-2">{metrics.todayBatches}</p>
          <p className="text-[11px] text-stone-400 mt-1.5">batch{metrics.todayBatches === 1 ? '' : 'es'} logged</p>
        </Link>

        <Link to="/pantry" className="bg-white border border-stone-200/80 hover:border-stone-300 rounded-2xl p-5 transition-colors">
          <p className="text-xs text-stone-400">Low / Expiring</p>
          <p className={`text-2xl font-semibold tracking-tight mt-2 ${metrics.lowCount + metrics.expCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {metrics.lowCount + metrics.expCount}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            {metrics.lowCount} low · {metrics.expCount} expiring
          </p>
        </Link>

        <Link to="/my-salary" className="bg-white border border-stone-200/80 hover:border-stone-300 rounded-2xl p-5 transition-colors">
          <p className="text-xs text-stone-400">My Salary</p>
          <p className={`text-2xl font-semibold tracking-tight mt-2 ${latestSalary?.status === 'paid' ? 'text-emerald-700' : 'text-stone-900'}`}>
            {latestSalary ? formatINR(metrics.salaryNet) : '—'}
          </p>
          <p className="text-[11px] text-stone-400 mt-1.5">
            {latestSalary
              ? latestSalary.status === 'paid'
                ? `${latestSalary.pay_month} · Delivered ✓`
                : `${latestSalary.pay_month} · ${latestSalary.status}`
              : 'No record yet'}
          </p>
        </Link>
      </div>

      {/* 3 Spacious Minimal Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* 1. Incoming Bake Requests (View-only) */}
        <section className="bg-white border border-stone-200/80 rounded-2xl p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-stone-900">Incoming Bake Requests</h2>
              <Link to="/bake-requests" className="text-xs text-stone-400 hover:text-stone-900 inline-flex items-center gap-0.5">
                All <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            {requests.length === 0 ? (
              <p className="text-sm text-stone-400">No GM-approved baking requests right now.</p>
            ) : (
              <div className="space-y-3">
                {requests.slice(0, 5).map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-stone-900 truncate">{r.products?.name ?? `Product #${r.product_id}`}</p>
                      <p className="text-[11px] text-stone-400">{r.quantity_requested} pcs</p>
                    </div>
                    <span className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold ${r.status === 'baking' ? 'bg-orange-50 text-orange-700' : 'bg-sky-50 text-sky-700'}`}>
                      {r.status === 'baking' ? 'Baking' : 'Approved'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="pt-4 border-t border-stone-100 text-[11px] text-stone-400">
            View-only queue approved by General Manager
          </div>
        </section>

        {/* 2. Recent Production (Read-only) */}
        <section className="bg-white border border-stone-200/80 rounded-2xl p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-stone-900">Recent Baking</h2>
              <Link to="/production" className="text-xs text-stone-400 hover:text-stone-900 inline-flex items-center gap-0.5">
                Log <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            {production.length === 0 ? (
              <p className="text-sm text-stone-400">No batches recorded yet.</p>
            ) : (
              <div className="space-y-3 text-xs">
                {production.slice(0, 5).map((p) => (
                  <div key={p.id} className="flex items-center justify-between">
                    <span className="text-stone-800 font-medium truncate pr-2">{p.products?.name ?? 'Product'}</span>
                    <span className="text-stone-500 whitespace-nowrap">{p.batches_made} batch{Number(p.batches_made) === 1 ? '' : 'es'}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="pt-4 border-t border-stone-100 flex justify-between text-xs text-stone-400">
            <span>Today</span>
            <span className="font-medium text-stone-700">{metrics.todayBatches} batches</span>
          </div>
        </section>

        {/* 3. Quick Floor Views */}
        <section className="bg-white border border-stone-200/80 rounded-2xl p-6 flex flex-col justify-between gap-5">
          <div className="space-y-2.5 text-xs">
            <h2 className="text-sm font-semibold text-stone-900 mb-3">Quick Views</h2>
            <Link to="/pantry" className="flex items-center justify-between rounded-xl bg-stone-50 hover:bg-stone-100 px-3.5 py-2.5 text-stone-700 font-medium transition-colors">
              <span>Pantry Stock (Read-Only)</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-stone-400" />
            </Link>
            <Link to="/recipes" className="flex items-center justify-between rounded-xl bg-stone-50 hover:bg-stone-100 px-3.5 py-2.5 text-stone-700 font-medium transition-colors">
              <span>Master Recipes (Read-Only)</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-stone-400" />
            </Link>
            <Link to="/my-salary" className="flex items-center justify-between rounded-xl bg-stone-50 hover:bg-stone-100 px-3.5 py-2.5 text-stone-700 font-medium transition-colors">
              <span>My Salary Status</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-stone-400" />
            </Link>
          </div>

          <div className="pt-4 border-t border-stone-100">
            <Link to="/complaints" className="block w-full text-center rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-medium py-2 transition-colors">
              Raise Issue to GM
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
