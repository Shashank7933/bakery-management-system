import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCircle2, Flame } from 'lucide-react';
import { canFulfillBake, type BakeRequest } from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

interface ProductionBakeRequest extends BakeRequest {
  products: { name: string; yield_pieces: number | null } | null;
}

interface ApprovedBakeRequestsBannerProps {
  onSelectProduct?: (productId: number, targetPieces: number) => void;
}

/**
 * Shows ONLY bake requests that have been approved by the General Manager
 * (or are currently baking). Pending Counter requests are intentionally hidden
 * from Kitchen/Staff until GM approves them.
 */
export function ApprovedBakeRequestsBanner({ onSelectProduct }: ApprovedBakeRequestsBannerProps) {
  const { role } = useAuth();
  const canAct = canFulfillBake(role);
  const [requests, setRequests] = useState<ProductionBakeRequest[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);

  const loadRequests = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase
      .from('bake_requests')
      .select('*, products(name, yield_pieces)')
      .in('status', ['approved', 'baking'])
      .order('approved_at', { ascending: false });

    if (!error) {
      setRequests((data ?? []) as unknown as ProductionBakeRequest[]);
    }
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  async function updateStatus(id: number, nextStatus: 'baking' | 'done') {
    if (!supabase || !canAct) return;
    setBusyId(id);
    const { error } = await supabase
      .from('bake_requests')
      .update({ status: nextStatus })
      .eq('id', id);
    setBusyId(null);
    if (!error) {
      await loadRequests();
    }
  }

  if (requests.length === 0) return null;

  return (
    <div className="shrink-0 bg-bakery-50 border border-bakery-200 rounded-2xl p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-bakery-900 inline-flex items-center gap-2">
          <Bell className="w-4 h-4 text-bakery-600" />
          Approved Bake Requests from General Manager ({requests.length})
        </h2>
        <span className="text-[11px] text-bakery-700">Tap Load to fill the batch form below</span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {requests.map((req) => (
          <div
            key={req.id}
            className="bg-white border border-bakery-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <p className="font-semibold text-sm text-stone-900 truncate">
                {req.products?.name ?? `Product #${req.product_id}`}{' '}
                <span className="text-bakery-700">· {req.quantity_requested} pcs</span>
              </p>
              <p className="text-[11px] text-stone-500 truncate">
                {req.status === 'baking' ? 'Currently baking' : 'Approved by GM'}
                {req.note ? ` · ${req.note}` : ''}
              </p>
            </div>

            {canAct && (
              <div className="flex items-center gap-1.5 shrink-0">
                {onSelectProduct && (
                  <button
                    type="button"
                    onClick={() => onSelectProduct(req.product_id, req.quantity_requested)}
                    className="rounded-lg border border-stone-300 bg-white hover:bg-stone-100 px-2 py-1 text-[11px] font-medium text-stone-700"
                  >
                    Load
                  </button>
                )}
                {req.status === 'approved' ? (
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => updateStatus(req.id, 'baking')}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-50 px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    <Flame className="w-3 h-3" /> Start
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => updateStatus(req.id, 'done')}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    <CheckCircle2 className="w-3 h-3" /> Done
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
