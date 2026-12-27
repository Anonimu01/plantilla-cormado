-- Multi-colmado foundation (PostgreSQL / PGlite compatible)
-- IMPORTANT: This migration is intentionally NOT auto-executed yet.
-- It must be enabled only together with tenant-scoped authentication and every
-- tenant-scoped query in server.js. Applying columns alone is not sufficient
-- to activate multi-tenancy safely.
--
-- Existing rows are assigned to the exact legacy business identified by the
-- existing settings. Ambiguous pre-existing business records cause a hard stop.

BEGIN;

-- One-time in-database snapshots preserve the original records before tenant IDs
-- are assigned. They are intentionally retained after migration for recovery.
CREATE TABLE IF NOT EXISTS multi_colmado_backup_users AS SELECT * FROM users;
CREATE TABLE IF NOT EXISTS multi_colmado_backup_products AS SELECT * FROM products;
CREATE TABLE IF NOT EXISTS multi_colmado_backup_orders AS SELECT * FROM orders;
CREATE TABLE IF NOT EXISTS multi_colmado_backup_invoices AS SELECT * FROM invoices;
CREATE TABLE IF NOT EXISTS multi_colmado_backup_inventory_counts AS SELECT * FROM inventory_counts;
CREATE TABLE IF NOT EXISTS multi_colmado_backup_cash_closings AS SELECT * FROM cash_closings;
CREATE TABLE IF NOT EXISTS multi_colmado_backup_settings AS SELECT * FROM settings;

