import type { FinishedStockRow, PaymentMethod, Sale } from '@bakery/shared';

export interface SaleWithItems extends Sale {
  sale_items: {
    id: number;
    product_id: number;
    quantity: number;
    unit_price: number;
    line_total: number;
    products: { name: string } | null;
  }[];
}

export interface CartLine {
  product: FinishedStockRow;
  quantity: number;
}

export type DiscountMode = 'amount' | 'percent';

export interface ParkedBill {
  id: string;
  label: string;
  parkedAt: string;
  cart: CartLine[];
  discountMode: DiscountMode;
  discountValue: string;
  discountReason: string;
  customerName: string;
  customerPhone: string;
  paymentMethod: PaymentMethod;
}

export const PAYMENT_BADGE: Record<PaymentMethod, string> = {
  cash: 'bg-emerald-100 text-emerald-800',
  upi: 'bg-indigo-100 text-indigo-800',
  card: 'bg-sky-100 text-sky-800',
};

export function formatINR(value: number): string {
  return `₹${Number(value).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function toLocalDateKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function buildWhatsAppUrl(sale: SaleWithItems): string {
  const lines: string[] = [
    `*Bakery Bill #${sale.id}*`,
    new Date(sale.sold_at).toLocaleString('en-IN'),
    '------------------------',
  ];

  for (const item of sale.sale_items) {
    lines.push(
      `${item.products?.name ?? 'Item'} × ${item.quantity} = ${formatINR(Number(item.line_total))}`,
    );
  }

  lines.push('------------------------');
  lines.push(`Subtotal: ${formatINR(Number(sale.subtotal))}`);
  if (Number(sale.discount) > 0) {
    const reason = sale.discount_reason ? ` (${sale.discount_reason})` : '';
    lines.push(`Discount${reason}: -${formatINR(Number(sale.discount))}`);
  }
  lines.push(`*Total: ${formatINR(Number(sale.total_amount))}*`);
  lines.push(`Paid via: ${sale.payment_method.toUpperCase()}`);
  if (sale.payment_method === 'cash' && sale.amount_received != null) {
    lines.push(`Cash received: ${formatINR(Number(sale.amount_received))}`);
    lines.push(`Change returned: ${formatINR(Number(sale.change_given ?? 0))}`);
  }
  if (sale.status === 'voided') {
    lines.push(`*STATUS: VOIDED (${sale.void_reason ?? 'cancelled'})*`);
  }
  lines.push('Thank you for visiting!');

  const rawDigits = (sale.customer_phone ?? '').replace(/\D/g, '');
  const phone = rawDigits.length === 10 ? `91${rawDigits}` : rawDigits;
  const encoded = encodeURIComponent(lines.join('\n'));
  return phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}
