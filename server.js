require("dotenv").config();
const crypto = require("crypto");
const { AsyncLocalStorage } = require("async_hooks");
const tenantContext = new AsyncLocalStorage();
const fs = require("fs");
const path = require("path");
const express = require("express");
const cookieParser = require("cookie-parser");
const bcrypt = require("bcryptjs");
const { Pool } = require("pg");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const DATABASE_RUNTIME_ROLE = process.env.DATABASE_RUNTIME_ROLE || "colmado_runtime";
const isProduction = process.env.NODE_ENV === "production";
const useRemoteDatabase = process.env.USE_REMOTE_DATABASE === "true" ||
  (isProduction && process.env.USE_REMOTE_DATABASE !== "false");
if (isProduction && !process.env.SESSION_SECRET) throw new Error("Configura SESSION_SECRET en producción.");

let pool;
let localDatabase;

function makeTenantAwarePool(rawPool) {
  async function applyContext(client) {
    const context = tenantContext.getStore();
    const businessId = context?.businessId ? String(context.businessId) : "";
    await client.query("RESET ROLE");
    if (businessId) await client.query("SET ROLE "+DATABASE_RUNTIME_ROLE);
    await client.query("SELECT set_config('app.business_id',$1,false), set_config('app.is_platform_admin',$2,false)",[businessId,businessId?"false":"true"]);
  }
  return {
    async query(...args) {
      const client=await rawPool.connect();
      try { await applyContext(client); return await client.query(...args); }
      finally {
        try {
          await client.query("SELECT set_config('app.business_id','',false), set_config('app.is_platform_admin','true',false)");
          await client.query("RESET ROLE");
        } catch {}
        client.release();
      }
    },
    async connect() {
      const client=await rawPool.connect();
      await applyContext(client);
      const release=client.release.bind(client);
      let released=false;
      client.release=(error)=>{
        if(released)return;
        released=true;
        client.query("SELECT set_config('app.business_id','',false), set_config('app.is_platform_admin','true',false)")
          .then(()=>client.query("RESET ROLE"))
          .then(()=>release(error)).catch(()=>release(error));
      };
      return client;
    },
    end:(...args)=>rawPool.end(...args)
  };
}

async function configureDatabase() {
  if (useRemoteDatabase) {
    if (!process.env.DATABASE_URL) {
      throw new Error("Falta DATABASE_URL. Configura PostgreSQL remoto o desactiva USE_REMOTE_DATABASE.");
    }
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: false } : undefined,
      max: 10, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000
    });
    pool = makeTenantAwarePool(pool);
    console.log("Conexión PostgreSQL remota seleccionada.");
    return;
  }

  const { PGlite } = await import("@electric-sql/pglite");
  const { createPgConfig } = await import("@electric-sql/pglite/node-postgres");
  const dataDirectory = path.join(__dirname, "data");
  fs.mkdirSync(dataDirectory, { recursive: true });
  localDatabase = await PGlite.create(path.join(dataDirectory, "colmado"));
  pool = new Pool({
    ...createPgConfig(localDatabase),
    max: 1,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
  });
  pool = makeTenantAwarePool(pool);
  console.log("Base PostgreSQL local activada. Los datos se guardan en data/colmado.");
}

app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());
app.use(express.static("public",{index:false}));

const AREAS = ["dashboard","productos","caja","pedidos","inventario","empleados","configuracion","cuadre"];
const DEFAULT_SETTINGS = {
  businessName: "Mi Colmado", rnc: "", phone: "", whatsapp: "", address: "",
  deliveryFee: 0, itbisEnabled: false, itbisRate: 18,
  whatsappMessage: "Hola, quiero realizar este pedido:", currency: "DOP",
  businessSlug: "mi-colmado", brandColor: "#123c2c", themeMode: "light", catalogPublished: true, logoUrl: ""
};
const n = (v) => Number.isFinite(Number(v)) ? Number(v) : 0;
const money = (v) => Math.round((n(v) + Number.EPSILON) * 100) / 100;
const clean = (v, max = 300) => String(v ?? "").trim().slice(0, max);
const asyncRoute = (fn) => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
const fail = (status,message) => Object.assign(new Error(message),{status});
const cookieOptions = { httpOnly:true, secure:isProduction, sameSite:"lax", path:"/", maxAge:12*60*60*1000 };

