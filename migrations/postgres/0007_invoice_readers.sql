-- AI providers that can read an invoice photo. Configured from /settings so a
-- provider can be added or switched without a redeploy. At most one row is
-- active at a time; the app enforces that when the active choice changes.
-- The API key is stored as-is: the app must send it, and there is no key
-- management layer here beyond the database itself.

CREATE TABLE IF NOT EXISTS invoice_readers (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  provider text NOT NULL CHECK (provider IN ('deepseek', 'openai-compatible')),
  api_key text NOT NULL,
  -- Provider default when null.
  model text,
  -- Required for 'openai-compatible'; null for 'deepseek', whose endpoint is fixed.
  endpoint text,
  is_active integer NOT NULL DEFAULT 0,
  created_at text NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

-- The active row is looked up on every scan.
CREATE INDEX IF NOT EXISTS idx_invoice_readers_active ON invoice_readers(is_active);
