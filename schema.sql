-- ISLAND.LY — Cloudflare D1 schema
-- Apply with:  npx wrangler d1 execute island-ly-leads --remote --file=./schema.sql
-- (or --local while developing)

CREATE TABLE IF NOT EXISTS leads (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL,             -- offer | request | contact
  name       TEXT NOT NULL DEFAULT '',
  email      TEXT NOT NULL DEFAULT '',
  phone      TEXT NOT NULL DEFAULT '',
  country    TEXT NOT NULL DEFAULT '',
  subject    TEXT NOT NULL DEFAULT '',
  reference  TEXT NOT NULL DEFAULT '',  -- island reference, if the enquiry names one
  payload    TEXT NOT NULL,             -- full submission as JSON
  user_agent TEXT NOT NULL DEFAULT '',
  page_url   TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'new',   -- new | in-review | approved | rejected | archived
  notes      TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_leads_kind_created ON leads (kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_status ON leads (status);
CREATE INDEX IF NOT EXISTS idx_leads_email ON leads (email);

-- Optional: a plain table for newsletter/brief subscribers, kept separate from leads.
CREATE TABLE IF NOT EXISTS subscribers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  email      TEXT NOT NULL UNIQUE,
  source     TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
