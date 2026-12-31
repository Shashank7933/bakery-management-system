# Payment Gateway Integration Guide

This project is **pre-wired for real payment gateways** (Razorpay, PhonePe Business, Paytm Business, or Stripe) while keeping today's fast manual workflow (`cash` / external `UPI` / `card` / `credit`) intact.

## What Is Already Prepared

| Layer | Location | Status |
| --- | --- | --- |
| **Database ledger** | `public.payment_transactions` ([migration](../../supabase/migrations/20261231_payment_gateway_readiness.sql)) | Live on Supabase — RLS enabled, `SELECT` restricted to Admin/Owner/Accounts/Sales/Delivery, **all client writes revoked** (`service_role` only). |
| **Shared TypeScript contract** | [`packages/shared/src/payments/index.ts`](../../packages/shared/src/payments/index.ts) | Provider-agnostic `PaymentGatewayAdapter`, types, `toMinorUnits`/`fromMinorUnits` helpers, `generateIdempotencyKey`, `PAYMENT_PROVIDERS`. |
| **Order creation Edge Function stub** | [`supabase/functions/create-payment-order/index.ts`](../../supabase/functions/create-payment-order/index.ts) | Server-side amount lookup & idempotency checklist (`501` until secrets configured). |
| **Webhook Edge Function stub** | [`supabase/functions/payment-webhook/index.ts`](../../supabase/functions/payment-webhook/index.ts) | Raw-body HMAC verification & idempotent status transition checklist (`501` until secrets configured). |
| **Env templates** | `.env.example`, `apps/web/.env.example` | Public client placeholders documented; secret keys strictly marked **server-only**. |

## Recommended Order When Going Live

1. **Choose a provider** (for India bakery UPI + cards: **Razorpay** or **PhonePe Business**).
2. **Set server-only secrets in Supabase** (NEVER prefix secrets with `VITE_` or `EXPO_PUBLIC_`):
   ```bash
   supabase secrets set PAYMENT_PROVIDER=razorpay \
     RAZORPAY_KEY_ID=rzp_live_xxx \
     RAZORPAY_KEY_SECRET=xxx \
     PAYMENT_WEBHOOK_SECRET=xxx
   ```
3. **Set public client key in hosting (Vercel):**
   - `VITE_PAYMENT_PROVIDER=razorpay`
   - `VITE_RAZORPAY_KEY_ID=rzp_live_xxx` *(public key only — safe in browser)*
4. **Implement & deploy Edge Functions:**
   - `supabase functions deploy create-payment-order`
   - `supabase functions deploy payment-webhook --no-verify-jwt`
5. **Register webhook URL** in your gateway dashboard (`https://<PROJECT_REF>.supabase.co/functions/v1/payment-webhook`) for `payment.authorized`, `payment.captured`, `payment.failed`, and `refund.processed`.
6. **Test end-to-end in Sandbox / Test Mode** first:
   - Duplicate checkout click (must return existing order via `idempotency_key`, no double charge)
   - Failed UPI / cancelled checkout (sale stays unpaid / not captured)
   - Tampered client callback (webhook signature must be the source of truth)
   - Partial & full refund reconciliation with Accounts P&L

## Security Rules (Non-Negotiable)
- **Never** trust a client-reported `amount`, `status: 'captured'`, or redirect query param.
- **Never** store raw card PAN, CVV, OTP, or gateway secrets in PostgreSQL or browser code.
- **Always** verify webhook signatures against the **raw** request body using constant-time HMAC verification.
- **Always** keep `payment_transactions` write-locked to `service_role`.
