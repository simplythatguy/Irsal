-- Keep immutable publication receipts when a user removes a deleted post from view.
ALTER TABLE social_deliveries DROP CONSTRAINT social_deliveries_status_check;
ALTER TABLE social_deliveries ADD CONSTRAINT social_deliveries_status_check
  CHECK (status IN ('queued','submitting','scheduled','publishing','retrying','published',
    'inbox','failed','unconfirmed','cancelling','cancelled','deleting','deleted'));
ALTER TABLE social_deliveries
  ADD COLUMN hidden_at timestamptz,
  ADD COLUMN deletion_source text CHECK (deletion_source IN ('platform','user')),
  ADD COLUMN delete_request_id text,
  ADD COLUMN delete_requested_at timestamptz,
  ADD COLUMN delete_submitted_at timestamptz;
CREATE INDEX social_deliveries_management_sync ON social_deliveries(next_attempt_at)
  WHERE status IN ('published','deleting') AND hidden_at IS NULL;
