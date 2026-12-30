import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardList,
  Gauge,
  MapPin,
  MessageCircle,
  PackageCheck,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type {
  DeliveryCustomer,
  DeliveryOrder,
  DeliveryOrderItem,
  DeliveryOrderType,
  DeliveryPaymentMode,
  DeliverySlot,
  DeliveryStatus,
  FinishedStockRow,
  Product,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

type DateScope = 'today' | 'upcoming' | 'all';
type StatusTab = 'all' | 'pending' | 'packed' | 'out_for_delivery' | 'delivered' | 'cod_due';

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatINR(value: number): string {
  return `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function formatShortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function orderCode(id: number): string {
  return `DEL-${String(id).padStart(4, '0')}`;
}

function buildWhatsAppUrl(order: DeliveryOrder): string | null {
  const digits = (order.customer_phone ?? '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  const full = digits.length === 10 ? `91${digits}` : digits;
  const code = orderCode(order.id);
  const amount = formatINR(order.total_amount);
  let msg = `Hi ${order.customer_name}, update on your bakery order ${code} (${amount}).`;
  if (order.status === 'packed') msg = `Hi ${order.customer_name}, your bakery order ${code} (${amount}) is packed and ready for dispatch.`;
  else if (order.status === 'out_for_delivery') msg = `Hi ${order.customer_name}, your bakery order ${code} (${amount}) is out for delivery${order.driver_name ? ` with ${order.driver_name}` : ''}.`;
  else if (order.status === 'delivered') {
    msg =
      order.payment_mode === 'cod' && !order.cod_handed_over
        ? `Hi ${order.customer_name}, thank you! Order ${code} (${amount}) has been delivered.`
        : `Hi ${order.customer_name}, order ${code} (${amount}) has been delivered. Thank you!`;
  } else if (order.status === 'failed') {
    msg = `Hi ${order.customer_name}, we could not complete delivery for order ${code}. Please reply with a convenient time to redeliver.`;
  }
  return `https://wa.me/${full}?text=${encodeURIComponent(msg)}`;
}

const statusMeta: Record<DeliveryStatus, { label: string; style: string }> = {
  pending: { label: 'Pending', style: 'bg-amber-100 text-amber-800' },
  packed: { label: 'Packed', style: 'bg-sky-100 text-sky-800' },
  out_for_delivery: { label: 'Out for Delivery', style: 'bg-violet-100 text-violet-800' },
  delivered: { label: 'Delivered', style: 'bg-emerald-100 text-emerald-800' },
  failed: { label: 'Failed', style: 'bg-red-100 text-red-800' },
  cancelled: { label: 'Cancelled', style: 'bg-stone-100 text-stone-500' },
};

const slotLabel: Record<DeliverySlot, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
};

const paymentLabel: Record<DeliveryPaymentMode, string> = {
  cod: 'COD',
  upi: 'UPI',
  paid: 'Prepaid',
  credit: 'Credit',
};

const FAILURE_REASONS = [
  'Customer unavailable',
  'Shop closed',
  'Wrong / incomplete address',
  'Order rejected',
  'Damaged in transit',
  'Other',
];

interface DraftItem {
  product_id: string;
  quantity: string;
  unit_price: string;
}

