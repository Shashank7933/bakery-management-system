import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  IndianRupee,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { formatQuantity, type IngredientUnit, type Supplier, type SupplierPayment } from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { supabase } from '@/lib/supabase';

interface SupplierBatch {
  id: number;
  supplier_id: number | null;
  received_on: string;
  expires_on: string | null;
  cost_per_unit: number | null;
  ingredients: {
    name: string;
    unit: IngredientUnit;
  } | null;
  stock_movements: {
    quantity: number;
    reason: string;
  }[];
}

function formatINR(value: number): string {
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function SuppliersPage() {
  const { canManageSuppliers: isManagerOrOwner, canManageAccounts } = useAuth();

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [batches, setBatches] = useState<SupplierBatch[]>([]);
  const [payments, setPayments] = useState<SupplierPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 200);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'upi' | 'bank' | 'cheque'>('bank');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [savingPay, setSavingPay] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [supRes, batchRes, payRes] = await Promise.all([
      supabase.from('suppliers').select('id, name, phone').order('name'),
      supabase
        .from('batches')
        .select('id, supplier_id, received_on, expires_on, cost_per_unit, ingredients(name, unit), stock_movements(quantity, reason)')
        .order('received_on', { ascending: false })
        .order('id', { ascending: false }),
      canManageAccounts
        ? supabase.from('supplier_payments').select('*').order('payment_date', { ascending: false })
        : Promise.resolve({ data: [], error: null }),
    ]);

    const firstError = supRes.error || batchRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      const list = (supRes.data ?? []) as Supplier[];
      setSuppliers(list);
      setBatches((batchRes.data ?? []) as unknown as SupplierBatch[]);
      setPayments((payRes.data ?? []) as SupplierPayment[]);
      setSelectedId((prev) => {
        if (prev && list.some((s) => s.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    }
    setLoading(false);
  }, [canManageAccounts]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const batchSummaryBySupplier = useMemo(() => {
    const map = new Map<
      number,
      { count: number; totalSpend: number; ingredients: Set<string>; rows: SupplierBatch[] }
    >();

    for (const b of batches) {
      if (b.supplier_id === null) continue;
      let entry = map.get(b.supplier_id);
      if (!entry) {
        entry = { count: 0, totalSpend: 0, ingredients: new Set(), rows: [] };
        map.set(b.supplier_id, entry);
      }
      entry.count++;
      entry.rows.push(b);
      if (b.ingredients?.name) entry.ingredients.add(b.ingredients.name);

      const purchasedQty = b.stock_movements
        .filter((m) => m.reason === 'purchase' && m.quantity > 0)
        .reduce((sum, m) => sum + Number(m.quantity), 0);
      if (b.cost_per_unit !== null && purchasedQty > 0) {
        entry.totalSpend += Number(b.cost_per_unit) * purchasedQty;
      }
    }
    return map;
  }, [batches]);

  const stats = useMemo(() => {
    let linkedBatches = 0;
    let totalSpend = 0;
    const allIngs = new Set<string>();
    for (const summary of batchSummaryBySupplier.values()) {
      linkedBatches += summary.count;
      totalSpend += summary.totalSpend;
      for (const ing of summary.ingredients) allIngs.add(ing);
    }
    return {
      totalSuppliers: suppliers.length,
      linkedBatches,
      ingredientsSupplied: allIngs.size,
      totalSpend,
    };
  }, [suppliers, batchSummaryBySupplier]);

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) => s.name.toLowerCase().includes(q) || (s.phone ?? '').toLowerCase().includes(q),
    );
  }, [suppliers, debouncedSearch]);

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s.id === selectedId) ?? null,
    [suppliers, selectedId],
  );
  const selectedSummary = selectedSupplier
    ? batchSummaryBySupplier.get(selectedSupplier.id)
    : undefined;

  const paidBySupplier = useMemo(() => {
    const m = new Map<number, number>();
    for (const p of payments) {
      m.set(p.supplier_id, (m.get(p.supplier_id) ?? 0) + Number(p.amount));
    }
    return m;
  }, [payments]);

  async function handleRecordPayment(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !selectedSupplier) return;
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Payment amount must be greater than 0.');
      return;
    }
    setSavingPay(true);
    setError(null);
    const { error: pErr } = await supabase.from('supplier_payments').insert({
      supplier_id: selectedSupplier.id,
      payment_date: payDate,
      amount: amt,
      payment_method: payMethod,
      reference_no: payRef.trim() || null,
    });
    setSavingPay(false);
    if (pErr) {
      setError(pErr.message);
      return;
    }
    setPayAmount('');
    setPayRef('');
    setPayModalOpen(false);
    setNotice(`Recorded payment of ${formatINR(amt)} to ${selectedSupplier.name}.`);
    await loadData();
  }

  function openAdd() {
    setEditing(null);
    setName('');
    setPhone('');
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(supplier: Supplier) {
    setEditing(supplier);
    setName(supplier.name);
    setPhone(supplier.phone ?? '');
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setFormError('Supplier name is required.');
      return;
    }

    setSaving(true);
    setFormError(null);
    setNotice(null);

    const payload = { name: trimmed, phone: phone.trim() || null };
    const { error: writeError } = editing
      ? await supabase.from('suppliers').update(payload).eq('id', editing.id)
      : await supabase.from('suppliers').insert(payload);

    setSaving(false);
    if (writeError) {
      setFormError(writeError.message);
      return;
    }

    setModalOpen(false);
    setNotice(editing ? `Updated "${trimmed}".` : `Added supplier "${trimmed}".`);
    await loadData();
  }

  async function handleDelete(supplier: Supplier) {
    if (!supabase) return;
    const linked = batchSummaryBySupplier.get(supplier.id)?.count ?? 0;
    if (linked > 0) {
      setError(`Cannot delete "${supplier.name}" while ${linked} batch(es) reference it.`);
      return;
    }
    if (!window.confirm(`Delete supplier "${supplier.name}"?`)) return;

    const { error: delError } = await supabase.from('suppliers').delete().eq('id', supplier.id);
    if (delError) {
      setError(delError.message);
      return;
    }
    setNotice(`Deleted supplier "${supplier.name}".`);
    await loadData();
  }

  return (
    <div className="flex flex-col gap-5 lg:h-full lg:min-h-0">
      <div className="flex flex-wrap items-start justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">Suppliers</h1>
          <p className="text-sm text-stone-600 mt-1">
            Manage bakery ingredient suppliers, contact numbers, and batch purchase history.
          </p>
        </div>

        {isManagerOrOwner && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 text-white text-sm font-medium px-4 py-2 transition-colors"
          >
            <Plus className="w-4 h-4" /> Add Supplier
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Total Suppliers</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{stats.totalSuppliers}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Linked Batches</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{stats.linkedBatches}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Ingredients Supplied</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{stats.ingredientsSupplied}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Est. Purchase Value</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{formatINR(stats.totalSpend)}</p>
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
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        {/* Left: Supplier list */}
        <div className="lg:col-span-5 bg-white border border-stone-200 rounded-xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
          <div className="p-3 border-b border-stone-200 shrink-0">
            <div className="relative">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search supplier or phone..."
                className="w-full rounded-lg border border-stone-300 bg-white pl-9 pr-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
            {loading ? (
              <div className="p-5 text-sm text-stone-500">Loading suppliers...</div>
            ) : filtered.length === 0 ? (
              <div className="p-6 text-center text-sm text-stone-500">
                No suppliers found. Click <strong>Add Supplier</strong> to add one.
              </div>
            ) : (
              filtered.map((sup) => {
                const summary = batchSummaryBySupplier.get(sup.id);
                const selected = sup.id === selectedId;
                return (
                  <button
                    key={sup.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(sup.id);
                      setError(null);
                    }}
                    className={`w-full text-left px-4 py-3.5 flex items-center justify-between gap-3 transition-colors ${
                      selected ? 'bg-bakery-50 border-l-2 border-bakery-600' : 'hover:bg-stone-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-sm text-stone-900 truncate">{sup.name}</p>
                      <p className="text-xs text-stone-500 mt-0.5">{sup.phone || 'No phone saved'}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-semibold text-stone-900">
                        {formatINR(summary?.totalSpend ?? 0)}
                      </p>
                      <p className="text-xs text-stone-500">{summary?.count ?? 0} batches</p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Supplier details & purchase batches */}
        <div className="lg:col-span-7 bg-white border border-stone-200 rounded-xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
          {!selectedSupplier ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-sm text-stone-500">
              <Truck className="w-8 h-8 text-stone-300 mb-2" />
              Select a supplier to view contact details and delivered batches.
            </div>
          ) : (
            <>
              <div className="px-5 py-4 border-b border-stone-200 flex flex-wrap items-start justify-between gap-3 shrink-0">
                <div>
                  <h2 className="text-lg font-semibold text-stone-900">{selectedSupplier.name}</h2>
                  <p className="text-sm text-stone-600 mt-0.5 inline-flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-stone-400" />
                    {selectedSupplier.phone || 'No phone number'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {canManageAccounts && (
                    <button
                      type="button"
                      onClick={() => setPayModalOpen(true)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white"
                    >
                      <IndianRupee className="w-3.5 h-3.5" /> Record Payment
                    </button>
                  )}
                  {isManagerOrOwner && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEdit(selectedSupplier)}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 px-3 py-1.5 text-xs font-medium text-stone-700"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(selectedSupplier)}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white hover:bg-red-50 px-3 py-1.5 text-xs font-medium text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </>
                  )}
                </div>
              </div>

              {canManageAccounts && (
                <div className="px-5 py-3 border-b border-stone-100 bg-stone-50/70 grid grid-cols-3 gap-3 text-xs shrink-0">
                  <div>
                    <p className="text-stone-500">Purchased</p>
                    <p className="font-semibold text-stone-900 mt-0.5">{formatINR(selectedSummary?.totalSpend ?? 0)}</p>
                  </div>
                  <div>
                    <p className="text-stone-500">Paid</p>
                    <p className="font-semibold text-emerald-700 mt-0.5">{formatINR(paidBySupplier.get(selectedSupplier.id) ?? 0)}</p>
                  </div>
                  <div>
                    <p className="text-stone-500">Balance Payable</p>
                    <p className="font-semibold text-amber-700 mt-0.5">
                      {formatINR(Math.max(0, (selectedSummary?.totalSpend ?? 0) - (paidBySupplier.get(selectedSupplier.id) ?? 0)))}
                    </p>
                  </div>
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-5">
                <h3 className="text-xs font-semibold text-stone-500 mb-3">
                  Delivered Batches ({selectedSummary?.count ?? 0})
                </h3>
                {!selectedSummary || selectedSummary.rows.length === 0 ? (
                  <p className="text-sm text-stone-500 bg-stone-50 rounded-xl p-4">
                    No batches linked to this supplier yet. Select them during <strong>Stock In</strong> in Pantry.
                  </p>
                ) : (
                  <div className="border border-stone-200 rounded-xl overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-stone-50 border-b border-stone-200 text-xs text-stone-600">
                        <tr>
                          <th className="px-2.5 py-2 font-medium">Ingredient</th>
                          <th className="px-2.5 py-2 font-medium whitespace-nowrap">Received</th>
                          <th className="px-2.5 py-2 font-medium whitespace-nowrap">Expiry</th>
                          <th className="px-2.5 py-2 font-medium whitespace-nowrap">Qty</th>
                          <th className="px-2.5 py-2 font-medium text-right whitespace-nowrap">Line Cost</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {selectedSummary.rows.map((b) => {
                          const qty = b.stock_movements
                            .filter((m) => m.reason === 'purchase' && m.quantity > 0)
                            .reduce((sum, m) => sum + Number(m.quantity), 0);
                          const cost =
                            b.cost_per_unit !== null && qty > 0
                              ? Number(b.cost_per_unit) * qty
                              : null;
                          return (
                            <tr key={b.id} className="hover:bg-stone-50">
                              <td className="px-2.5 py-2 font-medium text-stone-900 whitespace-nowrap">
                                {b.ingredients?.name ?? 'Ingredient'}
                                <span className="ml-1 text-xs font-mono font-normal text-stone-400">#{b.id}</span>
                              </td>
                              <td className="px-2.5 py-2 text-stone-600 font-mono whitespace-nowrap">{b.received_on}</td>
                              <td className="px-2.5 py-2 text-stone-600 font-mono whitespace-nowrap">{b.expires_on ?? '—'}</td>
                              <td className="px-2.5 py-2 text-stone-700 font-mono whitespace-nowrap">
                                {qty > 0 && b.ingredients ? formatQuantity(qty, b.ingredients.unit) : '—'}
                              </td>
                              <td className="px-2.5 py-2 text-right font-mono font-medium text-stone-900 whitespace-nowrap">
                                {cost !== null ? formatINR(cost) : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {payModalOpen && selectedSupplier && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-md shadow-modal">
            <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
              <h2 className="font-semibold text-stone-900">Record Payment — {selectedSupplier.name}</h2>
              <button type="button" onClick={() => setPayModalOpen(false)} className="text-stone-400 hover:text-stone-700"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleRecordPayment} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Payment Date</label>
                  <input type="date" required value={payDate} onChange={(e) => setPayDate(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Method</label>
                  <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as 'cash' | 'upi' | 'bank' | 'cheque')} className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm">
                    <option value="bank">Bank Transfer</option>
                    <option value="upi">UPI</option>
                    <option value="cash">Cash</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Amount Paid (₹)</label>
                <input type="number" required min="0.01" step="any" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="0.00" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Reference / UTR # (optional)</label>
                <input type="text" value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="e.g. UTR12345678" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setPayModalOpen(false)} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700">Cancel</button>
                <button type="submit" disabled={savingPay} className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-sm font-medium disabled:opacity-50">
                  {savingPay ? 'Saving...' : 'Save Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-md shadow-modal">
            <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
              <h2 className="font-semibold text-stone-900">
                {editing ? 'Edit Supplier' : 'Add Supplier'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="text-stone-400 hover:text-stone-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">Supplier name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. FreshMill Flour Co."
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">Phone (optional)</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. +91 98201 11223"
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
                />
              </div>
              {formError && (
                <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-800">
                  {formError}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-bakery-600 hover:bg-bakery-700 disabled:opacity-50 px-4 py-2 text-sm font-medium text-white"
                >
                  {saving ? 'Saving...' : editing ? 'Save changes' : 'Add supplier'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
