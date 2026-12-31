import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Clock,
  PackageCheck,
  Plus,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatQuantity,
  type Ingredient,
  type IngredientUnit,
  type PurchaseRequest,
  type PurchaseRequestStatus,
  type PurchaseRequestUrgency,
  type Supplier,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

interface PurchaseRequestRow extends PurchaseRequest {
  ingredients: { name: string; unit: IngredientUnit } | null;
  suppliers: { name: string } | null;
}

type StatusTab = 'pending_gm' | 'approved' | 'received' | 'closed' | 'all';
type EntryUnit = 'g' | 'kg' | 'ml' | 'L' | 'pcs';

function getUnitOptions(baseUnit: IngredientUnit): EntryUnit[] {
  if (baseUnit === 'g') return ['kg', 'g'];
  if (baseUnit === 'ml') return ['L', 'ml'];
  return ['pcs'];
}

function toBaseQty(value: number, unit: EntryUnit): number {
  if (unit === 'kg' || unit === 'L') return value * 1000;
  return value;
}

function formatINR(value: number): string {
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

const urgencyBadge: Record<PurchaseRequestUrgency, string> = {
  low: 'bg-stone-100 text-stone-700',
  normal: 'bg-sky-100 text-sky-800',
  high: 'bg-amber-100 text-amber-800',
  urgent: 'bg-red-100 text-red-800',
};

const statusMeta: Record<PurchaseRequestStatus, { label: string; style: string }> = {
  pending_gm: { label: 'Pending GM', style: 'bg-amber-100 text-amber-900' },
  approved: { label: 'Approved · To Receive', style: 'bg-sky-100 text-sky-900' },
  received: { label: 'Received', style: 'bg-emerald-100 text-emerald-900' },
  rejected: { label: 'Rejected', style: 'bg-red-100 text-red-900' },
  cancelled: { label: 'Cancelled', style: 'bg-stone-100 text-stone-600' },
};

export function PurchaseRequestsPage() {
  const { user, profile, canRequestPurchase, canApprovePurchase } = useAuth();

  const [requests, setRequests] = useState<PurchaseRequestRow[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<StatusTab>(canApprovePurchase ? 'pending_gm' : 'all');

  const [showNewModal, setShowNewModal] = useState(false);
  const [receivingReq, setReceivingReq] = useState<PurchaseRequestRow | null>(null);
  const [reviewingReq, setReviewingReq] = useState<{ req: PurchaseRequestRow; action: 'approve' | 'reject' } | null>(null);
  const [gmNote, setGmNote] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const [reqRes, ingRes, supRes] = await Promise.all([
      supabase
        .from('purchase_requests')
        .select('*, ingredients(name, unit), suppliers(name)')
        .order('created_at', { ascending: false }),
      supabase.from('ingredients').select('id, name, unit, low_stock_level, track_stock').eq('track_stock', true).order('name'),
      supabase.from('suppliers').select('id, name, phone').order('name'),
    ]);
    const err = reqRes.error || ingRes.error || supRes.error;
    if (err) {
      setError(err.message);
    } else {
      setRequests((reqRes.data ?? []) as unknown as PurchaseRequestRow[]);
      setIngredients((ingRes.data ?? []) as Ingredient[]);
      setSuppliers((supRes.data ?? []) as Supplier[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const counts = useMemo(() => {
    return {
      pending_gm: requests.filter((r) => r.status === 'pending_gm').length,
      approved: requests.filter((r) => r.status === 'approved').length,
      received: requests.filter((r) => r.status === 'received').length,
      closed: requests.filter((r) => r.status === 'rejected' || r.status === 'cancelled').length,
      all: requests.length,
    };
  }, [requests]);

  const visible = useMemo(() => {
    return requests.filter((r) => {
      if (tab === 'all') return true;
      if (tab === 'closed') return r.status === 'rejected' || r.status === 'cancelled';
      return r.status === tab;
    });
  }, [requests, tab]);

  async function handleReviewConfirm() {
    if (!supabase || !reviewingReq) return;
    const { req, action } = reviewingReq;
    setBusyId(req.id);
    setError(null);
    const fn = action === 'approve' ? 'approve_purchase_request' : 'reject_purchase_request';
    const { error: rpcErr } = await supabase.rpc(fn, {
      p_id: req.id,
      p_gm_note: gmNote.trim() || null,
    });
    setBusyId(null);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setReviewingReq(null);
    setGmNote('');
    setNotice(
      action === 'approve'
        ? `Approved Purchase Request #${req.id} — Pantry can now mark it received on delivery.`
        : `Rejected Purchase Request #${req.id}.`,
    );
    await loadData();
  }

  async function handleCancel(id: number) {
    if (!supabase) return;
    setBusyId(id);
    setError(null);
    const { error: rpcErr } = await supabase.rpc('cancel_purchase_request', { p_id: id });
    setBusyId(null);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setNotice(`Cancelled Purchase Request #${id}.`);
    await loadData();
  }

  return (
    <div className="flex flex-col gap-5 lg:h-full lg:min-h-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900 inline-flex items-center gap-2">
            <ClipboardList className="w-6 h-6 text-bakery-600" />
            Purchase Requests
          </h1>
          <p className="text-sm text-stone-500 mt-0.5">
            {canApprovePurchase
              ? 'Review and approve ingredient purchase requests from Pantry before ordering.'
              : canRequestPurchase
                ? 'Raise ingredient purchase requests for GM approval, then mark approved deliveries received.'
                : 'Read-only oversight of ingredient purchase requests and approvals.'}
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
          {canRequestPurchase && (
            <button
              type="button"
              onClick={() => setShowNewModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 text-white text-sm font-medium px-4 py-2"
            >
              <Plus className="w-4 h-4" /> New Request
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Pending GM Approval</p>
          <p className={`text-2xl font-semibold mt-1 ${counts.pending_gm > 0 ? 'text-amber-700' : 'text-stone-900'}`}>
            {counts.pending_gm}
          </p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Approved · To Receive</p>
          <p className={`text-2xl font-semibold mt-1 ${counts.approved > 0 ? 'text-sky-700' : 'text-stone-900'}`}>
            {counts.approved}
          </p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Received into Pantry</p>
          <p className="text-2xl font-semibold text-emerald-700 mt-1">{counts.received}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Rejected / Cancelled</p>
          <p className="text-2xl font-semibold text-stone-600 mt-1">{counts.closed}</p>
        </div>
      </div>

      {notice && (
        <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-sm text-emerald-900 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs font-medium hover:underline">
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

      {/* Filter Tabs */}
      <div className="inline-flex flex-wrap rounded-xl border border-stone-200 bg-white p-1 self-start shrink-0">
        {(
          [
            { id: 'pending_gm', label: `Pending GM (${counts.pending_gm})` },
            { id: 'approved', label: `To Receive (${counts.approved})` },
            { id: 'received', label: `Received (${counts.received})` },
            { id: 'closed', label: `Closed (${counts.closed})` },
            { id: 'all', label: `All (${counts.all})` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              tab === t.id ? 'bg-bakery-100 text-bakery-900' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Request List */}
      <div className="bg-white border border-stone-200 rounded-2xl flex-1 min-h-0 overflow-y-auto divide-y divide-stone-100">
        {loading ? (
          <div className="p-8 text-sm text-stone-500">Loading purchase requests...</div>
        ) : visible.length === 0 ? (
          <div className="p-10 text-center text-sm text-stone-500">
            No purchase requests in this tab yet.
            {canRequestPurchase && tab === 'all' && (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => setShowNewModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 text-white text-xs font-medium px-3.5 py-2"
                >
                  <Plus className="w-3.5 h-3.5" /> Create first request
                </button>
              </div>
            )}
          </div>
        ) : (
          visible.map((req) => {
            const ing = req.ingredients;
            const sMeta = statusMeta[req.status];
            const isOwnPending = req.status === 'pending_gm' && req.requested_by === user?.id;
            return (
              <div key={req.id} className="p-5 flex flex-wrap items-start justify-between gap-4 hover:bg-stone-50/60">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-mono text-stone-400">#{req.id}</span>
                    <span className="font-semibold text-stone-900">
                      {ing?.name ?? `Ingredient #${req.ingredient_id}`}
                    </span>
                    <span className="font-semibold text-bakery-800">
                      {ing ? formatQuantity(Number(req.quantity), ing.unit) : req.quantity}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium uppercase ${urgencyBadge[req.urgency]}`}>
                      {req.urgency}
                    </span>
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${sMeta.style}`}>
                      {sMeta.label}
                    </span>
                  </div>

                  <p className="text-xs text-stone-600">
                    Supplier: <strong className="text-stone-800">{req.suppliers?.name ?? 'Any / TBD'}</strong>
                    {req.estimated_cost !== null && (
                      <>
                        {' · '}Est. Cost: <strong className="text-stone-800">{formatINR(Number(req.estimated_cost))}</strong>
                      </>
                    )}
                    {' · '}
                    <span className="inline-flex items-center gap-1 text-stone-500">
                      <Clock className="w-3 h-3" />
                      {req.requested_by_name ?? 'Pantry'} ·{' '}
                      {new Date(req.created_at).toLocaleString('en-IN', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </p>

                  {req.note && (
                    <p className="text-xs text-stone-700 bg-stone-50 border border-stone-200/80 rounded-lg px-3 py-1.5 inline-block">
                      Note: {req.note}
                    </p>
                  )}

                  {req.gm_note && (
                    <p className="text-xs text-indigo-900 bg-indigo-50 border border-indigo-200/80 rounded-lg px-3 py-1.5 block max-w-xl">
                      <strong>GM Note:</strong> {req.gm_note}
                    </p>
                  )}

                  {req.status === 'received' && req.received_batch_id && (
                    <p className="text-xs text-emerald-800 font-medium">
                      Added to Pantry as Batch #{req.received_batch_id}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canApprovePurchase && req.status === 'pending_gm' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => {
                          setGmNote('');
                          setReviewingReq({ req, action: 'approve' });
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold px-3 py-2"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => {
                          setGmNote('');
                          setReviewingReq({ req, action: 'reject' });
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-50 text-red-800 text-xs font-semibold px-3 py-2"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                    </>
                  )}

                  {canRequestPurchase && req.status === 'approved' && (
                    <button
                      type="button"
                      onClick={() => setReceivingReq(req)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold px-3.5 py-2"
                    >
                      <PackageCheck className="w-4 h-4" /> Mark Received
                    </button>
                  )}

                  {isOwnPending && (
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => handleCancel(req.id)}
                      className="rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-700 text-xs font-medium px-3 py-2"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* New Request Modal */}
      {showNewModal && (
        <NewPurchaseRequestModal
          ingredients={ingredients}
          suppliers={suppliers}
          requestedByName={profile?.full_name ?? user?.email ?? 'Pantry Manager'}
          onClose={() => setShowNewModal(false)}
          onSaved={async (msg) => {
            setShowNewModal(false);
            setNotice(msg);
            await loadData();
          }}
        />
      )}

      {/* Mark Received Modal */}
      {receivingReq && (
        <ReceiveRequestModal
          request={receivingReq}
          suppliers={suppliers}
          onClose={() => setReceivingReq(null)}
          onSaved={async (msg) => {
            setReceivingReq(null);
            setNotice(msg);
            await loadData();
          }}
        />
      )}

      {/* GM Review Modal */}
      {reviewingReq && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-md shadow-modal overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h2 className="font-semibold text-stone-900">
                {reviewingReq.action === 'approve' ? 'Approve' : 'Reject'} Request #{reviewingReq.req.id}
              </h2>
              <button type="button" onClick={() => setReviewingReq(null)} className="text-stone-400 hover:text-stone-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-stone-700">
                <strong>{reviewingReq.req.ingredients?.name}</strong> —{' '}
                {reviewingReq.req.ingredients
                  ? formatQuantity(Number(reviewingReq.req.quantity), reviewingReq.req.ingredients.unit)
                  : reviewingReq.req.quantity}
                {reviewingReq.req.estimated_cost !== null && ` (${formatINR(Number(reviewingReq.req.estimated_cost))})`}
              </p>
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">
                  GM Note {reviewingReq.action === 'reject' ? '(recommended)' : '(optional)'}
                </label>
                <textarea
                  rows={3}
                  value={gmNote}
                  onChange={(e) => setGmNote(e.target.value)}
                  placeholder={
                    reviewingReq.action === 'approve'
                      ? 'e.g. Proceed with Sunrise Dairy this week'
                      : 'e.g. Hold until next Monday delivery'
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewingReq(null)}
                  className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busyId === reviewingReq.req.id}
                  onClick={handleReviewConfirm}
                  className={`rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50 ${
                    reviewingReq.action === 'approve'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  {busyId === reviewingReq.req.id
                    ? 'Saving...'
                    : reviewingReq.action === 'approve'
                      ? 'Confirm Approval'
                      : 'Confirm Rejection'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface NewReqModalProps {
  ingredients: Ingredient[];
  suppliers: Supplier[];
  requestedByName: string;
  initialIngredientId?: number | null;
  initialQtyBase?: number | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
}

export function NewPurchaseRequestModal({
  ingredients,
  suppliers,
  requestedByName,
  initialIngredientId,
  initialQtyBase,
  onClose,
  onSaved,
}: NewReqModalProps) {
  const defaultIng =
    ingredients.find((i) => i.id === initialIngredientId) ?? ingredients[0] ?? null;

  const [ingredientId, setIngredientId] = useState(defaultIng ? String(defaultIng.id) : '');
  const selectedIng = ingredients.find((i) => String(i.id) === ingredientId) ?? null;
  const unitOptions = selectedIng ? getUnitOptions(selectedIng.unit) : (['g'] as EntryUnit[]);
  const [entryUnit, setEntryUnit] = useState<EntryUnit>(unitOptions[0]);
  const [amount, setAmount] = useState(() => {
    if (!initialQtyBase || !defaultIng) return '';
    const v = unitOptions[0] === 'kg' || unitOptions[0] === 'L' ? initialQtyBase / 1000 : initialQtyBase;
    return String(Number(v.toFixed(2)));
  });
  const [supplierId, setSupplierId] = useState('');
  const [estCost, setEstCost] = useState('');
  const [urgency, setUrgency] = useState<PurchaseRequestUrgency>('normal');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedIng) {
      const opts = getUnitOptions(selectedIng.unit);
      if (!opts.includes(entryUnit)) {
        setEntryUnit(opts[0]);
      }
    }
  }, [selectedIng, entryUnit]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !selectedIng) return;
    const raw = Number(amount);
    if (!Number.isFinite(raw) || raw <= 0) {
      setError('Enter a valid quantity greater than 0.');
      return;
    }
    const baseQty = toBaseQty(raw, entryUnit);
    const parsedCost = estCost.trim() ? Number(estCost) : null;
    if (parsedCost !== null && (!Number.isFinite(parsedCost) || parsedCost < 0)) {
      setError('Estimated cost must be 0 or greater.');
      return;
    }

    setSaving(true);
    setError(null);
    const { error: insErr } = await supabase.from('purchase_requests').insert({
      ingredient_id: selectedIng.id,
      supplier_id: supplierId ? Number(supplierId) : null,
      quantity: baseQty,
      estimated_cost: parsedCost,
      urgency,
      note: note.trim() || null,
      requested_by_name: requestedByName,
      status: 'pending_gm',
    });
    setSaving(false);

    if (insErr) {
      setError(insErr.message);
      return;
    }
    onSaved(`Submitted Purchase Request for ${formatQuantity(baseQty, selectedIng.unit)} of ${selectedIng.name} to GM.`);
  }

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-md shadow-modal overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 flex items-start justify-between">
          <div>
            <h2 className="font-semibold text-stone-900">New Purchase Request</h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Routes to General Manager for approval before ordering.
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-stone-400 hover:text-stone-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Ingredient</label>
            <select
              required
              value={ingredientId}
              onChange={(e) => setIngredientId(e.target.value)}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
            >
              {ingredients.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.unit})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="block text-sm font-medium text-stone-700 mb-1">Quantity needed</label>
              <input
                type="number"
                required
                min="0.01"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 25"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Unit</label>
              <select
                value={entryUnit}
                onChange={(e) => setEntryUnit(e.target.value as EntryUnit)}
                className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
              >
                {unitOptions.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Supplier</label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
              >
                <option value="">Any / TBD</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Est. total (₹)</label>
              <input
                type="number"
                min="0"
                step="any"
                value={estCost}
                onChange={(e) => setEstCost(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Urgency</label>
            <div className="grid grid-cols-4 gap-1.5">
              {(['low', 'normal', 'high', 'urgent'] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setUrgency(u)}
                  className={`py-1.5 rounded-lg text-xs font-medium capitalize border transition-colors ${
                    urgency === u
                      ? 'bg-bakery-600 text-white border-bakery-600'
                      : 'bg-white text-stone-600 border-stone-300 hover:bg-stone-50'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Note for GM (optional)</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Running low before weekend bread orders"
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
            />
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-bakery-600 hover:bg-bakery-700 disabled:opacity-50 px-4 py-2 text-sm font-medium text-white"
            >
              {saving ? 'Submitting...' : 'Send to GM'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface ReceiveModalProps {
  request: PurchaseRequestRow;
  suppliers: Supplier[];
  onClose: () => void;
  onSaved: (msg: string) => void;
}

function ReceiveRequestModal({ request, suppliers, onClose, onSaved }: ReceiveModalProps) {
  const [receivedOn, setReceivedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [expiresOn, setExpiresOn] = useState('');
  const [supplierId, setSupplierId] = useState(request.supplier_id ? String(request.supplier_id) : '');
  const [unitCost, setUnitCost] = useState(() => {
    if (request.estimated_cost !== null && request.quantity > 0) {
      return String(Number((Number(request.estimated_cost) / Number(request.quantity)).toFixed(4)));
    }
    return '';
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setSaving(true);
    setError(null);
    const { data: batchId, error: rpcErr } = await supabase.rpc('receive_purchase_request', {
      p_id: request.id,
      p_received_on: receivedOn,
      p_expires_on: expiresOn || null,
      p_actual_cost_per_unit: unitCost.trim() ? Number(unitCost) : null,
      p_supplier_id: supplierId ? Number(supplierId) : null,
    });
    setSaving(false);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    onSaved(
      `Received ${request.ingredients?.name ?? 'ingredient'} into Pantry as Batch #${batchId}.`,
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-md shadow-modal overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 flex items-start justify-between">
          <div>
            <h2 className="font-semibold text-stone-900">Mark Request #{request.id} Received</h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Automatically creates a Pantry batch and logs the purchase movement.
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-stone-400 hover:text-stone-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="rounded-xl bg-sky-50 border border-sky-200 p-3 text-sm text-sky-900">
            <strong>{request.ingredients?.name}</strong> —{' '}
            {request.ingredients
              ? formatQuantity(Number(request.quantity), request.ingredients.unit)
              : request.quantity}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Received on</label>
              <input
                type="date"
                required
                value={receivedOn}
                onChange={(e) => setReceivedOn(e.target.value)}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Expires on</label>
              <input
                type="date"
                value={expiresOn}
                onChange={(e) => setExpiresOn(e.target.value)}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Supplier</label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
              >
                <option value="">None</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">
                Cost / {request.ingredients?.unit ?? 'unit'} (₹)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
              />
            </div>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-4 py-2 text-sm font-medium text-white"
            >
              {saving ? 'Receiving...' : 'Confirm & Add to Pantry'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
