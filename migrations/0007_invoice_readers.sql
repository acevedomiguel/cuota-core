-- AI providers that can read an invoice photo. Configured from /settings so a
-- provider can be added or switched without a redeploy. At most one row is
-- active at a time; the app enforces that when the active choice changes.
-- The API key is stored as-is: the app must send it, and there is no key
-- management layer here beyond the database itself.

CREATE TABLE IF NOT EXISTS invoice_readers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('deepseek', 'openai-compatible')),
  api_key TEXT NOT NULL,
  -- Provider default when null.
  model TEXT,
  -- Required for 'openai-compatible'; null for 'deepseek', whose endpoint is fixed.
  endpoint TEXT,
  is_active INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The active row is looked up on every scan.
CREATE INDEX IF NOT EXISTS idx_invoice_readers_active ON invoice_readers(is_active);
