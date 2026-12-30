import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Flame,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  canApproveBake,
  canFulfillBake,
  type BakeRequest,
  type BakeRequestStatus,
  type ProductCategory,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

interface BakeRequestRow extends BakeRequest {
  products: { name: string; category: ProductCategory; yield_pieces: number | null } | null;
}

const STATUS_META: Record<BakeRequestStatus, { label: string; style: string }> = {
  pending_gm: { label: 'Waiting GM Approval', style: 'bg-amber-100 text-amber-900' },
  approved: { label: 'Approved for Kitchen', style: 'bg-sky-100 text-sky-800' },
  baking: { label: 'Baking Now', style: 'bg-orange-100 text-orange-800' },
  done: { label: 'Completed', style: 'bg-emerald-100 text-emerald-800' },
  rejected: { label: 'Rejected', style: 'bg-red-100 text-red-700' },
  cancelled: { label: 'Cancelled', style: 'bg-stone-200 text-stone-700' },
};

export function BakeRequestsPage() {
  const { role } = useAuth();
  const isApprover = canApproveBake(role);
  const isKitchen = canFulfillBake(role);

  const [requests, setRequests] = useState<BakeRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const loadRequests = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    let query = supabase
      .from('bake_requests')
      .select('*, products(name, category, yield_pieces)')
      .order('created_at', { ascending: false })
      .limit(150);

    // Non-approvers strictly see ONLY GM-approved (and downstream) requests.
    if (!isApprover) {
      query = query.in('status', ['approved', 'baking', 'done']);
    }

    const { data, error: fetchError } = await query;
    if (fetchError) {
      setError(fetchError.message);
    } else {
      setRequests((data ?? []) as unknown as BakeRequestRow[]);
    }
    setLoading(false);
  }, [isApprover, isKitchen]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  async function handleUpdate(req: BakeRequestRow, nextStatus: BakeRequestStatus) {
    if (!supabase) return;
    setBusyId(req.id);
    setError(null);
    setNotice(null);

    const { error: updErr } = await supabase
      .from('bake_requests')
      .update({ status: nextStatus })
      .eq('id', req.id);

    setBusyId(null);

    if (updErr) {
      setError(updErr.message);
      return;
    }

    const name = req.products?.name ?? `Request #${req.id}`;
    const msgMap: Record<BakeRequestStatus, string> = {
      approved: `Approved ${name} (${req.quantity_requested} pcs) — sent to Kitchen queue.`,
      rejected: `Rejected bake request for ${name}.`,
      baking: `Started baking ${name}.`,
      done: `Marked ${name} as completed!`,
      cancelled: `Cancelled request for ${name}.`,
      pending_gm: `Updated ${name}.`,
    };
    setNotice(msgMap[nextStatus]);
    await loadRequests();
  }

  const pendingGm = useMemo(
    () => requests.filter((r) => r.status === 'pending_gm'),
    [requests],
  );
  const kitchenQueue = useMemo(
    () => requests.filter((r) => r.status === 'approved' || r.status === 'baking'),
    [requests],
  );
  const completed = useMemo(
    () => requests.filter((r) => r.status === 'done' || r.status === 'rejected' || r.status === 'cancelled'),
    [requests],
  );

  function renderCard(req: BakeRequestRow) {
    const meta = STATUS_META[req.status];
    const isBusy = busyId === req.id;

    return (
      <div
        key={req.id}
        className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 hover:bg-stone-50/70 transition-colors"
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-sm text-stone-900">
              #{req.id} · {req.products?.name ?? `Product #${req.product_id}`}
            </p>
            <span className="px-2 py-0.5 rounded-full bg-bakery-100 text-bakery-900 text-xs font-semibold">
              {req.quantity_requested} pcs
            </span>
            <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${meta.style}`}>
              {meta.label}
            </span>
          </div>

          <p className="text-xs text-stone-500 flex flex-wrap items-center gap-2">
            <span>Requested by {req.requested_by_name ?? 'Counter Manager'}</span>
            {req.note && <span>· {req.note}</span>}
            <span className="inline-flex items-center gap-1 text-stone-400">
              <Clock className="w-3 h-3" />
              {new Date(req.created_at).toLocaleString('en-IN')}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* GM / Owner / Admin approval controls */}
          {isApprover && req.status === 'pending_gm' && (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleUpdate(req, 'approved')}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Check className="w-3.5 h-3.5" />
                Approve → Kitchen
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleUpdate(req, 'rejected')}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-300 disabled:opacity-50 px-2.5 py-1.5 text-xs font-medium text-stone-700"
              >
                <X className="w-3.5 h-3.5" />
                Reject
              </button>
            </>
          )}

          {/* Kitchen / Staff execution controls */}
          {isKitchen && req.status === 'approved' && (
            <>
              <Link
                to="/production"
                className="rounded-lg border border-stone-300 bg-white hover:bg-stone-100 px-2.5 py-1.5 text-xs font-medium text-stone-700"
              >
                Open Production
              </Link>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleUpdate(req, 'baking')}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Flame className="w-3.5 h-3.5" />
                Start Baking
              </button>
            </>
          )}

          {isKitchen && req.status === 'baking' && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleUpdate(req, 'done')}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Mark Done
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 lg:h-full lg:min-h-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900 inline-flex items-center gap-2">
            <Bell className="w-6 h-6 text-bakery-600" />
            Bake Requests
          </h1>
          <p className="text-sm text-stone-500 mt-0.5">
            {isApprover
              ? 'Counter requests wait here for your approval before appearing in the Kitchen queue.'
              : isKitchen
                ? 'GM-approved baking requests from the Counter — start baking and mark done when ready.'
                : 'Read-only view of GM-approved baking requests sent down from management.'}
          </p>
        </div>

        <button
          type="button"
          onClick={loadRequests}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-700 text-sm font-medium px-3.5 py-2"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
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
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {/* KPI Row */}
      <div className={`grid gap-3 shrink-0 ${isApprover ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {isApprover && (
          <div className="bg-white border border-amber-200 bg-amber-50/40 rounded-xl p-4">
            <p className="text-xs text-amber-800 font-medium">Waiting GM Approval</p>
            <p className="text-2xl font-semibold text-amber-900 mt-0.5">{pendingGm.length}</p>
          </div>
        )}
        <div className="bg-white border border-sky-200 bg-sky-50/40 rounded-xl p-4">
          <p className="text-xs text-sky-800 font-medium">Approved / Baking Queue</p>
          <p className="text-2xl font-semibold text-sky-900 mt-0.5">{kitchenQueue.length}</p>
        </div>
        <div className="bg-white border border-emerald-200 bg-emerald-50/40 rounded-xl p-4">
          <p className="text-xs text-emerald-800 font-medium">Completed / Closed</p>
          <p className="text-2xl font-semibold text-emerald-900 mt-0.5">{completed.length}</p>
        </div>
      </div>

      {/* Scrollable Sections */}
      <div className="flex-1 overflow-y-auto space-y-4 pr-1 pb-4 min-h-0">
        {isApprover && (
          <div className="bg-white border border-amber-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-3 border-b border-amber-100 bg-amber-50/70">
              <h2 className="font-semibold text-sm text-amber-950">
                Pending General Manager Approval ({pendingGm.length})
              </h2>
            </div>
            {loading ? (
              <div className="p-6 text-sm text-stone-500">Loading...</div>
            ) : pendingGm.length === 0 ? (
              <div className="p-6 text-sm text-stone-400">
                No Counter Manager requests waiting for approval right now.
              </div>
            ) : (
              <div className="divide-y divide-stone-100">{pendingGm.map(renderCard)}</div>
            )}
          </div>
        )}

        <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-3 border-b border-stone-200 bg-stone-50/70">
            <h2 className="font-semibold text-sm text-stone-900">
              Approved Kitchen Queue ({kitchenQueue.length})
            </h2>
          </div>
          {loading ? (
            <div className="p-6 text-sm text-stone-500">Loading...</div>
          ) : kitchenQueue.length === 0 ? (
            <div className="p-6 text-sm text-stone-400">
              No GM-approved bake requests in the Kitchen queue right now.
            </div>
          ) : (
            <div className="divide-y divide-stone-100">{kitchenQueue.map(renderCard)}</div>
          )}
        </div>

        <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-3 border-b border-stone-200 bg-stone-50/70">
            <h2 className="font-semibold text-sm text-stone-700">
              Completed &amp; History ({completed.length})
            </h2>
          </div>
          {completed.length === 0 ? (
            <div className="p-6 text-sm text-stone-400">No completed bake requests yet.</div>
          ) : (
            <div className="divide-y divide-stone-100">{completed.map(renderCard)}</div>
          )}
        </div>
      </div>
    </div>
  );
}
