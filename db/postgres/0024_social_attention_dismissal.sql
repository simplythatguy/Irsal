-- Dismiss an alert while retaining its receipt, provider reconciliation and history.
ALTER TABLE social_deliveries ADD COLUMN attention_dismissed_at timestamptz;
