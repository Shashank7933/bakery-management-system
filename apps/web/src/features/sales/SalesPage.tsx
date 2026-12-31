import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Cookie,
  Croissant,
  MessageCircle,
  Minus,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShoppingCart,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { FinishedStockRow, PaymentMethod, ProductCategory } from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { supabase } from '@/lib/supabase';
import { CashClosingTab } from './CashClosingTab';
import { ThermalReceiptPrint } from './ReceiptPrint';
import { SalesHistoryTab } from './SalesHistoryTab';
import {
  buildWhatsAppUrl,
  formatINR,
  type CartLine,
  type DiscountMode,
  type ParkedBill,
  type SaleWithItems,
} from './types';

const PARKED_STORAGE_KEY = 'bakery_pos_parked_bills_v1';
const QUICK_CASH_NOTES = [100, 200, 500, 2000];

function loadParkedBills(): ParkedBill[] {
  try {
    const raw = localStorage.getItem(PARKED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function SalesPage() {
  const { canManageSales } = useAuth();
  const [tab, setTab] = useState<'pos' | 'history' | 'closing'>(
    canManageSales ? 'pos' : 'history',
  );

  const [displayStock, setDisplayStock] = useState<FinishedStockRow[]>([]);
  const [sales, setSales] = useState<SaleWithItems[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ProductCategory>('all');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [parkedBills, setParkedBills] = useState<ParkedBill[]>(loadParkedBills);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [cashReceived, setCashReceived] = useState('');

  const [discountMode, setDiscountMode] = useState<DiscountMode>('amount');
  const [discountValue, setDiscountValue] = useState('');
  const [discountReason, setDiscountReason] = useState('');

  const [showCustomer, setShowCustomer] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<SaleWithItems | null>(null);
  const [printTarget, setPrintTarget] = useState<SaleWithItems | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(PARKED_STORAGE_KEY, JSON.stringify(parkedBills));
    } catch {
      // ignore quota errors
    }
  }, [parkedBills]);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [stockRes, salesRes] = await Promise.all([
      supabase
        .from('finished_stock')
        .select(
          'product_id, name, category, selling_price, yield_pieces, produced_pieces, sold_pieces, on_display',
        )
        .order('category')
        .order('name'),
      supabase
        .from('sales')
        .select(
          'id, customer_name, customer_phone, payment_method, subtotal, discount, discount_reason, total_amount, amount_received, change_given, status, void_reason, voided_at, voided_by, sold_at, sold_by, sale_items(id, product_id, quantity, unit_price, line_total, products(name))',
        )
        .order('sold_at', { ascending: false })
        .limit(250),
    ]);

    const firstError = stockRes.error || salesRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      setDisplayStock((stockRes.data ?? []) as FinishedStockRow[]);
      setSales((salesRes.data ?? []) as unknown as SaleWithItems[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const debouncedSearch = useDebouncedValue(search, 160);
  const submitInFlightRef = useRef(false);

  const filteredProducts = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return displayStock.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [displayStock, categoryFilter, debouncedSearch]);

  const onDisplayTotal = useMemo(
    () => displayStock.reduce((sum, row) => sum + Math.max(0, Number(row.on_display)), 0),
    [displayStock],
  );

  const cartPieces = useMemo(() => cart.reduce((s, l) => s + l.quantity, 0), [cart]);
  const cartSubtotal = useMemo(
    () =>
      cart.reduce((sum, line) => sum + Number(line.product.selling_price ?? 0) * line.quantity, 0),
    [cart],
  );

  const rawDiscountNum = Math.max(0, Number(discountValue) || 0);
  const parsedDiscount =
    discountMode === 'percent'
      ? Math.min(cartSubtotal, Math.round(cartSubtotal * Math.min(rawDiscountNum, 100)) / 100)
      : Math.min(cartSubtotal, rawDiscountNum);
  const cartTotal = Math.max(0, Math.round((cartSubtotal - parsedDiscount) * 100) / 100);

  const hasCashInput = paymentMethod === 'cash' && cashReceived.trim() !== '';
  const parsedCashReceived = hasCashInput ? Math.max(0, Number(cashReceived) || 0) : null;
  const changeDue =
    parsedCashReceived !== null ? Math.round((parsedCashReceived - cartTotal) * 100) / 100 : 0;
  const cashIsShort = parsedCashReceived !== null && parsedCashReceived < cartTotal;

  const overDisplayItems = useMemo(
    () =>
      cart.filter((line) => {
        const live = displayStock.find((d) => d.product_id === line.product.product_id);
        const available = Number(live?.on_display ?? line.product.on_display ?? 0);
        return line.quantity > available;
      }),
    [cart, displayStock],
  );

  function addToCart(product: FinishedStockRow, qty = 1) {
    if (product.selling_price === null) {
      setError(`"${product.name}" has no selling price set yet.`);
      return;
    }
    setError(null);
    setLastReceipt(null);
    setCart((prev) => {
      const existing = prev.find((l) => l.product.product_id === product.product_id);
      if (existing) {
        return prev.map((l) =>
          l.product.product_id === product.product_id
            ? { ...l, quantity: l.quantity + qty }
            : l,
        );
      }
      return [...prev, { product, quantity: qty }];
    });
  }

  function updateCartQty(productId: number, delta: number) {
    setCart((prev) =>
      prev
        .map((l) =>
          l.product.product_id === productId ? { ...l, quantity: l.quantity + delta } : l,
        )
        .filter((l) => l.quantity > 0),
    );
  }

  function setCartQtyDirect(productId: number, raw: string) {
    if (raw === '') {
      setCart((prev) =>
        prev.map((l) => (l.product.product_id === productId ? { ...l, quantity: 0 } : l)),
      );
      return;
    }
    const parsed = Math.max(0, Math.floor(Number(raw) || 0));
    setCart((prev) =>
      prev.map((l) => (l.product.product_id === productId ? { ...l, quantity: parsed } : l)),
    );
  }

  function resetBillForm() {
    setCart([]);
    setDiscountMode('amount');
    setDiscountValue('');
    setDiscountReason('');
    setCashReceived('');
    setCustomerName('');
    setCustomerPhone('');
    setShowCustomer(false);
    setPaymentMethod('cash');
  }

  function handleParkBill() {
    if (cart.length === 0) return;
    const label = customerName.trim() || `Bill (${cartPieces} pcs)`;
    const parked: ParkedBill = {
      id: `${Date.now()}`,
      label,
      parkedAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      cart,
      discountMode,
      discountValue,
      discountReason,
      customerName,
      customerPhone,
      paymentMethod,
    };
    setParkedBills((prev) => [parked, ...prev]);
    resetBillForm();
    setNotice(`Parked "${label}". Resume anytime from the Parked strip.`);
  }

  function handleResumeBill(id: string) {
    const target = parkedBills.find((b) => b.id === id);
    if (!target) return;
    if (cart.length > 0) {
      handleParkBill();
    }
    setCart(target.cart);
    setDiscountMode(target.discountMode);
    setDiscountValue(target.discountValue);
    setDiscountReason(target.discountReason);
    setCustomerName(target.customerName);
    setCustomerPhone(target.customerPhone);
    setShowCustomer(Boolean(target.customerName || target.customerPhone));
    setPaymentMethod(target.paymentMethod);
    setLastReceipt(null);
    setParkedBills((prev) => prev.filter((b) => b.id !== id));
  }

  function handlePrintSale(sale: SaleWithItems) {
    setPrintTarget(sale);
    setTimeout(() => {
      window.print();
    }, 60);
  }

  async function handleCompleteSale() {
    if (!supabase || submitInFlightRef.current) return;
    const activeLines = cart.filter((l) => l.quantity > 0);
    if (activeLines.length === 0) {
      setError('Add at least one item with quantity greater than 0.');
      return;
    }
    if (cashIsShort) {
      setError('Cash received is less than the bill total.');
      return;
    }

    submitInFlightRef.current = true;
    setSubmitting(true);
    setError(null);
    setNotice(null);

    const payload = activeLines.map((l) => ({
      product_id: l.product.product_id,
      quantity: l.quantity,
    }));

    const { data: saleId, error: rpcError } = await supabase.rpc('record_sale', {
      p_items: payload,
      p_payment_method: paymentMethod,
      p_discount: parsedDiscount,
      p_customer_name: customerName.trim() || null,
      p_customer_phone: customerPhone.trim() || null,
      p_discount_reason: parsedDiscount > 0 ? discountReason.trim() || null : null,
      p_amount_received: paymentMethod === 'cash' ? parsedCashReceived : null,
    });

    submitInFlightRef.current = false;
    setSubmitting(false);

    if (rpcError) {
      setError(rpcError.message);
      return;
    }

    const receiptId = typeof saleId === 'number' ? saleId : 0;
    const receipt: SaleWithItems = {
      id: receiptId,
      customer_name: customerName.trim() || null,
      customer_phone: customerPhone.trim() || null,
      payment_method: paymentMethod,
      subtotal: cartSubtotal,
      discount: parsedDiscount,
      discount_reason: parsedDiscount > 0 ? discountReason.trim() || null : null,
      total_amount: cartTotal,
      amount_received: paymentMethod === 'cash' ? parsedCashReceived : null,
      change_given: paymentMethod === 'cash' && parsedCashReceived !== null ? Math.max(0, changeDue) : 0,
      status: 'completed',
      sold_at: new Date().toISOString(),
      sold_by: null,
      sale_items: activeLines.map((l, idx) => ({
        id: idx,
        product_id: l.product.product_id,
        quantity: l.quantity,
        unit_price: Number(l.product.selling_price ?? 0),
        line_total: Number(l.product.selling_price ?? 0) * l.quantity,
        products: { name: l.product.name },
      })),
    };

    setLastReceipt(receipt);
    setPrintTarget(receipt);
    resetBillForm();
    setNotice(
      `Bill #${receipt.id} saved (${formatINR(receipt.total_amount)} via ${paymentMethod.toUpperCase()}).`,
    );
    await loadData();
  }

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && filteredProducts.length > 0) {
      e.preventDefault();
      addToCart(filteredProducts[0]);
      setSearch('');
    }
  }

  const activePrintSale = printTarget ?? lastReceipt;

  return (
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-xl font-semibold text-stone-900">Counter Sales &amp; Billing</h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Fast billing, printable 80mm receipts, WhatsApp sharing, voids &amp; daily cash closing.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-stone-200 bg-white p-1">
            {canManageSales && (
              <button
                type="button"
                onClick={() => setTab('pos')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  tab === 'pos'
                    ? 'bg-bakery-100 text-bakery-900'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Billing / POS
                {parkedBills.length > 0 && (
                  <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-semibold">
                    {parkedBills.length}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                tab === 'history'
                  ? 'bg-bakery-100 text-bakery-900'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              History &amp; Summary ({sales.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('closing')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                tab === 'closing'
                  ? 'bg-bakery-100 text-bakery-900'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Cash Closing
            </button>
          </div>

          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            title="Refresh"
            className="inline-flex items-center justify-center rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-700 p-2"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {notice && (
        <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2 text-xs text-emerald-900 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-800 hover:underline font-medium"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2 text-xs text-red-800 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button type="button" onClick={() => setError(null)} className="text-red-700 hover:underline">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {tab === 'pos' && canManageSales ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
          {/* LEFT: Clean Full-Height Product Grid */}
          <div className="lg:col-span-7 flex flex-col gap-3 lg:min-h-0 lg:h-full overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="inline-flex rounded-lg border border-stone-200 bg-white p-1">
                {(['all', 'bread', 'biscuit'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCategoryFilter(c)}
                    className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                      categoryFilter === c
                        ? 'bg-bakery-100 text-bakery-900'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {c === 'all' ? 'All' : c === 'bread' ? 'Breads' : 'Biscuits'}
                  </button>
                ))}
              </div>

              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Search item (press Enter to add)..."
                  className="w-full rounded-lg border border-stone-300 bg-white pl-9 pr-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
                />
              </div>
            </div>

            {parkedBills.length > 0 && (
              <div className="shrink-0 flex flex-wrap items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                <span className="text-xs font-medium text-amber-900">Parked:</span>
                {parkedBills.map((pb) => (
                  <div
                    key={pb.id}
                    className="inline-flex items-center gap-1.5 bg-white border border-amber-300 rounded-lg px-2 py-1 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => handleResumeBill(pb.id)}
                      className="inline-flex items-center gap-1 font-medium text-amber-950 hover:text-bakery-700"
                    >
                      <PlayCircle className="w-3.5 h-3.5 text-amber-700" />
                      {pb.label} ({pb.parkedAt})
                    </button>
                    <button
                      type="button"
                      onClick={() => setParkedBills((prev) => prev.filter((b) => b.id !== pb.id))}
                      className="text-stone-400 hover:text-red-600"
                      title="Discard parked bill"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex-1 overflow-y-auto pr-1 pb-2">
              {loading ? (
                <div className="bg-white border border-stone-200 rounded-xl p-8 text-sm text-stone-500">
                  Loading counter display...
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="bg-white border border-stone-200 rounded-xl p-8 text-center text-sm text-stone-500">
                  No matching products found.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
                  {filteredProducts.map((p) => {
                    const isBread = p.category === 'bread';
                    const Icon = isBread ? Croissant : Cookie;
                    const inCart =
                      cart.find((c) => c.product.product_id === p.product_id)?.quantity ?? 0;
                    const displayQty = Number(p.on_display);
                    return (
                      <button
                        key={p.product_id}
                        type="button"
                        onClick={() => addToCart(p)}
                        className={`text-left rounded-2xl border p-3 flex flex-col justify-between gap-2 transition-colors active:scale-[0.98] ${
                          inCart > 0
                            ? 'bg-bakery-50 border-bakery-500 ring-2 ring-bakery-500/20'
                            : 'bg-white border-stone-200 hover:border-bakery-400'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div
                            className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                              isBread
                                ? 'bg-bakery-100 text-bakery-700'
                                : 'bg-raised text-ink-secondary'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </div>
                          {inCart > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-bakery-600 text-white">
                              ×{inCart}
                            </span>
                          )}
                        </div>

                        <p className="font-semibold text-[13px] leading-snug text-stone-900 line-clamp-2">
                          {p.name}
                        </p>

                        <div className="flex items-center justify-between pt-1.5 border-t border-stone-100 text-xs">
                          <span className="font-semibold text-stone-900">
                            {p.selling_price !== null ? formatINR(Number(p.selling_price)) : '—'}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded-full font-medium whitespace-nowrap ${
                              displayQty <= 0
                                ? 'bg-red-100 text-red-700'
                                : displayQty <= 5
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {displayQty <= 0 ? '0 left' : `${displayQty} left`}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT: Clean Live Bill & Fast Checkout */}
          <div className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
            {/* Cart Header */}
            <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between gap-2 shrink-0">
              <span className="font-semibold text-sm text-stone-900 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                <ShoppingCart className="w-4 h-4 text-bakery-600 shrink-0" />
                Bill
                {cartPieces > 0 && (
                  <span className="text-xs font-medium text-stone-500">({cartPieces} pcs)</span>
                )}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowCustomer((prev) => !prev)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                    showCustomer || customerName || customerPhone
                      ? 'bg-bakery-100 text-bakery-900'
                      : 'text-stone-600 hover:bg-stone-100'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Customer
                </button>
                {cart.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={handleParkBill}
                      title="Hold / park this bill for later"
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-amber-800 hover:bg-amber-50"
                    >
                      <PauseCircle className="w-3.5 h-3.5" />
                      Hold
                    </button>
                    <button
                      type="button"
                      onClick={resetBillForm}
                      className="text-xs text-red-600 hover:underline font-medium"
                    >
                      Clear
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Optional Collapsible Customer Details */}
            {showCustomer && (
              <div className="px-4 py-2.5 bg-stone-50 border-b border-stone-200 grid grid-cols-2 gap-2 shrink-0">
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Customer name"
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-bakery-500"
                />
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Phone (for WhatsApp)"
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-bakery-500"
                />
              </div>
            )}

            {/* Cart Body */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
              {cart.length === 0 ? (
                lastReceipt ? (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm text-emerald-900">
                          Bill #{lastReceipt.id} Completed
                        </p>
                        <p className="text-xs text-emerald-700">
                          Paid via {lastReceipt.payment_method.toUpperCase()}
                          {lastReceipt.payment_method === 'cash' &&
                            lastReceipt.amount_received != null &&
                            ` · Change ${formatINR(Number(lastReceipt.change_given ?? 0))}`}
                        </p>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => handlePrintSale(lastReceipt)}
                          className="inline-flex items-center gap-1 rounded-lg bg-white border border-emerald-300 px-2.5 py-1 text-xs font-medium text-emerald-900 hover:bg-emerald-100"
                        >
                          <Printer className="w-3.5 h-3.5" /> Print
                        </button>
                        <a
                          href={buildWhatsAppUrl(lastReceipt)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white"
                        >
                          <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                        </a>
                      </div>
                    </div>

                    <ul className="space-y-1 text-xs text-emerald-950 border-t border-emerald-200 pt-2">
                      {lastReceipt.sale_items.map((i) => (
                        <li key={i.id} className="flex justify-between">
                          <span>
                            {i.products?.name} × {i.quantity}
                          </span>
                          <span>{formatINR(i.line_total)}</span>
                        </li>
                      ))}
                    </ul>

                    <div className="pt-2 border-t border-emerald-200 flex justify-between text-sm font-semibold text-emerald-950">
                      <span>Total</span>
                      <span>{formatINR(lastReceipt.total_amount)}</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setLastReceipt(null)}
                      className="w-full rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 py-1.5 text-xs font-semibold text-emerald-900"
                    >
                      Start New Bill
                    </button>
                  </div>
                ) : (
                  <div className="py-12 text-center text-sm text-stone-400">
                    Tap any product card or search + press <strong>Enter</strong> to start billing.
                  </div>
                )
              ) : (
                <>
                  {overDisplayItems.length > 0 && (
                    <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-xs text-amber-900">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                      <span>
                        Exceeds logged display stock:{' '}
                        <strong>{overDisplayItems.map((i) => i.product.name).join(', ')}</strong>. You
                        can still complete the sale if fresh stock wasn&apos;t logged yet.
                      </span>
                    </div>
                  )}

                  {cart.map((line) => (
                    <div
                      key={line.product.product_id}
                      className="bg-stone-50 border border-stone-200/80 rounded-xl px-3 py-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium text-sm text-stone-900 truncate">
                            {line.product.name}
                          </p>
                          <p className="text-xs text-stone-500">
                            {formatINR(Number(line.product.selling_price ?? 0))} each
                          </p>
                        </div>
                        <span className="font-semibold text-sm text-stone-900 shrink-0">
                          {formatINR(Number(line.product.selling_price ?? 0) * line.quantity)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => updateCartQty(line.product.product_id, -1)}
                            className="w-7 h-7 rounded-lg border border-stone-300 bg-white flex items-center justify-center text-stone-700 hover:bg-stone-100"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <input
                            type="number"
                            min="1"
                            value={line.quantity === 0 ? '' : line.quantity}
                            onChange={(e) =>
                              setCartQtyDirect(line.product.product_id, e.target.value)
                            }
                            aria-label={`${line.product.name} quantity`}
                            className="w-12 h-7 text-center rounded-lg border border-stone-300 bg-white text-xs font-semibold text-stone-900 focus:outline-none focus:ring-2 focus:ring-bakery-500"
                          />
                          <button
                            type="button"
                            onClick={() => updateCartQty(line.product.product_id, 1)}
                            className="w-7 h-7 rounded-lg border border-stone-300 bg-white flex items-center justify-center text-stone-700 hover:bg-stone-100"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => updateCartQty(line.product.product_id, 5)}
                            className="px-1.5 h-7 rounded-lg border border-stone-200 bg-white text-xs font-semibold text-stone-600 hover:bg-stone-100"
                          >
                            +5
                          </button>
                          <button
                            type="button"
                            onClick={() => updateCartQty(line.product.product_id, 10)}
                            className="px-1.5 h-7 rounded-lg border border-stone-200 bg-white text-xs font-semibold text-stone-600 hover:bg-stone-100"
                          >
                            +10
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setCart((prev) =>
                              prev.filter((l) => l.product.product_id !== line.product.product_id),
                            )
                          }
                          className="p-1 text-stone-400 hover:text-red-600"
                          title="Remove item"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>

            {/* Fixed Checkout Footer */}
            <div className="p-3.5 border-t border-stone-200 bg-stone-50 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between text-xs text-stone-600">
                <span>Subtotal</span>
                <span className="font-medium text-stone-900">{formatINR(cartSubtotal)}</span>
              </div>

              {/* Flexible Discount */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs text-stone-600">
                  <div className="flex items-center gap-1.5">
                    <span>Discount</span>
                    <div className="inline-flex rounded border border-stone-300 bg-white overflow-hidden text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setDiscountMode('amount')}
                        className={`px-1.5 py-0.5 ${
                          discountMode === 'amount' ? 'bg-bakery-600 text-white' : 'text-stone-600'
                        }`}
                      >
                        ₹
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiscountMode('percent')}
                        className={`px-1.5 py-0.5 ${
                          discountMode === 'percent' ? 'bg-bakery-600 text-white' : 'text-stone-600'
                        }`}
                      >
                        %
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setDiscountMode('percent');
                        setDiscountValue('5');
                      }}
                      className="px-1.5 py-0.5 rounded bg-white border border-stone-200 text-xs text-stone-600 hover:bg-stone-100"
                    >
                      5%
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDiscountMode('percent');
                        setDiscountValue('10');
                      }}
                      className="px-1.5 py-0.5 rounded bg-white border border-stone-200 text-xs text-stone-600 hover:bg-stone-100"
                    >
                      10%
                    </button>
                  </div>

                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    placeholder="0"
                    className="w-20 text-right rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-bakery-500"
                  />
                </div>
                {parsedDiscount > 0 && (
                  <input
                    type="text"
                    value={discountReason}
                    onChange={(e) => setDiscountReason(e.target.value)}
                    placeholder="Discount reason (optional, e.g. Regular customer)"
                    className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-bakery-500"
                  />
                )}
              </div>

              {/* Payment Mode */}
              <div className="grid grid-cols-3 gap-1.5">
                {(['cash', 'upi', 'card'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setPaymentMethod(m);
                      if (m !== 'cash') setCashReceived('');
                    }}
                    className={`py-1.5 rounded-lg text-xs font-medium border transition-colors ledger-press ${
                      paymentMethod === m
                        ? 'bg-accent border-accent text-white'
                        : 'bg-surface border-line-strong text-ink-secondary hover:bg-raised hover:text-ink'
                    }`}
                  >
                    {m === 'upi' ? 'UPI' : m === 'cash' ? 'Cash' : 'Card'}
                  </button>
                ))}
              </div>

              {/* Cash Received & Change Calculator */}
              {paymentMethod === 'cash' && cart.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-stone-600">Cash Received (₹)</span>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={cashReceived}
                      onChange={(e) => setCashReceived(e.target.value)}
                      placeholder={String(cartTotal)}
                      className="w-24 text-right rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-bakery-500"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setCashReceived(String(cartTotal))}
                      className="px-2 py-0.5 rounded bg-white border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                    >
                      Exact
                    </button>
                    {QUICK_CASH_NOTES.map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setCashReceived(String(n))}
                        className="px-2 py-0.5 rounded bg-white border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                      >
                        ₹{n}
                      </button>
                    ))}
                    {hasCashInput && (
                      <span
                        className={`ml-auto text-xs font-semibold ${
                          cashIsShort ? 'text-red-600' : 'text-emerald-700'
                        }`}
                      >
                        {cashIsShort
                          ? `Short ${formatINR(Math.abs(changeDue))}`
                          : `Change ${formatINR(changeDue)}`}
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between text-base font-semibold text-stone-900 pt-1.5 border-t border-stone-200">
                <span>Total</span>
                <span>{formatINR(cartTotal)}</span>
              </div>

              <button
                type="button"
                disabled={cartPieces === 0 || submitting || cashIsShort}
                onClick={handleCompleteSale}
                className="w-full rounded-xl bg-bakery-600 hover:bg-bakery-700 disabled:opacity-45 text-white font-semibold text-sm py-2.5 transition-colors"
              >
                {submitting ? 'Saving Bill...' : `Complete Sale · ${formatINR(cartTotal)}`}
              </button>
            </div>
          </div>
        </div>
      ) : tab === 'closing' ? (
        <CashClosingTab
          sales={sales}
          canManageSales={canManageSales}
          onNotice={(msg) => {
            setError(null);
            setNotice(msg);
          }}
          onError={(msg) => setError(msg)}
        />
      ) : (
        <SalesHistoryTab
          sales={sales}
          loading={loading}
          onDisplayTotal={onDisplayTotal}
          canManageSales={canManageSales}
          onPrintSale={handlePrintSale}
          onReload={loadData}
          onNotice={(msg) => {
            setError(null);
            setNotice(msg);
          }}
          onError={(msg) => setError(msg)}
        />
      )}

      {/* Hidden 80mm thermal receipt rendered only when printing */}
      {activePrintSale && <ThermalReceiptPrint sale={activePrintSale} />}
    </div>
  );
}