CREATE TABLE IF NOT EXISTS businesses (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  published BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  phone TEXT NOT NULL DEFAULT '',
  whatsapp TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  rnc TEXT NOT NULL DEFAULT '',
  brand_color TEXT NOT NULL DEFAULT '#123c2c',
  theme_mode TEXT NOT NULL DEFAULT 'light',
  logo_url TEXT NOT NULL DEFAULT '',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Create the original business from current settings only on a fresh database.
INSERT INTO businesses (name,slug,published,phone,whatsapp,address,rnc,brand_color,theme_mode)
SELECT
  COALESCE((SELECT value #>> '{}' FROM settings WHERE key='businessName'),'Mi Colmado'),
  COALESCE((SELECT NULLIF(value #>> '{}','') FROM settings WHERE key='businessSlug'),'mi-colmado'),
  COALESCE((SELECT (value #>> '{}')::boolean FROM settings WHERE key='catalogPublished'),TRUE),
  COALESCE((SELECT value #>> '{}' FROM settings WHERE key='phone'),''),
  COALESCE((SELECT value #>> '{}' FROM settings WHERE key='whatsapp'),''),
  COALESCE((SELECT value #>> '{}' FROM settings WHERE key='address'),''),
  COALESCE((SELECT value #>> '{}' FROM settings WHERE key='rnc'),''),
  COALESCE((SELECT value #>> '{}' FROM settings WHERE key='brandColor'),'#123c2c'),
  COALESCE((SELECT value #>> '{}' FROM settings WHERE key='themeMode'),'light')
WHERE NOT EXISTS (SELECT 1 FROM businesses)
ON CONFLICT (slug) DO NOTHING;

CREATE TEMP TABLE IF NOT EXISTS migration_legacy_business (id BIGINT PRIMARY KEY) ON COMMIT DROP;
TRUNCATE migration_legacy_business;
INSERT INTO migration_legacy_business(id)
SELECT id FROM businesses
WHERE slug=COALESCE((SELECT NULLIF(value #>> '{}','') FROM settings WHERE key='businessSlug'),'mi-colmado')
LIMIT 1;

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS logo_url TEXT NOT NULL DEFAULT '';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE businesses SET is_default=TRUE WHERE id=(SELECT id FROM businesses ORDER BY created_at,id LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM businesses WHERE is_default=TRUE);

ALTER TABLE users ADD COLUMN IF NOT EXISTS business_id BIGINT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS business_id BIGINT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS business_id BIGINT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS business_id BIGINT;
ALTER TABLE inventory_counts ADD COLUMN IF NOT EXISTS business_id BIGINT;
ALTER TABLE cash_closings ADD COLUMN IF NOT EXISTS business_id BIGINT;

-- Preserve every existing row and its primary key; only assign its tenant.
UPDATE users SET business_id=(SELECT id FROM migration_legacy_business) WHERE business_id IS NULL;
UPDATE products SET business_id=(SELECT id FROM migration_legacy_business) WHERE business_id IS NULL;
UPDATE orders SET business_id=(SELECT id FROM migration_legacy_business) WHERE business_id IS NULL;
UPDATE invoices SET business_id=(SELECT id FROM migration_legacy_business) WHERE business_id IS NULL;
UPDATE inventory_counts SET business_id=(SELECT id FROM migration_legacy_business) WHERE business_id IS NULL;
UPDATE cash_closings SET business_id=(SELECT id FROM migration_legacy_business) WHERE business_id IS NULL;

ALTER TABLE users ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE products ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE orders ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE invoices ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE inventory_counts ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE cash_closings ALTER COLUMN business_id SET NOT NULL;

ALTER TABLE users ALTER COLUMN business_id SET DEFAULT NULLIF(current_setting('app.business_id', true), '')::bigint;
ALTER TABLE products ALTER COLUMN business_id SET DEFAULT NULLIF(current_setting('app.business_id', true), '')::bigint;
ALTER TABLE orders ALTER COLUMN business_id SET DEFAULT NULLIF(current_setting('app.business_id', true), '')::bigint;
ALTER TABLE invoices ALTER COLUMN business_id SET DEFAULT NULLIF(current_setting('app.business_id', true), '')::bigint;
ALTER TABLE inventory_counts ALTER COLUMN business_id SET DEFAULT NULLIF(current_setting('app.business_id', true), '')::bigint;
ALTER TABLE cash_closings ALTER COLUMN business_id SET DEFAULT NULLIF(current_setting('app.business_id', true), '')::bigint;

-- Row-level security below provides tenant access control; legacy IDs are preserved.

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_username_key;
DROP INDEX IF EXISTS users_email_unique_idx;
CREATE UNIQUE INDEX IF NOT EXISTS users_business_username_unique_idx ON users(business_id, lower(username));
CREATE UNIQUE INDEX IF NOT EXISTS users_business_email_unique_idx
  ON users(business_id, lower(email)) WHERE email IS NOT NULL AND email <> '';

DROP INDEX IF EXISTS products_catalog_key_idx;
CREATE UNIQUE INDEX IF NOT EXISTS products_business_catalog_key_idx
  ON products(business_id, catalog_key) WHERE catalog_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS cash_drawer_sessions (
  id BIGSERIAL PRIMARY KEY, business_id BIGINT, opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  opened_by BIGINT REFERENCES users(id), source TEXT NOT NULL DEFAULT 'printer',
  invoice_id BIGINT REFERENCES invoices(id), note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS cash_drawer_movements (
  id BIGSERIAL PRIMARY KEY, business_id BIGINT, session_id BIGINT NOT NULL REFERENCES cash_drawer_sessions(id) ON DELETE CASCADE,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('cash_in','cash_out')),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0), reason TEXT NOT NULL DEFAULT '',
  employee_id BIGINT REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE cash_drawer_sessions ADD COLUMN IF NOT EXISTS business_id BIGINT;
ALTER TABLE cash_drawer_movements ADD COLUMN IF NOT EXISTS business_id BIGINT;
UPDATE cash_drawer_sessions SET business_id=(SELECT id FROM migration_legacy_business) WHERE business_id IS NULL;
UPDATE cash_drawer_movements SET business_id=(SELECT id FROM migration_legacy_business) WHERE business_id IS NULL;
ALTER TABLE cash_drawer_sessions ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE cash_drawer_movements ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE cash_drawer_sessions ALTER COLUMN business_id SET DEFAULT NULLIF(current_setting('app.business_id',true),'')::bigint;
ALTER TABLE cash_drawer_movements ALTER COLUMN business_id SET DEFAULT NULLIF(current_setting('app.business_id',true),'')::bigint;
CREATE INDEX IF NOT EXISTS cash_drawer_sessions_business_opened_idx ON cash_drawer_sessions(business_id,opened_at DESC);
CREATE INDEX IF NOT EXISTS cash_drawer_movements_session_created_idx ON cash_drawer_movements(session_id,created_at);

CREATE TABLE IF NOT EXISTS business_settings (
  business_id BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value JSONB NOT NULL,
  PRIMARY KEY (business_id, key)
);
INSERT INTO business_settings(business_id,key,value)
SELECT (SELECT id FROM migration_legacy_business), key, value
FROM settings
ON CONFLICT (business_id,key) DO NOTHING;

CREATE INDEX IF NOT EXISTS users_business_idx ON users(business_id);
CREATE INDEX IF NOT EXISTS products_business_active_idx ON products(business_id, active);
CREATE INDEX IF NOT EXISTS orders_business_created_idx ON orders(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS invoices_business_created_idx ON invoices(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS inventory_counts_business_created_idx ON inventory_counts(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS cash_closings_business_date_idx ON cash_closings(business_id, closing_date DESC);

-- Database-enforced tenant isolation. Every request receives a per-business database context.
ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE businesses FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON businesses;
CREATE POLICY tenant_isolation ON businesses
USING (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR id=NULLIF(current_setting('app.business_id',true),'')::bigint)
WITH CHECK (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR id=NULLIF(current_setting('app.business_id',true),'')::bigint);

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON users;
CREATE POLICY tenant_isolation ON users
USING (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint)
WITH CHECK (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint);

ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE products FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON products;
CREATE POLICY tenant_isolation ON products
USING (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint)
WITH CHECK (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint);

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON orders;
CREATE POLICY tenant_isolation ON orders
USING (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint)
WITH CHECK (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint);

ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON invoices;
CREATE POLICY tenant_isolation ON invoices
USING (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint)
WITH CHECK (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint);

ALTER TABLE inventory_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_counts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON inventory_counts;
CREATE POLICY tenant_isolation ON inventory_counts
USING (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint)
WITH CHECK (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint);

ALTER TABLE cash_closings ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_closings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cash_closings;
CREATE POLICY tenant_isolation ON cash_closings
USING (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint)
WITH CHECK (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint);

ALTER TABLE cash_drawer_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_drawer_sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cash_drawer_sessions;
CREATE POLICY tenant_isolation ON cash_drawer_sessions
USING (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint)
WITH CHECK (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint);

ALTER TABLE cash_drawer_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_drawer_movements FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cash_drawer_movements;
CREATE POLICY tenant_isolation ON cash_drawer_movements
USING (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint)
WITH CHECK (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint);

ALTER TABLE business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_settings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON business_settings;
CREATE POLICY tenant_isolation ON business_settings
USING (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint)
WITH CHECK (COALESCE(current_setting('app.is_platform_admin',true),'false')='true' OR business_id=NULLIF(current_setting('app.business_id',true),'')::bigint);

COMMIT;

-- Rollback guidance: restore the pre-migration database backup before removing
-- business_id columns, indexes, businesses, and business_settings.