export function DeliveriesPage() {
  const { canManageDeliveries, canManageAccounts } = useAuth();
  const today = localToday();

  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [customers, setCustomers] = useState<DeliveryCustomer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [readyStock, setReadyStock] = useState<FinishedStockRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [dateScope, setDateScope] = useState<DateScope>('all');
  const [statusTab, setStatusTab] = useState<StatusTab>('all');
  const [areaFilter, setAreaFilter] = useState<string>('all');

  // Create / Edit order modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<DeliveryOrder | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [routeArea, setRouteArea] = useState('');
  const [orderType, setOrderType] = useState<DeliveryOrderType>('wholesale');
  const [deliveryDate, setDeliveryDate] = useState(today);
  const [deliverySlot, setDeliverySlot] = useState<DeliverySlot>('morning');
  const [paymentMode, setPaymentMode] = useState<DeliveryPaymentMode>('cod');
  const [driverName, setDriverName] = useState('');
  const [vehicleNote, setVehicleNote] = useState('');
  const [cratesOut, setCratesOut] = useState('0');
  const [cratesReturned, setCratesReturned] = useState('0');
  const [notes, setNotes] = useState('');
  const [draftItems, setDraftItems] = useState<DraftItem[]>([]);
  const [saving, setSaving] = useState(false);

  // Proof of Delivery modal
  const [podOrder, setPodOrder] = useState<DeliveryOrder | null>(null);
  const [podReceiver, setPodReceiver] = useState('');
  const [podCratesReturned, setPodCratesReturned] = useState('0');
  const [podDamaged, setPodDamaged] = useState('0');

  // Mandatory Failure modal
  const [failOrder, setFailOrder] = useState<DeliveryOrder | null>(null);
  const [failReason, setFailReason] = useState(FAILURE_REASONS[0]);
  const [failNote, setFailNote] = useState('');

  // Batch Loading Sheet & Run Sheet modals
  const [loadingSheetOpen, setLoadingSheetOpen] = useState(false);
  const [sheetDate, setSheetDate] = useState(today);
  const [sheetSlot, setSheetSlot] = useState<'all' | DeliverySlot>('morning');
  const [slipOrder, setSlipOrder] = useState<DeliveryOrder | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const [ordRes, prodRes, custRes, stockRes] = await Promise.all([
      supabase
        .from('delivery_orders')
        .select('*')
        .order('delivery_date', { ascending: false })
        .order('id', { ascending: false }),
      supabase.from('products').select('id, name, category, yield_pieces, selling_price').order('name'),
      supabase.from('delivery_customers').select('*').order('name'),
      supabase.rpc('get_ready_stock_summary'),
    ]);
    const err = ordRes.error || prodRes.error || custRes.error || stockRes.error;
    if (err) {
      setError(err.message);
    } else {
      setOrders((ordRes.data ?? []) as DeliveryOrder[]);
      setProducts((prodRes.data ?? []) as Product[]);
      setCustomers((custRes.data ?? []) as DeliveryCustomer[]);
      setReadyStock((stockRes.data ?? []) as FinishedStockRow[]);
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

  const readyStockMap = useMemo(() => {
    const m = new Map<number, number>();
    for (const r of readyStock) m.set(Number(r.product_id), Number(r.on_display));
    return m;
  }, [readyStock]);

  const routeAreas = useMemo(() => {
    const s = new Set<string>();
    for (const o of orders) if (o.route_area?.trim()) s.add(o.route_area.trim());
    return Array.from(s).sort();
  }, [orders]);

  const scopedOrders = useMemo(() => {
    return orders.filter((o) => {
      if (dateScope === 'today' && o.delivery_date !== today) return false;
      if (dateScope === 'upcoming' && (o.delivery_date < today || o.status === 'delivered' || o.status === 'cancelled')) return false;
      if (areaFilter !== 'all' && (o.route_area?.trim() || '') !== areaFilter) return false;
      return true;
    });
  }, [orders, dateScope, areaFilter, today]);

  const kpis = useMemo(() => {
    let toPack = 0;
    let outNow = 0;
    let deliveredToday = 0;
    let codDueAmount = 0;
    let codDueCount = 0;
    let cratesPending = 0;

    for (const o of orders) {
      if (o.status === 'pending' || o.status === 'packed') toPack++;
      if (o.status === 'out_for_delivery') outNow++;
      if (o.status === 'delivered' && o.delivery_date === today) deliveredToday++;
      if (o.payment_mode === 'cod' && o.status === 'delivered' && !o.cod_handed_over) {
        codDueCount++;
        codDueAmount += Number(o.cod_collected_amount || o.total_amount);
      }
      if (o.status !== 'cancelled') {
        cratesPending += Math.max(0, Number(o.crates_out || 0) - Number(o.crates_returned || 0));
      }
    }
    return { toPack, outNow, deliveredToday, codDueAmount, codDueCount, cratesPending };
  }, [orders, today]);

  const filteredOrders = useMemo(() => {
    return scopedOrders.filter((o) => {
      if (statusTab === 'all') return true;
      if (statusTab === 'cod_due') {
        return o.payment_mode === 'cod' && o.status === 'delivered' && !o.cod_handed_over;
      }
      return o.status === statusTab;
    });
  }, [scopedOrders, statusTab]);

  // Batch Loading Sheet calculations
  const loadingSheet = useMemo(() => {
    const matching = orders.filter(
      (o) =>
        o.delivery_date === sheetDate &&
        (sheetSlot === 'all' || o.delivery_slot === sheetSlot) &&
        (o.status === 'pending' || o.status === 'packed'),
    );
    const byProduct = new Map<number, { product_id: number; name: string; needed: number; ready: number }>();
    let totalCrates = 0;
    for (const o of matching) {
      totalCrates += Number(o.crates_out || 0);
      for (const it of o.items ?? []) {
        const cur = byProduct.get(it.product_id) ?? {
          product_id: it.product_id,
          name: it.name,
          needed: 0,
          ready: readyStockMap.get(it.product_id) ?? 0,
        };
        cur.needed += Number(it.quantity) || 0;
        byProduct.set(it.product_id, cur);
      }
    }
    const items = Array.from(byProduct.values()).sort((a, b) => (a.ready - a.needed) - (b.ready - b.needed));
    const driverGroups = new Map<string, DeliveryOrder[]>();
    for (const o of matching) {
      const key = `${o.driver_name?.trim() || 'Unassigned'} · ${o.route_area?.trim() || 'General'}`;
      driverGroups.set(key, [...(driverGroups.get(key) ?? []), o]);
    }
    return { orders: matching, items, totalCrates, driverGroups: Array.from(driverGroups.entries()) };
  }, [orders, sheetDate, sheetSlot, readyStockMap]);

  function applySavedCustomer(customerId: string) {
    setSelectedCustomerId(customerId);
    const c = customers.find((x) => String(x.id) === customerId);
    if (!c) return;
    setCustomerName(c.name);
    setCustomerPhone(c.phone ?? '');
    setDeliveryAddress(c.address);
    setRouteArea(c.route_area ?? '');
    setOrderType(c.customer_type);
    setDeliverySlot(c.default_slot);
    setPaymentMode(c.default_payment_mode);
    if (c.standing_items && c.standing_items.length > 0) {
      setDraftItems(
        c.standing_items.map((it) => ({
          product_id: String(it.product_id),
          quantity: String(it.quantity),
          unit_price: String(it.unit_price),
        })),
      );
    }
  }

  function openNewOrder() {
    const first = products[0];
    setEditingOrder(null);
    setSelectedCustomerId('');
    setCustomerName('');
    setCustomerPhone('');
    setDeliveryAddress('');
    setRouteArea('');
    setOrderType('wholesale');
    setDeliveryDate(today);
    setDeliverySlot('morning');
    setPaymentMode('cod');
    setDriverName('');
    setVehicleNote('');
    setCratesOut('0');
    setCratesReturned('0');
    setNotes('');
    setDraftItems(first ? [{ product_id: String(first.id), quantity: '10', unit_price: String(first.selling_price ?? 0) }] : []);
    setModalOpen(true);
  }

  function openEditOrder(o: DeliveryOrder) {
    setEditingOrder(o);
    setSelectedCustomerId(o.customer_id ? String(o.customer_id) : '');
    setCustomerName(o.customer_name);
    setCustomerPhone(o.customer_phone ?? '');
    setDeliveryAddress(o.delivery_address);
    setRouteArea(o.route_area ?? '');
    setOrderType(o.order_type);
    setDeliveryDate(o.delivery_date);
    setDeliverySlot(o.delivery_slot);
    setPaymentMode(o.payment_mode);
    setDriverName(o.driver_name ?? '');
    setVehicleNote(o.vehicle_note ?? '');
    setCratesOut(String(o.crates_out ?? 0));
    setCratesReturned(String(o.crates_returned ?? 0));
    setNotes(o.notes ?? '');
    setDraftItems(
      (o.items ?? []).map((it) => ({
        product_id: String(it.product_id),
        quantity: String(it.quantity),
        unit_price: String(it.unit_price),
      })),
    );
    setModalOpen(true);
  }

  function addDraftRow() {
    const first = products[0];
    if (!first) return;
    setDraftItems((prev) => [...prev, { product_id: String(first.id), quantity: '1', unit_price: String(first.selling_price ?? 0) }]);
  }

  function updateDraftRow(idx: number, patch: Partial<DraftItem>) {
    setDraftItems((prev) =>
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

  const draftTotal = useMemo(
    () => draftItems.reduce((sum, r) => sum + (Math.max(0, Number(r.quantity) || 0) * Math.max(0, Number(r.unit_price) || 0)), 0),
    [draftItems],
  );

  async function handleSaveOrder(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !customerName.trim() || !deliveryAddress.trim()) return;
    const items: DeliveryOrderItem[] = draftItems
      .map((row) => {
        const pid = Number(row.product_id);
        const p = productMap.get(pid);
        const qty = Math.max(0, Math.round(Number(row.quantity) || 0));
        const unitPrice = Math.max(0, Number(row.unit_price) || 0);
        return { product_id: pid, name: p?.name ?? 'Product', quantity: qty, unit_price: unitPrice, line_total: Number((qty * unitPrice).toFixed(2)) };
      })
      .filter((it) => it.product_id > 0 && it.quantity > 0);
    if (items.length === 0) {
      setError('Add at least one product with quantity greater than 0.');
      return;
    }

    const totalAmount = Number(items.reduce((s, it) => s + it.line_total, 0).toFixed(2));
    const payload = {
      customer_id: selectedCustomerId ? Number(selectedCustomerId) : null,
      customer_name: customerName.trim(),
      customer_phone: customerPhone.trim() || null,
      delivery_address: deliveryAddress.trim(),
      route_area: routeArea.trim() || null,
      order_type: orderType,
      delivery_date: deliveryDate,
      delivery_slot: deliverySlot,
      payment_mode: paymentMode,
      driver_name: driverName.trim() || null,
      vehicle_note: vehicleNote.trim() || null,
      crates_out: Math.max(0, Math.round(Number(cratesOut) || 0)),
      crates_returned: Math.max(0, Math.round(Number(cratesReturned) || 0)),
      notes: notes.trim() || null,
      items,
      total_amount: totalAmount,
    };

    setSaving(true);
    setError(null);
    const { error: saveErr } = editingOrder
      ? await supabase.from('delivery_orders').update(payload).eq('id', editingOrder.id)
      : await supabase.from('delivery_orders').insert(payload);
    setSaving(false);
    if (saveErr) {
      setError(saveErr.message);
      return;
    }
    setModalOpen(false);
    setNotice(editingOrder ? `Updated ${orderCode(editingOrder.id)}.` : `Created order for ${customerName.trim()}.`);
    await loadData();
  }

  async function updateStatus(order: DeliveryOrder, nextStatus: DeliveryStatus) {
    if (!supabase) return;
    setBusyId(order.id);
    setError(null);
    const { error: upErr } = await supabase.from('delivery_orders').update({ status: nextStatus }).eq('id', order.id);
    setBusyId(null);
    if (upErr) {
      setError(upErr.message);
      return;
    }
    setNotice(`${orderCode(order.id)} marked ${statusMeta[nextStatus].label}.`);
    await loadData();
  }

  async function submitPod(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !podOrder) return;
    setBusyId(podOrder.id);
    setError(null);
    const patch: Record<string, unknown> = {
      status: 'delivered',
      receiver_name: podReceiver.trim() || null,
      crates_returned: Math.max(0, Math.round(Number(podCratesReturned) || 0)),
      damaged_pieces: Math.max(0, Math.round(Number(podDamaged) || 0)),
    };
    if (podOrder.payment_mode === 'cod') patch.cod_collected_amount = podOrder.total_amount;
    const { error: upErr } = await supabase.from('delivery_orders').update(patch).eq('id', podOrder.id);
    setBusyId(null);
    if (upErr) {
      setError(upErr.message);
      return;
    }
    setNotice(`Marked ${orderCode(podOrder.id)} Delivered${podReceiver.trim() ? ` (received by ${podReceiver.trim()})` : ''}.`);
    setPodOrder(null);
    await loadData();
  }

  async function submitFailure(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !failOrder) return;
    setBusyId(failOrder.id);
    setError(null);
    const reasonText = failNote.trim() ? `${failReason} — ${failNote.trim()}` : failReason;
    const { error: upErr } = await supabase
      .from('delivery_orders')
      .update({ status: 'failed', failure_reason: reasonText })
      .eq('id', failOrder.id);
    setBusyId(null);
    if (upErr) {
      setError(upErr.message);
      return;
    }
    setNotice(`${orderCode(failOrder.id)} marked Failed: ${reasonText}`);
    setFailOrder(null);
    setFailNote('');
    await loadData();
  }

  async function confirmCodHandover(order: DeliveryOrder) {
    if (!supabase) return;
    setBusyId(order.id);
    setError(null);
    const { error: rpcErr } = await supabase.rpc('mark_cod_handover', { p_order_id: order.id, p_note: 'Received by Accounts' });
    setBusyId(null);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setNotice(`Confirmed COD handover for ${orderCode(order.id)} (${formatINR(order.cod_collected_amount || order.total_amount)}).`);
    await loadData();
  }

  return (
    <>
      <div className="flex flex-col gap-4 lg:h-full lg:min-h-0 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <h1 className="text-2xl font-semibold text-stone-900 inline-flex items-center gap-2">
              <PackageCheck className="w-6 h-6 text-violet-600" />
              Orders &amp; Dispatch
            </h1>
            <p className="text-xs text-stone-500 mt-0.5">
              Bulk &amp; home orders, loading sheets, route filters, WhatsApp updates, crates &amp; COD handovers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSheetDate(today);
                setLoadingSheetOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-medium px-3 py-2"
            >
              <ClipboardList className="w-3.5 h-3.5" /> Loading Sheet
            </button>
            <Link
              to="/delivery-metrics"
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-medium px-3 py-2"
            >
              <Gauge className="w-3.5 h-3.5" /> Metrics
            </Link>
            {canManageDeliveries && (
              <button
                type="button"
                onClick={openNewOrder}
                className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-medium px-3.5 py-2"
              >
                <Plus className="w-3.5 h-3.5" /> New Order
              </button>
            )}
            <button type="button" onClick={loadData} disabled={loading} className="rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-600 p-2" title="Refresh">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* 4 Minimal KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
          <div className="bg-white border border-stone-200/80 rounded-2xl p-4">
            <p className="text-xs text-stone-400">To Pack / Waiting</p>
            <p className="text-2xl font-semibold text-stone-900 mt-1">{kpis.toPack}</p>
            <p className="text-[11px] text-stone-400 mt-0.5">{kpis.cratesPending} crate{kpis.cratesPending === 1 ? '' : 's'} out</p>
          </div>
          <div className="bg-white border border-stone-200/80 rounded-2xl p-4">
            <p className="text-xs text-stone-400">Out for Delivery</p>
            <p className="text-2xl font-semibold text-violet-700 mt-1">{kpis.outNow}</p>
          </div>
          <div className="bg-white border border-stone-200/80 rounded-2xl p-4">
            <p className="text-xs text-stone-400">Delivered Today</p>
            <p className="text-2xl font-semibold text-emerald-700 mt-1">{kpis.deliveredToday}</p>
          </div>
          <div className="bg-white border border-stone-200/80 rounded-2xl p-4">
            <p className="text-xs text-stone-400">COD to Handover</p>
            <p className={`text-2xl font-semibold mt-1 ${kpis.codDueAmount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>{formatINR(kpis.codDueAmount)}</p>
            <p className="text-[11px] text-stone-400 mt-0.5">{kpis.codDueCount} order{kpis.codDueCount === 1 ? '' : 's'}</p>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="inline-flex items-center gap-1 bg-stone-100 p-1 rounded-xl flex-wrap">
            {([['all', 'All'], ['pending', 'Pending'], ['packed', 'Packed'], ['out_for_delivery', 'Out'], ['delivered', 'Delivered'], ['cod_due', `COD Due (${kpis.codDueCount})`]] as const).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setStatusTab(k)} className={`px-3 py-1 rounded-lg text-xs font-medium ${statusTab === k ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'}`}>
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {routeAreas.length > 0 && (
              <select value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)} className="rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700">
                <option value="all">All Routes</option>
                {routeAreas.map((area) => <option key={area} value={area}>{area}</option>)}
              </select>
            )}
            <div className="inline-flex items-center gap-1 bg-stone-100 p-1 rounded-xl text-xs font-medium">
              {([['all', 'All Dates'], ['today', 'Today'], ['upcoming', 'Upcoming']] as const).map(([k, label]) => (
                <button key={k} type="button" onClick={() => setDateScope(k)} className={`px-2.5 py-1 rounded-lg ${dateScope === k ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'}`}>
                  {label}
                </button>
              ))}
            </div>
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
            <div className="bg-white border border-stone-200 rounded-2xl p-8 text-sm text-stone-400">Loading delivery orders...</div>
          ) : filteredOrders.length === 0 ? (
            <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center space-y-3">
              <Truck className="w-8 h-8 text-stone-300 mx-auto" />
              <p className="text-sm text-stone-500">No delivery orders match this view.</p>
              {canManageDeliveries && (
                <button type="button" onClick={openNewOrder} className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-medium px-3.5 py-2">
                  <Plus className="w-3.5 h-3.5" /> Create First Order
                </button>
              )}
            </div>
          ) : (
            filteredOrders.map((o) => {
              const sm = statusMeta[o.status];
              const isBusy = busyId === o.id;
              const isCodPending = o.payment_mode === 'cod' && o.status === 'delivered' && !o.cod_handed_over;
              const cratesDue = Math.max(0, Number(o.crates_out || 0) - Number(o.crates_returned || 0));
              const waUrl = buildWhatsAppUrl(o);

              return (
                <div key={o.id} className="bg-white border border-stone-200/80 rounded-2xl p-5 flex flex-col gap-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-mono text-stone-400">{orderCode(o.id)}</span>
                        <h3 className="text-sm font-semibold text-stone-900">{o.customer_name}</h3>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${sm.style}`}>{sm.label}</span>
                        {o.route_area && <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-sky-50 text-sky-700">{o.route_area}</span>}
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-stone-100 text-stone-700">{paymentLabel[o.payment_mode]}</span>
                        {cratesDue > 0 && <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800">{cratesDue} crate{cratesDue === 1 ? '' : 's'} due</span>}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-500">
                        <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5 text-stone-400" /> {o.delivery_address}</span>
                        {o.customer_phone && <span className="inline-flex items-center gap-1"><Phone className="w-3.5 h-3.5 text-stone-400" /> {o.customer_phone}</span>}
                        <span>{formatShortDate(o.delivery_date)} · {slotLabel[o.delivery_slot]}</span>
                        {o.driver_name && <span>Driver: <strong className="text-stone-700">{o.driver_name}</strong></span>}
                        {o.receiver_name && <span>Received by: <strong className="text-emerald-700">{o.receiver_name}</strong></span>}
                        {o.damaged_pieces > 0 && <span className="text-red-600">{o.damaged_pieces} damaged</span>}
                      </div>
                      {o.failure_reason && <p className="text-xs text-red-700">Failed reason: {o.failure_reason}</p>}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-lg font-semibold text-stone-900">{formatINR(o.total_amount)}</p>
                      {isCodPending && <p className="text-[11px] font-medium text-amber-700">COD handover pending</p>}
                      {o.payment_mode === 'cod' && o.cod_handed_over && <p className="text-[11px] font-medium text-emerald-700">COD handed over ✓</p>}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(o.items ?? []).map((it, idx) => (
                      <span key={idx} className="text-[11px] bg-stone-50 border border-stone-200 rounded-lg px-2 py-0.5 text-stone-700">
                        {it.quantity}× {it.name}
                      </span>
                    ))}
                  </div>

                  <div className="pt-3 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button type="button" onClick={() => setSlipOrder(o)} className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 px-2.5 py-1 text-[11px] font-medium text-stone-700">
                        <Printer className="w-3 h-3" /> Slip
                      </button>
                      {waUrl && (
                        <a href={waUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 text-[11px] font-medium text-emerald-800">
                          <MessageCircle className="w-3 h-3" /> WhatsApp
                        </a>
                      )}
                      {canManageDeliveries && !o.cod_handed_over && o.status !== 'cancelled' && (
                        <button type="button" onClick={() => openEditOrder(o)} className="rounded-lg border border-stone-200 bg-white hover:bg-stone-50 px-2.5 py-1 text-[11px] font-medium text-stone-700">
                          Edit
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {canManageDeliveries && o.status === 'pending' && (
                        <button type="button" disabled={isBusy} onClick={() => updateStatus(o, 'packed')} className="rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white px-3 py-1 text-[11px] font-medium">
                          Mark Packed
                        </button>
                      )}
                      {canManageDeliveries && o.status === 'packed' && (
                        <button type="button" disabled={isBusy} onClick={() => updateStatus(o, 'out_for_delivery')} className="rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white px-3 py-1 text-[11px] font-medium">
                          Dispatch
                        </button>
                      )}
                      {canManageDeliveries && o.status === 'out_for_delivery' && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setFailOrder(o);
                              setFailReason(FAILURE_REASONS[0]);
                              setFailNote('');
                            }}
                            className="rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-50 text-red-700 px-2.5 py-1 text-[11px] font-medium"
                          >
                            Failed
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setPodOrder(o);
                              setPodReceiver(o.receiver_name ?? '');
                              setPodCratesReturned(String(o.crates_out ?? 0));
                              setPodDamaged(String(o.damaged_pieces ?? 0));
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-3 py-1 text-[11px] font-medium"
                          >
                            <Check className="w-3 h-3" /> Mark Delivered
                          </button>
                        </>
                      )}
                      {canManageDeliveries && o.status === 'failed' && (
                        <button type="button" disabled={isBusy} onClick={() => updateStatus(o, 'out_for_delivery')} className="rounded-lg bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white px-3 py-1 text-[11px] font-medium">
                          Retry Dispatch
                        </button>
                      )}
                      {canManageAccounts && isCodPending && (
                        <button type="button" disabled={isBusy} onClick={() => confirmCodHandover(o)} className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white px-3 py-1 text-[11px] font-medium">
                          <Check className="w-3 h-3" /> Confirm COD Handover
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Create / Edit Order Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-xl max-h-[90vh] flex flex-col shadow-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between shrink-0">
              <h2 className="font-semibold text-stone-900">{editingOrder ? `Edit Order ${orderCode(editingOrder.id)}` : 'New Delivery Order'}</h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-stone-400 hover:text-stone-700"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSaveOrder} className="p-5 space-y-3.5 overflow-y-auto flex-1">
              {customers.length > 0 && !editingOrder && (
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Saved B2B Customer (optional)</label>
                  <select value={selectedCustomerId} onChange={(e) => applySavedCustomer(e.target.value)} className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs">
                    <option value="">— Select saved customer or enter manually —</option>
                    {customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.route_area ? ` (${c.route_area})` : ''}</option>)}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Customer / Cafe Name *</label>
                  <input required type="text" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Phone</label>
                  <input type="text" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="10-digit WhatsApp no." className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-700 mb-1">Delivery Address *</label>
                  <input required type="text" value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Route / Area</label>
                  <input type="text" value={routeArea} onChange={(e) => setRouteArea(e.target.value)} placeholder="e.g. North" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Type</label>
                  <select value={orderType} onChange={(e) => setOrderType(e.target.value as DeliveryOrderType)} className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs">
                    <option value="wholesale">Wholesale / B2B</option>
                    <option value="home">Home Delivery</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Date</label>
                  <input type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} className="w-full rounded-lg border border-stone-300 px-2.5 py-2 text-xs" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Slot</label>
                  <select value={deliverySlot} onChange={(e) => setDeliverySlot(e.target.value as DeliverySlot)} className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs">
                    <option value="morning">Morning</option>
                    <option value="afternoon">Afternoon</option>
                    <option value="evening">Evening</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Payment</label>
                  <select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value as DeliveryPaymentMode)} className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs">
                    <option value="cod">COD</option>
                    <option value="upi">UPI</option>
                    <option value="paid">Prepaid</option>
                    <option value="credit">Credit (B2B)</option>
                  </select>
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-stone-700">Order Items</label>
                  <button type="button" onClick={addDraftRow} className="text-xs font-medium text-violet-700 hover:underline inline-flex items-center gap-1"><Plus className="w-3 h-3" /> Add Item</button>
                </div>
                {draftItems.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select value={row.product_id} onChange={(e) => updateDraftRow(idx, { product_id: e.target.value })} className="col-span-6 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs">
                      {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                    <input type="number" min="1" value={row.quantity} onChange={(e) => updateDraftRow(idx, { quantity: e.target.value })} className="col-span-2 rounded-lg border border-stone-300 px-2 py-1.5 text-xs text-right" />
                    <input type="number" min="0" step="any" value={row.unit_price} onChange={(e) => updateDraftRow(idx, { unit_price: e.target.value })} className="col-span-3 rounded-lg border border-stone-300 px-2 py-1.5 text-xs text-right" />
                    <button type="button" onClick={() => setDraftItems((p) => p.filter((_, i) => i !== idx))} className="col-span-1 text-stone-400 hover:text-red-600 flex justify-center"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Driver</label>
                  <input type="text" value={driverName} onChange={(e) => setDriverName(e.target.value)} placeholder="Rajesh" className="w-full rounded-lg border border-stone-300 px-2.5 py-2 text-xs" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Vehicle</label>
                  <input type="text" value={vehicleNote} onChange={(e) => setVehicleNote(e.target.value)} placeholder="Van 1" className="w-full rounded-lg border border-stone-300 px-2.5 py-2 text-xs" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Crates Out</label>
                  <input type="number" min="0" value={cratesOut} onChange={(e) => setCratesOut(e.target.value)} className="w-full rounded-lg border border-stone-300 px-2.5 py-2 text-xs" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Crates Returned</label>
                  <input type="number" min="0" value={cratesReturned} onChange={(e) => setCratesReturned(e.target.value)} className="w-full rounded-lg border border-stone-300 px-2.5 py-2 text-xs" />
                </div>
              </div>
              <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Special instructions (optional)" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-xs" />
              <div className="rounded-xl bg-stone-50 border border-stone-200 px-4 py-2.5 flex items-center justify-between text-xs">
                <span className="text-stone-500">Order Total ({paymentLabel[paymentMode]})</span>
                <span className="text-base font-semibold text-stone-900">{formatINR(draftTotal)}</span>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border border-stone-300 px-4 py-2 text-xs font-medium text-stone-700">Cancel</button>
                <button type="submit" disabled={saving} className="rounded-lg bg-stone-900 hover:bg-stone-800 text-white px-4 py-2 text-xs font-medium disabled:opacity-50">
                  {saving ? 'Saving...' : editingOrder ? 'Save Changes' : 'Create Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Proof of Delivery Modal */}
      {podOrder && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-sm shadow-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h2 className="font-semibold text-stone-900 text-sm">Confirm Delivery — {orderCode(podOrder.id)}</h2>
              <button type="button" onClick={() => setPodOrder(null)} className="text-stone-400 hover:text-stone-700"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={submitPod} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Received By (Name)</label>
                <input type="text" value={podReceiver} onChange={(e) => setPodReceiver(e.target.value)} placeholder="e.g. Store supervisor" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Crates Returned</label>
                  <input type="number" min="0" value={podCratesReturned} onChange={(e) => setPodCratesReturned(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Damaged Pieces</label>
                  <input type="number" min="0" value={podDamaged} onChange={(e) => setPodDamaged(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
              </div>
              {podOrder.payment_mode === 'cod' && (
                <p className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2">
                  COD collected: <strong>{formatINR(podOrder.total_amount)}</strong> (logged for Accounts handover).
                </p>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setPodOrder(null)} className="rounded-lg border border-stone-300 px-3.5 py-2 text-xs font-medium text-stone-700">Cancel</button>
                <button type="submit" disabled={busyId === podOrder.id} className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-medium">Confirm Delivered</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Mandatory Failure Reason Modal */}
      {failOrder && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-sm shadow-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h2 className="font-semibold text-red-900 text-sm">Mark Failed — {orderCode(failOrder.id)}</h2>
              <button type="button" onClick={() => setFailOrder(null)} className="text-stone-400 hover:text-stone-700"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={submitFailure} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Reason *</label>
                <select required value={failReason} onChange={(e) => setFailReason(e.target.value)} className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm">
                  {FAILURE_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
              <input type="text" value={failNote} onChange={(e) => setFailNote(e.target.value)} placeholder="Extra note (optional)" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-xs" />
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setFailOrder(null)} className="rounded-lg border border-stone-300 px-3.5 py-2 text-xs font-medium text-stone-700">Cancel</button>
                <button type="submit" disabled={busyId === failOrder.id} className="rounded-lg bg-red-600 hover:bg-red-700 text-white px-3.5 py-2 text-xs font-medium">Mark Failed</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Batch Loading Sheet & Driver Run Sheet Modal */}
      {loadingSheetOpen && (
        <div className="fixed inset-0 z-50 bg-stone-900/50 flex items-center justify-center p-4 print:static print:bg-white print:p-0 print:block">
          <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-2xl max-h-[90vh] flex flex-col shadow-xl overflow-hidden print:border-0 print:shadow-none print:max-w-none print:max-h-none">
            <div className="px-6 py-4 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2 print:border-stone-300">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-stone-400">Batch Loading &amp; Run Sheet</p>
                <h2 className="text-lg font-semibold text-stone-900">
                  {formatShortDate(sheetDate)} · {sheetSlot === 'all' ? 'All Slots' : slotLabel[sheetSlot]}
                </h2>
              </div>
              <div className="flex items-center gap-2 print:hidden">
                <input type="date" value={sheetDate} onChange={(e) => setSheetDate(e.target.value)} className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs" />
                <select value={sheetSlot} onChange={(e) => setSheetSlot(e.target.value as 'all' | DeliverySlot)} className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs">
                  <option value="all">All Slots</option>
                  <option value="morning">Morning</option>
                  <option value="afternoon">Afternoon</option>
                  <option value="evening">Evening</option>
                </select>
                <button type="button" onClick={() => setLoadingSheetOpen(false)} className="text-stone-400 hover:text-stone-700"><X className="w-5 h-5" /></button>
              </div>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto flex-1 text-xs">
              {loadingSheet.orders.length === 0 ? (
                <p className="text-stone-400 text-center py-8">No pending or packed orders for this date &amp; slot.</p>
              ) : (
                <>
                  <div>
                    <h3 className="font-semibold text-stone-900 mb-2">Total Items to Load ({loadingSheet.totalCrates} crates planned)</h3>
                    <table className="w-full border border-stone-200 rounded-xl overflow-hidden">
                      <thead className="bg-stone-50 text-stone-500">
                        <tr>
                          <th className="px-3 py-2 text-left font-medium">Product</th>
                          <th className="px-3 py-2 text-right font-medium">Needed</th>
                          <th className="px-3 py-2 text-right font-medium">Ready Stock</th>
                          <th className="px-3 py-2 text-right font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {loadingSheet.items.map((row) => {
                          const short = row.needed - row.ready;
                          return (
                            <tr key={row.product_id}>
                              <td className="px-3 py-2 font-medium text-stone-900">{row.name}</td>
                              <td className="px-3 py-2 text-right font-semibold text-stone-900">{row.needed} pcs</td>
                              <td className="px-3 py-2 text-right text-stone-600">{row.ready} pcs</td>
                              <td className="px-3 py-2 text-right">
                                {short > 0 ? (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-100 text-red-800">Short {short}</span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">Ready</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="space-y-3">
                    <h3 className="font-semibold text-stone-900">Driver &amp; Route Run Sheet</h3>
                    {loadingSheet.driverGroups.map(([group, grpOrders]) => (
                      <div key={group} className="border border-stone-200 rounded-xl p-3 space-y-1.5">
                        <p className="font-semibold text-stone-800">{group} ({grpOrders.length} drop{grpOrders.length === 1 ? '' : 's'})</p>
                        {grpOrders.map((o) => (
                          <div key={o.id} className="flex justify-between text-stone-600">
                            <span>{orderCode(o.id)} · {o.customer_name} — {o.delivery_address}</span>
                            <span className="font-medium text-stone-900 whitespace-nowrap ml-2">{formatINR(o.total_amount)} ({paymentLabel[o.payment_mode]})</span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            <div className="px-6 py-3 bg-stone-50 border-t border-stone-200 flex justify-end gap-2 print:hidden">
              <button type="button" onClick={() => setLoadingSheetOpen(false)} className="rounded-lg border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-medium text-stone-700">Close</button>
              <button type="button" onClick={() => window.print()} disabled={loadingSheet.orders.length === 0} className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white px-3.5 py-1.5 text-xs font-medium">
                <Printer className="w-3.5 h-3.5" /> Print Loading Sheet
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Delivery Slip */}
      {slipOrder && (
        <div className="fixed inset-0 z-50 bg-stone-900/50 flex items-center justify-center p-4 print:static print:bg-white print:p-0 print:block">
          <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-md shadow-xl overflow-hidden print:border-0 print:shadow-none print:max-w-none print:rounded-none">
            <div className="p-6 space-y-4">
              <div className="flex items-start justify-between border-b border-stone-200 pb-3">
                <div>
                  <p className="text-xs uppercase tracking-wider text-stone-400">Delivery Challan / Slip</p>
                  <h2 className="text-xl font-semibold text-stone-900">{orderCode(slipOrder.id)}</h2>
                </div>
                <div className="text-right text-xs text-stone-500">
                  <p>{formatShortDate(slipOrder.delivery_date)}</p>
                  <p>{slotLabel[slipOrder.delivery_slot]}</p>
                </div>
              </div>
              <div className="text-xs space-y-1">
                <p className="font-semibold text-stone-900 text-sm">{slipOrder.customer_name}</p>
                <p className="text-stone-600">{slipOrder.delivery_address}{slipOrder.route_area ? ` (${slipOrder.route_area})` : ''}</p>
                {slipOrder.customer_phone && <p className="text-stone-600">Ph: {slipOrder.customer_phone}</p>}
                {slipOrder.driver_name && <p className="text-stone-600">Driver: {slipOrder.driver_name}{slipOrder.vehicle_note ? ` · ${slipOrder.vehicle_note}` : ''}</p>}
                {slipOrder.crates_out > 0 && <p className="text-stone-600">Crates out: {slipOrder.crates_out} · Returned: {slipOrder.crates_returned}</p>}
              </div>
              <table className="w-full text-xs border-t border-b border-stone-200">
                <thead>
                  <tr className="text-stone-500 text-left">
                    <th className="py-2 font-medium">Item</th>
                    <th className="py-2 font-medium text-right">Qty</th>
                    <th className="py-2 font-medium text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {(slipOrder.items ?? []).map((it, idx) => (
                    <tr key={idx}>
                      <td className="py-1.5 text-stone-800">{it.name}</td>
                      <td className="py-1.5 text-right text-stone-700">{it.quantity}</td>
                      <td className="py-1.5 text-right font-medium text-stone-900">{formatINR(it.line_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex items-center justify-between text-sm font-semibold text-stone-900">
                <span>Total ({paymentLabel[slipOrder.payment_mode]})</span>
                <span>{formatINR(slipOrder.total_amount)}</span>
              </div>
              <div className="pt-8 grid grid-cols-2 gap-6 text-[11px] text-stone-500 text-center">
                <div className="border-t border-stone-300 pt-1">Dispatched By</div>
                <div className="border-t border-stone-300 pt-1">Receiver Signature</div>
              </div>
            </div>
            <div className="px-6 py-3 bg-stone-50 border-t border-stone-200 flex justify-end gap-2 print:hidden">
              <button type="button" onClick={() => setSlipOrder(null)} className="rounded-lg border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-medium text-stone-700">Close</button>
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white px-3.5 py-1.5 text-xs font-medium">
                <Printer className="w-3.5 h-3.5" /> Print Slip
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
