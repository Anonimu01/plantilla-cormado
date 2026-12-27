#!/usr/bin/env node
"use strict";

// Busca fotos frontales de presentaciones exactas. Si marca, nombre, tamaño o envase
// no coinciden con suficiente seguridad, no sustituye la fotografía existente.
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const CATALOG_PATH = path.join(ROOT, "catalog", "colmado-products.json");
const REPORT_PATH = path.join(ROOT, "reports", "openfacts-image-audit.json");
const USER_AGENT = "ColmadoRD-ProductImageSync/1.0 (https://github.com/Anonimu01/plantilla-cormado)";
const FIELDS = [
  "code", "product_name", "product_name_es", "product_name_en", "generic_name",
  "brands", "quantity", "packaging", "packaging_tags", "countries_tags", "lc",
  "image_front_url", "image_front_small_url", "image_front_thumb_url",
  "selected_images", "images"
].join(",");
const REQUEST_INTERVAL_MS = Math.max(6500, Number(option("delay-ms", "6500")) || 6500);
const LIMIT = Math.max(0, Number(option("limit", "0")) || 0);
const DRY_RUN = process.argv.includes("--dry-run");
const ONLY_MISSING = process.argv.includes("--only-missing");
const MIN_SCORE = 0.84;
const STOP = new Set([
  "de","del","la","el","los","las","y","e","a","al","en","por","para","con","sin",
  "un","una","unos","unas","the","and","of","with","for","from","product",
  "libra","libras","lb","lbs","unidad","unidades","unit","units","pieza","piezas",
  "porcion","detalle","granel","fresco","fresca","frescos","frescas",
  "botella","botellas","botellin","lata","latas","frasco","frascos","caja","cajas",
  "carton","cartones","paquete","paquetes","funda","fundas","bolsa","bolsas",
  "saco","sacos","sobre","sobres","barra","barras","rollo","rollos","pote","potes",
  "galon","galones","pack","packs","six","case","box","bottle","can","jar","bag",
  "sachet","pouch","tin","sack","kg","gramo","gramos","gr","oz","ml","cl","litro","litros"
]);

