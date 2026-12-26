-- Multi-colmado foundation (PostgreSQL / PGlite compatible)
-- IMPORTANT: This migration is intentionally NOT auto-executed yet.
-- It must be enabled only together with tenant-scoped authentication and every
-- tenant-scoped query in server.js. Applying columns alone is not sufficient
-- to activate multi-tenancy safely.
--
-- Existing rows are assigned to the exact legacy business identified by the
-- existing settings. Ambiguous pre-existing business records cause a hard stop.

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
  logo_url TEXT NOT NULL DEFAULT '',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Resolve or create the legacy business by its existing slug. Never choose
-- an arbitrary first business when the database already contains other rows.
DO $$
DECLARE
  legacy_slug TEXT;
  legacy_id BIGINT;
  business_count BIGINT;
BEGIN
  SELECT COALESCE(NULLIF(value #>> '{}', ''), 'mi-colmado')
    INTO legacy_slug
    FROM settings WHERE key='businessSlug';
  legacy_slug := COALESCE(legacy_slug, 'mi-colmado');

  SELECT id INTO legacy_id FROM businesses WHERE slug=legacy_slug;
  SELECT COUNT(*) INTO business_count FROM businesses;

  IF legacy_id IS NULL AND business_count = 0 THEN
    INSERT INTO businesses
      (name, slug, published, phone, whatsapp, address, rnc, brand_color, theme_mode)
    VALUES (
      COALESCE((SELECT value #>> '{}' FROM settings WHERE key='businessName'), 'Mi Colmado'),
      legacy_slug,
      COALESCE((SELECT (value #>> '{}')::boolean FROM settings WHERE key='catalogPublished'), TRUE),
      COALESCE((SELECT value #>> '{}' FROM settings WHERE key='phone'), ''),
      COALESCE((SELECT value #>> '{}' FROM settings WHERE key='whatsapp'), ''),
      COALESCE((SELECT value #>> '{}' FROM settings WHERE key='address'), ''),
      COALESCE((SELECT value #>> '{}' FROM settings WHERE key='rnc'), ''),
      COALESCE((SELECT value #>> '{}' FROM settings WHERE key='brandColor'), '#123c2c'),
      COALESCE((SELECT value #>> '{}' FROM settings WHERE key='themeMode'), 'light')
    ) RETURNING id INTO legacy_id;
  ELSIF legacy_id IS NULL THEN
    RAISE EXCEPTION 'No se pudo identificar el colmado original por slug %. No se modificaron los datos.', legacy_slug;
  END IF;

  CREATE TEMP TABLE IF NOT EXISTS migration_legacy_business (id BIGINT PRIMARY KEY) ON COMMIT DROP;
  TRUNCATE migration_legacy_business;
  INSERT INTO migration_legacy_business(id) VALUES (legacy_id);
END $;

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
END $$;

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_username_key;
DROP INDEX IF EXISTS users_email_unique_idx;
CREATE UNIQUE INDEX IF NOT EXISTS users_business_username_unique_idx ON users(business_id, lower(username));
CREATE UNIQUE INDEX IF NOT EXISTS users_business_email_unique_idx
  ON users(business_id, lower(email)) WHERE email IS NOT NULL AND email <> '';

DROP INDEX IF EXISTS products_catalog_key_idx;
CREATE UNIQUE INDEX IF NOT EXISTS products_business_catalog_key_idx
  ON products(business_id, catalog_key) WHERE catalog_key IS NOT NULL;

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

-- Database-enforced tenant isolation. The application sets app.business_id for
-- every authenticated/public tenant request. Only registration and migrations
-- run with app.is_platform_admin=true; ordinary requests cannot cross tenants.
DO $
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['users','products','orders','invoices','inventory_counts','cash_closings','business_settings'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', table_name);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (COALESCE(current_setting(''app.is_platform_admin'', true), ''false'') = ''true'' OR business_id = NULLIF(current_setting(''app.business_id'', true), '''')::bigint) WITH CHECK (COALESCE(current_setting(''app.is_platform_admin'', true), ''false'') = ''true'' OR business_id = NULLIF(current_setting(''app.business_id'', true), '''')::bigint)',
      table_name
    );
  END LOOP;
END $;

COMMIT;

-- Rollback guidance: restore the pre-migration database backup before removing
-- business_id columns, indexes, businesses, and business_settings.
