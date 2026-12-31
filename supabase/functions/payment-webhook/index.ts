// Supabase Edge Function stub: payment-webhook
// Purpose: Receive signed gateway webhooks (Razorpay / Stripe / PhonePe / Paytm),
//          verify the HMAC signature on the RAW request body, and update
//          `public.payment_transactions` idempotently using service_role.
//
// Required server secrets (set via `supabase secrets set ...`, never VITE_*):
//   PAYMENT_WEBHOOK_SECRET (e.g. RAZORPAY_WEBHOOK_SECRET or STRIPE_WEBHOOK_SECRET)
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//
// Deploy later with --no-verify-jwt (gateways send their own HMAC header, not Supabase JWT):
//   supabase functions deploy payment-webhook --no-verify-jwt

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Read raw body BEFORE parsing JSON so HMAC verification matches exact bytes.
  const _rawBody = await req.text();

  // TODO(payments):
  // 1. Verify HMAC signature header using Web Crypto (`crypto.subtle.verify`, constant-time):
  //    - Razorpay: `x-razorpay-signature` (HMAC-SHA256 of rawBody with RAZORPAY_WEBHOOK_SECRET)
  //    - Stripe:   `stripe-signature`
  // 2. Reject invalid signatures immediately with HTTP 401.
  // 3. Parse event JSON and handle idempotently by `provider_payment_id` / `provider_order_id`.
  // 4. Never overwrite terminal `captured` / `refunded` states with older events.
  // 5. Update `public.payment_transactions` (masked metadata only — NO PAN/CVV).
  // 6. Return HTTP 200 promptly so the gateway stops retrying.

  void _rawBody;
  return new Response(
    JSON.stringify({ error: 'Payment webhook handler not configured yet.' }),
    { status: 501, headers: { 'Content-Type': 'application/json' } },
  );
});
