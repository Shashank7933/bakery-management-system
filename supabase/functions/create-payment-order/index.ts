// Supabase Edge Function stub: create-payment-order
// Purpose: Create a gateway order (Razorpay / Stripe / PhonePe / Paytm) server-side
//          using the authoritative amount from PostgreSQL — NEVER trust client totals.
//
// Required server secrets (set via `supabase secrets set ...`, never VITE_*):
//   PAYMENT_PROVIDER=razorpay | stripe | phonepe | paytm
//   RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET  (or STRIPE_SECRET_KEY)
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//
// Deploy later with:
//   supabase functions deploy create-payment-order

export interface CreateOrderPayload {
  saleId?: number;
  deliveryOrderId?: number;
  methodHint?: 'upi' | 'card' | 'netbanking' | 'wallet';
  idempotencyKey: string;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // TODO(payments):
  // 1. Verify caller's Supabase JWT from Authorization header.
  // 2. Check role permission (sales / delivery / accounts / admin / owner).
  // 3. Read authoritative amount from `sales` or `delivery_orders` using service_role.
  // 4. Reject duplicate `idempotencyKey` by returning the existing `payment_transactions` row.
  // 5. Call the configured gateway REST API to create the order.
  // 6. Insert row into `public.payment_transactions` with status = 'created'.
  // 7. Return { provider, providerOrderId, amountInMinorUnits, currency, publicKey }.

  return new Response(
    JSON.stringify({
      error: 'Payment gateway not configured yet. Set PAYMENT_PROVIDER and gateway secrets before enabling.',
    }),
    { status: 501, headers: { 'Content-Type': 'application/json' } },
  );
});
