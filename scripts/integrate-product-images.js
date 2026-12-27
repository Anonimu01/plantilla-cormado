#!/usr/bin/env node
"use strict";

/* Integra fotos reales de Open Facts localmente y registra los productos sin coincidencia. */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const CATALOG = path.join(ROOT, "catalog", "colmado-products.json");
const IMAGE_DIR = path.join(ROOT, "public", "images", "products");
const PLACEHOLDER_DIR = path.join(IMAGE_DIR, "placeholders");
const NO_IMAGE_FILE = path.join(ROOT, "sin_imagen.json");
const SUMMARY_FILE = path.join(ROOT, "reports", "product-images-summary.json");
const USER_AGENT = "MiColmadoApp/1.0";
const S3_BUCKET = "https://openfoodfacts-images.s3.eu-west-3.amazonaws.com/data/";
const DELAY_MS = Math.max(6100, Number(process.env.IMAGE_API_DELAY_MS || 6100));
const WORKERS = Math.max(1, Math.min(8, Number(process.env.IMAGE_WORKERS || 6)));
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const FIELDS = [
  "code", "product_name", "product_name_es", "product_name_en", "generic_name",
  "brands", "quantity", "packaging", "packaging_tags", "countries_tags",
  "image_front_url", "image_url", "selected_images", "images"
].join(",");

const DB = { food: "openfoodfacts", beauty: "openbeautyfacts", products: "openproductsfacts" };
const STOP = new Set([
  "de","del","la","el","los","las","y","e","a","al","en","por","para","con","sin",
  "un","una","unos","unas","the","and","of","with","for","from","product",
  "libra","libras","lb","lbs","unidad","unidades","unit","units","pieza","piezas",
  "porcion","detalle","granel","fresco","fresca","frescos","frescas",
  "botella","botellas","botellin","lata","latas","frasco","frascos","caja","cajas",
  "carton","cartones","paquete","paquetes","funda","fundas","bolsa","bolsas",
  "saco","sacos","sobre","sobres","barra","barras","rollo","rollos","pote","potes",
  "galon","galones","pack","packs","six","case","box","bottle","can","jar","bag",
  "sachet","pouch","tin","sack","kg","gramo","gramos","gr","oz","ml","cl",
  "litro","litros","presentacion","generica","generico","pequena","mediana","grande"
]);

