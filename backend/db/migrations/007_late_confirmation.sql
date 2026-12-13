-- +goose Up
-- Platega explicitly allows a late CONFIRMED after CANCELED. If the buyer
-- already started a new attempt, both receipts must be kept. Entitlements
-- retain the single analysis_id key and are transferred only after a refund.
DROP INDEX one_live_order;
CREATE UNIQUE INDEX one_fixture_order ON orders(analysis_id,sku) WHERE provider='fixture';
CREATE UNIQUE INDEX one_pending_platega ON orders(analysis_id,sku) WHERE provider='platega' AND status='pending';

-- +goose Down
-- Refuses rollback if multiple settled receipts exist for one analysis.
DROP INDEX one_pending_platega;
DROP INDEX one_fixture_order;
CREATE UNIQUE INDEX one_live_order ON orders(analysis_id,sku) WHERE status <> 'canceled';
