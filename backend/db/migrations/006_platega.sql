-- +goose Up
ALTER TABLE orders DROP CONSTRAINT orders_provider_check,
  DROP CONSTRAINT orders_status_check,
  DROP CONSTRAINT orders_analysis_id_sku_key,
  ADD CONSTRAINT orders_provider_check CHECK(provider IN ('fixture','platega')),
  ADD CONSTRAINT orders_status_check CHECK(status IN ('pending','fulfilled','revoked','review','canceled'));
-- A fresh key is allowed after a verified cancellation only.
CREATE UNIQUE INDEX one_live_order ON orders(analysis_id,sku) WHERE status <> 'canceled';

-- Deliberately independent of the deletable account and analysis. No profile,
-- buyer email, account ID, authorization headers or redirect in this ledger.
CREATE TABLE platega_attempts (
  order_id uuid PRIMARY KEY,
  merchant_id uuid NOT NULL,
  amount_minor bigint NOT NULL CHECK(amount_minor>0),
  method int NOT NULL,
  method_name text NOT NULL DEFAULT '',
  transaction_id uuid UNIQUE,
  candidate_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  remote_status text NOT NULL DEFAULT 'CREATING' CHECK(remote_status IN
    ('CREATING','UNKNOWN','PENDING','CONFIRMED','CANCELED','DISPUTED','CHARGEBACKED','PARTIALLY_REFUNDED')),
  revision bigint NOT NULL DEFAULT 0,
  next_check timestamptz,
  checked_at timestamptz
);
CREATE INDEX platega_due ON platega_attempts(next_check) WHERE next_check IS NOT NULL;
CREATE TABLE platega_events (
  event_key text PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES platega_attempts(order_id),
  transaction_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('callback','verified')),
  status text NOT NULL,
  refund_id uuid,
  refund_status text,
  refund_minor bigint CHECK(refund_minor>0),
  deliveries int NOT NULL DEFAULT 1,
  received_at timestamptz NOT NULL DEFAULT now(),
  last_received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX platega_history ON platega_events(order_id, received_at);
CREATE TABLE platega_links (
  order_id uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  redirect text NOT NULL
);

-- +goose Down
-- Refuse to destroy real payment history, including anonymized records.
-- +goose StatementBegin
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM platega_attempts) THEN
   RAISE EXCEPTION 'Cannot revert while Platega records exist';
 END IF;
END $$;
-- +goose StatementEnd
DROP TABLE platega_links, platega_events, platega_attempts;
DROP INDEX one_live_order;
ALTER TABLE orders DROP CONSTRAINT orders_provider_check,
  DROP CONSTRAINT orders_status_check,
  ADD CONSTRAINT orders_provider_check CHECK(provider='fixture'),
  ADD CONSTRAINT orders_status_check CHECK(status IN ('pending','fulfilled','revoked')),
  ADD CONSTRAINT orders_analysis_id_sku_key UNIQUE(analysis_id,sku);