function option(name, fallback) {
  const prefix = "--" + name + "=";
  const found = process.argv.find(value => value.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}
function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function normalize(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
function tokens(value) {
  return [...new Set(normalize(value).split(/[^a-z0-9]+/).filter(word => word.length > 1 && !STOP.has(word)))];
}
function databaseFor(product) {
  const category = String(product.category || "");
  const name = normalize(product.name || "");

  if (category === "Ofertas y Combos") return null;

  // Alimentos para animales tienen una base propia dentro del ecosistema Open Facts.
  if (category === "Mascotas") {
    // Solo comida y premios comestibles se consultan en Open Pet Food Facts.
    // Arena, higiene, collares, correas y accesorios van a Open Products Facts.
    const isPetFood = /alimento|comida|croquetas|galletas|snack|premio|pet food|dog food|cat food/i.test(name);
    return isPetFood ? "openpetfoodfacts" : "openproductsfacts";
  }

  // Cosmética y cuidado personal; artículos infantiles no cosméticos van a productos.
  if (category === "Cuidado Personal y Bebé") {
    if (/formula infantil|leche de formula|compota|papilla|cereal infantil|potito/i.test(name)) {
      return "openfoodfacts";
    }
    return /champu|shampoo|acondicionador|desodorante|jabon|locion|crema|perfume|pasta dental|cosmet|maquillaje|protector solar|repelente|enjuague bucal|gel de baño|gel de bano/i.test(name)
      ? "openbeautyfacts" : "openproductsfacts";
  }

  // Productos no alimentarios: no deben buscarse en el catálogo de alimentos.
  const nonFoodCategories = new Set([
    "Limpieza y Hogar",
    "Desechables y Accesorios",
    "Papelería y Útiles",
    "Ferretería y Misceláneos"
  ]);
  if (nonFoodCategories.has(category)) return "openproductsfacts";

  // El resto del catálogo son productos comestibles o bebidas.
  return "openfoodfacts";
}
function makeGroups(products) {
  const groups = new Map();
  for (const product of products) {
    const database = databaseFor(product);
    if (!database) continue;
    const family = product.family_key || product.catalog_key || product.sku;
    const key = database + "|" + family;
    if (!groups.has(key)) groups.set(key, { database, family, products: [] });
    groups.get(key).products.push(product);
  }
  return [...groups.values()];
}
function queryForGroup(group) {
  const familyName = String(group.products[0].family_name || "").trim();
  const representative = [...group.products].sort((a,b) => tokens(b.name).length - tokens(a.name).length)[0];
  const familyTokens = tokens(familyName);
  const query = familyTokens.length >= 2 ? familyName : representative.name;
  return query.trim().slice(0, 100);
}
function isBeverage(product) {
  return /bebidas|cervezas/i.test(product.category || "") ||
    /agua|jugo|refresco|malta|cerveza|leche|aceite|vinagre|cloro|detergente liquido|champu|locion|desinfectante/i.test(product.name || "");
}
function parseMeasures(text, product) {
  const result = [];
  const regex = /(\d+(?:[.,]\d+)?)\s*(fl\s*oz|fluid\s*ounces?|oz|lbs?|lb|kg|mg|g|ml|cl|litros?|liters?|l)\b/gi;
  let match;
  while ((match = regex.exec(String(text || ""))) !== null) {
    const amount = Number(match[1].replace(",", "."));
    const unit = match[2].toLowerCase().replace(/\s+/g, "");
    if (!Number.isFinite(amount) || amount <= 0) continue;
    let dimension = "mass", base = amount;
    if (unit === "kg") base = amount * 1000;
    else if (unit === "mg") base = amount / 1000;
    else if (unit === "g") base = amount;
    else if (unit === "lb" || unit === "lbs") base = amount * 453.59237;
    else if (unit === "ml") { dimension = "volume"; base = amount; }
    else if (unit === "cl") { dimension = "volume"; base = amount * 10; }
    else if (unit === "l" || unit.startsWith("litro")) { dimension = "volume"; base = amount * 1000; }
    else if (unit === "floz" || unit === "fluidounces" || (unit === "oz" && isBeverage(product))) {
      dimension = "volume"; base = amount * 29.5735295625;
    } else if (unit === "oz") base = amount * 28.349523125;
    result.push({dimension, base});
  }
  return result;
}
function mainMeasure(product) {
  const text = String(product.unit_label || "") + " " + String(product.name || "");
  return parseMeasures(text, product)[0] || null;
}
function candidateMeasures(candidate, product) {
  return parseMeasures(
    [candidate.quantity, candidate.product_name, candidate.product_name_es, candidate.product_name_en].filter(Boolean).join(" "),
    product
  );
}
function countIn(text) {
  const s = normalize(text);
  let match = s.match(/\b(2|3|4|5|6|8|10|12|15|20|24|30|36|48)\s*(?:botellas?|latas?|unidades?|huevos?|rollos?|paquetes?|packs?|eggs?|cans?|bottles?)\b/);
  if (match) return Number(match[1]);
  match = s.match(/\b(2|3|4|5|6|8|10|12|15|20|24|30|36|48)\s*[x×]\s*\d/);
  if (match) return Number(match[1]);
  match = s.match(/\b(?:six\s*pack|sixpack)\b/);
  return match ? 6 : null;
}
function packageKind(text) {
  const s = normalize(text);
  if (/six\s*pack|sixpack|multipack/.test(s)) return "multipack";
  if (/\btetra\s*pak\b|\bbrick\b|\bcarton\b|\bcart[oó]n\b/.test(s)) return "carton";
  if (/\bcaja\b|\bcase\b|\bbox\b|\bcardboard\b/.test(s)) return "box";
  if (/\blata\b|\bcans?\b|\btin\b|\benlatad/.test(s)) return "can";
  if (/\bbotella\b|\bbottles?\b|\bbottle\b/.test(s)) return "bottle";
  if (/\bfrasco\b|\bjar\b/.test(s)) return "jar";
  if (/\bsaco\b|\bsack\b/.test(s)) return "sack";
  if (/\bfunda\b|\bbolsa\b|\bbag\b|\bpouch\b|\bsachet\b/.test(s)) return "bag";
  if (/\bpaquete\b|\bpack\b|\bpacket\b|\bplastic\s*film\b/.test(s)) return "pack";
  if (/\bgalon\b|\bgallon\b|\bjug\b/.test(s)) return "jug";
  if (/\bcubo\b|\bbucket\b/.test(s)) return "bucket";
  return null;
}
function compatiblePackage(expected, found) {
  if (!expected) return true;
  if (!found) return false;
  if (expected === "pack") return found === "pack" || found === "bag";
  if (expected === "bag") return found === "bag";
  return expected === found;
}
function imageUrl(candidate) {
  const direct = candidate.image_front_url || candidate.image_front_small_url || candidate.image_front_thumb_url;
  if (direct && /^https?:\/\//i.test(direct)) return direct.replace(/^http:\/\//i, "https://");
  const front = candidate.selected_images && candidate.selected_images.front;
  const display = front && front.display;
  if (display && typeof display === "object") {
    const selected = display.es || display.en || Object.values(display)[0];
    if (typeof selected === "string" && /^https?:\/\//i.test(selected)) return selected.replace(/^http:\/\//i, "https://");
  }
  return "";
}
function imageUploader(candidate) {
  const images = candidate.images && typeof candidate.images === "object" ? candidate.images : {};
  const fronts = Object.keys(images).filter(key => key.startsWith("front_"));
  for (const key of fronts) {
    const image = images[key] || {};
    const raw = image.imgid && images[String(image.imgid)];
    if (raw && raw.uploader) return String(raw.uploader);
  }
  for (const value of Object.values(images)) {
    if (value && value.uploader) return String(value.uploader);
  }
  return "";
}
function candidateScore(product, candidate) {
  const url = imageUrl(candidate);
  if (!url) return {ok:false, reason:"sin_foto_frontal"};
  const targetTokens = tokens([product.name, product.family_name].filter(Boolean).join(" "));
  const candidateTokens = new Set(tokens([
    candidate.product_name, candidate.product_name_es, candidate.product_name_en,
    candidate.generic_name, candidate.brands
  ].filter(Boolean).join(" ")));
  if (!targetTokens.length) return {ok:false, reason:"nombre_sin_terminos"};
  const matched = targetTokens.filter(token => candidateTokens.has(token)).length;
  const coverage = matched / targetTokens.length;
  const requiredCoverage = targetTokens.length <= 2 ? 1 : MIN_SCORE;
  if (coverage < requiredCoverage) return {ok:false, reason:"nombre_o_marca_no_coincide"};
  const expectedMeasure = mainMeasure(product);
  if (expectedMeasure) {
    const available = candidateMeasures(candidate, product);
    const exactMeasure = available.some(value =>
      value.dimension === expectedMeasure.dimension &&
      Math.abs(value.base - expectedMeasure.base) / expectedMeasure.base <= 0.025
    );
    if (!exactMeasure) return {ok:false, reason:"peso_o_volumen_no_coincide"};
  } else if ((product.modes || []).includes("lb") && String(candidate.quantity || "").trim()) {
    return {ok:false, reason:"producto_a_granel_vs_presentacion_envasada"};
  }
  const targetPackage = packageKind(String(product.unit_label || "") + " " + String(product.name || ""));
  const foundPackage = packageKind([
    candidate.packaging, Array.isArray(candidate.packaging_tags) ? candidate.packaging_tags.join(" ") : candidate.packaging_tags,
    candidate.product_name, candidate.product_name_es, candidate.product_name_en
  ].filter(Boolean).join(" "));
  if (!compatiblePackage(targetPackage, foundPackage)) return {ok:false, reason:"envase_o_presentacion_no_coincide"};
  const expectedCount = countIn(String(product.unit_label || "") + " " + String(product.name || ""));
  const foundCount = countIn([candidate.quantity, candidate.product_name, candidate.packaging].filter(Boolean).join(" "));
  if (expectedCount && expectedCount !== foundCount) return {ok:false, reason:"cantidad_por_paquete_no_coincide"};
  const localText = normalize(Array.isArray(candidate.countries_tags) ? candidate.countries_tags.join(" ") : candidate.countries_tags);
  const localCountry = localText.includes("dominican republic") || localText.includes("dominican-republic");
  const score = coverage * 0.82 + (expectedMeasure ? 0.10 : 0) + (targetPackage ? 0.06 : 0) + (localCountry ? 0.02 : 0);
  return {ok:true, score, url, localCountry};
}
function findBestMatch(product, candidates) {
  const scored = [];
  const reasons = {};
  for (const candidate of candidates) {
    const result = candidateScore(product, candidate);
    if (!result.ok) {
      reasons[result.reason] = (reasons[result.reason] || 0) + 1;
      continue;
    }
    scored.push({candidate, ...result});
  }
  scored.sort((a,b) => b.score - a.score);
  if (!scored.length) {
    const reason = Object.entries(reasons).sort((a,b) => b[1] - a[1])[0];
    return {match:null, reason:reason ? reason[0] : "sin_candidatos_con_foto"};
  }
  if (scored.length > 1 && Math.abs(scored[0].score - scored[1].score) < 0.015 &&
      String(scored[0].candidate.code) !== String(scored[1].candidate.code)) {
    return {match:null, reason:"coincidencia_ambigua"};
  }
  return {match:scored[0], reason:""};
}
const lastRequestAt = new Map();
async function waitForRateLimit(host) {
  const previous = lastRequestAt.get(host) || 0;
  const wait = REQUEST_INTERVAL_MS - (Date.now() - previous);
  if (wait > 0) await sleep(wait);
  lastRequestAt.set(host, Date.now());
}
async function searchFamily(database, query) {
  const host = "world." + database + ".org";
  const params = new URLSearchParams({
    search_terms: query,
    search_simple: "1",
    action: "process",
    json: "1",
    page_size: "100",
    fields: FIELDS
  });
  const url = "https://" + host + "/cgi/search.pl?" + params.toString();
  let lastError;
  for (let attempt = 0; attempt < 4; attempt++) {
    await waitForRateLimit(host);
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, "Accept": "application/json" },
        signal: AbortSignal.timeout(45000)
      });
      if (response.status === 429 || response.status === 503) {
        const retryAfter = Number(response.headers.get("retry-after")) || 0;
        await sleep(Math.max(retryAfter * 1000, 20000 * (attempt + 1)));
        continue;
      }
      if (!response.ok) throw new Error("HTTP " + response.status + " en " + host);
      const data = await response.json();
      return Array.isArray(data.products) ? data.products : [];
    } catch (error) {
      lastError = error;
      if (attempt < 3) await sleep(5000 * (attempt + 1));
    }
  }
  throw lastError || new Error("No se pudo consultar " + host);
}
function productPage(database, code) {
  return "https://world." + database + ".org/product/" + encodeURIComponent(String(code));
}
function licenseText(database, candidate) {
  const uploader = imageUploader(candidate);
  const labels = {
    openfoodfacts: "Open Food Facts",
    openbeautyfacts: "Open Beauty Facts",
    openproductsfacts: "Open Products Facts",
    openpetfoodfacts: "Open Pet Food Facts"
  };
  const label = labels[database] || "Open Facts";
  return "CC BY-SA 4.0 · " + label + " · contribuidor de imagen: " +
    (uploader || "no indicado en el registro") + " · código: " + String(candidate.code);
}
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), {recursive:true});
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}
async function main() {
  if (!fs.existsSync(CATALOG_PATH)) throw new Error("No existe catalog/colmado-products.json");
  const products = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
  if (!Array.isArray(products)) throw new Error("El catálogo no tiene el formato de lista esperado.");
  const groups = makeGroups(products);
  const selectedGroups = LIMIT ? groups.slice(0, LIMIT) : groups;
  const queryCache = new Map();
  const report = {
    generatedAt: new Date().toISOString(),
    sourcePolicy: "Solo se asignan fotos frontales con coincidencia de nombre/marca, peso/volumen y envase cuando esos datos existen. Los no encontrados o ambiguos no se sustituyen.",
    databases: ["Open Food Facts", "Open Beauty Facts", "Open Products Facts", "Open Pet Food Facts"],
    summary: {catalogProducts:products.length, familiesToSearch:selectedGroups.length, matched:0, unmatched:0, apiErrors:0, unchangedExisting:0},
    matched: [],
    unmatched: [],
    skipped: products.filter(p => !databaseFor(p)).map(p => ({sku:p.sku,name:p.name,reason:"combo_requiere_foto_compuesta"}))
  };
  let processed = 0;
  for (const group of selectedGroups) {
    const query = queryForGroup(group);
    const cacheKey = group.database + "|" + normalize(query);
    let candidates;
    try {
      if (queryCache.has(cacheKey)) candidates = queryCache.get(cacheKey);
      else {
        candidates = await searchFamily(group.database, query);
        queryCache.set(cacheKey, candidates);
      }
    } catch (error) {
      report.summary.apiErrors++;
      for (const product of group.products) {
        report.unmatched.push({sku:product.sku,name:product.name,database:group.database,query,reason:"error_api: "+String(error.message || error),keptExistingImage:Boolean(product.image_url)});
        report.summary.unmatched++;
        if (product.image_url) report.summary.unchangedExisting++;
      }
      processed++;
      continue;
    }
    for (const product of group.products) {
      if (ONLY_MISSING && product.image_url) {
        report.unmatched.push({sku:product.sku,name:product.name,database:group.database,query,reason:"se_conserva_foto_existente_por_opcion_only_missing",keptExistingImage:true});
        report.summary.unmatched++;
        report.summary.unchangedExisting++;
        continue;
      }
      const result = findBestMatch(product, candidates);
      if (!result.match) {
        report.unmatched.push({sku:product.sku,name:product.name,database:group.database,query,reason:result.reason,keptExistingImage:Boolean(product.image_url)});
        report.summary.unmatched++;
        if (product.image_url) report.summary.unchangedExisting++;
        continue;
      }
      const found = result.match;
      const candidate = found.candidate;
      const newImage = found.url;
      const source = productPage(group.database, candidate.code);
      if (!DRY_RUN) {
        product.image_url = newImage;
        product.image_source = source;
        product.image_license = licenseText(group.database, candidate);
      }
      report.matched.push({
        sku:product.sku,
        name:product.name,
        database:group.database,
        barcode:String(candidate.code),
        matchedName:candidate.product_name || candidate.product_name_es || "",
        brands:candidate.brands || "",
        quantity:candidate.quantity || "",
        packaging:candidate.packaging || "",
        score:Number(found.score.toFixed(4)),
        imageUrl:newImage,
        productUrl:source,
        imageUploader:imageUploader(candidate) || null
      });
      report.summary.matched++;
    }
    processed++;
    if (processed % 10 === 0 || processed === selectedGroups.length) {
      console.log("Familias consultadas: " + processed + "/" + selectedGroups.length +
        " · fotos exactas: " + report.summary.matched +
        " · sin coincidencia: " + report.summary.unmatched);
      if (!DRY_RUN) {
        writeJson(CATALOG_PATH, products);
        writeJson(REPORT_PATH, report);
      }
    }
  }
  if (!DRY_RUN) {
    writeJson(CATALOG_PATH, products);
    writeJson(REPORT_PATH, report);
  }
  console.log(JSON.stringify(report.summary, null, 2));
  if (DRY_RUN) console.log("Modo de prueba: no se modificó el catálogo.");
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
