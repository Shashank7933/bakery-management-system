import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  canApproveRecipeChange,
  formatQuantity,
  type RecipeChangeItemSnapshot,
  type RecipeChangeRequest,
  type RecipeChangeStatus,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

const STATUS_META: Record<RecipeChangeStatus, { label: string; style: string }> = {
  pending_gm: { label: 'Waiting GM Approval', style: 'bg-amber-100 text-amber-900' },
  approved: { label: 'Approved & Applied', style: 'bg-emerald-100 text-emerald-800' },
  rejected: { label: 'Rejected', style: 'bg-red-100 text-red-700' },
  cancelled: { label: 'Cancelled', style: 'bg-stone-200 text-stone-700' },
};

interface DiffLine {
  ingredient_id: number;
  name: string;
  unit: RecipeChangeItemSnapshot['unit'];
  kind: 'added' | 'removed' | 'changed' | 'unchanged';
  before?: RecipeChangeItemSnapshot;
  after?: RecipeChangeItemSnapshot;
}

function buildDiff(
  beforeItems: RecipeChangeItemSnapshot[],
  afterItems: RecipeChangeItemSnapshot[],
): DiffLine[] {
  const beforeMap = new Map(beforeItems.map((i) => [i.ingredient_id, i]));
  const afterMap = new Map(afterItems.map((i) => [i.ingredient_id, i]));
  const allIds = new Set([...beforeMap.keys(), ...afterMap.keys()]);

  const lines: DiffLine[] = [];
  for (const id of allIds) {
    const b = beforeMap.get(id);
    const a = afterMap.get(id);
    if (!b && a) {
      lines.push({ ingredient_id: id, name: a.name, unit: a.unit, kind: 'added', after: a });
    } else if (b && !a) {
      lines.push({ ingredient_id: id, name: b.name, unit: b.unit, kind: 'removed', before: b });
    } else if (b && a) {
      const qtyChanged = (b.quantity ?? null) !== (a.quantity ?? null);
      const noteChanged = (b.note ?? '') !== (a.note ?? '');
      lines.push({
        ingredient_id: id,
        name: a.name,
        unit: a.unit,
        kind: qtyChanged || noteChanged ? 'changed' : 'unchanged',
        before: b,
        after: a,
      });
    }
  }

  const order = { added: 0, removed: 1, changed: 2, unchanged: 3 };
  return lines.sort((x, y) => order[x.kind] - order[y.kind] || x.name.localeCompare(y.name));
}

