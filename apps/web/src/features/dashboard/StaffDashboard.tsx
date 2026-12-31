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
import {
  btnIcon,
  btnPrimary,
  btnSecondary,
  LedgerCard,
  PageHeader,
  StatTile,
  TicketChip,
} from '@/components/ui/Ledger';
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
  return `₹${Math.round(Number(value)).toLocaleString('en-IN')}`;
}

export function StaffDashboard() {
  const { user } = useAuth();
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
    <div className="space-y-6">
      <PageHeader
        meta={
          <>
            <span>Floor schedule · {dateLabel}</span>
            <TicketChip code="Read-only" />
          </>
        }
        title="Daily bake view"
        actions={
          <>
            <Link to="/recipes" className={btnSecondary}>Recipes</Link>
            <Link to="/bake-requests" className={btnPrimary}>Bake requests</Link>
            <button type="button" onClick={loadData} disabled={loading} title="Refresh" className={btnIcon}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.5} />
            </button>
          </>
        }
      />

      {error && (
        <div className="bg-negative-soft border border-negative/20 rounded-lg px-4 py-2.5 text-sm text-negative inline-flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} /> {error}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatTile
          label="Approved bake queue"
          value={requests.length}
          meta="Requests from management"
          tone={requests.length > 0 ? 'accent' : 'neutral'}
          to="/bake-requests"
        />
        <StatTile
          label="Baked today"
          value={metrics.todayBatches}
          meta={`batch${metrics.todayBatches === 1 ? '' : 'es'} logged`}
          to="/production"
        />
        <StatTile
          label="Low or expiring"
          value={metrics.lowCount + metrics.expCount}
          meta={`${metrics.lowCount} low · ${metrics.expCount} expiring`}
          tone={metrics.lowCount + metrics.expCount > 0 ? 'warning' : 'positive'}
          to="/pantry"
        />
        <StatTile
          label="My salary"
          value={latestSalary ? formatINR(metrics.salaryNet) : '—'}
          meta={
            latestSalary
              ? `${latestSalary.pay_month} · ${latestSalary.status === 'paid' ? 'Delivered' : latestSalary.status}`
              : 'No record yet'
          }
          tone={latestSalary?.status === 'paid' ? 'positive' : 'neutral'}
          to="/my-salary"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <LedgerCard
          title="Incoming bake requests"
          actionLabel="View all"
          actionTo="/bake-requests"
          footer={<p className="text-xs text-ink-muted">Read-only queue approved by the General Manager</p>}
        >
          {requests.length === 0 ? (
            <p className="text-sm text-ink-muted">No approved baking requests right now</p>
          ) : (
            <div className="divide-y divide-line">
              {requests.slice(0, 5).map((r) => (
                <div key={r.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-ink truncate">{r.products?.name ?? `Product #${r.product_id}`}</p>
                    <p className="text-xs font-mono tabular-nums text-ink-muted">{r.quantity_requested} pcs</p>
                  </div>
                  <TicketChip
                    code={r.status === 'baking' ? 'Baking' : 'Approved'}
                    tone={r.status === 'baking' ? 'warning' : 'accent'}
                    showDot
                  />
                </div>
              ))}
            </div>
          )}
        </LedgerCard>

        <LedgerCard
          title="Recent baking"
          actionLabel="Production log"
          actionTo="/production"
          footer={
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>Today</span>
              <span className="font-mono tabular-nums text-ink">{metrics.todayBatches} batches</span>
            </div>
          }
        >
          {production.length === 0 ? (
            <p className="text-sm text-ink-muted">No batches recorded yet</p>
          ) : (
            <div className="divide-y divide-line text-sm">
              {production.slice(0, 5).map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between">
                  <span className="text-ink truncate pr-2">{p.products?.name ?? 'Product'}</span>
                  <span className="font-mono text-[13px] tabular-nums text-ink-secondary whitespace-nowrap">
                    {p.batches_made} batch{Number(p.batches_made) === 1 ? '' : 'es'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </LedgerCard>

        <LedgerCard
          title="Floor references"
          footer={
            <Link to="/complaints" className={`${btnSecondary} w-full`}>
              Raise issue to GM
            </Link>
          }
        >
          <div className="space-y-2">
            {[
              { label: 'Pantry stock', to: '/pantry' },
              { label: 'Master recipes', to: '/recipes' },
              { label: 'My salary status', to: '/my-salary' },
            ].map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="h-9 px-3 rounded-lg bg-raised/70 hover:bg-raised flex items-center justify-between text-[13px] font-medium text-ink transition-colors"
              >
                <span>{item.label}</span>
                <ArrowUpRight className="w-4 h-4 text-ink-muted" strokeWidth={1.5} />
              </Link>
            ))}
          </div>
        </LedgerCard>
      </div>
    </div>
  );
}
