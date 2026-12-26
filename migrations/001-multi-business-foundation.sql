-- Multi-colmado foundation (PostgreSQL / PGlite compatible)
-- IMPORTANT: This migration is intentionally NOT auto-executed yet.
-- It must be enabled only together with tenant-scoped authentication and every
-- tenant-scoped query in server.js. Applying columns alone is not sufficient
-- to activate multi-tenancy safely.
--
-- Existing rows are assigned to one "legacy" business without changing their
-- IDs, prices, stock, orders, invoices, images, settings values, or timestamps.

BEGIN;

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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Create exactly one initial business from the existing global settings.
INSERT INTO businesses
  (name, slug, published, phone, whatsapp, address, rnc, brand_color, theme_mode)
SELECT
  COALESCE((SELECT value #>> '{}' FROM settings WHERE key='businessName'), 'Mi Colmado'),
  COALESCE(NULLIF(regexp_replace(lower(COALESCE(
    (SELECT value #>> '{}' FROM settings WHERE key='businessSlug'), 'mi-colmado'
  )), '[^a-z0-9-]+', '-', 'g'), ''), 'mi-colmado'),
  COALESCE((SELECT (value #>> '{}')::boolean FROM settings WHERE key='catalogPublished'), TRUE),
  COALESCE((SELECT value #>> '{}' FROM settings WHERE key='phone'), ''),
  COALESCE((SELECT value #>> '{}' FROM settings WHERE key='whatsapp'), ''),
  COALESCE((SELECT value #>> '{}' FROM settings WHERE key='address'), ''),
  COALESCE((SELECT value #>> '{}' FROM settings WHERE key='rnc'), ''),
  COALESCE((SELECT value #>> '{}' FROM settings WHERE key='brandColor'), '#123c2c'),
  COALESCE((SELECT value #>> '{}' FROM settings WHERE key='themeMode'), 'light')
WHERE NOT EXISTS (SELECT 1 FROM businesses WHERE slug='mi-colmado' OR slug=COALESCE(
  (SELECT value #>> '{}' FROM settings WHERE key='businessSlug'), 'mi-colmado'
));

-- A deterministic fallback for an installation whose old slug was already used.
INSERT INTO businesses(name, slug, published)
SELECT 'Mi Colmado', 'colmado-inicial', TRUE
WHERE NOT EXISTS (SELECT 1 FROM businesses);

ALTER TABLE users ADD COLUMN IF NOT EXISTS business_id BIGINT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS business_id BIGINT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS business_id BIGINT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS business_id BIGINT;
ALTER TABLE inventory_counts ADD COLUMN IF NOT EXISTS business_id BIGINT;
ALTER TABLE cash_closings ADD COLUMN IF NOT EXISTS business_id BIGINT;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS business_id BIGINT;

-- Keep every pre-existing record under the initial business.
UPDATE users SET business_id=(SELECT id FROM businesses ORDER BY id LIMIT 1) WHERE business_id IS NULL;
UPDATE products SET business_id=(SELECT id FROM businesses ORDER BY id LIMIT 1) WHERE business_id IS NULL;
UPDATE orders SET business_id=(SELECT id FROM businesses ORDER BY id LIMIT 1) WHERE business_id IS NULL;
UPDATE invoices SET business_id=(SELECT id FROM businesses ORDER BY id LIMIT 1) WHERE business_id IS NULL;
UPDATE inventory_counts SET business_id=(SELECT id FROM businesses ORDER BY id LIMIT 1) WHERE business_id IS NULL;
UPDATE cash_closings SET business_id=(SELECT id FROM businesses ORDER BY id LIMIT 1) WHERE business_id IS NULL;
UPDATE settings SET business_id=(SELECT id FROM businesses ORDER BY id LIMIT 1) WHERE business_id IS NULL;

ALTER TABLE users ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE products ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE orders ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE invoices ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE inventory_counts ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE cash_closings ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE settings ALTER COLUMN business_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='users_business_fk') THEN
    ALTER TABLE users ADD CONSTRAINT users_business_fk FOREIGN KEY (business_id) REFERENCES businesses(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='products_business_fk') THEN
    ALTER TABLE products ADD CONSTRAINT products_business_fk FOREIGN KEY (business_id) REFERENCES businesses(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='orders_business_fk') THEN
    ALTER TABLE orders ADD CONSTRAINT orders_business_fk FOREIGN KEY (business_id) REFERENCES businesses(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='invoices_business_fk') THEN
    ALTER TABLE invoices ADD CONSTRAINT invoices_business_fk FOREIGN KEY (business_id) REFERENCES businesses(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='inventory_counts_business_fk') THEN
    ALTER TABLE inventory_counts ADD CONSTRAINT inventory_counts_business_fk FOREIGN KEY (business_id) REFERENCES businesses(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='cash_closings_business_fk') THEN
    ALTER TABLE cash_closings ADD CONSTRAINT cash_closings_business_fk FOREIGN KEY (business_id) REFERENCES businesses(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='settings_business_fk') THEN
    ALTER TABLE settings ADD CONSTRAINT settings_business_fk FOREIGN KEY (business_id) REFERENCES businesses(id);
  END IF;
END $$;

-- Replace global uniqueness with per-business uniqueness.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_username_key;
DROP INDEX IF EXISTS users_email_unique_idx;
CREATE UNIQUE INDEX IF NOT EXISTS users_business_username_unique_idx ON users(business_id, lower(username));
CREATE UNIQUE INDEX IF NOT EXISTS users_business_email_unique_idx
  ON users(business_id, lower(email)) WHERE email IS NOT NULL AND email <> '';

DROP INDEX IF EXISTS products_catalog_key_idx;
CREATE UNIQUE INDEX IF NOT EXISTS products_business_catalog_key_idx
  ON products(business_id, catalog_key) WHERE catalog_key IS NOT NULL;

-- Settings become independently addressable per business.
ALTER TABLE settings DROP CONSTRAINT IF EXISTS settings_pkey;
ALTER TABLE settings ADD CONSTRAINT settings_pkey PRIMARY KEY (business_id, key);

CREATE INDEX IF NOT EXISTS users_business_idx ON users(business_id);
CREATE INDEX IF NOT EXISTS products_business_active_idx ON products(business_id, active);
CREATE INDEX IF NOT EXISTS orders_business_created_idx ON orders(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS invoices_business_created_idx ON invoices(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS inventory_counts_business_created_idx ON inventory_counts(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS cash_closings_business_date_idx ON cash_closings(business_id, closing_date DESC);

COMMIT;

-- Rollback guidance (manual, after restoring a backup):
-- Restore the pre-migration database backup. Do not simply drop business_id:
-- settings primary key and uniqueness constraints were also changed.