export function RecipeApprovalsPage() {
  const { role, user } = useAuth();
  const isApprover = canApproveRecipeChange(role);

  const [requests, setRequests] = useState<RecipeChangeRequest[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [gmNote, setGmNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const { data, error: fetchError } = await supabase
      .from('recipe_change_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    if (fetchError) {
      setError(fetchError.message);
    } else {
      const list = (data ?? []) as RecipeChangeRequest[];
      setRequests(list);
      setSelectedId((prev) => {
        if (prev && list.some((r) => r.id === prev)) return prev;
        return list.find((r) => r.status === 'pending_gm')?.id ?? list[0]?.id ?? null;
      });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const counts = useMemo(
    () => ({
      pending: requests.filter((r) => r.status === 'pending_gm').length,
      approved: requests.filter((r) => r.status === 'approved').length,
      rejected: requests.filter((r) => r.status === 'rejected' || r.status === 'cancelled').length,
    }),
    [requests],
  );

  const selected = useMemo(
    () => requests.find((r) => r.id === selectedId) ?? null,
    [requests, selectedId],
  );

  useEffect(() => {
    setGmNote(selected?.gm_note ?? '');
  }, [selected?.id, selected?.gm_note]);

  const diffLines = useMemo(() => {
    if (!selected) return [];
    return buildDiff(selected.current_items ?? [], selected.proposed_items ?? []);
  }, [selected]);

  const changedCount = diffLines.filter((d) => d.kind !== 'unchanged').length;
  const yieldChanged = selected ? selected.current_yield !== selected.proposed_yield : false;

  async function handleApprove() {
    if (!supabase || !selected) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    const { error: rpcError } = await supabase.rpc('approve_recipe_change', {
      p_request_id: selected.id,
      p_gm_note: gmNote.trim() || null,
    });

    setBusy(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }

    setNotice(`Approved & applied recipe changes for ${selected.product_name}!`);
    await loadRequests();
  }

  async function handleReject() {
    if (!supabase || !selected) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    const { error: rpcError } = await supabase.rpc('reject_recipe_change', {
      p_request_id: selected.id,
      p_gm_note: gmNote.trim() || null,
    });

    setBusy(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }

    setNotice(`Rejected recipe change request for ${selected.product_name}.`);
    await loadRequests();
  }

  async function handleCancelOwn() {
    if (!supabase || !selected) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    const { error: updErr } = await supabase
      .from('recipe_change_requests')
      .update({ status: 'cancelled' })
      .eq('id', selected.id);

    setBusy(false);
    if (updErr) {
      setError(updErr.message);
      return;
    }

    setNotice(`Cancelled recipe change request #${selected.id}.`);
    await loadRequests();
  }

  return (
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900 inline-flex items-center gap-2">
            <ClipboardCheck className="w-6 h-6 text-bakery-600" />
            Recipe Approvals
          </h1>
          <p className="text-sm text-stone-500 mt-0.5">
            {isApprover
              ? 'Review proposed recipe edits from the Kitchen Manager — live recipes update only after approval.'
              : 'Track your submitted recipe change proposals and General Manager decisions.'}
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
      <div className="grid grid-cols-3 gap-3 shrink-0">
        <div className="bg-white border border-amber-200 bg-amber-50/40 rounded-xl p-4">
          <p className="text-xs text-amber-800 font-medium">Pending GM Approval</p>
          <p className="text-2xl font-semibold text-amber-900 mt-0.5">{counts.pending}</p>
        </div>
        <div className="bg-white border border-emerald-200 bg-emerald-50/40 rounded-xl p-4">
          <p className="text-xs text-emerald-800 font-medium">Approved &amp; Applied</p>
          <p className="text-2xl font-semibold text-emerald-900 mt-0.5">{counts.approved}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500 font-medium">Rejected / Cancelled</p>
          <p className="text-2xl font-semibold text-stone-700 mt-0.5">{counts.rejected}</p>
        </div>
      </div>

      {/* Main Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        {/* Left: Request List */}
        <div className="lg:col-span-4 bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
          <div className="px-4 py-3 border-b border-stone-200 bg-stone-50/70 shrink-0">
            <h2 className="font-semibold text-sm text-stone-900">
              Change Proposals ({requests.length})
            </h2>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
            {loading ? (
              <div className="p-6 text-sm text-stone-500">Loading recipe proposals...</div>
            ) : requests.length === 0 ? (
              <div className="p-8 text-center text-xs text-stone-400">
                No recipe change requests submitted yet.
              </div>
            ) : (
              requests.map((req) => {
                const meta = STATUS_META[req.status];
                return (
                  <button
                    key={req.id}
                    type="button"
                    onClick={() => setSelectedId(req.id)}
                    className={`w-full text-left px-4 py-3 space-y-1 transition-colors ${
                      selected?.id === req.id ? 'bg-bakery-50 border-l-2 border-bakery-600' : 'hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-sm text-stone-900 truncate">
                        #{req.id} · {req.product_name}
                      </p>
                      <span className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold ${meta.style}`}>
                        {meta.label}
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-500 truncate">
                      By {req.requested_by_name ?? 'Kitchen Manager'}
                      {req.reason ? ` · ${req.reason}` : ''}
                    </p>
                    <p className="text-[11px] text-stone-400 inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {new Date(req.created_at).toLocaleString('en-IN')}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Side-by-Side Diff & Actions */}
        <div className="lg:col-span-8 bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
          {!selected ? (
            <div className="flex-1 flex items-center justify-center p-10 text-sm text-stone-400">
              Select a recipe change proposal to inspect its exact changes.
            </div>
          ) : (
            <>
              <div className="px-5 py-4 border-b border-stone-200 flex flex-wrap items-start justify-between gap-3 shrink-0">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-semibold text-stone-900">
                      {selected.product_name}
                    </h2>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${STATUS_META[selected.status].style}`}
                    >
                      {STATUS_META[selected.status].label}
                    </span>
                  </div>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Proposed by <strong>{selected.requested_by_name ?? 'Kitchen Manager'}</strong> ·{' '}
                    {changedCount + (yieldChanged ? 1 : 0)} change
                    {changedCount + (yieldChanged ? 1 : 0) === 1 ? '' : 's'}
                  </p>
                  {selected.reason && (
                    <p className="text-xs text-stone-700 mt-1.5 bg-stone-50 border border-stone-200 rounded-lg px-2.5 py-1.5">
                      Reason: {selected.reason}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {/* Yield Diff */}
                <div
                  className={`rounded-xl border px-4 py-3 flex items-center justify-between text-sm ${
                    yieldChanged
                      ? 'bg-amber-50 border-amber-200'
                      : 'bg-stone-50 border-stone-200'
                  }`}
                >
                  <span className="font-medium text-stone-700">Batch Yield (pcs)</span>
                  {yieldChanged ? (
                    <span className="font-semibold text-amber-900">
                      <span className="line-through text-stone-400 mr-2">
                        {selected.current_yield ?? 'Not set'}
                      </span>
                      → {selected.proposed_yield ?? 'Not set'} pcs
                    </span>
                  ) : (
                    <span className="text-stone-600">
                      {selected.proposed_yield ?? 'Not set'} pcs (unchanged)
                    </span>
                  )}
                </div>

                {/* Ingredient Diff Table */}
                <div className="border border-stone-200 rounded-xl overflow-hidden">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-stone-50 text-[11px] uppercase text-stone-500 border-b border-stone-200">
                      <tr>
                        <th className="px-4 py-2.5">Ingredient</th>
                        <th className="px-3 py-2.5">Change</th>
                        <th className="px-3 py-2.5">Current</th>
                        <th className="px-4 py-2.5">Proposed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {diffLines.map((line) => {
                        const rowBg =
                          line.kind === 'added'
                            ? 'bg-emerald-50/60'
                            : line.kind === 'removed'
                              ? 'bg-red-50/60'
                              : line.kind === 'changed'
                                ? 'bg-amber-50/60'
                                : '';
                        return (
                          <tr key={line.ingredient_id} className={rowBg}>
                            <td className="px-4 py-2.5 font-medium text-stone-900">{line.name}</td>
                            <td className="px-3 py-2.5 text-[11px] font-semibold">
                              {line.kind === 'added' && (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                                  + Added
                                </span>
                              )}
                              {line.kind === 'removed' && (
                                <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                                  − Removed
                                </span>
                              )}
                              {line.kind === 'changed' && (
                                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                                  Modified
                                </span>
                              )}
                              {line.kind === 'unchanged' && (
                                <span className="text-stone-400">Same</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-xs text-stone-600">
                              {line.before ? (
                                <div>
                                  <span>
                                    {line.before.quantity !== null
                                      ? formatQuantity(line.before.quantity, line.unit)
                                      : 'missing'}
                                  </span>
                                  {line.before.note && (
                                    <p className="text-[11px] text-stone-400">{line.before.note}</p>
                                  )}
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-xs font-medium text-stone-900">
                              {line.after ? (
                                <div>
                                  <span>
                                    {line.after.quantity !== null
                                      ? formatQuantity(line.after.quantity, line.unit)
                                      : 'missing'}
                                  </span>
                                  {line.after.note && (
                                    <p className="text-[11px] text-stone-500 font-normal">
                                      {line.after.note}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {selected.gm_note && selected.status !== 'pending_gm' && (
                  <div className="bg-stone-50 border border-stone-200 rounded-xl p-3.5 text-xs">
                    <p className="font-semibold text-stone-600">General Manager Note</p>
                    <p className="text-stone-800 mt-1">{selected.gm_note}</p>
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              {selected.status === 'pending_gm' && (
                <div className="px-5 py-3.5 border-t border-stone-200 bg-stone-50 space-y-2.5 shrink-0">
                  {isApprover ? (
                    <>
                      <input
                        type="text"
                        value={gmNote}
                        onChange={(e) => setGmNote(e.target.value)}
                        placeholder="Optional GM review note..."
                        className="w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-bakery-500"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleReject}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-300 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-stone-700"
                        >
                          <X className="w-3.5 h-3.5" />
                          Reject
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleApprove}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
                        >
                          <Check className="w-4 h-4" />
                          {busy ? 'Applying...' : 'Approve & Apply Recipe'}
                        </button>
                      </div>
                    </>
                  ) : selected.requested_by === user?.id ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-amber-800 font-medium">
                        Waiting for General Manager approval
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleCancelOwn}
                        className="rounded-lg border border-stone-300 bg-white hover:bg-red-50 hover:text-red-700 disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-stone-700"
                      >
                        Cancel Proposal
                      </button>
                    </div>
                  ) : null}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
