-- +goose Up
ALTER TABLE analyses ADD CONSTRAINT analysis_owner UNIQUE(id,user_id);
CREATE TABLE orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 analysis_id uuid NOT NULL,
 sku text NOT NULL CHECK(sku='LIFE_REPORT'),
 provider text NOT NULL CHECK(provider='fixture'),
 currency text NOT NULL CHECK(currency='RUB'),
 amount_minor bigint NOT NULL CHECK(amount_minor>0),
 idempotency_key uuid NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','fulfilled','revoked')),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY (analysis_id,user_id) REFERENCES analyses(id,user_id) ON DELETE CASCADE,
 UNIQUE(user_id,idempotency_key),
 UNIQUE(analysis_id,sku),
 UNIQUE(id,user_id,analysis_id)
);
CREATE TABLE payment_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 order_id uuid NOT NULL REFERENCES orders ON DELETE CASCADE,
 event_key text NOT NULL UNIQUE,
 received_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL CHECK(status IN ('demo_confirmed','demo_revoked'))
);
CREATE INDEX events_by_order ON payment_events(order_id);
CREATE TABLE entitlements (
 order_id uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 analysis_id uuid NOT NULL UNIQUE,
 granted_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz,
 FOREIGN KEY(order_id,user_id,analysis_id) REFERENCES orders(id,user_id,analysis_id) ON DELETE CASCADE
);
CREATE INDEX rights_owner ON entitlements(user_id);
-- +goose Down
DROP TABLE entitlements, payment_events, orders;
ALTER TABLE analyses DROP CONSTRAINT analysis_owner;