async function initDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'employee',
      password_hash TEXT NOT NULL, pin_hash TEXT, areas JSONB NOT NULL DEFAULT '[]'::jsonb,
      shift TEXT NOT NULL DEFAULT '', active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS products (
      id BIGSERIAL PRIMARY KEY, catalog_key TEXT, catalog_unit_config_version INTEGER NOT NULL DEFAULT 0, family_key TEXT, family_name TEXT NOT NULL DEFAULT '',
      image_source TEXT NOT NULL DEFAULT '', image_license TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, category TEXT NOT NULL,
      sku TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '',
      modes JSONB NOT NULL DEFAULT '["unit"]'::jsonb,
      price_lb NUMERIC(12,2) NOT NULL DEFAULT 0, price_detail NUMERIC(12,2) NOT NULL DEFAULT 0,
      price_unit NUMERIC(12,2) NOT NULL DEFAULT 0, cost_price NUMERIC(12,2) NOT NULL DEFAULT 0, cost_lb NUMERIC(12,2) NOT NULL DEFAULT 0, cost_detail NUMERIC(12,2) NOT NULL DEFAULT 0, cost_unit NUMERIC(12,2) NOT NULL DEFAULT 0, detail_label TEXT NOT NULL DEFAULT 'Porción',
      unit_label TEXT NOT NULL DEFAULT 'Unidad', stock NUMERIC(12,3) NOT NULL DEFAULT 0,
      low_stock NUMERIC(12,3) NOT NULL DEFAULT 5, offer_price NUMERIC(12,2),
      offer_start TIMESTAMPTZ, offer_end TIMESTAMPTZ, active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE products ADD COLUMN IF NOT EXISTS catalog_unit_config_version INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS availability_managed BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS amount_min NUMERIC(12,2) NOT NULL DEFAULT 10;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS amount_increment NUMERIC(12,2) NOT NULL DEFAULT 5;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS amount_base_unit TEXT NOT NULL DEFAULT 'lb';
    CREATE INDEX IF NOT EXISTS products_category_idx ON products(category);
    CREATE INDEX IF NOT EXISTS products_active_idx ON products(active);
    CREATE TABLE IF NOT EXISTS orders (
      id BIGSERIAL PRIMARY KEY, customer_name TEXT NOT NULL, customer_phone TEXT NOT NULL,
      address TEXT NOT NULL, sector TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
      delivery_fee NUMERIC(12,2) NOT NULL DEFAULT 0, subtotal NUMERIC(12,2) NOT NULL,
      itbis NUMERIC(12,2) NOT NULL DEFAULT 0, total NUMERIC(12,2) NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Efectivo', status TEXT NOT NULL DEFAULT 'Pendiente',
      items JSONB NOT NULL, employee_id BIGINT REFERENCES users(id),
      stock_deducted BOOLEAN NOT NULL DEFAULT FALSE, age_confirmed BOOLEAN NOT NULL DEFAULT FALSE, delivery_person TEXT NOT NULL DEFAULT '', delivery_cost NUMERIC(12,2) NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS orders_created_idx ON orders(created_at DESC);
    CREATE INDEX IF NOT EXISTS orders_status_idx ON orders(status);
    CREATE TABLE IF NOT EXISTS invoices (
      id BIGSERIAL PRIMARY KEY, customer_name TEXT NOT NULL DEFAULT 'Venta de mostrador',
      subtotal NUMERIC(12,2) NOT NULL, discount NUMERIC(12,2) NOT NULL DEFAULT 0,
      itbis NUMERIC(12,2) NOT NULL DEFAULT 0, total NUMERIC(12,2) NOT NULL,
      payment_method TEXT NOT NULL, cash_received NUMERIC(12,2) NOT NULL DEFAULT 0,
      change_due NUMERIC(12,2) NOT NULL DEFAULT 0, items JSONB NOT NULL,
      employee_id BIGINT REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS invoices_created_idx ON invoices(created_at DESC);
    CREATE TABLE IF NOT EXISTS inventory_counts (
      id BIGSERIAL PRIMARY KEY, notes TEXT NOT NULL DEFAULT '', items JSONB NOT NULL,
      employee_id BIGINT REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS cash_closings (
      id BIGSERIAL PRIMARY KEY, closing_date DATE NOT NULL, totals JSONB NOT NULL,
      cash_declared NUMERIC(12,2) NOT NULL, cash_expected NUMERIC(12,2) NOT NULL,
      difference NUMERIC(12,2) NOT NULL, employee_id BIGINT REFERENCES users(id),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value JSONB NOT NULL);
  `);
  await pool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT");


  await pool.query("ALTER TABLE products ADD COLUMN IF NOT EXISTS catalog_key TEXT");
  await pool.query("ALTER TABLE products ADD COLUMN IF NOT EXISTS family_key TEXT");
  await pool.query("ALTER TABLE products ADD COLUMN IF NOT EXISTS family_name TEXT NOT NULL DEFAULT ''");
  await pool.query("ALTER TABLE products ADD COLUMN IF NOT EXISTS variant_label TEXT NOT NULL DEFAULT ''");
  await pool.query("ALTER TABLE products ADD COLUMN IF NOT EXISTS image_source TEXT NOT NULL DEFAULT ''");
  await pool.query("ALTER TABLE products ADD COLUMN IF NOT EXISTS image_license TEXT NOT NULL DEFAULT ''");
  await pool.query("ALTER TABLE products ADD COLUMN IF NOT EXISTS cost_price NUMERIC(12,2) NOT NULL DEFAULT 0");
  await pool.query("ALTER TABLE products ADD COLUMN IF NOT EXISTS cost_lb NUMERIC(12,2) NOT NULL DEFAULT 0");
  await pool.query("ALTER TABLE products ADD COLUMN IF NOT EXISTS cost_detail NUMERIC(12,2) NOT NULL DEFAULT 0");
  await pool.query("ALTER TABLE products ADD COLUMN IF NOT EXISTS cost_unit NUMERIC(12,2) NOT NULL DEFAULT 0");
  await pool.query("ALTER TABLE orders ADD COLUMN IF NOT EXISTS age_confirmed BOOLEAN NOT NULL DEFAULT FALSE");
  await pool.query("ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_person TEXT NOT NULL DEFAULT ''");
  await pool.query("ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_cost NUMERIC(12,2) NOT NULL DEFAULT 0");
  const categoryMigrations = [
    ["Abarrotes y Granos","Provisiones / Granos"],
    ["Snacks y Dulces","Picadera / Dulces"],
    ["Cuidado Personal y Bebé","Cuidado Personal"],
    ["Ofertas y Combos","Fiado / Combos"]
  ];
  for (const [nextCategory,oldCategory] of categoryMigrations) {
    await pool.query("UPDATE products SET category=$1 WHERE category=$2",[nextCategory,oldCategory]);
  }
  await pool.query("UPDATE products SET category='Cervezas' WHERE category='Bebidas y Refrescos' AND (LOWER(name) LIKE '%cerveza%' OR LOWER(name) LIKE '%presidente%' OR LOWER(name) LIKE '%bohemia%')");
  for (const [key,value] of Object.entries(DEFAULT_SETTINGS)) {
    await pool.query("INSERT INTO settings(key,value) VALUES($1,$2::jsonb) ON CONFLICT(key) DO NOTHING",[key,JSON.stringify(value)]);
  }
  const tenantSchema = await pool.query("SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='businesses' LIMIT 1");
  if (!tenantSchema.rows.length) await seedCatalogTemplates();
}

async function seedCatalogTemplates() {
  const file = path.join(__dirname,"catalog","colmado-products.json");
  const templates = JSON.parse(fs.readFileSync(file,"utf8"));
  if (!Array.isArray(templates) || !templates.length) throw new Error("El catálogo base está vacío.");
  const columns = ["catalog_key","sku","name","category","description","image_url","family_key","family_name","variant_label","image_source","image_license","modes","detail_label","unit_label","low_stock"];
  const values = [];
  const tuples = templates.map((item,index)=>{
    const offset=index*columns.length;
    values.push(item.catalog_key,item.sku,item.name,item.category,item.description,item.image_url||"",item.family_key||item.catalog_key,item.family_name||item.name,item.variant_label||item.unit_label||"Unidad",item.image_source||"",item.image_license||"",JSON.stringify(item.modes),item.detail_label,item.unit_label,item.low_stock);
    return "("+columns.map((column,i)=>"$"+(offset+i+1)+(column==="modes"?"::jsonb":"")).join(",")+")";
  });
  const sql = "INSERT INTO products("+columns.join(",")+",active,stock) SELECT "+
    columns.map(column=>column==="low_stock"?"seeded.low_stock::numeric":column==="modes"?"seeded.modes::jsonb":"seeded."+column).join(",")+",FALSE,0 FROM (VALUES "+tuples.join(",")+
    ") AS seeded("+columns.join(",")+") WHERE NOT EXISTS (SELECT 1 FROM products existing WHERE "+
    "existing.catalog_key=seeded.catalog_key OR (LOWER(existing.name)=LOWER(seeded.name) AND existing.category=seeded.category)) "+
    "ON CONFLICT DO NOTHING";
  await pool.query(sql,values);
  // Corrige los diez registros históricos que compartían SKU y catalog_key entre arroz y cerveza.
  // La coincidencia por nombre, categoría y códigos anteriores evita cambiar el producto equivocado.
  const skuFixes=templates.filter(item=>item.migration_v1_previous_sku&&item.migration_v1_previous_catalog_key);
  const skuFixValues=[];
  const skuFixColumns=["name","category","previous_catalog_key","previous_sku","catalog_key","sku"];
  const skuFixTuples=skuFixes.map((item,index)=>{
    const offset=index*skuFixColumns.length;
    skuFixValues.push(item.name,item.category,item.migration_v1_previous_catalog_key,item.migration_v1_previous_sku,item.catalog_key,item.sku);
    return "("+skuFixColumns.map((column,i)=>"$"+(offset+i+1)).join(",")+")";
  });
  if(skuFixes.length) await pool.query(
    "UPDATE products AS product SET catalog_key=fix.catalog_key,sku=CASE WHEN product.sku=fix.previous_sku THEN fix.sku ELSE product.sku END,updated_at=NOW() "+
    "FROM (VALUES "+skuFixTuples.join(",")+") AS fix("+skuFixColumns.join(",")+") "+
    "WHERE product.name=fix.name AND product.category=fix.category AND product.catalog_key=fix.previous_catalog_key",
    skuFixValues
  );
  const metadataColumns=["catalog_key","family_key","family_name","variant_label","image_url","image_source","image_license"];
  const metadataValues=[];
  const metadataTuples=templates.map((item,index)=>{
    const offset=index*metadataColumns.length;
    metadataValues.push(item.catalog_key,item.family_key||item.catalog_key,item.family_name||item.name,item.variant_label||item.unit_label||"Unidad",item.image_url||"",item.image_source||"",item.image_license||"");
    return "("+metadataColumns.map((column,i)=>"$"+(offset+i+1)).join(",")+")";
  });
  await pool.query(
    "UPDATE products AS product SET family_key=seeded.family_key,family_name=seeded.family_name,variant_label=seeded.variant_label,"+
    "image_url=seeded.image_url,"+
    "image_source=seeded.image_source,"+
    "image_license=seeded.image_license "+
    "FROM (VALUES "+metadataTuples.join(",")+") AS seeded("+metadataColumns.join(",")+") "+
    "WHERE product.catalog_key=seeded.catalog_key",
    metadataValues
  );
  // Reubica artículos desechables y papeles en su categoría propia sin tocar precios ni existencias.
  await pool.query(
    "UPDATE products SET category=$1,updated_at=NOW() WHERE catalog_key=ANY($2::text[]) AND category=$3",
    ["Desechables y Accesorios",["colmado-0395","colmado-0396","colmado-0397","colmado-0398","colmado-0399","colmado-0407","colmado-0408","colmado-0409","colmado-0410","colmado-0411","colmado-0634","colmado-0635","colmado-0636","colmado-0674","colmado-0686","colmado-0688"],"Limpieza y Hogar"]
  );
  // Actualiza unidades base solo cuando el negocio conserva la configuración inicial.
  // Las modalidades y etiquetas personalizadas se respetan.
  const unitConfigColumns=["catalog_key","previous_modes","previous_unit_label","previous_detail_label","modes","detail_label","unit_label"];
  const unitConfigValues=[];
  const unitConfigTuples=templates.map((item,index)=>{
    const offset=index*unitConfigColumns.length;
    unitConfigValues.push(item.catalog_key,JSON.stringify(item.migration_v1_previous_modes||item.modes),item.migration_v1_previous_unit_label||item.unit_label,item.migration_v1_previous_detail_label||item.detail_label,JSON.stringify(item.modes),item.detail_label,item.unit_label);
    return "("+unitConfigColumns.map((column,i)=>"$"+(offset+i+1)).join(",")+")";
  });
  await pool.query(
    "UPDATE products AS product SET modes=seeded.modes::jsonb,detail_label=seeded.detail_label,unit_label=seeded.unit_label,catalog_unit_config_version=1,updated_at=NOW() "+
    "FROM (VALUES "+unitConfigTuples.join(",")+") AS seeded("+unitConfigColumns.join(",")+") "+
    "WHERE product.catalog_key=seeded.catalog_key AND COALESCE(product.catalog_unit_config_version,0)<1 AND "+
    "((product.modes=seeded.previous_modes::jsonb AND product.unit_label=seeded.previous_unit_label AND product.detail_label=seeded.previous_detail_label) "+
    "OR (product.modes=seeded.modes::jsonb AND product.unit_label=seeded.unit_label AND product.detail_label=seeded.detail_label))",
    unitConfigValues
  );
  await pool.query("UPDATE products SET catalog_unit_config_version=1 WHERE catalog_key IS NOT NULL AND catalog_unit_config_version<1");
  // Migración v2: habilita venta fraccionada al detalle solo en productos que conservan
  // la configuración inicial. No modifica precios, costos ni existencias personalizadas.
  const detailConfigTemplates=templates.filter(item=>Array.isArray(item.migration_v2_previous_modes));
  const detailConfigColumns=["catalog_key","previous_modes","previous_unit_label","previous_detail_label","modes","detail_label","unit_label"];
  const detailConfigValues=[];
  const detailConfigTuples=detailConfigTemplates.map((item,index)=>{
    const offset=index*detailConfigColumns.length;
    detailConfigValues.push(item.catalog_key,JSON.stringify(item.migration_v2_previous_modes),item.migration_v2_previous_unit_label,item.migration_v2_previous_detail_label,JSON.stringify(item.modes),item.detail_label,item.unit_label);
    return "("+detailConfigColumns.map((column,i)=>"$"+(offset+i+1)+(column==="previous_modes"||column==="modes"?"::jsonb":"")).join(",")+")";
  });
  if(detailConfigTemplates.length) await pool.query(
    "UPDATE products AS product SET modes=seeded.modes::jsonb,detail_label=seeded.detail_label,unit_label=seeded.unit_label,catalog_unit_config_version=2,updated_at=NOW() "+
    "FROM (VALUES "+detailConfigTuples.join(",")+") AS seeded("+detailConfigColumns.join(",")+") "+
    "WHERE product.catalog_key=seeded.catalog_key AND COALESCE(product.catalog_unit_config_version,0)<2 AND "+
    "((product.modes=seeded.previous_modes::jsonb AND product.unit_label=seeded.previous_unit_label AND product.detail_label=seeded.previous_detail_label) "+
    "OR (product.modes=seeded.modes::jsonb AND product.unit_label=seeded.unit_label AND product.detail_label=seeded.detail_label))",
    detailConfigValues
  );
  await pool.query("UPDATE products SET catalog_unit_config_version=2 WHERE catalog_key IS NOT NULL AND catalog_unit_config_version<2");
  // Migración v3: habilita fracciones al detalle para productos vendidos por peso.
  // Solo actualiza productos que conservan su configuración anterior; respeta precios,
  // costos, existencias y modalidades personalizadas del negocio.
  const detailV3Templates=templates.filter(item=>Array.isArray(item.migration_v3_previous_modes));
  const detailV3Columns=["catalog_key","previous_modes","previous_unit_label","previous_detail_label","modes","detail_label","unit_label"];
  const detailV3Values=[];
  const detailV3Tuples=detailV3Templates.map((item,index)=>{
    const offset=index*detailV3Columns.length;
    detailV3Values.push(item.catalog_key,JSON.stringify(item.migration_v3_previous_modes),item.migration_v3_previous_unit_label,item.migration_v3_previous_detail_label,JSON.stringify(item.modes),item.detail_label,item.unit_label);
    return "("+detailV3Columns.map((column,i)=>"$"+(offset+i+1)+(column==="previous_modes"||column==="modes"?"::jsonb":"")).join(",")+")";
  });
  if(detailV3Templates.length) await pool.query(
    "UPDATE products AS product SET modes=seeded.modes::jsonb,detail_label=seeded.detail_label,unit_label=seeded.unit_label,catalog_unit_config_version=3,updated_at=NOW() "+
    "FROM (VALUES "+detailV3Tuples.join(",")+") AS seeded("+detailV3Columns.join(",")+") "+
    "WHERE product.catalog_key=seeded.catalog_key AND COALESCE(product.catalog_unit_config_version,0)<3 AND "+
    "((product.modes=seeded.previous_modes::jsonb AND product.unit_label=seeded.previous_unit_label AND product.detail_label=seeded.previous_detail_label) "+
    "OR (product.modes=seeded.modes::jsonb AND product.unit_label=seeded.unit_label AND product.detail_label=seeded.detail_label))",
    detailV3Values
  );
  await pool.query("UPDATE products SET catalog_unit_config_version=3 WHERE catalog_key IS NOT NULL AND COALESCE(catalog_unit_config_version,0)<3");

  // Migración v4: habilita venta por importe en productos vendidos por libra.
  // Solo actualiza la modalidad si el negocio conserva la configuración anterior.
  const amountTemplates=templates.filter(item=>Array.isArray(item.migration_v4_previous_modes));
  const amountColumns=["catalog_key","previous_modes","modes"];
  const amountValues=[];
  const amountTuples=amountTemplates.map((item,index)=>{
    const offset=index*amountColumns.length;
    amountValues.push(item.catalog_key,JSON.stringify(item.migration_v4_previous_modes),JSON.stringify(item.modes));
    return "("+amountColumns.map((column,i)=>"$"+(offset+i+1)+(column==="previous_modes"||column==="modes"?"::jsonb":"")).join(",")+")";
  });
  if(amountTemplates.length) await pool.query(
    "UPDATE products AS product SET modes=seeded.modes::jsonb,amount_min=10,amount_increment=5,amount_base_unit='lb',catalog_unit_config_version=4,updated_at=NOW() "+
    "FROM (VALUES "+amountTuples.join(",")+") AS seeded("+amountColumns.join(",")+") "+
    "WHERE product.catalog_key=seeded.catalog_key AND COALESCE(product.catalog_unit_config_version,0)<4 AND product.modes=seeded.previous_modes::jsonb",
    amountValues
  );
  await pool.query("UPDATE products SET catalog_unit_config_version=4 WHERE catalog_key IS NOT NULL AND COALESCE(catalog_unit_config_version,0)<4");

  console.log("Catálogo base disponible: "+templates.length+" productos de referencia.");
}
async function getSettings(db=pool, explicitBusinessId=null) {
  const businessId=Number(explicitBusinessId||tenantContext.getStore()?.businessId||0);
  const result=businessId
    ? await db.query("SELECT key,value FROM business_settings WHERE business_id=$1",[businessId])
    : await db.query("SELECT key,value FROM settings");
  return {...DEFAULT_SETTINGS,...Object.fromEntries(result.rows.map(r=>[r.key,r.value]))};
}
function signSession(businessId,userId,expiresAt) {
  const payload=String(businessId)+"."+String(userId)+"."+String(expiresAt);
  const signature=crypto.createHmac("sha256",SESSION_SECRET).update(payload).digest("hex");
  return payload+"."+signature;
}
function readSession(token) {
  if(!token)return null;
  const parts=String(token).split(".");
  if(parts.length!==4)return null;
  const [businessId,userId,expiry,signature]=parts;
  const payload=businessId+"."+userId+"."+expiry;
  const expected=crypto.createHmac("sha256",SESSION_SECRET).update(payload).digest("hex");
  if(!/^\d+$/.test(businessId)||!/^\d+$/.test(userId)||!/^\d+$/.test(expiry)||Number(expiry)<Date.now())return null;
  const a=Buffer.from(signature),b=Buffer.from(expected);
  if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return null;
  return {businessId:Number(businessId),userId:Number(userId)};
}
const authenticate=(req,res,next)=>{
  const session=readSession(req.cookies.colmado_session);
  if(!session)return next(fail(401,"Inicia sesión para continuar."));
  tenantContext.run({businessId:session.businessId},async()=>{
    try{
      const {rows}=await pool.query("SELECT id,business_id,username,email,name,phone,role,areas,shift,active FROM users WHERE id=$1 AND business_id=$2",[session.userId,session.businessId]);
      if(!rows[0]||!rows[0].active)return next(fail(401,"La sesión no está activa."));
      req.businessId=session.businessId;req.user=rows[0];next();
    }catch(error){next(error);}
  });
};
async function findBusinessBySlug(slug) {
  const {rows}=await pool.query("SELECT id,name,slug,published,active,logo_url FROM businesses WHERE slug=$1 LIMIT 1",[clean(slug,60)]);
  return rows[0]||null;
}
const bindPublicBusiness=(paramName="slug")=>asyncRoute(async(req,res,next)=>{
  const business=await findBusinessBySlug(req.params[paramName]);
  const session=readSession(req.cookies.colmado_session);
  const ownPreview=session?.businessId===Number(business?.id);
  if(!business||!business.active||(!business.published&&!ownPreview))throw fail(404,"Este catálogo no está publicado o el enlace no existe.");
  req.business=business;
  tenantContext.run({businessId:Number(business.id)},()=>next());
});
const bindSetupBusiness=asyncRoute(async(req,res,next)=>{
  const slug=clean(req.query.businessSlug||req.body?.businessSlug,60);
  const business=slug?await findBusinessBySlug(slug):(await pool.query("SELECT id,name,slug,published,active,logo_url FROM businesses WHERE is_default=TRUE ORDER BY id LIMIT 1")).rows[0];
  if(!business||!business.active)throw fail(404,"No se encontró el colmado para este acceso.");
  req.business=business;tenantContext.run({businessId:Number(business.id)},()=>next());
});
app.get("/",(req,res)=>res.sendFile(path.join(__dirname,"private","login.html")));
app.get("/catalogo",asyncRoute(async(req,res)=>{
  const {rows}=await pool.query("SELECT slug FROM businesses WHERE is_default=TRUE ORDER BY id LIMIT 1");
  if(!rows[0])throw fail(404,"No hay un catálogo registrado.");
  res.redirect("/catalogo/"+encodeURIComponent(rows[0].slug));
}));
app.get("/catalogo/:slug",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
app.get("/registro",(req,res)=>res.sendFile(path.join(__dirname,"private","register.html")));
app.get("/registro/registro.js",(req,res)=>res.sendFile(path.join(__dirname,"private","register.js")));
app.get("/admin",(req,res)=>res.sendFile(path.join(__dirname,"private","login.html")));
app.get("/acceso/:slug",asyncRoute(async(req,res)=>{
  const business=await findBusinessBySlug(req.params.slug);
  if(!business||!business.active)throw fail(404,"El enlace de acceso no corresponde a un colmado activo.");
  res.sendFile(path.join(__dirname,"private","login.html"));
}));
app.get("/admin/login.js",(req,res)=>res.sendFile(path.join(__dirname,"private","login.js")));
app.get("/admin/panel",authenticate,(req,res)=>res.sendFile(path.join(__dirname,"private","admin.html")));
app.get("/admin/panel.js",authenticate,(req,res)=>res.sendFile(path.join(__dirname,"private","admin.js")));

function requireArea(area) {
  return (req,res,next)=>{
    if (req.user.role==="admin" || (Array.isArray(req.user.areas)&&req.user.areas.includes(area))) return next();
    next(fail(403,"No tienes permiso para acceder a esta área."));
  };
}
async function deductStock(db,items) {
  const quantities=new Map();
  for (const item of items) quantities.set(Number(item.productId),(quantities.get(Number(item.productId))||0)+n(item.qty));
  for (const [productId,quantity] of quantities) {
    const updated=await db.query("UPDATE products SET stock=stock-$1,updated_at=NOW() WHERE id=$2 AND active=TRUE AND stock >= $1 RETURNING name,stock",[money(quantity),productId]);
    if (!updated.rowCount) {
      const current=await db.query("SELECT name,stock FROM products WHERE id=$1",[productId]);
      throw fail(409,"Existencia insuficiente de "+(current.rows[0]?.name||"un producto")+". Disponible: "+n(current.rows[0]?.stock)+".");
    }
  }
}
async function restoreStock(db,items) {
  const quantities=new Map();
  for (const item of items) quantities.set(Number(item.productId),(quantities.get(Number(item.productId))||0)+n(item.qty));
  for (const [productId,quantity] of quantities) {
    const updated=await db.query("UPDATE products SET stock=stock+$1,updated_at=NOW() WHERE id=$2",[money(quantity),productId]);
    if (!updated.rowCount) throw fail(409,"No se pudo devolver la existencia de un producto cancelado.");
  }
}
async function quoteItems(db,rawItems,lock=false) {
  if (!Array.isArray(rawItems)||rawItems.length===0||rawItems.length>100) throw fail(400,"Agrega productos al pedido.");
  const result=[];
  for (const raw of rawItems) {
    const id=Number(raw.productId), mode=clean(raw.mode,20), enteredQty=n(raw.qty);
    if (!Number.isInteger(id)||enteredQty<=0||enteredQty>10000) throw fail(400,"Cantidad o producto inválido.");
    if(mode==="unit"&&!Number.isInteger(enteredQty)) throw fail(400,"Los productos vendidos por unidad requieren cantidades enteras.");
    const sql="SELECT * FROM products WHERE id=$1"+(lock?" FOR UPDATE":"");
    const {rows}=await db.query(sql,[id]); const p=rows[0];
    if (!p||!p.active) throw fail(409,"Uno de los productos ya no está disponible.");
    if (!Array.isArray(p.modes)||!p.modes.includes(mode)) throw fail(400,"Modalidad no válida para "+p.name+".");
    const field=mode==="lb"||mode==="amount"?"price_lb":mode==="detail"?"price_detail":"price_unit";
    const base=n(p[field]); if(base<=0) throw fail(400,"Falta configurar el precio de "+p.name+".");
    let qty=enteredQty, amountTotal=null;
    if(mode==="amount"){
      const minimum=n(p.amount_min)||10;
      if(enteredQty<minimum) throw fail(400,"Este producto está disponible desde RD$"+minimum.toFixed(2)+" en adelante.");
      amountTotal=money(enteredQty);qty=money(amountTotal/base);
      if(qty<=0) throw fail(400,"El importe no alcanza para una cantidad válida de "+p.name+".");
    }
    const costField=mode==="lb"||mode==="amount"?"cost_lb":mode==="detail"?"cost_detail":"cost_unit";
    const now=Date.now();
    const offer=p.offer_price!=null&&(!p.offer_start||new Date(p.offer_start).getTime()<=now)&&(!p.offer_end||new Date(p.offer_end).getTime()>=now);
    const unitPrice=money(offer?p.offer_price:base);
    if(n(p.stock)<qty) throw fail(409,"Existencia insuficiente de "+p.name+". Disponible: "+p.stock+".");
    result.push({productId:p.id,name:p.name,familyName:p.family_name||p.name,variantLabel:p.variant_label||p.unit_label,imageUrl:p.image_url||"",category:p.category,mode,label:mode==="amount"?(p.amount_base_unit||"lb"):mode==="lb"?"lb":mode==="detail"?p.detail_label:p.unit_label,qty:money(qty),unitPrice,unitCost:n(p[costField]||p.cost_price),lineTotal:amountTotal??money(unitPrice*qty),enteredAmount:amountTotal});
  }
  return result;
}
function calculateTotals(items,settings,deliveryFee=0,discount=0) {
  const subtotal=money(items.reduce((sum,item)=>sum+item.lineTotal,0));
  const safeDiscount=Math.min(subtotal,Math.max(0,money(discount)));
  const taxable=Math.max(0,subtotal-safeDiscount);
  const itbis=settings.itbisEnabled?money(taxable*n(settings.itbisRate)/100):0;
  const delivery=Math.max(0,money(deliveryFee));
  return {subtotal,discount:safeDiscount,itbis,delivery,total:money(taxable+itbis+delivery)};
}

app.get("/api/health",asyncRoute(async(req,res)=>{await pool.query("SELECT 1");res.json({ok:true,database:"connected"});}));
async function sendPublicCatalog(req,res) {
  const session=readSession(req.cookies.colmado_session);
  const currentBusinessId=Number(req.business?.id||req.businessId||tenantContext.getStore()?.businessId||0);
  const includePreview=session?.businessId===currentBusinessId;
  if(!currentBusinessId)throw fail(404,"No se pudo identificar el colmado de este enlace.");
  const settings=await getSettings(pool,currentBusinessId);
  if(!includePreview && settings.catalogPublished===false)throw fail(404,"Este catálogo todavía no está publicado.");
  // El catálogo público también muestra productos inactivos como no disponibles; nunca se habilitan para compra por este cambio.
  const {rows}=await pool.query("SELECT id,name,category,sku,description,image_url,image_source,image_license,family_key,family_name,variant_label,modes,price_lb,price_detail,price_unit,detail_label,unit_label,amount_min,amount_increment,amount_base_unit,stock,low_stock,offer_price,offer_start,offer_end,active FROM products WHERE business_id=$1 ORDER BY category,family_name,variant_label,name",[currentBusinessId]);
  res.json({products:rows,settings:{businessName:settings.businessName||req.business?.name||"Mi Colmado",logoUrl:settings.logoUrl||req.business?.logo_url||"",whatsapp:settings.whatsapp,phone:settings.phone,address:settings.address,deliveryFee:settings.deliveryFee,itbisEnabled:settings.itbisEnabled,itbisRate:settings.itbisRate,whatsappMessage:settings.whatsappMessage,businessSlug:settings.businessSlug||req.business?.slug||"",brandColor:settings.brandColor,accentColor:settings.accentColor,backgroundColor:settings.backgroundColor,surfaceColor:settings.surfaceColor,textColor:settings.textColor,themeMode:settings.themeMode}});
}
app.get("/api/public/catalog/:slug",bindPublicBusiness("slug"),asyncRoute(sendPublicCatalog));
app.get("/api/public/catalog",authenticate,asyncRoute(sendPublicCatalog));
app.get("/api/setup/status",bindSetupBusiness,asyncRoute(async(req,res)=>{
  const {rows}=await pool.query("SELECT COUNT(*)::int AS count FROM users");
  res.json({needsSetup:rows[0].count===0,businessSlug:req.business.slug,businessName:req.business.name});
}));
app.post("/api/setup",bindSetupBusiness,asyncRoute(async(req,res)=>{
  const username=clean(req.body.username,40).toLowerCase(),name=clean(req.body.name,100),password=String(req.body.password||"");
  if(!/^[a-z0-9_.-]{3,40}$/.test(username)||name.length<2||password.length<10)throw fail(400,"Usa un nombre, usuario válido y contraseña de al menos 10 caracteres.");
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)",[Number(req.business.id)]);
    const {rows}=await client.query("SELECT COUNT(*)::int AS count FROM users");
    if(rows[0].count!==0)throw fail(403,"La configuración inicial ya fue completada.");
    const hash=await bcrypt.hash(password,12);
    const created=await client.query("INSERT INTO users(username,name,role,password_hash,areas) VALUES($1,$2,'admin',$3,$4::jsonb) RETURNING id",[username,name,hash,JSON.stringify(AREAS)]);
    await client.query("COMMIT");
    res.cookie("colmado_session",signSession(req.business.id,created.rows[0].id,Date.now()+cookieOptions.maxAge),cookieOptions);
    res.status(201).json({ok:true});
  } catch(error) {await client.query("ROLLBACK");throw error;}
  finally {client.release();}
}));
app.post("/api/register",asyncRoute(async(req,res)=>{
  const businessName=clean(req.body.businessName,120);
  const slug=clean(req.body.businessSlug||businessName.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,""),60);
  const ownerName=clean(req.body.ownerName,100),username=clean(req.body.username,40).toLowerCase().normalize("NFC");
  const email=clean(req.body.email,254).toLowerCase(),password=String(req.body.password||""),logoUrl=String(req.body.logoUrl||"");
  if(businessName.length<2||!/^[a-z0-9-]{3,60}$/.test(slug))throw fail(400,"Indica un nombre de colmado que permita crear un enlace válido.");
  if(ownerName.length<2||!/^[\p{L}0-9_.-]{3,40}$/u.test(username)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||password.length<10)throw fail(400,"Completa los datos del administrador y usa una contraseña de al menos 10 caracteres.");
  if(logoUrl&&(!/^data:image\/(png|jpeg|webp);base64,/.test(logoUrl)||logoUrl.length>1000000))throw fail(400,"El logo debe ser PNG, JPG o WebP y no superar aproximadamente 700 KB.");
  const client=await pool.connect();let business,user;
  try{
    await client.query("BEGIN");
    if((await client.query("SELECT id FROM businesses WHERE slug=$1",[slug])).rows.length)throw fail(409,"Ese enlace ya está utilizado. Cambia el nombre corto del colmado.");
    const base=await client.query("SELECT id FROM businesses WHERE is_default=TRUE ORDER BY id LIMIT 1");
    if(!base.rows[0])throw fail(500,"No se encontró el catálogo base del sistema.");
    const created=await client.query("INSERT INTO businesses(name,slug,published,active,logo_url) VALUES($1,$2,FALSE,TRUE,$3) RETURNING id,name,slug",[businessName,slug,logoUrl]);
    business=created.rows[0];
    await client.query("INSERT INTO business_settings(business_id,key,value) SELECT $1,key,value FROM business_settings WHERE business_id=$2 ON CONFLICT(business_id,key) DO NOTHING",[business.id,base.rows[0].id]);
    const initial={businessName,businessSlug:slug,catalogPublished:false,logoUrl,brandColor:"#123c2c",themeMode:"light"};
    for(const [key,value] of Object.entries(initial))await client.query("INSERT INTO business_settings(business_id,key,value) VALUES($1,$2,$3::jsonb) ON CONFLICT(business_id,key) DO UPDATE SET value=EXCLUDED.value",[business.id,key,JSON.stringify(value)]);
    await client.query(
      "INSERT INTO products(business_id,catalog_key,catalog_unit_config_version,family_key,family_name,image_source,image_license,name,category,sku,description,image_url,modes,price_lb,price_detail,price_unit,cost_price,cost_lb,cost_detail,cost_unit,detail_label,unit_label,stock,low_stock,offer_price,offer_start,offer_end,active,availability_managed,amount_min,amount_increment,amount_base_unit,variant_label,created_at,updated_at) "+
      "SELECT $1,catalog_key,catalog_unit_config_version,family_key,family_name,image_source,image_license,name,category,sku,description,image_url,modes,price_lb,price_detail,price_unit,cost_price,cost_lb,cost_detail,cost_unit,detail_label,unit_label,stock,low_stock,offer_price,offer_start,offer_end,active,availability_managed,amount_min,amount_increment,amount_base_unit,variant_label,NOW(),NOW() FROM products WHERE business_id=$2",
      [business.id,base.rows[0].id]
    );
    const hash=await bcrypt.hash(password,12);
    const owner=await client.query("INSERT INTO users(business_id,username,email,name,role,password_hash,areas) VALUES($1,$2,$3,$4,'admin',$5,$6::jsonb) RETURNING id",[business.id,username,email,ownerName,hash,JSON.stringify(AREAS)]);
    user=owner.rows[0];await client.query("COMMIT");
  }catch(error){await client.query("ROLLBACK");throw error;}
  finally{client.release();}
  res.cookie("colmado_session",signSession(business.id,user.id,Date.now()+cookieOptions.maxAge),cookieOptions);
  res.status(201).json({ok:true,business:{name:business.name,slug:business.slug,catalogUrl:"/catalogo/"+business.slug,adminUrl:"/acceso/"+business.slug}});
}));
app.post("/api/login",asyncRoute(async(req,res)=>{
  const login=clean(req.body.email||req.body.username,254).toLowerCase().normalize("NFC"),password=String(req.body.password||""),pin=String(req.body.pin||"");
  const slug=clean(req.body.businessSlug,60);
  let business,user;
  if(slug){
    business=await findBusinessBySlug(slug);
    if(!business||!business.active)throw fail(404,"El enlace de acceso no corresponde a un colmado activo.");
    user=await tenantContext.run({businessId:Number(business.id)},async()=>{
      const {rows}=await pool.query("SELECT * FROM users WHERE (LOWER(username)=$1 OR LOWER(COALESCE(email,''))=$1) AND active=TRUE LIMIT 1",[login]);
      const candidate=rows[0];
      const validPassword=!!(candidate&&password&&await bcrypt.compare(password,candidate.password_hash));
      const validPin=!!(candidate&&pin&&candidate.pin_hash&&await bcrypt.compare(pin,candidate.pin_hash));
      if(!candidate||(!validPassword&&!validPin))throw fail(401,"Usuario o contraseña incorrectos.");
      return candidate;
    });
  }else{
    const {rows}=await pool.query(
      "SELECT u.*,b.id AS matched_business_id,b.slug AS business_slug FROM users u JOIN businesses b ON b.id=u.business_id WHERE (LOWER(u.username)=$1 OR LOWER(COALESCE(u.email,''))=$1) AND u.active=TRUE AND b.active=TRUE",
      [login]
    );
    const matches=[];
    for(const candidate of rows){
      const validPassword=!!(password&&await bcrypt.compare(password,candidate.password_hash));
      const validPin=!!(pin&&candidate.pin_hash&&await bcrypt.compare(pin,candidate.pin_hash));
      if(validPassword||validPin)matches.push(candidate);
    }
    if(matches.length!==1)throw fail(401,matches.length>1?"Hay varias cuentas con esos datos. Entra usando el enlace de acceso de tu colmado.":"Usuario o contraseña incorrectos.");
    user=matches[0];
    business={id:Number(user.matched_business_id)};
  }
  res.cookie("colmado_session",signSession(business.id,user.id,Date.now()+cookieOptions.maxAge),cookieOptions);
  res.json({ok:true});
}));
app.post("/api/logout",(req,res)=>{res.clearCookie("colmado_session",{httpOnly:true,secure:isProduction,sameSite:"lax",path:"/"});res.json({ok:true});});
app.get("/api/admin/me",authenticate,(req,res)=>res.json({user:req.user,areas:AREAS}));

app.get("/api/admin/dashboard",authenticate,requireArea("dashboard"),asyncRoute(async(req,res)=>{
  const [sales,pending,low,recent,profit,costs,lowStockProducts,recentSales]=await Promise.all([
    pool.query("SELECT COALESCE((SELECT SUM(total) FROM invoices WHERE (created_at AT TIME ZONE 'America/Santo_Domingo')::date=(NOW() AT TIME ZONE 'America/Santo_Domingo')::date),0)+COALESCE((SELECT SUM(total) FROM orders WHERE status='Entregado' AND (created_at AT TIME ZONE 'America/Santo_Domingo')::date=(NOW() AT TIME ZONE 'America/Santo_Domingo')::date),0) AS sales_today,COALESCE((SELECT SUM(total) FROM invoices WHERE (created_at AT TIME ZONE 'America/Santo_Domingo')::date=(NOW() AT TIME ZONE 'America/Santo_Domingo')::date-1),0)+COALESCE((SELECT SUM(total) FROM orders WHERE status='Entregado' AND (created_at AT TIME ZONE 'America/Santo_Domingo')::date=(NOW() AT TIME ZONE 'America/Santo_Domingo')::date-1),0) AS sales_yesterday,(SELECT COUNT(*) FROM invoices WHERE (created_at AT TIME ZONE 'America/Santo_Domingo')::date=(NOW() AT TIME ZONE 'America/Santo_Domingo')::date)::int AS invoices_today,(SELECT COUNT(*) FROM invoices WHERE (created_at AT TIME ZONE 'America/Santo_Domingo')::date=(NOW() AT TIME ZONE 'America/Santo_Domingo')::date-1)::int AS invoices_yesterday,(SELECT COUNT(*) FROM orders WHERE status NOT IN ('Entregado','Cancelado'))::int AS open_orders"),
    pool.query("SELECT COUNT(*)::int AS count FROM orders WHERE status='Pendiente'"),
    pool.query("SELECT COUNT(*)::int AS count FROM products WHERE active=TRUE AND stock<=low_stock"),
    pool.query("SELECT id,customer_name,total,status,created_at FROM orders ORDER BY created_at DESC LIMIT 6"),
    pool.query("SELECT COALESCE((SELECT SUM(COALESCE((item->>'lineTotal')::numeric,0)-COALESCE((item->>'unitCost')::numeric,0)*COALESCE((item->>'qty')::numeric,0)) FROM invoices i CROSS JOIN LATERAL jsonb_array_elements(i.items) item WHERE (i.created_at AT TIME ZONE 'America/Santo_Domingo')::date=(NOW() AT TIME ZONE 'America/Santo_Domingo')::date),0)+COALESCE((SELECT SUM(COALESCE((item->>'lineTotal')::numeric,0)-COALESCE((item->>'unitCost')::numeric,0)*COALESCE((item->>'qty')::numeric,0)) FROM orders o CROSS JOIN LATERAL jsonb_array_elements(o.items) item WHERE o.status='Entregado' AND (o.created_at AT TIME ZONE 'America/Santo_Domingo')::date=(NOW() AT TIME ZONE 'America/Santo_Domingo')::date),0) AS estimated_profit_today"),
    pool.query("SELECT COUNT(*)::int AS total,COUNT(*) FILTER(WHERE (modes ? 'lb' AND COALESCE(cost_lb,0)<=0) OR (modes ? 'detail' AND COALESCE(cost_detail,0)<=0) OR (modes ? 'unit' AND COALESCE(cost_unit,0)<=0))::int AS missing FROM products WHERE active=TRUE"),
    pool.query("SELECT id,name,category,stock,low_stock,unit_label,modes FROM products WHERE active=TRUE AND stock<=low_stock ORDER BY stock ASC, name"),
    pool.query("SELECT id,'Factura' AS source,customer_name,total,payment_method,created_at FROM invoices WHERE (created_at AT TIME ZONE 'America/Santo_Domingo')::date >= (NOW() AT TIME ZONE 'America/Santo_Domingo')::date-1 UNION ALL SELECT id,'Pedido entregado' AS source,customer_name,total,payment_method,created_at FROM orders WHERE status='Entregado' AND (created_at AT TIME ZONE 'America/Santo_Domingo')::date >= (NOW() AT TIME ZONE 'America/Santo_Domingo')::date-1 ORDER BY created_at DESC LIMIT 100")
  ]);
  res.json({salesToday:n(sales.rows[0].sales_today),salesYesterday:n(sales.rows[0].sales_yesterday),invoicesToday:sales.rows[0].invoices_today,invoicesYesterday:sales.rows[0].invoices_yesterday,openOrders:sales.rows[0].open_orders,pendingOrders:pending.rows[0].count,lowStock:low.rows[0].count,lowStockProducts:lowStockProducts.rows,estimatedProfitToday:n(profit.rows[0].estimated_profit_today),costsConfigured:costs.rows[0].total>0&&costs.rows[0].missing===0,recentOrders:recent.rows,recentSales:recentSales.rows});
}));

app.get("/api/admin/products",authenticate,requireArea("productos"),asyncRoute(async(req,res)=>{const {rows}=await pool.query("SELECT * FROM products ORDER BY category,name");res.json({products:rows});}));
function productInput(body) {
  const p={
    name:clean(body.name,140),category:clean(body.category,80),sku:clean(body.sku,50),description:clean(body.description,500),
    image_url:clean(body.image_url,1000000),modes:Array.isArray(body.modes)?[...new Set(body.modes.filter(m=>["lb","detail","unit","amount"].includes(m)))]:[],
    price_lb:Math.max(0,money(body.price_lb)),price_detail:Math.max(0,money(body.price_detail)),price_unit:Math.max(0,money(body.price_unit)),cost_price:Math.max(0,money(body.cost_price)),cost_lb:Math.max(0,money(body.cost_lb)),cost_detail:Math.max(0,money(body.cost_detail)),cost_unit:Math.max(0,money(body.cost_unit)),
    detail_label:clean(body.detail_label||"Porción",40),unit_label:clean(body.unit_label||"Unidad",40),
    amount_min:Math.max(0,money(body.amount_min??10)),amount_increment:Math.max(0.01,money(body.amount_increment??5)),amount_base_unit:clean(body.amount_base_unit||"lb",12),
    stock:Math.max(0,n(body.stock)),low_stock:Math.max(0,n(body.low_stock)),
    offer_price:body.offer_price===""||body.offer_price==null?null:Math.max(0,money(body.offer_price)),
    offer_start:body.offer_start||null,offer_end:body.offer_end||null,active:body.active!==false
  };
  if(!p.name||!p.category||!p.modes.length) throw fail(400,"Nombre, categoría y modalidad son obligatorios.");
  if((p.modes.includes("lb")&&p.price_lb<=0)||(p.modes.includes("detail")&&p.price_detail<=0)||(p.modes.includes("unit")&&p.price_unit<=0)||(p.modes.includes("amount")&&(p.price_lb<=0||p.amount_min<=0))) throw fail(400,"Configura el precio base por libra y el importe mínimo para la venta al detalle.");
  return p;
}
const productColumns=["name","category","sku","description","image_url","modes","price_lb","price_detail","price_unit","cost_price","cost_lb","cost_detail","cost_unit","detail_label","unit_label","amount_min","amount_increment","amount_base_unit","stock","low_stock","offer_price","offer_start","offer_end","active"];
app.post("/api/admin/products",authenticate,requireArea("productos"),asyncRoute(async(req,res)=>{
  const p=productInput(req.body),values=productColumns.map(k=>k==="modes"?JSON.stringify(p[k]):p[k]);
  const marks=productColumns.map((k,i)=>"$"+(i+1)+(k==="modes"?"::jsonb":""));
  const sql="INSERT INTO products("+productColumns.join(",")+") VALUES("+marks.join(",")+") RETURNING *";
  const {rows}=await pool.query(sql,values);res.status(201).json({product:rows[0]});
}));
app.put("/api/admin/products/:id",authenticate,requireArea("productos"),asyncRoute(async(req,res)=>{
  const p=productInput(req.body),values=productColumns.map(k=>k==="modes"?JSON.stringify(p[k]):p[k]);
  const sets=productColumns.map((k,i)=>k+"=$"+(i+1)+(k==="modes"?"::jsonb":""));
  const sql="UPDATE products SET "+sets.join(",")+",updated_at=NOW() WHERE id=$"+(values.length+1)+" RETURNING *";
  const {rows}=await pool.query(sql,[...values,Number(req.params.id)]);if(!rows[0]) throw fail(404,"Producto no encontrado.");res.json({product:rows[0]});
}));
app.patch("/api/admin/products/:id/quick-setup",authenticate,requireArea("productos"),asyncRoute(async(req,res)=>{
  const id=Number(req.params.id),priceInput=req.body.price,stock=Math.max(0,n(req.body.stock));
  const {rows}=await pool.query("SELECT * FROM products WHERE id=$1 AND catalog_key IS NOT NULL",[id]);
  const product=rows[0];
  if(!product) throw fail(404,"Plantilla de producto no encontrada.");
  const mode=Array.isArray(product.modes)&&product.modes.length?product.modes[0]:"unit";
  const priceField=mode==="lb"?"price_lb":mode==="detail"?"price_detail":"price_unit";
  const price=priceInput===""||priceInput==null?n(product[priceField]):Math.max(0,money(priceInput));
  if(price<=0) throw fail(400,"Coloca un precio mayor que cero.");
  if(stock<=0) throw fail(400,"Coloca una existencia mayor que cero para publicar el producto.");
  if(mode==="unit"&&!Number.isInteger(stock)) throw fail(400,"La existencia de este producto debe registrarse en unidades enteras.");
  const {rows:updated}=await pool.query("UPDATE products SET "+priceField+"=$1,stock=$2,active=TRUE,updated_at=NOW() WHERE id=$3 RETURNING *",[price,stock,id]);
  res.json({product:updated[0]});
}));
app.patch("/api/admin/products/:id/availability",authenticate,requireArea("productos"),asyncRoute(async(req,res)=>{
  const id=Number(req.params.id),active=req.body.active;
  if(typeof active!=="boolean") throw fail(400,"Indica si el producto estará activo o inactivo.");
  const {rows}=await pool.query("SELECT * FROM products WHERE id=$1",[id]);
  const product=rows[0];
  if(!product) throw fail(404,"Producto no encontrado.");
  if(active){
    const modes=Array.isArray(product.modes)?product.modes:[];
    if(!modes.length) throw fail(400,"Activa al menos una modalidad de venta antes de publicar.");
    const missing=modes.some(mode=>{
      const field=mode==="lb"||mode==="amount"?"price_lb":mode==="detail"?"price_detail":"price_unit";
      return n(product[field])<=0;
    });
    if(missing) throw fail(400,"Configura un precio para cada modalidad de venta antes de activar el producto.");
    if(n(product.stock)<=0) throw fail(400,"Registra una existencia mayor que cero antes de activar el producto.");
    if(modes.includes("unit")&&!Number.isInteger(n(product.stock))) throw fail(400,"La existencia de este producto debe ser un número entero.");
  }
  const {rows:updated}=await pool.query("UPDATE products SET active=$1,availability_managed=TRUE,updated_at=NOW() WHERE id=$2 RETURNING id,name,active",[active,id]);
  res.json({product:updated[0]});
}));
app.delete("/api/admin/products/:id",authenticate,requireArea("productos"),asyncRoute(async(req,res)=>{
  const {rowCount}=await pool.query("UPDATE products SET active=FALSE,updated_at=NOW() WHERE id=$1",[Number(req.params.id)]);
  if(!rowCount) throw fail(404,"Producto no encontrado.");res.json({ok:true});
}));

app.get("/api/admin/orders",authenticate,requireArea("pedidos"),asyncRoute(async(req,res)=>{const {rows}=await pool.query("SELECT * FROM orders ORDER BY created_at DESC LIMIT 500");res.json({orders:rows});}));
app.patch("/api/admin/orders/:id",authenticate,requireArea("pedidos"),asyncRoute(async(req,res)=>{
  const status=clean(req.body.status,30),allowed=["Pendiente","Preparando","En camino","Entregado","Cancelado"];
  if(!allowed.includes(status)) throw fail(400,"Estado no válido.");
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const {rows}=await client.query("SELECT * FROM orders WHERE id=$1 FOR UPDATE",[Number(req.params.id)]),order=rows[0];
    if(!order) throw fail(404,"Pedido no encontrado.");
    if(order.status==="Cancelado"&&status!=="Cancelado") throw fail(409,"No se puede reabrir un pedido cancelado desde aquí.");
    if(order.status==="Entregado"&&status!=="Entregado") throw fail(409,"Un pedido entregado no puede retroceder de estado.");
    if(status==="Entregado"&&!order.stock_deducted) await deductStock(client,order.items);
    if(status==="Cancelado"&&order.status!=="Cancelado"&&order.stock_deducted) await restoreStock(client,order.items);
    const deliveryPerson=clean(req.body.deliveryPerson??order.delivery_person,100);
    const deliveryCost=Math.max(0,money(req.body.deliveryCost??order.delivery_cost));
    const saved=await client.query("UPDATE orders SET status=$1,employee_id=$2,stock_deducted=CASE WHEN $1='Cancelado' AND $6=TRUE THEN FALSE WHEN $1='Entregado' THEN TRUE ELSE stock_deducted END,delivery_person=$4,delivery_cost=$5,updated_at=NOW() WHERE id=$3 RETURNING *",[status,req.user.id,order.id,deliveryPerson,deliveryCost,status==="Cancelado"&&order.status!=="Cancelado"&&order.stock_deducted]);
    await client.query("COMMIT");res.json({order:saved.rows[0]});
  } catch(error) {await client.query("ROLLBACK");throw error;} finally {client.release();}
}));


app.post("/api/public/customers/register/:slug",bindPublicBusiness("slug"),asyncRoute(async(req,res)=>{
  const name=clean(req.body.name,100),email=clean(req.body.email,254).toLowerCase(),phone=clean(req.body.phone,40),password=String(req.body.password||"");
  if(name.length<2||!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)||phone.length<7||password.length<10)throw fail(400,"Completa nombre, correo y teléfono. La contraseña debe tener al menos 10 caracteres.");
  const hash=await bcrypt.hash(password,12);
  try {
    const {rows}=await pool.query("INSERT INTO customers(business_id,name,email,phone,password_hash) VALUES($1,$2,$3,$4,$5) RETURNING id,name,email,phone,address,sector",[req.business.id,name,email,phone,hash]);
    res.cookie("colmado_customer",signSession(req.business.id,rows[0].id,Date.now()+30*24*60*60*1000),{...cookieOptions,maxAge:30*24*60*60*1000});
    res.status(201).json({customer:rows[0]});
  } catch(error) {if(error.code==="23505")throw fail(409,"Ya existe una cuenta con ese correo en este colmado.");throw error;}
}));
app.post("/api/public/customers/login/:slug",bindPublicBusiness("slug"),asyncRoute(async(req,res)=>{
  const identifier=clean(req.body.identifier||req.body.email,254).trim(),password=String(req.body.password||"");
  if(!identifier||!password)throw fail(400,"Escribe tu correo o nombre completo y tu contraseña.");
  const {rows}=await pool.query("SELECT id,name,email,phone,address,sector,password_hash,active FROM customers WHERE business_id=$1 AND (lower(email)=lower($2) OR lower(name)=lower($2)) ORDER BY id LIMIT 2",[req.business.id,identifier]);
  if(rows.length>1)throw fail(409,"Hay más de una cuenta con ese nombre. Inicia sesión con tu correo electrónico.");
  const customer=rows[0];
  if(!customer||!customer.active||!await bcrypt.compare(password,customer.password_hash))throw fail(401,"Correo o nombre y contraseña incorrectos.");
  res.cookie("colmado_customer",signSession(req.business.id,customer.id,Date.now()+30*24*60*60*1000),{...cookieOptions,maxAge:30*24*60*60*1000});
  const {password_hash,...profile}=customer;res.json({customer:profile});
}));
app.get("/api/public/customers/me/:slug",bindPublicBusiness("slug"),asyncRoute(async(req,res)=>{
  const session=readSession(req.cookies.colmado_customer);
  if(!session||session.businessId!==Number(req.business.id))throw fail(401,"Inicia sesión como cliente para continuar.");
  const {rows}=await pool.query("SELECT id,name,email,phone,address,sector FROM customers WHERE id=$1 AND business_id=$2 AND active=TRUE",[session.userId,req.business.id]);
  if(!rows[0])throw fail(401,"La sesión de cliente no está activa.");
  res.json({customer:rows[0]});
}));
app.patch("/api/public/customers/me/:slug",bindPublicBusiness("slug"),asyncRoute(async(req,res)=>{
  const session=readSession(req.cookies.colmado_customer);
  if(!session||session.businessId!==Number(req.business.id))throw fail(401,"Inicia sesión como cliente para continuar.");
  const name=clean(req.body.name,100),phone=clean(req.body.phone,40),address=clean(req.body.address,250),sector=clean(req.body.sector,100);
  if(name.length<2||phone.length<7)throw fail(400,"Completa nombre y teléfono.");
  const {rows}=await pool.query("UPDATE customers SET name=$1,phone=$2,address=$3,sector=$4,updated_at=NOW() WHERE id=$5 AND business_id=$6 RETURNING id,name,email,phone,address,sector",[name,phone,address,sector,session.userId,req.business.id]);
  if(!rows[0])throw fail(401,"La sesión de cliente no está activa.");
  res.json({customer:rows[0]});
}));
app.post("/api/public/customers/logout/:slug",bindPublicBusiness("slug"),asyncRoute(async(req,res)=>{
  res.clearCookie("colmado_customer",{httpOnly:true,secure:isProduction,sameSite:"lax",path:"/"});
  res.json({ok:true});
}));

async function publicCustomerForCart(req){
  const session=readSession(req.cookies.colmado_customer);
  if(!session||session.businessId!==Number(req.business.id))throw fail(401,"Inicia sesión en este colmado para sincronizar tu carrito.");
  const {rows}=await pool.query("SELECT id FROM customers WHERE id=$1 AND business_id=$2 AND active=TRUE",[session.userId,req.business.id]);
  if(!rows[0])throw fail(401,"La sesión de cliente no está activa.");
  return rows[0];
}
app.get("/api/public/customers/cart/:slug",bindPublicBusiness("slug"),asyncRoute(async(req,res)=>{
  const customer=await publicCustomerForCart(req);
  const {rows}=await pool.query("SELECT items FROM customer_carts WHERE business_id=$1 AND customer_id=$2",[req.business.id,customer.id]);
  res.json({items:rows[0]?.items||[]});
}));
app.put("/api/public/customers/cart/:slug",bindPublicBusiness("slug"),asyncRoute(async(req,res)=>{
  const customer=await publicCustomerForCart(req),items=Array.isArray(req.body.items)?req.body.items:[];
  if(items.length>100)throw fail(400,"El carrito supera el límite permitido.");
  const safe=items.map(item=>({productId:Number(item.productId),mode:clean(item.mode,20),qty:n(item.qty)})).filter(item=>Number.isInteger(item.productId)&&item.productId>0&&item.qty>0&&item.qty<=10000);
  await pool.query("INSERT INTO customer_carts(business_id,customer_id,items,updated_at) VALUES($1,$2,$3::jsonb,NOW()) ON CONFLICT(business_id,customer_id) DO UPDATE SET items=EXCLUDED.items,updated_at=NOW()",[req.business.id,customer.id,JSON.stringify(safe)]);
  res.json({ok:true,items:safe});
}));
app.post("/api/public/orders/:slug",bindPublicBusiness("slug"),asyncRoute(async(req,res)=>{
  const customerSession=readSession(req.cookies.colmado_customer);
  if(!customerSession||customerSession.businessId!==Number(req.business.id))throw fail(401,"Inicia sesión en este colmado para realizar tu pedido.");
  const customerResult=await pool.query("SELECT id,name,email,phone FROM customers WHERE id=$1 AND business_id=$2 AND active=TRUE",[customerSession.userId,req.business.id]);
  if(!customerResult.rows[0])throw fail(401,"La sesión de cliente no está activa.");
  req.customer=customerResult.rows[0];
  const name=clean(req.customer.name,100),phone=clean(req.customer.phone,40),address=clean(req.body.address,250);
  const sector=clean(req.body.sector,100),note=clean(req.body.note,500),payment=clean(req.body.paymentMethod||"Efectivo",30);
  if(name.length<2||phone.length<7||address.length<5) throw fail(400,"Completa nombre, teléfono y dirección.");
  if(!["Efectivo","Transferencia","Tarjeta","Fiado"].includes(payment)) throw fail(400,"Método de pago no válido.");
  const client=await pool.connect();
  let settings,items,totals,order;
  try {
    await client.query("BEGIN");
    settings=await getSettings(client);
    items=await quoteItems(client,req.body.items,true);
    const containsAlcohol=items.some(item=>item.category==="Cervezas");
    if(containsAlcohol&&req.body.ageConfirmed!==true) throw fail(400,"Confirma que tienes 18 años o más. El colmado verificará tu documento al entregar.");
    totals=calculateTotals(items,settings,settings.deliveryFee);
    await deductStock(client,items);
    const saved=await client.query("INSERT INTO orders(customer_name,customer_phone,address,sector,note,delivery_fee,subtotal,itbis,total,payment_method,items,stock_deducted,age_confirmed) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,TRUE,$12) RETURNING id,total,status,created_at",
      [name,phone,address,sector,note,totals.delivery,totals.subtotal,totals.itbis,totals.total,payment,JSON.stringify(items),items.some(item=>item.category==="Cervezas")&&req.body.ageConfirmed===true]);
    order=saved.rows[0];
    await client.query("COMMIT");
  } catch(error) {
    await client.query("ROLLBACK");throw error;
  } finally {client.release();}
  const digits=String(settings.whatsapp||"").replace(/\D/g,"");
  const lines=items.map(i=>"• "+i.name+" — "+i.qty+" "+i.label+" x RD$"+i.unitPrice.toFixed(2)+" = RD$"+i.lineTotal.toFixed(2));
  const message=[settings.whatsappMessage||"Hola, quiero realizar este pedido:","Pedido #"+order.id,...lines,
    "Subtotal: RD$"+totals.subtotal.toFixed(2),"ITBIS: RD$"+totals.itbis.toFixed(2),
    "Delivery: RD$"+totals.delivery.toFixed(2),"TOTAL: RD$"+totals.total.toFixed(2),
    "Cliente: "+name,"Teléfono: "+phone,"Dirección: "+address,sector?"Sector: "+sector:"",note?"Nota: "+note:"","Pago: "+payment].filter(Boolean).join("\n");
  res.status(201).json({order,whatsappUrl:digits?"https://wa.me/"+digits+"?text="+encodeURIComponent(message):null});
}));

app.post("/api/admin/invoices",authenticate,requireArea("caja"),asyncRoute(async(req,res)=>{
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const items=await quoteItems(client,req.body.items,true);
    await deductStock(client,items);
    const settings=await getSettings(client),totals=calculateTotals(items,settings,0,req.body.discount);
    const payment=clean(req.body.paymentMethod||"Efectivo",30);
    if(!["Efectivo","Transferencia","Tarjeta","Fiado"].includes(payment)) throw fail(400,"Método de pago no válido.");
    const received=payment==="Efectivo"?Math.max(0,money(req.body.cashReceived)):0;
    if(payment==="Efectivo"&&received<totals.total) throw fail(400,"El efectivo recibido no cubre el total.");
    const {rows}=await client.query("INSERT INTO invoices(customer_name,subtotal,discount,itbis,total,payment_method,cash_received,change_due,items,employee_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10) RETURNING *",
      [clean(req.body.customerName||"Venta de mostrador",100),totals.subtotal,totals.discount,totals.itbis,totals.total,payment,received,money(received-totals.total),JSON.stringify(items),req.user.id]);
    await client.query("COMMIT");res.status(201).json({invoice:rows[0]});
  } catch(error) {await client.query("ROLLBACK");throw error;} finally {client.release();}
}));
app.get("/api/admin/invoices",authenticate,requireArea("caja"),asyncRoute(async(req,res)=>{
  const date=/^\d{4}-\d{2}-\d{2}$/.test(req.query.date||"")?req.query.date:"";
  const sql="SELECT * FROM (SELECT id,'Factura' AS source,customer_name,subtotal,discount,itbis,total,payment_method,cash_received,change_due,items,employee_id,created_at FROM invoices UNION ALL SELECT id,'Pedido entregado' AS source,customer_name,0 AS subtotal,0 AS discount,0 AS itbis,total,payment_method,0 AS cash_received,0 AS change_due,items,NULL::bigint AS employee_id,created_at FROM orders WHERE status='Entregado') sales "+(date?"WHERE (created_at AT TIME ZONE 'America/Santo_Domingo')::date=$1::date ":"")+"ORDER BY created_at DESC"+(date?"":" LIMIT 500");
  const {rows}=date?await pool.query(sql,[date]):await pool.query(sql);
  res.json({invoices:rows,date:date||null});
}));

app.post("/api/admin/inventory/counts",authenticate,requireArea("inventario"),asyncRoute(async(req,res)=>{
  if(!Array.isArray(req.body.items)||!req.body.items.length) throw fail(400,"No hay conteos para guardar.");
  const client=await pool.connect();
  try {
    await client.query("BEGIN");const savedItems=[];
    for(const raw of req.body.items) {
      const id=Number(raw.productId),counted=Math.max(0,n(raw.countedStock)),reason=clean(raw.reason||"Conteo físico",120);
      const {rows}=await client.query("SELECT id,name,stock,modes FROM products WHERE id=$1 FOR UPDATE",[id]);
      if(!rows[0]) throw fail(404,"Producto del conteo no encontrado.");
      if(Array.isArray(rows[0].modes)&&rows[0].modes.length===1&&rows[0].modes[0]==="unit"&&!Number.isInteger(counted)) throw fail(400,"El conteo de "+rows[0].name+" debe ser una cantidad entera.");
      const system=n(rows[0].stock),difference=money(counted-system);
      await client.query("UPDATE products SET stock=$1,updated_at=NOW() WHERE id=$2",[counted,id]);
      savedItems.push({productId:id,name:rows[0].name,systemStock:system,countedStock:counted,difference,reason});
    }
    const {rows}=await client.query("INSERT INTO inventory_counts(notes,items,employee_id) VALUES($1,$2::jsonb,$3) RETURNING *",[clean(req.body.notes,500),JSON.stringify(savedItems),req.user.id]);
    await client.query("COMMIT");res.status(201).json({count:rows[0]});
  } catch(error) {await client.query("ROLLBACK");throw error;} finally {client.release();}
}));
app.get("/api/admin/inventory/counts",authenticate,requireArea("inventario"),asyncRoute(async(req,res)=>{const {rows}=await pool.query("SELECT * FROM inventory_counts ORDER BY created_at DESC LIMIT 100");res.json({counts:rows});}));

app.get("/api/admin/employees",authenticate,requireArea("empleados"),asyncRoute(async(req,res)=>{
  const {rows}=await pool.query("SELECT id,username,email,name,phone,role,areas,shift,active,created_at FROM users ORDER BY name");res.json({employees:rows});
}));
app.post("/api/admin/employees",authenticate,requireArea("empleados"),asyncRoute(async(req,res)=>{
  const username=clean(req.body.username,40).toLowerCase(),email=clean(req.body.email,254).toLowerCase(),name=clean(req.body.name,100),password=String(req.body.password||""),pin=String(req.body.pin||"");
  const areas=Array.isArray(req.body.areas)?req.body.areas.filter(a=>AREAS.includes(a)):[];
  if(!/^[a-z0-9_.-]{3,40}$/.test(username)||!/^\S+@\S+\.\S+$/.test(email)||name.length<2||password.length<8) throw fail(400,"Indica nombre, usuario válido, correo válido y contraseña de al menos 8 caracteres.");
  if(pin&&(pin.length<4||pin.length>8||!Array.from(pin).every(ch=>ch>="0"&&ch<="9"))) throw fail(400,"El PIN debe contener entre 4 y 8 dígitos.");
  const hash=await bcrypt.hash(password,12),pinHash=pin?await bcrypt.hash(pin,10):null;
  const {rows}=await pool.query("INSERT INTO users(username,email,name,phone,role,password_hash,pin_hash,areas,shift) VALUES($1,$2,$3,$4,'employee',$5,$6,$7::jsonb,$8) RETURNING id,username,email,name,phone,role,areas,shift,active",
    [username,email,name,clean(req.body.phone,40),hash,pinHash,JSON.stringify(areas),clean(req.body.shift,60)]);
  res.status(201).json({employee:rows[0]});
}));
app.put("/api/admin/employees/:id",authenticate,requireArea("empleados"),asyncRoute(async(req,res)=>{
  const id=Number(req.params.id);if(id===Number(req.user.id)&&req.body.active===false) throw fail(400,"No puedes desactivar tu propio usuario.");
  const areas=Array.isArray(req.body.areas)?req.body.areas.filter(a=>AREAS.includes(a)):[];
  const email=clean(req.body.email,254).toLowerCase();
  if(email&&!/^\S+@\S+\.\S+$/.test(email)) throw fail(400,"Indica un correo electrónico válido.");
  const password=String(req.body.password||""),pin=String(req.body.pin||"");
  if(password&&password.length<8) throw fail(400,"La nueva contraseña debe tener al menos 8 caracteres.");
  if(pin&&(pin.length<4||pin.length>8||!Array.from(pin).every(ch=>ch>="0"&&ch<="9"))) throw fail(400,"El PIN debe contener entre 4 y 8 dígitos.");
  const passwordHash=password?await bcrypt.hash(password,12):null;
  const pinHash=pin?await bcrypt.hash(pin,10):null;
  const {rows}=await pool.query("UPDATE users SET email=COALESCE(NULLIF($1,''),email),name=$2,phone=$3,areas=$4::jsonb,shift=$5,active=$6,password_hash=COALESCE($7,password_hash),pin_hash=COALESCE($8,pin_hash) WHERE id=$9 AND role<>'admin' RETURNING id,username,email,name,phone,role,areas,shift,active",
    [email,clean(req.body.name,100),clean(req.body.phone,40),JSON.stringify(areas),clean(req.body.shift,60),req.body.active!==false,passwordHash,pinHash,id]);
  if(!rows[0]) throw fail(404,"Empleado no encontrado o no editable.");res.json({employee:rows[0]});
}));

app.get("/api/admin/settings",authenticate,requireArea("configuracion"),asyncRoute(async(req,res)=>res.json({settings:await getSettings()})));
app.put("/api/admin/settings",authenticate,requireArea("configuracion"),asyncRoute(async(req,res)=>{
  const allowed=["businessName","rnc","phone","whatsapp","address","deliveryFee","itbisEnabled","itbisRate","whatsappMessage","businessSlug","brandColor","accentColor","backgroundColor","surfaceColor","textColor","themeMode","catalogPublished","logoUrl"],values={};
  for(const key of allowed) if(Object.prototype.hasOwnProperty.call(req.body,key)) values[key]=req.body[key];
  if(values.deliveryFee!==undefined) values.deliveryFee=Math.max(0,money(values.deliveryFee));
  if(values.itbisRate!==undefined) values.itbisRate=Math.min(100,Math.max(0,n(values.itbisRate)));
  if(values.businessName!==undefined) values.businessName=clean(values.businessName,120);
  if(values.whatsapp!==undefined) values.whatsapp=clean(values.whatsapp,30);
  if(values.businessName!==undefined) values.businessName=clean(values.businessName,120);
  if(values.businessSlug!==undefined){values.businessSlug=clean(values.businessSlug,60).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9-]/g,"-").replace(/-+/g,"-").replace(/^-|-$/g,"");if(values.businessSlug.length<3)throw fail(400,"El enlace corto debe tener al menos 3 caracteres.");}
  if(values.brandColor!==undefined&&!/^#[0-9a-fA-F]{6}$/.test(values.brandColor))throw fail(400,"El color debe ser hexadecimal, por ejemplo #123c2c.");
  if(values.accentColor!==undefined&&!/^#[0-9a-fA-F]{6}$/.test(values.accentColor))throw fail(400,"El color secundario debe ser hexadecimal.");
  for(const key of ["backgroundColor","surfaceColor","textColor"])if(values[key]!==undefined&&!/^#[0-9a-fA-F]{6}$/.test(values[key]))throw fail(400,"El color de "+key+" debe ser hexadecimal.");
  if(values.themeMode!==undefined&&!["light","dark"].includes(values.themeMode))throw fail(400,"Selecciona un tema válido.");
  if(values.logoUrl!==undefined&&values.logoUrl!==""&&(!/^data:image\/(png|jpeg|webp);base64,/.test(values.logoUrl)||values.logoUrl.length>1000000))throw fail(400,"El logo debe ser PNG, JPG o WebP y no superar aproximadamente 700 KB.");
  const businessId=Number(req.businessId||tenantContext.getStore()?.businessId);
  for(const [key,value] of Object.entries(values))await pool.query("INSERT INTO business_settings(business_id,key,value) VALUES($1,$2,$3::jsonb) ON CONFLICT(business_id,key) DO UPDATE SET value=EXCLUDED.value",[businessId,key,JSON.stringify(value)]);
  const merged=await getSettings();
  await pool.query("UPDATE businesses SET name=$1,slug=$2,phone=$3,whatsapp=$4,address=$5,rnc=$6,brand_color=$7,theme_mode=$8,published=$9,logo_url=$10,updated_at=NOW() WHERE id=$11",
    [merged.businessName,merged.businessSlug,merged.phone,merged.whatsapp,merged.address,merged.rnc,merged.brandColor,merged.themeMode,merged.catalogPublished!==false,merged.logoUrl||"",businessId]);
  res.json({settings:merged,catalogUrl:"/catalogo/"+merged.businessSlug});
}));

app.post("/api/admin/cash-drawer/open",authenticate,requireArea("caja"),asyncRoute(async(req,res)=>{
  const source=clean(req.body.source||"printer",30),invoiceId=Number(req.body.invoiceId)||null;
  const received=Math.max(0,money(req.body.cashReceived)),change=Math.max(0,money(req.body.changeDue));
  const {rows}=await pool.query("INSERT INTO cash_drawer_sessions(opened_by,source,invoice_id,note) VALUES($1,$2,$3,$4) RETURNING id,opened_at",[req.user.id,source,invoiceId,clean(req.body.note,180)]);
  const session=rows[0];
  if(received>0) await pool.query("INSERT INTO cash_drawer_movements(session_id,business_id,movement_type,amount,reason,employee_id) SELECT $1,business_id,'cash_in',$2,'Efectivo recibido en venta',$3 FROM cash_drawer_sessions WHERE id=$1",[session.id,received,req.user.id]);
  if(change>0) await pool.query("INSERT INTO cash_drawer_movements(session_id,business_id,movement_type,amount,reason,employee_id) SELECT $1,business_id,'cash_out',$2,'Devuelta de venta',$3 FROM cash_drawer_sessions WHERE id=$1",[session.id,change,req.user.id]);
  res.status(201).json({session});
}));
app.post("/api/admin/cash-drawer/movements",authenticate,requireArea("caja"),asyncRoute(async(req,res)=>{
  const type=req.body.type==="cash_out"?"cash_out":req.body.type==="cash_in"?"cash_in":null;
  const amount=money(req.body.amount),reason=clean(req.body.reason,180);
  if(!type||amount<=0||!reason) throw fail(400,"Indica tipo, importe mayor que cero y motivo del movimiento.");
  const {rows:sessions}=await pool.query("SELECT id,business_id FROM cash_drawer_sessions ORDER BY opened_at DESC LIMIT 1");
  if(!sessions[0]) throw fail(409,"Primero registra una apertura de caja desde la gaveta.");
  const {rows}=await pool.query("INSERT INTO cash_drawer_movements(session_id,business_id,movement_type,amount,reason,employee_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",[sessions[0].id,sessions[0].business_id,type,amount,reason,req.user.id]);
  res.status(201).json({movement:rows[0]});
}));
app.get("/api/admin/closings",authenticate,requireArea("cuadre"),asyncRoute(async(req,res)=>{const {rows}=await pool.query("SELECT * FROM cash_closings ORDER BY closing_date DESC,created_at DESC LIMIT 100");res.json({closings:rows});}));
app.post("/api/admin/closings",authenticate,requireArea("cuadre"),asyncRoute(async(req,res)=>{
  const date=/^\d{4}-\d{2}-\d{2}$/.test(req.body.date||"")?req.body.date:new Date().toLocaleDateString("en-CA",{timeZone:"America/Santo_Domingo"});
  const declared=Math.max(0,money(req.body.cashDeclared));
  const [invoices,orders,deliveryCosts,salesBreakdown,drawerSessions]=await Promise.all([
    pool.query("SELECT payment_method,COALESCE(SUM(total),0) AS amount,COUNT(*)::int AS count FROM invoices WHERE (created_at AT TIME ZONE 'America/Santo_Domingo')::date=$1::date GROUP BY payment_method",[date]),
    pool.query("SELECT payment_method,COALESCE(SUM(total),0) AS amount,COUNT(*)::int AS count FROM orders WHERE status='Entregado' AND (created_at AT TIME ZONE 'America/Santo_Domingo')::date=$1::date GROUP BY payment_method",[date]),
    pool.query("SELECT COALESCE(SUM(delivery_cost),0) AS amount FROM orders WHERE status='Entregado' AND (created_at AT TIME ZONE 'America/Santo_Domingo')::date=$1::date",[date]),
    pool.query("SELECT 'mostrador' AS channel,COALESCE(SUM(total),0) AS amount,COUNT(*)::int AS count FROM invoices WHERE (created_at AT TIME ZONE 'America/Santo_Domingo')::date=$1::date UNION ALL SELECT 'pedidos' AS channel,COALESCE(SUM(total),0) AS amount,COUNT(*)::int AS count FROM orders WHERE status='Entregado' AND (created_at AT TIME ZONE 'America/Santo_Domingo')::date=$1::date",[date]),
    pool.query("SELECT s.id,s.opened_at,s.source,s.invoice_id,COALESCE(json_agg(json_build_object('id',m.id,'type',m.movement_type,'amount',m.amount,'reason',m.reason,'createdAt',m.created_at) ORDER BY m.created_at) FILTER (WHERE m.id IS NOT NULL),'[]'::json) AS movements FROM cash_drawer_sessions s LEFT JOIN cash_drawer_movements m ON m.session_id=s.id WHERE (s.opened_at AT TIME ZONE 'America/Santo_Domingo')::date=$1::date GROUP BY s.id ORDER BY s.opened_at",[date])
  ]);
  const payments={};for(const row of [...invoices.rows,...orders.rows]) payments[row.payment_method]=money((payments[row.payment_method]||0)+n(row.amount));
  const expected=money(payments.Efectivo||0),grand=money(Object.values(payments).reduce((sum,v)=>sum+v,0));
  const totalDeliveryCost=money(deliveryCosts.rows[0].amount);
  const byChannel=Object.fromEntries(salesBreakdown.rows.map(row=>[row.channel,{amount:money(row.amount),count:row.count}]));
  const drawer=drawerSessions.rows.map(session=>({...session,movements:session.movements||[],hasMovement:(session.movements||[]).length>0}));
  const totals={date,payments,grandTotal:grand,deliveryCosts:totalDeliveryCost,netAfterDeliveryCosts:money(grand-totalDeliveryCost),invoiceCount:invoices.rows.reduce((sum,row)=>sum+row.count,0),deliveredOrders:orders.rows.reduce((sum,row)=>sum+row.count,0),salesByChannel:byChannel,drawerSessions:drawer,drawerAlerts:drawer.filter(session=>!session.hasMovement).map(session=>({openedAt:session.opened_at,sessionId:session.id,message:"Caja abierta sin movimiento"}))};
  const {rows}=await pool.query("INSERT INTO cash_closings(closing_date,totals,cash_declared,cash_expected,difference,employee_id) VALUES($1::date,$2::jsonb,$3,$4,$5,$6) RETURNING *",[date,JSON.stringify(totals),declared,expected,money(declared-expected),req.user.id]);
  res.status(201).json({closing:rows[0],message:"Cuadre calculado y guardado correctamente."});
}));

app.get("*",(req,res)=>res.sendFile(path.join(process.cwd(),"public","index.html")));
app.use((error,req,res,next)=>{
  const status=error.status||500;if(status>=500) console.error(error);
  res.status(status).json({error:status>=500?"Error interno del servidor. Revisa los registros.":error.message});
});
async function ensureTenantRuntimeRole() {
  if(!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(DATABASE_RUNTIME_ROLE))throw new Error("DATABASE_RUNTIME_ROLE tiene un nombre inválido.");
  const found=await pool.query("SELECT 1 FROM pg_roles WHERE rolname=$1",[DATABASE_RUNTIME_ROLE]);
  if(!found.rows.length) {
    await pool.query("CREATE ROLE "+DATABASE_RUNTIME_ROLE+" NOLOGIN NOSUPERUSER NOBYPASSRLS");
  }
  const membership=await pool.query("SELECT pg_has_role(current_user,$1,'MEMBER') AS member",[DATABASE_RUNTIME_ROLE]);
  if(!membership.rows[0]?.member)await pool.query("GRANT "+DATABASE_RUNTIME_ROLE+" TO CURRENT_USER");
  await pool.query("GRANT USAGE ON SCHEMA public TO "+DATABASE_RUNTIME_ROLE);
  await pool.query("GRANT SELECT,UPDATE ON businesses TO "+DATABASE_RUNTIME_ROLE);
  await pool.query("GRANT SELECT,INSERT,UPDATE,DELETE ON users,products,orders,invoices,inventory_counts,cash_closings,cash_drawer_sessions,cash_drawer_movements,business_settings,customers,customer_carts TO "+DATABASE_RUNTIME_ROLE);
  await pool.query("GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO "+DATABASE_RUNTIME_ROLE);
}

async function startServer() {
  await configureDatabase();
  await initDatabase();
  const migrationPath=path.join(__dirname,"migrations","001-multi-business-foundation.sql");
  if(!fs.existsSync(migrationPath))throw new Error("Falta la migración multi-colmado 001.");
  await pool.query(fs.readFileSync(migrationPath,"utf8"));
  // Categorías detalladas para alimentos y presentaciones habituales del colmado.
  await pool.query("UPDATE products SET category='Aceites y Grasas',updated_at=NOW() WHERE LOWER(name) LIKE '%aceite%' AND category<>'Cuidado Personal y Bebé' AND LOWER(name) NOT LIKE '%bebé%' AND LOWER(name) NOT LIKE '%sardina%' AND LOWER(name) NOT LIKE '%atún%' AND LOWER(name) NOT LIKE '%atun%'");
  await pool.query("UPDATE products SET category='Enlatados y Conservas',updated_at=NOW() WHERE (LOWER(name) LIKE '%sardina%' OR LOWER(name) LIKE '%atún%' OR LOWER(name) LIKE '%atun%') AND category IN ('Aceites y Grasas','Salsas y Condimentos')");
  await pool.query("UPDATE products SET category='Leches',updated_at=NOW() WHERE LOWER(name) LIKE '%leche%' AND category IN ('Lácteos y Huevos','Bebidas y Refrescos','Abarrotes y Granos') AND LOWER(name) NOT LIKE '%galleta%'");
  await pool.query("UPDATE products SET category='Salsas y Condimentos',updated_at=NOW() WHERE category IN ('Enlatados y Conservas','Abarrotes y Granos') AND (LOWER(name) LIKE '%mayonesa%' OR LOWER(name) LIKE '%ketchup%' OR LOWER(name) LIKE '%catchup%' OR LOWER(name) LIKE '%mostaza%' OR LOWER(name) LIKE '%salsa%' OR LOWER(name) LIKE '%vinagre%' OR LOWER(name) LIKE '%ajo en polvo%' OR LOWER(name) LIKE '%cebolla en polvo%') AND LOWER(name) NOT LIKE '%sardina%' AND LOWER(name) NOT LIKE '%atún%' AND LOWER(name) NOT LIKE '%atun%'");
  await pool.query("UPDATE products SET category='Sopas, Caldos y Sazones',updated_at=NOW() WHERE category IN ('Enlatados y Conservas','Abarrotes y Granos') AND (LOWER(name) LIKE '%sopa%' OR LOWER(name) LIKE '%sopita%' OR LOWER(name) LIKE '%caldo%' OR LOWER(name) LIKE '%sazón%' OR LOWER(name) LIKE '%sazon%' OR LOWER(name) LIKE '%gallinita%')");
  await pool.query("UPDATE products SET category='Café, Cocoa e Infusiones',updated_at=NOW() WHERE category='Abarrotes y Granos' AND (LOWER(name) LIKE '%café%' OR LOWER(name) LIKE '%cafe%' OR LOWER(name) LIKE '%cocoa%')");
  // Agrega las presentaciones nuevas a los colmados existentes sin activar productos ni inventar precios o existencias.
  const catalogTemplates=JSON.parse(fs.readFileSync(path.join(__dirname,"catalog","colmado-products.json"),"utf8"));
  const newTemplates=catalogTemplates.filter(item=>item.migration_add_to_existing===true);
  const businesses=(await pool.query("SELECT id FROM businesses WHERE active=TRUE")).rows;
  for(const business of businesses) for(const item of newTemplates) {
    await pool.query(
      "INSERT INTO products(business_id,catalog_key,catalog_unit_config_version,family_key,family_name,image_source,image_license,name,category,sku,description,image_url,modes,detail_label,unit_label,stock,low_stock,active,availability_managed,amount_min,amount_increment,amount_base_unit,variant_label) "+
      "SELECT $1,$2,4,$3,$4,'','',$5,$6,$7,$8,'',$9::jsonb,$10,$11,0,$12,FALSE,FALSE,10,5,'lb',$13 WHERE NOT EXISTS(SELECT 1 FROM products WHERE business_id=$1 AND catalog_key=$2) ON CONFLICT DO NOTHING",
      [business.id,item.catalog_key,item.family_key,item.family_name,item.name,item.category,item.sku,item.description,JSON.stringify(item.modes),item.detail_label,item.unit_label,item.low_stock,item.variant_label]
    );
  }
  await pool.query(`
    CREATE TABLE IF NOT EXISTS customers (
      id BIGSERIAL PRIMARY KEY,
      business_id BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      sector TEXT NOT NULL DEFAULT '',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS customers_business_email_unique_idx ON customers(business_id,lower(email));
    CREATE INDEX IF NOT EXISTS customers_business_idx ON customers(business_id);
    ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
    ALTER TABLE customers FORCE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS tenant_isolation ON customers;
    CREATE POLICY tenant_isolation ON customers
      USING (business_id=NULLIF(current_setting('app.business_id',true),'')::bigint)
      WITH CHECK (business_id=NULLIF(current_setting('app.business_id',true),'')::bigint);
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_carts (
      business_id BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      items JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (business_id,customer_id)
    );
    ALTER TABLE customer_carts ENABLE ROW LEVEL SECURITY;
    ALTER TABLE customer_carts FORCE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS tenant_isolation ON customer_carts;
    CREATE POLICY tenant_isolation ON customer_carts
      USING (business_id=NULLIF(current_setting('app.business_id',true),'')::bigint)
      WITH CHECK (business_id=NULLIF(current_setting('app.business_id',true),'')::bigint);
  `);
  await ensureTenantRuntimeRole();
  app.listen(PORT,"0.0.0.0",()=>console.log("Sistema de colmados activo en puerto "+PORT));
}

startServer().catch(async error=>{
  console.error("No se pudo iniciar:",error);
  if (pool) await pool.end().catch(()=>{});
  if (localDatabase) await localDatabase.close().catch(()=>{});
  process.exit(1);
});
