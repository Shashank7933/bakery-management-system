/**
 * Provider-agnostic payment gateway contract.
 * Keeps POS, Delivery, and Accounts code decoupled from Razorpay / Stripe / PhonePe / Paytm.
 *
 * Security rule:
 * - Client apps only initiate orders and render checkout UI.
 * - Order amounts, HMAC signatures, captures, and refunds MUST be verified server-side
 *   in Supabase Edge Functions (see `supabase/functions/payment-webhook`).
 */

export type PaymentProvider = 'manual' | 'razorpay' | 'stripe' | 'phonepe' | 'paytm';

export type PaymentGatewayMethod =
  | 'cash'
  | 'upi'
  | 'card'
  | 'netbanking'
  | 'wallet'
  | 'credit';

export type PaymentTransactionStatus =
  | 'created'
  | 'pending'
  | 'authorized'
  | 'captured'
  | 'failed'
  | 'refunded'
  | 'partially_refunded';

export interface PaymentTransaction {
  id: number;
  sale_id: number | null;
  delivery_order_id: number | null;
  provider: PaymentProvider;
  method: PaymentGatewayMethod;
  amount: number;
  currency: string;
  status: PaymentTransactionStatus;
  provider_order_id: string | null;
  provider_payment_id: string | null;
  idempotency_key: string | null;
  refund_amount: number;
  failure_code: string | null;
  failure_reason: string | null;
  metadata: Record<string, unknown>;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreatePaymentOrderInput {
  amountInMinorUnits: number; // paise for INR (₹1 = 100)
  currency?: 'INR';
  saleId?: number;
  deliveryOrderId?: number;
  methodHint?: PaymentGatewayMethod;
  idempotencyKey: string;
  customerName?: string;
  customerPhone?: string;
}

export interface CreatePaymentOrderResult {
  provider: PaymentProvider;
  providerOrderId: string;
  amountInMinorUnits: number;
  currency: string;
  checkoutPayload: Record<string, unknown>;
}

export interface VerifyPaymentInput {
  provider: PaymentProvider;
  providerOrderId: string;
  providerPaymentId: string;
  providerSignature?: string;
}

export interface VerifyPaymentResult {
  verified: boolean;
  status: PaymentTransactionStatus;
  transactionId?: number;
  error?: string;
}

export interface RefundPaymentInput {
  transactionId: number;
  amountInMinorUnits?: number; // omit for full refund
  reason: string;
  idempotencyKey: string;
}

export interface PaymentGatewayAdapter {
  readonly provider: PaymentProvider;
  createOrder(input: CreatePaymentOrderInput): Promise<CreatePaymentOrderResult>;
  verifyPayment(input: VerifyPaymentInput): Promise<VerifyPaymentResult>;
  refundPayment?(input: RefundPaymentInput): Promise<{ ok: boolean; error?: string }>;
}

export const PAYMENT_PROVIDERS: Record<
  PaymentProvider,
  { label: string; supportsUpi: boolean; supportsCards: boolean; supportsRefunds: boolean }
> = {
  manual: {
    label: 'Manual (Cash / External UPI / Card)',
    supportsUpi: true,
    supportsCards: true,
    supportsRefunds: false,
  },
  razorpay: {
    label: 'Razorpay',
    supportsUpi: true,
    supportsCards: true,
    supportsRefunds: true,
  },
  stripe: {
    label: 'Stripe',
    supportsUpi: false,
    supportsCards: true,
    supportsRefunds: true,
  },
  phonepe: {
    label: 'PhonePe Business',
    supportsUpi: true,
    supportsCards: true,
    supportsRefunds: true,
  },
  paytm: {
    label: 'Paytm Business',
    supportsUpi: true,
    supportsCards: true,
    supportsRefunds: true,
  },
};

export function isLiveGateway(provider: PaymentProvider): boolean {
  return provider !== 'manual';
}

export function resolvePaymentProvider(raw?: string | null): PaymentProvider {
  const normalized = (raw ?? '').trim().toLowerCase();
  if (
    normalized === 'razorpay' ||
    normalized === 'stripe' ||
    normalized === 'phonepe' ||
    normalized === 'paytm'
  ) {
    return normalized;
  }
  return 'manual';
}

export function toMinorUnits(amountRupees: number): number {
  return Math.round(Number(amountRupees) * 100);
}

export function fromMinorUnits(amountMinor: number): number {
  return Number(amountMinor) / 100;
}

export function generateIdempotencyKey(prefix: 'sale' | 'dlv' | 'ref', id: number | string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${id}_${Date.now()}_${rand}`;
}
