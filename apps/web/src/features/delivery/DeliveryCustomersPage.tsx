import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarPlus,
  CheckCircle2,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Repeat,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DeliveryCustomer,
  DeliveryOrder,
  DeliveryOrderItem,
  DeliveryOrderType,
  DeliveryPaymentMode,
  DeliverySlot,
  Product,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

function localTomorrow(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatINR(value: number): string {
  return `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

interface DraftItem {
  product_id: string;
  quantity: string;
  unit_price: string;
}

export function DeliveryCustomersPage() {
  const { canManageDeliveries } = useAuth();
  const [customers, setCustomers] = useState<DeliveryCustomer[]>([]);
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [reorderingId, setReorderingId] = useState<number | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DeliveryCustomer | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [routeArea, setRouteArea] = useState('');
  const [customerType, setCustomerType] = useState<DeliveryOrderType>('wholesale');
  const [defaultSlot, setDefaultSlot] = useState<DeliverySlot>('morning');
  const [defaultPaymentMode, setDefaultPaymentMode] = useState<DeliveryPaymentMode>('credit');
  const [creditLimit, setCreditLimit] = useState('0');
  const [standingActive, setStandingActive] = useState(false);
  const [standingDraft, setStandingDraft] = useState<DraftItem[]>([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const [custRes, ordRes, prodRes] = await Promise.all([
      supabase.from('delivery_customers').select('*').order('name'),
      supabase.from('delivery_orders').select('id, customer_id, crates_out, crates_returned, total_amount, payment_mode, status'),
      supabase.from('products').select('id, name, category, yield_pieces, selling_price').order('name'),
    ]);
    const err = custRes.error || ordRes.error || prodRes.error;
    if (err) {
      setError(err.message);
    } else {
      setCustomers((custRes.data ?? []) as DeliveryCustomer[]);
      setOrders((ordRes.data ?? []) as unknown as DeliveryOrder[]);
      setProducts((prodRes.data ?? []) as Product[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const productMap = useMemo(() => {
    const m = new Map<number, Product>();
    for (const p of products) m.set(p.id, p);
    return m;
  }, [products]);

  const customerStats = useMemo(() => {
    const m = new Map<number, { orders: number; cratesPending: number; creditTotal: number }>();
    for (const o of orders) {
      if (!o.customer_id || o.status === 'cancelled') continue;
      const cur = m.get(o.customer_id) ?? { orders: 0, cratesPending: 0, creditTotal: 0 };
      cur.orders++;
      cur.cratesPending += Math.max(0, Number(o.crates_out || 0) - Number(o.crates_returned || 0));
      if (o.status === 'delivered' && o.payment_mode === 'credit') {
        cur.creditTotal += Number(o.total_amount);
      }
      m.set(o.customer_id, cur);
    }
    return m;
  }, [orders]);

  const kpis = useMemo(() => {
    const standingCount = customers.filter((c) => c.standing_active && (c.standing_items?.length ?? 0) > 0).length;
    let totalCratesPending = 0;
    for (const st of customerStats.values()) totalCratesPending += st.cratesPending;
    return {
      totalCustomers: customers.length,
      wholesaleCount: customers.filter((c) => c.customer_type === 'wholesale').length,
      standingCount,
      totalCratesPending,
    };
  }, [customers, customerStats]);

  function openNew() {
    setEditing(null);
    setName('');
    setPhone('');
    setAddress('');
    setRouteArea('');
    setCustomerType('wholesale');
    setDefaultSlot('morning');
    setDefaultPaymentMode('credit');
    setCreditLimit('0');
    setStandingActive(false);
    setStandingDraft([]);
    setNotes('');
    setModalOpen(true);
  }

  function openEdit(c: DeliveryCustomer) {
    setEditing(c);
    setName(c.name);
    setPhone(c.phone ?? '');
    setAddress(c.address);
    setRouteArea(c.route_area ?? '');
    setCustomerType(c.customer_type);
    setDefaultSlot(c.default_slot);
    setDefaultPaymentMode(c.default_payment_mode);
    setCreditLimit(String(c.credit_limit ?? 0));
    setStandingActive(Boolean(c.standing_active));
    setStandingDraft(
      (c.standing_items ?? []).map((it) => ({
        product_id: String(it.product_id),
        quantity: String(it.quantity),
        unit_price: String(it.unit_price),
      })),
    );
    setNotes(c.notes ?? '');
    setModalOpen(true);
  }

  function addStandingRow() {
    const first = products[0];
    if (!first) return;
    setStandingDraft((prev) => [
      ...prev,
      { product_id: String(first.id), quantity: '10', unit_price: String(first.selling_price ?? 0) },
    ]);
  }

  function updateStandingRow(idx: number, patch: Partial<DraftItem>) {
    setStandingDraft((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        if (patch.product_id) {
          const p = productMap.get(Number(patch.product_id));
          if (p) next.unit_price = String(p.selling_price ?? 0);
        }
        return next;
      }),
    );
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !name.trim() || !address.trim()) return;
    const standingItems: DeliveryOrderItem[] = standingDraft
      .map((row) => {
        const pid = Number(row.product_id);
        const p = productMap.get(pid);
        const qty = Math.max(0, Math.round(Number(row.quantity) || 0));
        const unitPrice = Math.max(0, Number(row.unit_price) || 0);
        return {
          product_id: pid,
          name: p?.name ?? 'Product',
          quantity: qty,
          unit_price: unitPrice,
          line_total: Number((qty * unitPrice).toFixed(2)),
        };
      })
      .filter((it) => it.product_id > 0 && it.quantity > 0);

    const payload = {
      name: name.trim(),
      phone: phone.trim() || null,
      address: address.trim(),
      route_area: routeArea.trim() || null,
      customer_type: customerType,
      default_slot: defaultSlot,
      default_payment_mode: defaultPaymentMode,
      credit_limit: Math.max(0, Number(creditLimit) || 0),
      standing_active: standingActive && standingItems.length > 0,
      standing_items: standingItems,
      notes: notes.trim() || null,
    };

    setSaving(true);
    setError(null);
    const { error: saveErr } = editing
      ? await supabase.from('delivery_customers').update(payload).eq('id', editing.id)
      : await supabase.from('delivery_customers').insert(payload);
    setSaving(false);
    if (saveErr) {
      setError(saveErr.message);
      return;
    }
    setModalOpen(false);
    setNotice(editing ? `Updated ${name.trim()}.` : `Added customer ${name.trim()}.`);
    await loadData();
  }

  async function handleGenerateTomorrow() {
    if (!supabase) return;
    const tomorrow = localTomorrow();
    setGenerating(true);
    setError(null);
    const { data, error: rpcErr } = await supabase.rpc('generate_standing_delivery_orders', {
      p_target_date: tomorrow,
    });
    setGenerating(false);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    const created = Number(data ?? 0);
    setNotice(
      created > 0
        ? `Generated ${created} standing order${created === 1 ? '' : 's'} for ${tomorrow}.`
        : `All standing orders for ${tomorrow} already exist.`,
    );
    await loadData();
  }

  async function handleQuickReorder(c: DeliveryCustomer) {
    if (!supabase || !c.standing_items || c.standing_items.length === 0) return;
    setReorderingId(c.id);
    setError(null);
    const total = Number(c.standing_items.reduce((s, it) => s + Number(it.line_total || 0), 0).toFixed(2));
    const { error: insErr } = await supabase.from('delivery_orders').insert({
      customer_id: c.id,
      customer_name: c.name,
      customer_phone: c.phone,
      delivery_address: c.address,
      route_area: c.route_area,
      order_type: c.customer_type,
      delivery_date: localToday(),
      delivery_slot: c.default_slot,
      payment_mode: c.default_payment_mode,
      items: c.standing_items,
      total_amount: total,
      status: 'pending',
      notes: 'Quick reorder from customer template',
    });
    setReorderingId(null);
    if (insErr) {
      setError(insErr.message);
      return;
    }
    setNotice(`Created today's order for ${c.name} (${formatINR(total)}).`);
    await loadData();
  }

  return (
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900 inline-flex items-center gap-2">
            <Building2 className="w-6 h-6 text-violet-600" />
            B2B Customers &amp; Standing Orders
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Saved cafes, hotels, standing daily orders, and pending bread crate balances.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageDeliveries && kpis.standingCount > 0 && (
            <button
              type="button"
              disabled={generating}
              onClick={handleGenerateTomorrow}
              className="inline-flex items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 hover:bg-violet-100 disabled:opacity-50 text-violet-900 text-xs font-medium px-3.5 py-2"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              {generating ? 'Generating...' : "Generate Tomorrow's Orders"}
            </button>
          )}
          {canManageDeliveries && (
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-medium px-3.5 py-2"
            >
              <Plus className="w-3.5 h-3.5" /> Add Customer
            </button>
          )}
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-600 p-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 4 Minimal KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200/80 rounded-2xl p-4">
          <p className="text-xs text-stone-400">Saved Customers</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{kpis.totalCustomers}</p>
        </div>
        <div className="bg-white border border-stone-200/80 rounded-2xl p-4">
          <p className="text-xs text-stone-400">Wholesale / B2B</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{kpis.wholesaleCount}</p>
        </div>
        <div className="bg-white border border-stone-200/80 rounded-2xl p-4">
          <p className="text-xs text-stone-400">Active Standing Orders</p>
          <p className="text-2xl font-semibold text-violet-700 mt-1">{kpis.standingCount}</p>
        </div>
        <div className="bg-white border border-stone-200/80 rounded-2xl p-4">
          <p className="text-xs text-stone-400">Pending Crates Out</p>
          <p className={`text-2xl font-semibold mt-1 ${kpis.totalCratesPending > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {kpis.totalCratesPending}
          </p>
        </div>
      </div>

      {notice && (
        <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2 text-xs text-emerald-900 flex items-center justify-between">
          <span className="inline-flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-700" /> {notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-medium hover:underline">Dismiss</button>
        </div>
      )}
      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-xs text-red-800 inline-flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" /> {error}
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pb-2">
        {loading ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-8 text-sm text-stone-400">Loading customers...</div>
        ) : customers.length === 0 ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center space-y-3">
            <Building2 className="w-8 h-8 text-stone-300 mx-auto" />
            <p className="text-sm text-stone-500">No saved B2B or regular delivery customers yet.</p>
            {canManageDeliveries && (
              <button type="button" onClick={openNew} className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-medium px-3.5 py-2">
                <Plus className="w-3.5 h-3.5" /> Add First Customer
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {customers.map((c) => {
              const st = customerStats.get(c.id) ?? { orders: 0, cratesPending: 0, creditTotal: 0 };
              const templateTotal = (c.standing_items ?? []).reduce((s, it) => s + Number(it.line_total || 0), 0);
              return (
                <div key={c.id} className="bg-white border border-stone-200/80 rounded-2xl p-5 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="font-semibold text-sm text-stone-900">{c.name}</h3>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-stone-100 text-stone-600 capitalize">
                            {c.customer_type}
                          </span>
                          {c.route_area && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-sky-50 text-sky-700">
                              {c.route_area}
                            </span>
                          )}
                          {c.standing_active && (
                            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-violet-100 text-violet-800">
                              <Repeat className="w-2.5 h-2.5" /> Daily
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-stone-500 mt-1 inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-stone-400" /> {c.address}
                        </p>
                        {c.phone && (
                          <p className="text-xs text-stone-500 inline-flex items-center gap-1 ml-3">
                            <Phone className="w-3 h-3 text-stone-400" /> {c.phone}
                          </p>
                        )}
                      </div>
                      <span className={`shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${st.cratesPending > 0 ? 'bg-amber-100 text-amber-800' : 'bg-stone-100 text-stone-500'}`}>
                        {st.cratesPending} crate{st.cratesPending === 1 ? '' : 's'} out
                      </span>
                    </div>

                    {(c.standing_items?.length ?? 0) > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {c.standing_items.map((it, idx) => (
                          <span key={idx} className="text-[11px] bg-stone-50 border border-stone-200 rounded-lg px-2 py-0.5 text-stone-700">
                            {it.quantity}× {it.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-stone-400">
                      {st.orders} orders · {c.credit_limit > 0 ? `Credit limit ${formatINR(c.credit_limit)}` : c.default_payment_mode.toUpperCase()}
                    </span>
                    {canManageDeliveries && (
                      <div className="flex items-center gap-1.5">
                        {(c.standing_items?.length ?? 0) > 0 && (
                          <button
                            type="button"
                            disabled={reorderingId === c.id}
                            onClick={() => handleQuickReorder(c)}
                            className="rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white px-2.5 py-1 text-[11px] font-medium"
                          >
                            Reorder ({formatINR(templateTotal)})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          className="rounded-lg border border-stone-200 bg-white hover:bg-stone-50 px-2.5 py-1 text-[11px] font-medium text-stone-700"
                        >
                          Edit
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-xl max-h-[90vh] flex flex-col shadow-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between shrink-0">
              <h2 className="font-semibold text-stone-900">{editing ? 'Edit Customer' : 'Add B2B / Regular Customer'}</h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-stone-400 hover:text-stone-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3.5 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Customer / Cafe Name *</label>
                  <input required type="text" value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Phone</label>
                  <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit WhatsApp no." className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-700 mb-1">Address *</label>
                  <input required type="text" value={address} onChange={(e) => setAddress(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Route / Area</label>
                  <input type="text" value={routeArea} onChange={(e) => setRouteArea(e.target.value)} placeholder="e.g. Market" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Type</label>
                  <select value={customerType} onChange={(e) => setCustomerType(e.target.value as DeliveryOrderType)} className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs">
                    <option value="wholesale">Wholesale</option>
                    <option value="home">Home</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Default Slot</label>
                  <select value={defaultSlot} onChange={(e) => setDefaultSlot(e.target.value as DeliverySlot)} className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs">
                    <option value="morning">Morning</option>
                    <option value="afternoon">Afternoon</option>
                    <option value="evening">Evening</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Payment</label>
                  <select value={defaultPaymentMode} onChange={(e) => setDefaultPaymentMode(e.target.value as DeliveryPaymentMode)} className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs">
                    <option value="credit">Credit (B2B)</option>
                    <option value="cod">COD</option>
                    <option value="upi">UPI</option>
                    <option value="paid">Prepaid</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Credit Limit (₹)</label>
                  <input type="number" min="0" value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} className="w-full rounded-lg border border-stone-300 px-2.5 py-2 text-xs" />
                </div>
              </div>

              <div className="rounded-xl bg-stone-50 border border-stone-200 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={standingActive}
                      onChange={(e) => setStandingActive(e.target.checked)}
                      className="rounded border-stone-300"
                    />
                    Active Daily Standing Order
                  </label>
                  <button type="button" onClick={addStandingRow} className="text-xs font-medium text-violet-700 hover:underline inline-flex items-center gap-1">
                    <Plus className="w-3 h-3" /> Add Item
                  </button>
                </div>
                {standingDraft.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select value={row.product_id} onChange={(e) => updateStandingRow(idx, { product_id: e.target.value })} className="col-span-6 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs">
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                    <input type="number" min="1" value={row.quantity} onChange={(e) => updateStandingRow(idx, { quantity: e.target.value })} className="col-span-2 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs text-right" />
                    <input type="number" min="0" step="any" value={row.unit_price} onChange={(e) => updateStandingRow(idx, { unit_price: e.target.value })} className="col-span-3 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs text-right" />
                    <button type="button" onClick={() => setStandingDraft((p) => p.filter((_, i) => i !== idx))} className="col-span-1 text-stone-400 hover:text-red-600 flex justify-center">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (e.g. Gate code, preferred crate count)" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-xs" />

              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border border-stone-300 px-4 py-2 text-xs font-medium text-stone-700">Cancel</button>
                <button type="submit" disabled={saving} className="rounded-lg bg-stone-900 hover:bg-stone-800 text-white px-4 py-2 text-xs font-medium disabled:opacity-50">
                  {saving ? 'Saving...' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
