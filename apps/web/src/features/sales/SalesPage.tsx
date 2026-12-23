import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cookie,
  Croissant,
  Minus,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import type { FinishedStockRow, PaymentMethod, ProductCategory, Sale } from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

interface SaleWithItems extends Sale {
  sale_items: {
    id: number;
    product_id: number;
    quantity: number;
    unit_price: number;
    line_total: number;
    products: { name: string } | null;
  }[];
}

interface CartLine {
  product: FinishedStockRow;
  quantity: number;
}

function formatINR(value: number): string {
  return `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function isToday(iso: string): boolean {
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

const paymentBadge: Record<PaymentMethod, string> = {
  cash: 'bg-emerald-100 text-emerald-800',
  upi: 'bg-indigo-100 text-indigo-800',
  card: 'bg-sky-100 text-sky-800',
};

export function SalesPage() {
  const { canManageSales } = useAuth();
  const [tab, setTab] = useState<'pos' | 'history'>(canManageSales ? 'pos' : 'history');

  const [displayStock, setDisplayStock] = useState<FinishedStockRow[]>([]);
  const [sales, setSales] = useState<SaleWithItems[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ProductCategory>('all');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [discount, setDiscount] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [selectedSaleId, setSelectedSaleId] = useState<number | null>(null);
  const [lastReceipt, setLastReceipt] = useState<SaleWithItems | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [stockRes, salesRes] = await Promise.all([
      supabase
        .from('finished_stock')
        .select('product_id, name, category, selling_price, yield_pieces, produced_pieces, sold_pieces, on_display')
        .order('category')
        .order('name'),
      supabase
        .from('sales')
        .select(
          'id, customer_name, customer_phone, payment_method, subtotal, discount, total_amount, sold_at, sold_by, sale_items(id, product_id, quantity, unit_price, line_total, products(name))',
        )
        .order('sold_at', { ascending: false })
        .limit(100),
    ]);

    const firstError = stockRes.error || salesRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      setDisplayStock((stockRes.data ?? []) as FinishedStockRow[]);
      const saleList = (salesRes.data ?? []) as unknown as SaleWithItems[];
      setSales(saleList);
      setSelectedSaleId((prev) => prev ?? saleList[0]?.id ?? null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return displayStock.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [displayStock, categoryFilter, search]);

  const cartSubtotal = useMemo(
    () =>
      cart.reduce(
        (sum, line) => sum + Number(line.product.selling_price ?? 0) * line.quantity,
        0,
      ),
    [cart],
  );
  const parsedDiscount = Math.max(0, Number(discount) || 0);
  const cartTotal = Math.max(0, cartSubtotal - parsedDiscount);

  const stats = useMemo(() => {
    let todayRevenue = 0;
    let todayBills = 0;
    let todayPieces = 0;
    const byPayment: Record<PaymentMethod, number> = { cash: 0, upi: 0, card: 0 };

    for (const s of sales) {
      if (isToday(s.sold_at)) {
        todayRevenue += Number(s.total_amount);
        todayBills++;
        todayPieces += s.sale_items.reduce((sum, i) => sum + Number(i.quantity), 0);
        byPayment[s.payment_method] += Number(s.total_amount);
      }
    }
    const onDisplayTotal = displayStock.reduce(
      (sum, row) => sum + Math.max(0, Number(row.on_display)),
      0,
    );
    return { todayRevenue, todayBills, todayPieces, byPayment, onDisplayTotal };
  }, [sales, displayStock]);

  function addToCart(product: FinishedStockRow) {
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
            ? { ...l, quantity: l.quantity + 1 }
            : l,
        );
      }
      return [...prev, { product, quantity: 1 }];
    });
  }

  function updateCartQty(productId: number, delta: number) {
    setCart((prev) =>
      prev
        .map((l) =>
          l.product.product_id === productId
            ? { ...l, quantity: l.quantity + delta }
            : l,
        )
        .filter((l) => l.quantity > 0),
    );
  }

  async function handleCompleteSale() {
    if (!supabase || cart.length === 0) return;
    if (parsedDiscount > cartSubtotal) {
      setError('Discount cannot exceed subtotal.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setNotice(null);

    const payload = cart.map((l) => ({
      product_id: l.product.product_id,
      quantity: l.quantity,
    }));

    const { data: saleId, error: rpcError } = await supabase.rpc('record_sale', {
      p_items: payload,
      p_payment_method: paymentMethod,
      p_discount: parsedDiscount,
      p_customer_name: customerName.trim() || null,
      p_customer_phone: customerPhone.trim() || null,
    });

    setSubmitting(false);

    if (rpcError) {
      setError(rpcError.message);
      return;
    }

    const receipt: SaleWithItems = {
      id: typeof saleId === 'number' ? saleId : 0,
      customer_name: customerName.trim() || null,
      customer_phone: customerPhone.trim() || null,
      payment_method: paymentMethod,
      subtotal: cartSubtotal,
      discount: parsedDiscount,
      total_amount: cartTotal,
      sold_at: new Date().toISOString(),
      sold_by: null,
      sale_items: cart.map((l, idx) => ({
        id: idx,
        sale_id: typeof saleId === 'number' ? saleId : 0,
        product_id: l.product.product_id,
        quantity: l.quantity,
        unit_price: Number(l.product.selling_price ?? 0),
        line_total: Number(l.product.selling_price ?? 0) * l.quantity,
        products: { name: l.product.name },
      })),
    };

    setLastReceipt(receipt);
    setCart([]);
    setDiscount('');
    setCustomerName('');
    setCustomerPhone('');
    setNotice(`Sale #${receipt.id} completed (${formatINR(receipt.total_amount)} via ${paymentMethod.toUpperCase()}).`);
    await loadData();
  }

  const selectedSale = useMemo(
    () => sales.find((s) => s.id === selectedSaleId) ?? null,
    [sales, selectedSaleId],
  );

  return (
    <div className="flex flex-col gap-5 lg:h-full lg:min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">Counter Sales &amp; Billing</h1>
          <p className="text-sm text-stone-500 mt-0.5">
            Fast POS billing, live counter display stock, and daily sales history.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {canManageSales && (
            <div className="inline-flex rounded-lg border border-stone-200 bg-white p-1">
              <button
                type="button"
                onClick={() => setTab('pos')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  tab === 'pos' ? 'bg-bakery-100 text-bakery-900' : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Billing / POS
              </button>
              <button
                type="button"
                onClick={() => setTab('history')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  tab === 'history' ? 'bg-bakery-100 text-bakery-900' : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Sales History ({sales.length})
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-700 text-sm font-medium px-3 py-2"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Sales Today</p>
          <p className="text-2xl font-semibold text-emerald-700 mt-1">{formatINR(stats.todayRevenue)}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Bills Today</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{stats.todayBills}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">Pieces Sold Today</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{stats.todayPieces}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <p className="text-xs text-stone-500">On Display Stock</p>
          <p className="text-2xl font-semibold text-bakery-700 mt-1">{stats.onDisplayTotal} pcs</p>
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

      {tab === 'pos' && canManageSales ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
          {/* Left: Clickable Product Display Cards */}
          <div className="lg:col-span-7 flex flex-col gap-3 lg:min-h-0 lg:h-full overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="inline-flex rounded-lg border border-stone-200 bg-white p-1">
                {(['all', 'bread', 'biscuit'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCategoryFilter(c)}
                    className={`px-3 py-1 rounded-md text-xs font-medium capitalize transition-colors ${
                      categoryFilter === c ? 'bg-bakery-100 text-bakery-900' : 'text-stone-600'
                    }`}
                  >
                    {c === 'all' ? 'All' : c === 'bread' ? 'Breads' : 'Biscuits'}
                  </button>
                ))}
              </div>

              <div className="relative flex-1 sm:max-w-xs">
                <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search item..."
                  className="w-full rounded-lg border border-stone-300 bg-white pl-9 pr-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto pr-1 pb-2">
              {loading ? (
                <div className="bg-white border border-stone-200 rounded-xl p-8 text-sm text-stone-500">
                  Loading display counter...
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {filteredProducts.map((p) => {
                    const isBread = p.category === 'bread';
                    const Icon = isBread ? Croissant : Cookie;
                    const inCart = cart.find((c) => c.product.product_id === p.product_id)?.quantity ?? 0;
                    const displayQty = Number(p.on_display);
                    return (
                      <button
                        key={p.product_id}
                        type="button"
                        onClick={() => addToCart(p)}
                        className={`text-left rounded-2xl border p-3.5 flex flex-col justify-between gap-2.5 transition-all ${
                          inCart > 0
                            ? 'bg-bakery-50 border-bakery-500 ring-2 ring-bakery-500/20'
                            : 'bg-white border-stone-200 hover:border-bakery-400'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                              isBread ? 'bg-bakery-100 text-bakery-700' : 'bg-violet-100 text-violet-700'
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

                        <div>
                          <p className="font-semibold text-sm text-stone-900 line-clamp-2">{p.name}</p>
                          <p className="text-xs text-stone-500 mt-0.5 capitalize">{p.category}</p>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-stone-100 text-xs">
                          <span className="font-semibold text-stone-900">
                            {p.selling_price !== null ? formatINR(Number(p.selling_price)) : 'No price'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full font-medium whitespace-nowrap ${
                              displayQty > 0
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-stone-100 text-stone-500'
                            }`}
                          >
                            {displayQty > 0 ? `${displayQty} left` : '0 left'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right: Current Bill / Cart */}
          <div className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
            <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between shrink-0">
              <span className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
                <ShoppingCart className="w-4 h-4 text-bakery-600" />
                Current Bill ({cart.reduce((s, l) => s + l.quantity, 0)} pcs)
              </span>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="text-xs text-red-600 hover:underline font-medium"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {cart.length === 0 ? (
                lastReceipt ? (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="font-semibold text-sm text-emerald-900">Bill #{lastReceipt.id} Saved</p>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1 rounded-lg bg-white border border-emerald-300 px-2.5 py-1 text-xs font-medium text-emerald-900"
                      >
                        <Printer className="w-3.5 h-3.5" /> Print
                      </button>
                    </div>
                    <ul className="space-y-1 text-xs text-emerald-950">
                      {lastReceipt.sale_items.map((i) => (
                        <li key={i.id} className="flex justify-between">
                          <span>{i.products?.name} × {i.quantity}</span>
                          <span>{formatINR(i.line_total)}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="pt-2 border-t border-emerald-200 flex justify-between text-sm font-semibold text-emerald-950">
                      <span>Total ({lastReceipt.payment_method.toUpperCase()})</span>
                      <span>{formatINR(lastReceipt.total_amount)}</span>
                    </div>
                  </div>
                ) : (
                  <div className="py-12 text-center text-sm text-stone-500">
                    Tap any bread or cookie card on the left to add items to the customer&apos;s bill.
                  </div>
                )
              ) : (
                cart.map((line) => (
                  <div
                    key={line.product.product_id}
                    className="flex items-center justify-between gap-2 bg-stone-50 rounded-xl p-3"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-sm text-stone-900 truncate">{line.product.name}</p>
                      <p className="text-xs text-stone-500">
                        {formatINR(Number(line.product.selling_price ?? 0))} each
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateCartQty(line.product.product_id, -1)}
                        className="w-7 h-7 rounded-lg border border-stone-300 bg-white flex items-center justify-center text-stone-700 hover:bg-stone-100"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-7 text-center text-sm font-semibold text-stone-900">
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(line.product.product_id, 1)}
                        className="w-7 h-7 rounded-lg border border-stone-300 bg-white flex items-center justify-center text-stone-700 hover:bg-stone-100"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateCartQty(line.product.product_id, -line.quantity)}
                        className="p-1.5 text-stone-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}

              {cart.length > 0 && (
                <div className="space-y-3 pt-2 border-t border-stone-200">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Customer (optional)"
                      className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-bakery-500"
                    />
                    <input
                      type="text"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="Phone (optional)"
                      className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-bakery-500"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {(['cash', 'upi', 'card'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPaymentMethod(m)}
                        className={`py-2 rounded-lg text-xs font-semibold uppercase border transition-colors ${
                          paymentMethod === m
                            ? 'bg-bakery-600 border-bakery-600 text-white'
                            : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-50'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-stone-200 bg-stone-50 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between text-xs text-stone-600">
                <span>Subtotal</span>
                <span>{formatINR(cartSubtotal)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 text-xs text-stone-600">
                <label htmlFor="sale-discount">Discount (₹)</label>
                <input
                  id="sale-discount"
                  type="number"
                  min="0"
                  step="any"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  placeholder="0"
                  className="w-24 text-right rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-bakery-500"
                />
              </div>
              <div className="flex items-center justify-between text-base font-semibold text-stone-900 pt-1 border-t border-stone-200">
                <span>Total</span>
                <span>{formatINR(cartTotal)}</span>
              </div>
              <button
                type="button"
                disabled={cart.length === 0 || submitting}
                onClick={handleCompleteSale}
                className="w-full rounded-xl bg-bakery-600 hover:bg-bakery-700 disabled:opacity-45 text-white font-semibold text-sm py-2.5 transition-colors"
              >
                {submitting ? 'Completing Sale...' : `Complete Sale · ${formatINR(cartTotal)}`}
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Sales History Tab */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
          <div className="lg:col-span-7 bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 lg:h-full overflow-hidden">
            <div className="px-5 py-3.5 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <span className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
                <Receipt className="w-4 h-4 text-bakery-600" />
                Sales Bills ({sales.length})
              </span>
              <div className="flex gap-2 text-xs">
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-medium">
                  Cash {formatINR(stats.byPayment.cash)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-medium">
                  UPI {formatINR(stats.byPayment.upi)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 font-medium">
                  Card {formatINR(stats.byPayment.card)}
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {loading ? (
                <div className="p-6 text-sm text-stone-500">Loading sales history...</div>
              ) : sales.length === 0 ? (
                <div className="p-8 text-center text-sm text-stone-500">
                  No sales recorded yet. Use <strong>Billing / POS</strong> to ring up the first customer bill.
                </div>
              ) : (
                sales.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedSaleId(s.id)}
                    className={`w-full text-left px-5 py-3.5 flex items-center justify-between gap-3 transition-colors ${
                      selectedSaleId === s.id ? 'bg-bakery-50' : 'hover:bg-stone-50'
                    }`}
                  >
                    <div>
                      <p className="font-medium text-sm text-stone-900">
                        Bill #{s.id}
                        {s.customer_name ? ` · ${s.customer_name}` : ''}
                      </p>
                      <p className="text-xs text-stone-500 mt-0.5">
                        {new Date(s.sold_at).toLocaleString()} ·{' '}
                        {s.sale_items.reduce((sum, i) => sum + Number(i.quantity), 0)} pcs
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase ${paymentBadge[s.payment_method]}`}>
                        {s.payment_method}
                      </span>
                      <span className="font-semibold text-sm text-stone-900">
                        {formatINR(Number(s.total_amount))}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl p-5 lg:overflow-y-auto">
            {!selectedSale ? (
              <div className="py-12 text-center text-sm text-stone-500">
                Select a bill to inspect its receipt items.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h2 className="text-lg font-semibold text-stone-900">Bill #{selectedSale.id}</h2>
                    <p className="text-xs text-stone-500 mt-0.5">
                      {new Date(selectedSale.sold_at).toLocaleString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print
                  </button>
                </div>

                {(selectedSale.customer_name || selectedSale.customer_phone) && (
                  <div className="bg-stone-50 rounded-xl p-3 text-xs text-stone-700">
                    <p className="font-medium text-stone-900">{selectedSale.customer_name || 'Walk-in customer'}</p>
                    {selectedSale.customer_phone && <p className="mt-0.5">{selectedSale.customer_phone}</p>}
                  </div>
                )}

                <ul className="divide-y divide-stone-100 border border-stone-200 rounded-xl">
                  {selectedSale.sale_items.map((item) => (
                    <li key={item.id} className="px-3.5 py-2.5 flex items-center justify-between text-sm">
                      <div>
                        <p className="font-medium text-stone-900">{item.products?.name ?? 'Product'}</p>
                        <p className="text-xs text-stone-500">
                          {item.quantity} × {formatINR(Number(item.unit_price))}
                        </p>
                      </div>
                      <span className="font-medium text-stone-900">{formatINR(Number(item.line_total))}</span>
                    </li>
                  ))}
                </ul>

                <div className="space-y-1.5 text-sm pt-2 border-t border-stone-200">
                  <div className="flex justify-between text-stone-600">
                    <span>Subtotal</span>
                    <span>{formatINR(Number(selectedSale.subtotal))}</span>
                  </div>
                  {Number(selectedSale.discount) > 0 && (
                    <div className="flex justify-between text-stone-600">
                      <span>Discount</span>
                      <span>−{formatINR(Number(selectedSale.discount))}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-semibold text-base text-stone-900 pt-1">
                    <span>Total ({selectedSale.payment_method.toUpperCase()})</span>
                    <span>{formatINR(Number(selectedSale.total_amount))}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