const hostCooldown = new Map();
const hostNextRequestAt = new Map();
const searchCache = new Map();
const stats = {
  total: 0, realImages: 0, placeholders: 0, skippedExisting: 0,
  barcodeLookups: 0, nameSearches: 0, cachedNameSearchHits: 0, apiErrors: 0, downloadErrors: 0
};
const noImage = [];
const CATEGORY = String(process.env.IMAGE_CATEGORY || "").trim();

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function normalize(v) {
  return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
function tokens(v) {
  return [...new Set(normalize(v).split(/[^a-z0-9]+/).filter(x => x.length > 1 && !STOP.has(x)))];
}
function slug(v) {
  return normalize(v).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "categoria";
}
function safeId(p) {
  return String(p.sku || p.id || p.catalog_key || "producto").replace(/[^a-zA-Z0-9_-]/g, "-");
}
function getBrand(p) {
  return p.brand || p.brands || p.marca || p.manufacturer || p.fabricante || "";
}
function searchTerms(p) {
  const raw = [p.name, getBrand(p)].filter(Boolean).join(" ")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:fl\s*oz|fluid\s*ounces?|oz|lbs?|lb|kg|mg|g|ml|cl|litros?|liters?|l)\b/gi, " ")
    .replace(/\b\d+(?:[.,]\d+)?\b/g, " ");
  return tokens(raw).join(" ").trim() || String(p.name || "").trim();
}
function getBarcode(p) {
  for (const key of ["barcode","ean","ean13","ean_13","upc","gtin","codigo_barras","codigoBarras","bar_code","code"]) {
    const v = String(p[key] || "").replace(/\D/g, "");
    if (v.length >= 8 && v.length <= 14) return v;
  }
  return "";
}
function databaseOrder(p) {
  const category = normalize(p.category);
  const name = normalize(p.name);
  if (category.includes("cuidado personal") && /formula infantil|leche de formula|compota|papilla|cereal infantil/.test(name)) {
    return [DB.food, DB.beauty];
  }
  if (category.includes("cuidado personal")) return [DB.beauty, DB.products];
  if (
    category.includes("limpieza") || category.includes("desechables") ||
    category.includes("papeleria") || category.includes("ferreteria") ||
    category.includes("mascotas")
  ) return [DB.products];
  if (category.includes("ofertas") || category.includes("combos")) {
    return /limpieza|detergente|jabon|papel higienico|ferreteria/.test(name)
      ? [DB.products] : [DB.food];
  }
  return [DB.food];
}
function productImage(candidate) {
  const selected = candidate.selected_images && candidate.selected_images.front;
  const display = selected && selected.display;
  const candidates = [
    candidate.image_front_url,
    candidate.image_url,
    display && display.es && (display.es.url || display.es),
    display && display.en && (display.en.url || display.en)
  ];
  return candidates.find(v => typeof v === "string" && /^https?:\/\//i.test(v)) || "";
}
function measures(text, beverage) {
  const out = [];
  const re = /(\d+(?:[.,]\d+)?)\s*(fl\s*oz|fluid\s*ounces?|oz|lbs?|lb|kg|mg|g|ml|cl|litros?|liters?|l)\b/gi;
  let m;
  while ((m = re.exec(String(text || "")))) {
    const n = Number(m[1].replace(",", "."));
    const u = m[2].toLowerCase().replace(/\s+/g, "");
    if (!Number.isFinite(n) || n <= 0) continue;
    let dimension = "mass", base = n;
    if (u === "kg") base = n * 1000;
    else if (u === "mg") base = n / 1000;
    else if (u === "g") base = n;
    else if (u === "lb" || u === "lbs") base = n * 453.59237;
    else if (u === "ml") { dimension = "volume"; base = n; }
    else if (u === "cl") { dimension = "volume"; base = n * 10; }
    else if (u === "l" || u.startsWith("litro")) { dimension = "volume"; base = n * 1000; }
    else if (u === "floz" || u === "fluidounces" || (u === "oz" && beverage)) {
      dimension = "volume"; base = n * 29.5735295625;
    } else if (u === "oz") base = n * 28.349523125;
    out.push({dimension, base});
  }
  return out;
}
function packageKind(text) {
  const s = normalize(text);
  if (/six\s*pack|sixpack|multipack/.test(s)) return "multipack";
  if (/\btetra\s*pak\b|\bbrick\b|\bcarton\b/.test(s)) return "carton";
  if (/\bcaja\b|\bcase\b|\bbox\b/.test(s)) return "box";
  if (/\blata\b|\bcans?\b|\btin\b|enlatad/.test(s)) return "can";
  if (/\bbotella\b|\bbottles?\b|\bbottle\b/.test(s)) return "bottle";
  if (/\bfrasco\b|\bjar\b/.test(s)) return "jar";
  if (/\bsaco\b|\bsack\b/.test(s)) return "sack";
  if (/\bfunda\b|\bbolsa\b|\bbag\b|\bpouch\b|\bsachet\b/.test(s)) return "bag";
  if (/\bpaquete\b|\bpack\b|\bpacket\b/.test(s)) return "pack";
  if (/\bgalon\b|\bgallon\b|\bjug\b/.test(s)) return "jug";
  if (/\bcubo\b|\bbucket\b/.test(s)) return "bucket";
  return "";
}
function compatiblePackage(expected, found) {
  if (!expected) return true;
  if (!found) return false;
  if (expected === "pack") return found === "pack" || found === "bag";
  return expected === found;
}
function candidateScore(p, c) {
  const image = productImage(c);
  const s3Image = s3ImageUrl(c);
  if (!image && !s3Image) return null;
  const title = [c.product_name, c.product_name_es, c.product_name_en].filter(Boolean).join(" ");
  if (!title.trim()) return null;
  const target = tokens([p.name, getBrand(p)].filter(Boolean).join(" "));
  const found = new Set(tokens([title, c.generic_name, c.brands].filter(Boolean).join(" ")));
  if (!target.length) return null;
  const matched = target.filter(t => found.has(t)).length;
  const coverage = matched / target.length;
  if (coverage < (target.length <= 2 ? 1 : 0.70)) return null;
  const brand = tokens(getBrand(p));
  if (brand.length && !brand.every(t => found.has(t))) return null;

  const targetText = String(p.name || "") + " " + String(p.unit_label || "");
  const candidateText = [
    c.product_name, c.product_name_es, c.product_name_en, c.quantity, c.packaging,
    Array.isArray(c.packaging_tags) ? c.packaging_tags.join(" ") : c.packaging_tags
  ].filter(Boolean).join(" ");
  if (/a granel|granel/.test(normalize(targetText))) {
    if (/\d/.test(String(c.quantity || "")) || packageKind(candidateText)) return null;
  }
  const beverage = /bebidas|cervezas/.test(normalize(p.category)) ||
    /agua|jugo|refresco|malta|cerveza|leche/.test(normalize(p.name));
  const expectedMeasures = measures(targetText, beverage);
  if (expectedMeasures.length) {
    const actualMeasures = measures(candidateText, beverage);
    const exact = expectedMeasures.some(e => actualMeasures.some(a =>
      a.dimension === e.dimension && Math.abs(a.base - e.base) / e.base <= 0.05
    ));
    if (!exact) return null;
  }
  const expectedPackage = packageKind(targetText);
  const actualPackage = packageKind(candidateText);
  if (!compatiblePackage(expectedPackage, actualPackage)) return null;
  return {score: coverage + (expectedMeasures.length ? 0.15 : 0) + (expectedPackage ? 0.08 : 0), image};
}
function chooseCandidate(p, candidates) {
  const found = candidates.map(c => ({candidate:c, result:candidateScore(p,c)}))
    .filter(x => x.result).sort((a,b) => b.result.score - a.result.score);
  if (!found.length) return null;
  if (found.length > 1 && Math.abs(found[0].result.score-found[1].result.score) < 0.01 &&
      String(found[0].candidate.code) !== String(found[1].candidate.code)) return null;
  return found[0];
}
async function waitForHostSlot(host) {
  const now = Date.now();
  const scheduledAt = Math.max(
    now,
    hostCooldown.get(host) || 0,
    hostNextRequestAt.get(host) || 0
  );
  hostNextRequestAt.set(host, scheduledAt + DELAY_MS);
  if (scheduledAt > now) await sleep(scheduledAt - now);
}

async function requestJson(url, database) {
  const host = "world." + database + ".org";
  let lastError;
  for (let attempt = 0; attempt < 5; attempt++) {
    await waitForHostSlot(host);
    try {
      const res = await fetch(url, {
        headers: {"User-Agent":USER_AGENT,"Accept":"application/json"},
        signal: AbortSignal.timeout(30000)
      });
      if (res.status === 429 || res.status === 503) {
        const retry = Number(res.headers.get("retry-after")) * 1000;
        const backoff = Math.max(retry || 0, Math.min(60000, 3000 * (attempt + 1)));
        hostCooldown.set(host, Date.now() + backoff);
        await sleep(backoff);
        continue;
      }
      if (!res.ok) throw new Error("HTTP " + res.status + " en " + host);
      return await res.json();
    } catch (e) {
      lastError = e;
      if (attempt < 4) await sleep(Math.min(20000, 1500 * (attempt + 1)));
    }
  }
  throw lastError || new Error("No se pudo consultar " + host);
}
async function byBarcode(database, barcode) {
  stats.barcodeLookups++;
  const url = "https://world." + database + ".org/api/v2/product/" +
    encodeURIComponent(barcode) + ".json?fields=" + encodeURIComponent(FIELDS);
  const data = await requestJson(url, database);
  return data && data.status === 1 && data.product ? [data.product] : [];
}
async function byName(database, p) {
  const terms = searchTerms(p);
  const cacheKey = database + "|" + normalize(terms);
  if (searchCache.has(cacheKey)) {
    stats.cachedNameSearchHits++;
    return searchCache.get(cacheKey);
  }
  stats.nameSearches++;
  const pending = (async () => {
    const params = new URLSearchParams({
      search_terms:terms, search_simple:"1", action:"process", json:"1", page_size:"24", fields:FIELDS
    });
    const data = await requestJson("https://world." + database + ".org/cgi/search.pl?" + params.toString(), database);
    return Array.isArray(data.products) ? data.products : [];
  })();
  searchCache.set(cacheKey, pending);
  try {
    return await pending;
  } catch (error) {
    searchCache.delete(cacheKey);
    throw error;
  }
}
function s3ImageUrl(candidate) {
  const code = String(candidate.code || "").replace(/\D/g, "");
  if (code.length < 8 || code.length > 14) return "";

  // Open Food Facts rellena códigos de menos de 13 dígitos con ceros a la izquierda.
  const normalized = code.length < 13 ? code.padStart(13, "0") : code;
  const folder = [
    normalized.slice(0, 3),
    normalized.slice(3, 6),
    normalized.slice(6, 9),
    normalized.slice(9)
  ].join("/");

  const images = candidate.images && typeof candidate.images === "object"
    ? candidate.images : {};

  // Prioriza la imagen frontal elegida (español, inglés y luego otros idiomas).
  const frontKeys = Object.keys(images)
    .filter(key => /^front(?:_[a-z]{2})?$/i.test(key))
    .sort((a, b) => {
      const rank = key => key === "front_es" ? 0 : key === "front_en" ? 1 : key === "front" ? 2 : 3;
      return rank(a) - rank(b);
    });

  for (const key of frontKeys) {
    const meta = images[key];
    const imageId = String(meta && meta.imgid || "").replace(/\D/g, "");
    const rawImage = imageId ? images[imageId] : null;
    if (imageId && rawImage && rawImage.sizes && rawImage.sizes["400"]) {
      return S3_BUCKET + folder + "/" + imageId + ".400.jpg";
    }
  }

  // Si el producto no tiene frontal seleccionado, usa una fotografía disponible del mismo código.
  const ids = Object.keys(images)
    .filter(key => /^\d+$/.test(key) && images[key] && images[key].sizes && images[key].sizes["400"])
    .sort((a, b) => Number(b) - Number(a));

  return ids.length ? S3_BUCKET + folder + "/" + ids[0] + ".400.jpg" : "";
}
function sourcePage(database, code) {
  return "https://world." + database + ".org/product/" + encodeURIComponent(String(code || ""));
}
function licenseLabel(database, candidate) {
  const names = {openfoodfacts:"Open Food Facts",openbeautyfacts:"Open Beauty Facts",openproductsfacts:"Open Products Facts"};
  return "CC BY-SA 4.0 · " + (names[database] || database) +
    " · contribuidor: " + String(candidate.image_uploader || candidate.uploader || "no indicado") +
    " · código: " + String(candidate.code || "");
}
function imageExtension(contentType, url) {
  const type = String(contentType || "").split(";")[0].trim().toLowerCase();
  if (type === "image/jpeg" || type === "image/jpg") return ".jpg";
  if (type === "image/png") return ".png";
  if (type === "image/webp") return ".webp";
  if (type === "image/avif") return ".avif";
  const ext = path.extname(new URL(url).pathname).toLowerCase();
  return [".jpg",".jpeg",".png",".webp",".avif"].includes(ext) ? (ext === ".jpeg" ? ".jpg" : ext) : ".jpg";
}
async function downloadImage(url, destinationBase) {
  let lastError;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {"User-Agent":USER_AGENT,"Accept":"image/avif,image/webp,image/png,image/jpeg,*/*"},
        redirect:"follow", signal:AbortSignal.timeout(30000)
      });
      if (!res.ok) throw new Error("HTTP " + res.status + " al descargar imagen");
      const type = String(res.headers.get("content-type") || "").toLowerCase();
      if (!type.startsWith("image/")) throw new Error("La URL no devolvió una imagen: " + type);
      const buffer = Buffer.from(await res.arrayBuffer());
      if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) throw new Error("Imagen vacía o superior a 5 MB");
      const ext = imageExtension(type, url);
      const destination = destinationBase + ext;
      fs.writeFileSync(destination, buffer);
      return destination;
    } catch (e) {
      lastError = e;
      if (attempt < 3) await sleep(1000 * (attempt + 1));
    }
  }
  throw lastError || new Error("Descarga fallida");
}
function esc(s) {
  return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
    .replace(/"/g,"&quot;").replace(/'/g,"&apos;");
}
function placeholderFor(category) {
  const filename = slug(category) + ".svg";
  const full = path.join(PLACEHOLDER_DIR, filename);
  if (!fs.existsSync(full)) {
    const label = esc(category || "Producto");
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640">' +
      '<rect width="640" height="640" rx="36" fill="#f1f5f9"/>' +
      '<rect x="180" y="105" width="280" height="330" rx="28" fill="#ffffff" stroke="#94a3b8" stroke-width="12"/>' +
      '<path d="M235 190h170M235 245h170M235 300h115" stroke="#cbd5e1" stroke-width="18" stroke-linecap="round"/>' +
      '<text x="320" y="510" text-anchor="middle" font-family="Arial,sans-serif" font-size="28" font-weight="700" fill="#334155">' + label + '</text>' +
      '<text x="320" y="552" text-anchor="middle" font-family="Arial,sans-serif" font-size="20" fill="#64748b">Imagen pendiente de verificación</text></svg>';
    fs.writeFileSync(full, svg, "utf8");
  }
  return "/images/products/placeholders/" + filename;
}
function ensureDirectories() {
  fs.mkdirSync(IMAGE_DIR,{recursive:true});
  fs.mkdirSync(PLACEHOLDER_DIR,{recursive:true});
  fs.mkdirSync(path.dirname(SUMMARY_FILE),{recursive:true});
}
function hasDownloadedLocalImage(p) {
  if (!p.image_url || !String(p.image_url).startsWith("/images/products/")) return false;
  if (p.image_status === "placeholder" || String(p.image_url).includes("/placeholders/")) return false;
  return fs.existsSync(path.join(ROOT, String(p.image_url).replace(/^\/+/, "")));
}
async function findRealImage(p) {
  const databases = databaseOrder(p);
  const barcode = getBarcode(p);
  for (const database of databases) {
    let candidates = [];
    try {
      if (barcode) candidates = await byBarcode(database,barcode);
      if (!candidates.length) candidates = await byName(database,p);
    } catch (e) {
      stats.apiErrors++;
      p._lastImageLookupError = String(e.message || e);
      continue;
    }
    const chosen = chooseCandidate(p,candidates);
    if (!chosen) continue;
    try {
      const s3Image = s3ImageUrl(chosen.candidate);
      let local;
      if (s3Image) {
        try { local = await downloadImage(s3Image,path.join(IMAGE_DIR,safeId(p))); }
        catch (_) { local = await downloadImage(chosen.result.image,path.join(IMAGE_DIR,safeId(p))); }
      } else {
        local = await downloadImage(chosen.result.image,path.join(IMAGE_DIR,safeId(p)));
      }
      return {
        url:"/images/products/" + path.basename(local),
        source:sourcePage(database,chosen.candidate.code),
        license:licenseLabel(database,chosen.candidate)
      };
    } catch (e) {
      stats.downloadErrors++;
      p._lastImageDownloadError = String(e.message || e);
    }
  }
  return null;
}
async function processOne(p,index) {
  let result = null;
  try { result = await findRealImage(p); }
  catch (e) { stats.apiErrors++; p._lastImageLookupError = String(e.message || e); }
  if (result) {
    p.image_url = result.url;
    p.image_source = result.source;
    p.image_license = result.license;
    p.image_status = "real";
    stats.realImages++;
  } else {
    const placeholder = placeholderFor(p.category);
    p.image_url = placeholder;
    p.image_source = "placeholder interno por categoría; pendiente de fotografía real";
    p.image_license = "Placeholder SVG original del proyecto; no es fotografía de producto";
    p.image_status = "placeholder";
    noImage.push({
      sku:p.sku || null, catalog_key:p.catalog_key || null, name:p.name || "",
      brand:getBrand(p) || null, category:p.category || "", barcode:getBarcode(p) || null,
      placeholder, reason:p._lastImageLookupError || p._lastImageDownloadError || "sin coincidencia real verificada"
    });
    delete p._lastImageLookupError;
    delete p._lastImageDownloadError;
    stats.placeholders++;
  }
  if ((index+1)%25===0 || index+1===stats.total) {
    console.log("Procesados "+(index+1)+"/"+stats.total+" | fotos reales "+stats.realImages+
      " | placeholder "+stats.placeholders+" | consultas reutilizadas "+stats.cachedNameSearchHits+" | preexistentes conservadas "+stats.skippedExisting);
  }
}
async function runPool(items,count,fn) {
  let cursor=0;
  await Promise.all(Array.from({length:count},async()=>{
    while(true){
      const i=cursor++;
      if(i>=items.length)return;
      await fn(items[i],i);
    }
  }));
}
async function main() {
  if (!fs.existsSync(CATALOG)) throw new Error("No existe catalog/colmado-products.json");
  ensureDirectories();
  const parsed=JSON.parse(fs.readFileSync(CATALOG,"utf8"));
  const products=Array.isArray(parsed)?parsed:(parsed.products||parsed.data);
  if(!Array.isArray(products))throw new Error("El catálogo no contiene una lista de productos.");

  const targets=products.filter(p=>{
    if(hasDownloadedLocalImage(p))return false;
    return !p.image_url || !/^https?:\/\//i.test(String(p.image_url));
  });
  stats.total=targets.length;
  stats.skippedExisting=products.length-targets.length;
  console.log("Categoría: "+(CATEGORY || "todas")+" | catálogo: "+products.length+" productos; por procesar: "+targets.length);
  console.log("Fuente prioritaria: Open Food Facts AWS S3 (400px); respaldo: imágenes públicas directas de Open Food Facts.");
  console.log("User-Agent: "+USER_AGENT+"; pausa mínima por petición/worker: "+DELAY_MS+" ms; trabajadores: "+WORKERS);

  await runPool(targets,WORKERS,processOne);

  fs.writeFileSync(CATALOG,JSON.stringify(parsed,null,2)+"\n","utf8");
  fs.writeFileSync(NO_IMAGE_FILE,JSON.stringify(noImage,null,2)+"\n","utf8");
  const summary={
    generatedAt:new Date().toISOString(),
    userAgent:USER_AGENT,
    sourceDatabases:["Open Food Facts AWS S3 images dataset (prioridad)","Open Food Facts","Open Beauty Facts","Open Products Facts"],
    category:CATEGORY || "todas",
    catalogProducts:products.length,
    productsProcessed:stats.total,
    realImagesIntegrated:stats.realImages,
    placeholdersAssigned:stats.placeholders,
    existingImagesPreserved:stats.skippedExisting,
    barcodeLookups:stats.barcodeLookups,
    nameSearches:stats.nameSearches,
    cachedNameSearchHits:stats.cachedNameSearchHits,
    apiErrors:stats.apiErrors,
    imageDownloadErrors:stats.downloadErrors,
    productsNeedingRealImageReview:noImage.length,
    noImageFile:"sin_imagen.json"
  };
  fs.writeFileSync(SUMMARY_FILE,JSON.stringify(summary,null,2)+"\n","utf8");
  console.log("RESUMEN_FINAL "+JSON.stringify(summary));
}
main().catch(err=>{console.error(err);process.exitCode=1;});
