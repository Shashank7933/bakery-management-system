import { formatINR, type SaleWithItems } from './types';

interface ReceiptPrintProps {
  sale: SaleWithItems;
  bakeryName?: string;
}

/**
 * Hidden on screen during normal browsing, rendered cleanly in 80mm thermal format
 * when window.print() is triggered (see @media print rules in styles/index.css).
 */
export function ThermalReceiptPrint({ sale, bakeryName = 'Bakery Counter' }: ReceiptPrintProps) {
  return (
    <div id="thermal-receipt-print" className="hidden print:block font-mono text-black">
      <div className="text-center border-b border-dashed border-black pb-2 mb-2">
        <p className="text-sm font-semibold">{bakeryName}</p>
        <p className="text-xs">Tax Invoice / Cash Memo</p>
        <p className="text-xs mt-1">Bill #{sale.id}</p>
        <p className="text-xs">{new Date(sale.sold_at).toLocaleString('en-IN')}</p>
        {sale.status === 'voided' && (
          <p className="text-xs font-semibold mt-1 border border-black py-0.5">*** VOIDED ***</p>
        )}
      </div>

      {(sale.customer_name || sale.customer_phone) && (
        <div className="border-b border-dashed border-black pb-2 mb-2 text-xs">
          {sale.customer_name && <p>Customer: {sale.customer_name}</p>}
          {sale.customer_phone && <p>Phone: {sale.customer_phone}</p>}
        </div>
      )}

      <div className="border-b border-dashed border-black pb-2 mb-2">
        <div className="flex justify-between font-semibold text-xs mb-1">
          <span>Item</span>
          <span>Amount</span>
        </div>
        <div className="space-y-1">
          {sale.sale_items.map((item) => (
            <div key={item.id} className="flex justify-between gap-2 text-xs">
              <div className="min-w-0">
                <p className="truncate">{item.products?.name ?? 'Item'}</p>
                <p>
                  {item.quantity} × {formatINR(Number(item.unit_price))}
                </p>
              </div>
              <span className="shrink-0">{formatINR(Number(item.line_total))}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-0.5 text-xs border-b border-dashed border-black pb-2 mb-2">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span>{formatINR(Number(sale.subtotal))}</span>
        </div>
        {Number(sale.discount) > 0 && (
          <div className="flex justify-between">
            <span>Discount{sale.discount_reason ? ` (${sale.discount_reason})` : ''}</span>
            <span>−{formatINR(Number(sale.discount))}</span>
          </div>
        )}
        <div className="flex justify-between font-semibold text-xs pt-1 border-t border-dotted border-black">
          <span>TOTAL</span>
          <span>{formatINR(Number(sale.total_amount))}</span>
        </div>
        <div className="flex justify-between pt-1">
          <span>Paid via</span>
          <span className="uppercase">{sale.payment_method}</span>
        </div>
        {sale.payment_method === 'cash' && sale.amount_received != null && (
          <>
            <div className="flex justify-between">
              <span>Cash Received</span>
              <span>{formatINR(Number(sale.amount_received))}</span>
            </div>
            <div className="flex justify-between font-semibold">
              <span>Change Given</span>
              <span>{formatINR(Number(sale.change_given ?? 0))}</span>
            </div>
          </>
        )}
      </div>

      {sale.status === 'voided' && sale.void_reason && (
        <p className="text-xs mb-2">Void reason: {sale.void_reason}</p>
      )}

      <p className="text-center text-xs pt-1">Thank you for visiting! Freshly baked daily.</p>
    </div>
  );
}
