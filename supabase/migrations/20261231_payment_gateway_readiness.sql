-- Payment gateway readiness: server-managed ledger for Razorpay / Stripe / PhonePe / Paytm.
-- Safe to apply before connecting any live gateway credentials.
-- Never store raw card PAN, CVV, or secrets in this table.

CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id                  bigserial PRIMARY KEY,
  sale_id             bigint REFERENCES public.sales(id) ON DELETE SET NULL,
  delivery_order_id   bigint REFERENCES public.delivery_orders(id) ON DELETE SET NULL,
  provider            text NOT NULL DEFAULT 'manual'
                        CHECK (provider IN ('manual', 'razorpay', 'stripe', 'phonepe', 'paytm')),
  method              text NOT NULL
                        CHECK (method IN ('cash', 'upi', 'card', 'netbanking', 'wallet', 'credit')),
  amount              numeric(12,2) NOT NULL CHECK (amount >= 0),
  currency            text NOT NULL DEFAULT 'INR' CHECK (char_length(currency) = 3),
  status              text NOT NULL DEFAULT 'created'
                        CHECK (status IN ('created', 'pending', 'authorized', 'captured', 'failed', 'refunded', 'partially_refunded')),
  provider_order_id   text,
  provider_payment_id text,
  provider_signature  text,
  idempotency_key     text UNIQUE,
  refund_amount       numeric(12,2) NOT NULL DEFAULT 0 CHECK (refund_amount >= 0 AND refund_amount <= amount),
  failure_code        text,
  failure_reason      text,
  metadata            jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_tx_sale_id ON public.payment_transactions (sale_id);
CREATE INDEX IF NOT EXISTS idx_payment_tx_delivery_order_id ON public.payment_transactions (delivery_order_id);
CREATE INDEX IF NOT EXISTS idx_payment_tx_created_by ON public.payment_transactions (created_by);
CREATE INDEX IF NOT EXISTS idx_payment_tx_provider_order_id ON public.payment_transactions (provider_order_id);
CREATE INDEX IF NOT EXISTS idx_payment_tx_provider_payment_id ON public.payment_transactions (provider_payment_id);
CREATE INDEX IF NOT EXISTS idx_payment_tx_status_created_at ON public.payment_transactions (status, created_at DESC);

CREATE OR REPLACE FUNCTION public.set_payment_tx_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_payment_tx_updated_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_payment_tx_updated_at ON public.payment_transactions;
CREATE TRIGGER trg_payment_tx_updated_at
  BEFORE UPDATE ON public.payment_transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_payment_tx_updated_at();

ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.payment_transactions FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS payment_tx_read_authorized ON public.payment_transactions;
CREATE POLICY payment_tx_read_authorized
  ON public.payment_transactions
  FOR SELECT
  TO authenticated
  USING (
    (SELECT public.is_admin_or_owner())
    OR (SELECT public.can_manage_accounts())
    OR (SELECT public.can_manage_sales())
    OR (SELECT public.can_manage_deliveries())
  );

COMMENT ON TABLE public.payment_transactions IS
  'Server-managed ledger of manual and gateway payment attempts (Razorpay/Stripe/PhonePe/Paytm). Writes restricted to service_role Edge Functions after webhook/signature verification. Never store raw card PAN/CVV.';
