import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  CheckCircle2,
  ClipboardCheck,
  Package,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  daysUntilExpiry,
  EXPIRY_WARNING_DAYS,
  formatQuantity,
  type BatchStockRow,
  type Ingredient,
  type PantryRow,
  type Supplier,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';
import { AddIngredientModal, StockInModal, WasteModal } from './PantryModals';
import { StockCountModal } from './StockCountModal';

interface BatchMeta {
  id: number;
  received_on: string;
}

type StockFilter = 'all' | 'low' | 'expiring' | 'ok';
type ActiveModal = null | 'stock_in' | 'waste' | 'add_ingredient' | 'stock_count';

function formatShortDate(dateStr: string | null): string {
  if (!dateStr) return '—';
  const d = new Date(`${dateStr}T00:00:00`);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function PantryPage() {
  const { canManagePantry, canLogStockEntry, canQuarantineBatch } = useAuth();
  const [rows, setRows] = useState<PantryRow[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [batches, setBatches] = useState<BatchStockRow[]>([]);
  const [batchMetaMap, setBatchMetaMap] = useState<Map<number, BatchMeta>>(new Map());
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);

  const [thresholdDraft, setThresholdDraft] = useState('');
  const [savingThreshold, setSavingThreshold] = useState(false);
  const [busyBatchId, setBusyBatchId] = useState<number | null>(null);

  const loadPantry = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [pantryRes, ingRes, batchRes, batchMetaRes, supRes] = await Promise.all([
      supabase.from('pantry').select('id, name, unit, in_stock, is_low, next_expiry').order('name'),
      supabase.from('ingredients').select('id, name, unit, low_stock_level, track_stock').order('name'),
      supabase.from('batch_stock').select('batch_id, ingredient_id, expires_on, quantity, is_quarantined, quarantine_reason'),
      supabase.from('batches').select('id, received_on'),
      supabase.from('suppliers').select('id, name, phone').order('name'),
    ]);

    const firstError =
      pantryRes.error || ingRes.error || batchRes.error || batchMetaRes.error || supRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      const list = (pantryRes.data ?? []) as PantryRow[];
      setRows(list);
      setIngredients((ingRes.data ?? []) as Ingredient[]);
      setBatches((batchRes.data ?? []) as BatchStockRow[]);
      const metaMap = new Map<number, BatchMeta>();
      for (const b of (batchMetaRes.data ?? []) as BatchMeta[]) {
        metaMap.set(b.id, b);
      }
      setBatchMetaMap(metaMap);
      setSuppliers((supRes.data ?? []) as Supplier[]);
      setSelectedId((prev) => {
        if (prev && list.some((r) => r.id === prev)) return prev;
        const milk = list.find((r) => r.name === 'Milk');
        return milk?.id ?? list[0]?.id ?? null;
      });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadPantry();
  }, [loadPantry]);

  const selectedRow = useMemo(() => rows.find((r) => r.id === selectedId) ?? null, [rows, selectedId]);
  const selectedIng = useMemo(
    () => ingredients.find((i) => i.id === selectedId) ?? null,
    [ingredients, selectedId],
  );
  const selectedBatches = useMemo(
    () =>
      batches
        .filter((b) => b.ingredient_id === selectedId && b.quantity > 0)
        .sort((a, b) => {
          if (!a.expires_on && !b.expires_on) return a.batch_id - b.batch_id;
          if (!a.expires_on) return 1;
          if (!b.expires_on) return -1;
          return a.expires_on.localeCompare(b.expires_on);
        }),
    [batches, selectedId],
  );

  useEffect(() => {
    setThresholdDraft(selectedIng ? String(selectedIng.low_stock_level) : '');
  }, [selectedIng]);

  const activeBatchCountByIngredient = useMemo(() => {
    const map = new Map<number, number>();
    for (const b of batches) {
      if (b.quantity > 0) {
        map.set(b.ingredient_id, (map.get(b.ingredient_id) ?? 0) + 1);
      }
    }
    return map;
  }, [batches]);

  const stats = useMemo(() => {
    let low = 0;
    let expiring = 0;
    for (const r of rows) {
      if (r.is_low) low++;
      const d = daysUntilExpiry(r.next_expiry);
      if (d !== null && d <= EXPIRY_WARNING_DAYS) expiring++;
    }
    const activeBatches = batches.filter((b) => b.quantity > 0).length;
    return { total: rows.length, low, expiring, activeBatches };
  }, [rows, batches]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((item) => {
      const expiryDays = daysUntilExpiry(item.next_expiry);
      const expiringSoon = expiryDays !== null && expiryDays <= EXPIRY_WARNING_DAYS;

      if (filter === 'low' && !item.is_low) return false;
      if (filter === 'expiring' && !expiringSoon) return false;
      if (filter === 'ok' && (item.is_low || expiringSoon)) return false;

      if (!q) return true;
      return item.name.toLowerCase().includes(q);
    });
  }, [rows, filter, search]);

  async function handleModalSaved(message: string) {
    setActiveModal(null);
    setNotice(message);
    await loadPantry();
  }

  async function handleToggleQuarantine(batch: BatchStockRow) {
    if (!supabase) return;
    const next = !Boolean(batch.is_quarantined);
    setBusyBatchId(batch.batch_id);
    setError(null);
    const { error: rpcErr } = await supabase.rpc('quarantine_batch', {
      p_batch_id: batch.batch_id,
      p_quarantine: next,
      p_reason: next ? 'Quarantined from Pantry batch panel' : null,
    });
    setBusyBatchId(null);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setNotice(
      next
        ? `Quarantined Batch #${batch.batch_id} — excluded from usable stock and production FEFO.`
        : `Released Batch #${batch.batch_id} back into usable stock.`,
    );
    await loadPantry();
  }

  async function handleSaveThreshold() {
    if (!supabase || !selectedIng) return;
    const val = Number(thresholdDraft);
    if (!Number.isFinite(val) || val < 0) {
      setError('Low stock threshold must be 0 or greater.');
      return;
    }

    setSavingThreshold(true);
    setError(null);
    const { error: updateError } = await supabase
      .from('ingredients')
      .update({ low_stock_level: val })
      .eq('id', selectedIng.id);

    setSavingThreshold(false);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    setNotice(`Updated low-stock alert for ${selectedIng.name}.`);
    await loadPantry();
  }

  function expiryBadge(expiresOn: string | null) {
    const days = daysUntilExpiry(expiresOn);
    if (days === null) {
      return <span className="text-xs text-stone-500">No expiry</span>;
    }
    if (days < 0) {
      return (
        <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800 whitespace-nowrap">
          Expired
        </span>
      );
    }
    if (days <= EXPIRY_WARNING_DAYS) {
      return (
        <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800 whitespace-nowrap">
          {days === 0 ? 'Today' : `${days}d left`}
        </span>
      );
    }
    return (
      <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800 whitespace-nowrap">
        {days}d left
      </span>
    );
  }

  const firstUsableBatchId = useMemo(
    () =>
      selectedBatches.find((b) => {
        if (b.is_quarantined) return false;
        const d = daysUntilExpiry(b.expires_on);
        return d === null || d >= 0;
      })?.batch_id,
    [selectedBatches],
  );

  return (
    <div className="flex flex-col gap-5 lg:h-full lg:min-h-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">Pantry</h1>
          <p className="text-sm text-stone-500 mt-0.5">
            {stats.total} ingredients · {stats.activeBatches} active batches · oldest expiry used first
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canLogStockEntry && (
            <>
              <button
                type="button"
                onClick={() => setActiveModal('stock_in')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 text-white text-sm font-medium px-4 py-2 transition-colors"
              >
                <ArrowDownToLine className="w-4 h-4" /> Stock In
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('waste')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-stone-700 text-sm font-medium px-3.5 py-2 transition-colors"
              >
                <Trash2 className="w-4 h-4" /> Log Waste
              </button>
            </>
          )}
          {canManagePantry && (
            <button
              type="button"
              onClick={() => setActiveModal('add_ingredient')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 text-sm font-medium px-3.5 py-2 transition-colors"
            >
              <Plus className="w-4 h-4" /> Add
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-sm text-emerald-900 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-medium text-emerald-800 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="inline-flex rounded-xl border border-stone-200 bg-white p-1">
          {(
            [
              { id: 'all', label: `All (${stats.total})` },
              { id: 'low', label: `Low (${stats.low})` },
              { id: 'expiring', label: `Expiring (${stats.expiring})` },
              { id: 'ok', label: 'Healthy' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-bakery-100 text-bakery-900'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ingredient..."
            className="w-full rounded-xl border border-stone-300 bg-white pl-9 pr-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-bakery-500 focus:border-bakery-500"
          />
        </div>
      </div>

      {/* Main Split: Airy List (7) + Spacious Batch Detail (5) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        <div className="lg:col-span-7 bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
          {loading ? (
            <div className="p-8 text-sm text-stone-500">Loading pantry...</div>
          ) : filtered.length === 0 ? (
            <div className="p-8 text-center text-sm text-stone-500">
              No ingredients match your filter.
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-stone-50 border-b border-stone-200 text-xs text-stone-500 sticky top-0">
                  <tr>
                    <th className="px-5 py-3 font-medium">Ingredient</th>
                    <th className="px-4 py-3 font-medium text-right">Stock</th>
                    <th className="px-5 py-3 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filtered.map((item) => {
                    const expiryDays = daysUntilExpiry(item.next_expiry);
                    const expiringSoon = expiryDays !== null && expiryDays <= EXPIRY_WARNING_DAYS;
                    const batchCount = activeBatchCountByIngredient.get(item.id) ?? 0;
                    const isSelected = selectedId === item.id;

                    return (
                      <tr
                        key={item.id}
                        onClick={() => setSelectedId(item.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-bakery-50' : 'hover:bg-stone-50'
                        }`}
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <span className="font-medium text-stone-900">{item.name}</span>
                            {batchCount > 1 && (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-stone-100 text-stone-600 whitespace-nowrap">
                                {batchCount} batches
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right font-medium text-stone-800 whitespace-nowrap">
                          {formatQuantity(item.in_stock, item.unit)}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          {item.is_low ? (
                            <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800 whitespace-nowrap">
                              Low stock
                            </span>
                          ) : expiringSoon ? (
                            <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800 whitespace-nowrap">
                              Expiring soon
                            </span>
                          ) : (
                            <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800 whitespace-nowrap">
                              OK
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right: Calm, Spacious Batch Panel */}
        <div className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
          {!selectedRow ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-sm text-stone-500">
              <Package className="w-9 h-9 text-stone-300 mb-2" />
              Select an ingredient to view its batches and expiry dates.
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-stone-900">{selectedRow.name}</h2>
                <p className="text-3xl font-semibold text-stone-900 mt-2">
                  {formatQuantity(selectedRow.in_stock, selectedRow.unit)}
                </p>
                <p className="text-xs text-stone-500 mt-1">
                  {selectedBatches.length === 0
                    ? 'No active batches'
                    : `${selectedBatches.length} active batch${selectedBatches.length === 1 ? '' : 'es'} · Next expiry ${formatShortDate(selectedRow.next_expiry)}`}
                </p>
              </div>

              {canLogStockEntry && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveModal('stock_in')}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-bakery-600 hover:bg-bakery-700 text-white text-sm font-medium py-2.5 px-3 transition-colors"
                  >
                    <ArrowDownToLine className="w-4 h-4" /> Stock In
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveModal('waste')}
                    disabled={selectedBatches.length === 0}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white hover:bg-red-50 hover:text-red-700 disabled:opacity-40 text-stone-700 text-sm font-medium py-2.5 px-3 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" /> Log Waste
                  </button>
                  {canManagePantry && (
                    <button
                      type="button"
                      onClick={() => setActiveModal('stock_count')}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 hover:bg-stone-100 text-stone-800 text-sm font-medium py-2 transition-colors"
                    >
                      <ClipboardCheck className="w-4 h-4 text-bakery-600" /> Physical Stock Count / Reconcile
                    </button>
                  )}
                </div>
              )}

              <div className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                  Batches ({selectedBatches.length})
                </h3>

                {selectedBatches.length === 0 ? (
                  <p className="text-sm text-stone-500 bg-stone-50 rounded-xl p-4">
                    No stock yet. Click <strong>Stock In</strong> to receive a batch.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {selectedBatches.map((batch) => {
                      const meta = batchMetaMap.get(batch.batch_id);
                      const isNextUp = batch.batch_id === firstUsableBatchId;
                      const isQuarantined = Boolean(batch.is_quarantined);
                      return (
                        <div
                          key={batch.batch_id}
                          className={`rounded-xl border p-4 space-y-3 ${
                            isQuarantined
                              ? 'border-red-300 bg-red-50/50'
                              : isNextUp
                                ? 'border-bakery-300 bg-bakery-50/50'
                                : 'border-stone-200 bg-stone-50/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-base font-semibold text-stone-900">
                                {formatQuantity(batch.quantity, selectedRow.unit)}
                              </span>
                              {isQuarantined ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-red-100 text-red-800 whitespace-nowrap">
                                  <ShieldAlert className="w-3 h-3" /> Quarantined
                                </span>
                              ) : isNextUp ? (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-bakery-100 text-bakery-900 whitespace-nowrap">
                                  Used 1st
                                </span>
                              ) : null}
                            </div>
                            {expiryBadge(batch.expires_on)}
                          </div>

                          <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-stone-200/70">
                            <div>
                              <p className="text-stone-500">Received</p>
                              <p className="font-medium text-stone-800 mt-0.5">
                                {formatShortDate(meta?.received_on ?? null)}
                              </p>
                            </div>
                            <div>
                              <p className="text-stone-500">Expires</p>
                              <p className="font-medium text-stone-800 mt-0.5">
                                {batch.expires_on ? formatShortDate(batch.expires_on) : 'No expiry'}
                              </p>
                            </div>
                          </div>

                          {canQuarantineBatch && (
                            <div className="pt-2 border-t border-stone-200/70 flex items-center justify-between gap-2">
                              <span className="text-[11px] text-stone-500 truncate">
                                {isQuarantined
                                  ? batch.quarantine_reason ?? 'Locked from kitchen FEFO'
                                  : `Batch #${batch.batch_id} · Available for production`}
                              </span>
                              <button
                                type="button"
                                disabled={busyBatchId === batch.batch_id}
                                onClick={() => handleToggleQuarantine(batch)}
                                className={`shrink-0 rounded-lg text-[11px] font-medium px-2.5 py-1 border transition-colors ${
                                  isQuarantined
                                    ? 'border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-800'
                                    : 'border-red-200 bg-white hover:bg-red-50 text-red-700'
                                }`}
                              >
                                {busyBatchId === batch.batch_id
                                  ? '...'
                                  : isQuarantined
                                    ? 'Release'
                                    : 'Quarantine'}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {canManagePantry && selectedIng && (
                <div className="pt-4 border-t border-stone-200 space-y-2">
                  <label className="block text-xs font-medium text-stone-500">
                    Low-stock alert ({selectedIng.unit})
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={thresholdDraft}
                      onChange={(e) => setThresholdDraft(e.target.value)}
                      className="flex-1 min-w-0 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
                    />
                    <button
                      type="button"
                      disabled={savingThreshold}
                      onClick={handleSaveThreshold}
                      className="rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-sm font-medium px-4 py-2"
                    >
                      {savingThreshold ? '...' : 'Save'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {activeModal === 'stock_in' && (
        <StockInModal
          ingredients={ingredients}
          suppliers={suppliers}
          initialIngredientId={selectedId}
          onClose={() => setActiveModal(null)}
          onSaved={handleModalSaved}
        />
      )}
      {activeModal === 'waste' && (
        <WasteModal
          ingredients={ingredients}
          batches={batches}
          initialIngredientId={selectedId}
          onClose={() => setActiveModal(null)}
          onSaved={handleModalSaved}
        />
      )}
      {activeModal === 'add_ingredient' && (
        <AddIngredientModal
          onClose={() => setActiveModal(null)}
          onSaved={handleModalSaved}
        />
      )}
      {activeModal === 'stock_count' && selectedIng && selectedRow && (
        <StockCountModal
          ingredient={selectedIng}
          systemUsableQty={selectedRow.in_stock}
          onClose={() => setActiveModal(null)}
          onSaved={handleModalSaved}
        />
      )}
    </div>
  );
}
