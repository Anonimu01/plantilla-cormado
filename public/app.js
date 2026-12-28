const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const CATEGORIES = [
  "Abarrotes y Granos","Aceites y Grasas","Salsas y Condimentos","Sopas, Caldos y Sazones","Café, Cocoa e Infusiones","Leches","Enlatados y Conservas","Carnes y Embutidos",
  "Frutas, Víveres y Vegetales","Lácteos y Huevos","Panadería y Desayuno",
  "Bebidas y Refrescos","Cervezas","Snacks y Dulces","Congelados y Helados",
  "Limpieza y Hogar","Cuidado Personal y Bebé","Papelería y Útiles",
  "Desechables y Accesorios","Mascotas","Ferretería y Misceláneos","Ofertas y Combos"
];
const CATEGORY_ICONS = {
  "Abarrotes y Granos":"🌾","Aceites y Grasas":"🫒","Salsas y Condimentos":"🥫","Sopas, Caldos y Sazones":"🍲","Café, Cocoa e Infusiones":"☕","Leches":"🥛","Enlatados y Conservas":"🥫","Carnes y Embutidos":"🥩",
  "Frutas, Víveres y Vegetales":"🥑","Lácteos y Huevos":"🥛","Panadería y Desayuno":"🥖",
  "Bebidas y Refrescos":"🥤","Cervezas":"🍺","Snacks y Dulces":"🍪",
  "Congelados y Helados":"🧊","Limpieza y Hogar":"🧼","Cuidado Personal y Bebé":"🧴",
  "Papelería y Útiles":"📚","Desechables y Accesorios":"🥤","Mascotas":"🐾","Ferretería y Misceláneos":"🔧",
  "Ofertas y Combos":"🧺"
};
const state = {
  products:[],
  settings:{businessName:"Mi Colmado",deliveryFee:0,itbisEnabled:false,itbisRate:18},
  category:"Todos",search:"",cart:[],selectedProduct:null,selectedFamilyKey:null,businessSlug:"",cartLoadedForSlug:""
};
let customerProfile=null;
let pendingCustomerAdd=null;
async function refreshCustomerSession(){
  try{
    const result=await api("/api/public/customers/me/"+encodeURIComponent(state.businessSlug));
    customerProfile=result.customer;renderCustomerSession();
    try{await restoreCustomerCart();}catch(error){cartSyncReady=true;toast("No se pudo recuperar el carrito de tu cuenta: "+error.message,true);}
    return customerProfile;
  }catch{customerProfile=null;renderCustomerSession();return null;}
}
function renderCustomerSession(){
  const status=$("#customer-session-status");
  if(status)status.textContent=customerProfile?"Sesión iniciada como "+customerProfile.name+".":"Inicia sesión para realizar tu pedido en este colmado.";
  const name=$("#checkout-form [name=customerName]"),phone=$("#checkout-form [name=customerPhone]");
  if(name)name.value=customerProfile?.name||"";
  if(phone)phone.value=customerProfile?.phone||"";
  const address=$("#checkout-form [name=address]"),sector=$("#checkout-form [name=sector]");
  if(address&&customerProfile?.address)address.value=customerProfile.address;
  if(sector&&customerProfile?.sector)sector.value=customerProfile.sector;
  $("#customer-auth-fields").hidden=Boolean(customerProfile);
  $("#customer-auth-profile").hidden=!customerProfile;
  $("#customer-profile-name").textContent=customerProfile?.name||"";
  $("#customer-profile-email").textContent=customerProfile?.email||"";
}

function cartStorageKey(slug=state.businessSlug) {return "colmado_cart:"+String(slug||"").toLowerCase();}
let cartSyncTimer=null,cartSyncReady=false,cartSyncInFlight=false;
function saveCart() {
  if(!state.businessSlug)return;
  try {localStorage.setItem(cartStorageKey(),JSON.stringify(state.cart));} catch {}
  if(customerProfile&&cartSyncReady){
    clearTimeout(cartSyncTimer);
    cartSyncTimer=setTimeout(syncCartToServer,250);
  }
}
async function syncCartToServer(){
  if(!customerProfile||!state.businessSlug)return;
  try{
    await api("/api/public/customers/cart/"+encodeURIComponent(state.businessSlug),{method:"PUT",body:JSON.stringify({items:state.cart.map(({productId,mode,qty})=>({productId,mode,qty}))})});
  }catch(error){toast("No se pudo sincronizar el carrito: "+error.message,true);}
}
async function restoreCustomerCart(){
  cartSyncReady=false;
  const result=await api("/api/public/customers/cart/"+encodeURIComponent(state.businessSlug));
  const saved=Array.isArray(result.items)?result.items:[];
  const localBeforeLogin=state.cart.slice();
  if(saved.length===0&&localBeforeLogin.length>0){
    cartSyncReady=true;
    await syncCartToServer();
    renderCartCount();renderCart();
    return;
  }
  state.cart=saved.flatMap(item=>{
    const product=state.products.find(p=>Number(p.id)===Number(item.productId));
    if(!product||product.active!==true||!(product.modes||[]).includes(item.mode)||num(item.qty)<=0)return [];
    return [{productId:product.id,name:product.name,familyName:product.family_name||product.name,variantLabel:product.variant_label||product.unit_label,image_url:product.image_url||"",image_is_reference:false,imageSource:product.image_source||"",mode:item.mode,label:item.mode==="amount"||item.mode==="lb"?"lb":item.mode==="detail"?product.detail_label:product.unit_label,qty:num(item.qty),unitPrice:productPrice(product,item.mode)}];
  });
  try{localStorage.setItem(cartStorageKey(),JSON.stringify(state.cart));}catch{}
  renderCartCount();renderCart();cartSyncReady=true;
}
function restoreCart(slug) {
  if(state.cartLoadedForSlug===slug)return;
  state.cart=[];
  try {
    const saved=JSON.parse(localStorage.getItem(cartStorageKey(slug))||"[]");
    if(Array.isArray(saved))state.cart=saved.filter(item=>{
      const product=state.products.find(p=>Number(p.id)===Number(item.productId));
      return !!(product&&product.active===true&&(product.modes||[]).includes(item.mode)&&num(item.qty)>0);
    }).map(item=>{
      const product=state.products.find(p=>Number(p.id)===Number(item.productId));
      return {...item,name:product.name,familyName:product.family_name||product.name,variantLabel:product.variant_label||product.unit_label,image_url:product.image_url||"",imageSource:product.image_source||"",unitPrice:productPrice(product,item.mode)};
    });
  } catch {state.cart=[];}
  state.cartLoadedForSlug=slug;
  saveCart();
  renderCartCount();
}
const fmt = (value) => new Intl.NumberFormat("es-DO",{style:"currency",currency:"DOP",minimumFractionDigits:2}).format(Number(value)||0);
const num = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const dateTime = (value) => value ? new Date(value).toLocaleString("es-DO",{dateStyle:"short",timeStyle:"short"}) : "—";
function applyBrandTheme(settings={}) {
  const root=document.documentElement;
  if(/^#[0-9a-f]{6}$/i.test(settings.brandColor||"")){
    root.style.setProperty("--green",settings.brandColor);
    root.style.setProperty("--green-2",settings.brandColor);
    root.style.setProperty("--green-3",`color-mix(in srgb, ${settings.brandColor} 11%, white)`);
  }
  if(/^#[0-9a-f]{6}$/i.test(settings.accentColor||""))root.style.setProperty("--gold",settings.accentColor);
  const dark=settings.themeMode==="dark";
  root.style.setProperty("--paper",/^#[0-9a-f]{6}$/i.test(settings.backgroundColor||"")?settings.backgroundColor:(dark?"#111b16":"#f7f8f5"));
  root.style.setProperty("--white",/^#[0-9a-f]{6}$/i.test(settings.surfaceColor||"")?settings.surfaceColor:(dark?"#1b2921":"#ffffff"));
  root.style.setProperty("--ink",/^#[0-9a-f]{6}$/i.test(settings.textColor||"")?settings.textColor:(dark?"#edf3ee":"#17241e"));
  root.dataset.theme=dark?"dark":"light";
  root.classList.toggle("theme-dark",dark);
  document.body.classList.toggle("theme-dark",dark);
  root.style.colorScheme=dark?"dark":"light";
}
const toast = (message,error=false) => {
  const el=$("#toast");el.textContent=message;el.classList.toggle("error",error);el.classList.add("show");
  clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove("show"),3200);
};
async function api(url,options={}) {
  const response=await fetch(url,{credentials:"same-origin",...options,headers:{"Content-Type":"application/json",...(options.headers||{})}});
  let data={};try{data=await response.json();}catch{}
  if(!response.ok) throw new Error(data.error||"No se pudo completar la operación.");
  return data;
}
const post = (url,body) => api(url,{method:"POST",body:JSON.stringify(body)});
const put = (url,body) => api(url,{method:"PUT",body:JSON.stringify(body)});
function activeOffer(product) {
  if(product.offer_price===null||product.offer_price===undefined) return false;
  const now=Date.now();
  return (!product.offer_start||new Date(product.offer_start).getTime()<=now)&&(!product.offer_end||new Date(product.offer_end).getTime()>=now);
}
function productPrice(product,mode) {
  const field=mode==="lb"||mode==="amount"?"price_lb":mode==="detail"?"price_detail":"price_unit";
  return activeOffer(product)?num(product.offer_price):num(product[field]);
}
function modeLabel(product,mode) {
  return mode==="amount"?"Al detalle · elige cuánto gastar":mode==="lb"?"Por libra":mode==="detail"?(product.detail_label||"Porción"):(product.unit_label||"Unidad");
}
function stockUnitLabel(product) {
  return (product.modes||[]).includes("lb")?"lb":(product.unit_label||"unidades");
}
function applyQuantityInput(input,product,mode) {
  if(!input)return;
  const whole=mode==="unit";
  const minimum=mode==="amount"?(num(product?.amount_min)||10):whole?1:0.01;
  const step=mode==="amount"?0.01:whole?1:0.01;
  const maximum=mode==="amount"?num(product?.stock)*num(product?.price_lb):num(product?.stock);
  input.min=String(minimum);input.step=String(step);input.max=String(Math.max(0,maximum));
  input.placeholder=mode==="amount"?"¿Cuánto quieres gastar? (RD$)":mode==="lb"?"Cantidad en libras":mode==="detail"?(product?.detail_label||"Cantidad"):"Cantidad";
  if(whole&&(!Number.isInteger(Number(input.value))||Number(input.value)<1))input.value="1";
  if(mode==="amount"&&num(input.value)<minimum)input.value=String(minimum);
}
function publicModes(product) {
  return (product.modes||["unit"]).map(mode=>`<option value="${esc(mode)}">${esc(modeLabel(product,mode))} · ${fmt(productPrice(product,mode))}</option>`).join("");
}
async function loadCatalog() {
  const previousControls=new Map($$(".family-card").map(card=>[
    card.dataset.familyKey,
    {variant:$(".family-variant",card)?.value,mode:$(".catalog-mode",card)?.value,qty:$(".catalog-qty",card)?.value}
  ]));
  const routeMatch=window.location.pathname.match(/^\/catalogo\/([^/]+)/);
  const businessSlug=routeMatch?decodeURIComponent(routeMatch[1]):"";
  if(!businessSlug)throw new Error("Falta el enlace propio del colmado.");
  state.businessSlug=businessSlug;
  const data=await api("/api/public/catalog/"+encodeURIComponent(businessSlug));
  state.products=data.products||[];
  state.settings={...state.settings,...data.settings};
  restoreCart(businessSlug);
  applyBrandTheme(state.settings);
  $("#alcohol-legal-note").hidden=!state.products.some(product=>product.category==="Cervezas");
  $("#brand-name").textContent=state.settings.businessName||"Mi Colmado";
  const brandLogo=$("#brand-logo"),brandMark=$("#public-brand-mark");
  if(brandLogo){brandLogo.hidden=!state.settings.logoUrl;brandLogo.src=state.settings.logoUrl||"";}
  if(brandMark)brandMark.hidden=Boolean(state.settings.logoUrl);
  $("#footer-name").textContent=state.settings.businessName||"Mi Colmado";
  $("#header-phone").hidden=!state.settings.phone;
  $("#header-phone").textContent=state.settings.phone||"";
  $("#header-phone").href=state.settings.phone?"tel:"+state.settings.phone.replace(/[^\\d+]/g,""):"#";
  $("#footer-address").textContent=state.settings.address||"";
  $("#footer-contact").textContent=state.settings.phone?"Tel. "+state.settings.phone:"";
  document.title=(state.settings.businessName||"Mi Colmado")+" | Catálogo";
  renderCategories();
  renderCatalog();
  await refreshCustomerSession();
  for(const card of $$(".family-card")){
    const previous=previousControls.get(card.dataset.familyKey);
    if(!previous)continue;
    const variant=$(".family-variant",card),mode=$(".catalog-mode",card),quantity=$(".catalog-qty",card);
    if(variant&&[...variant.options].some(option=>option.value===previous.variant))variant.value=previous.variant;
    refreshFamilyCard(card);
    if(mode&&[...mode.options].some(option=>option.value===previous.mode))mode.value=previous.mode;
    if(quantity&&previous.qty)quantity.value=previous.qty;
    applyQuantityInput(quantity,currentFamilyProduct(card),mode?.value||"unit");
    const product=currentFamilyProduct(card);
    if(product)$(".price-current",card).textContent=fmt(productPrice(product,mode?.value||product.modes?.[0]||"unit"));
  }
}
function renderCategories() {
  const cats=["Todos",...CATEGORIES];
  $("#category-list").innerHTML=cats.map(cat=>{
    const count=cat==="Todos"?state.products.length:state.products.filter(product=>product.category===cat).length;
    const label=cat==="Todos"?"Todos":(CATEGORY_ICONS[cat]||"•")+" "+esc(cat);
    return `<button class="category-chip ${state.category===cat?"active":""}" type="button" data-category="${esc(cat)}"><span>${label}</span><span class="category-count">${count}</span></button>`;
  }).join("");
}
function getCatalogFamilies() {
  const groups=new Map();
  for(const product of state.products){
    const key=product.family_key||("product-"+product.id);
    if(!groups.has(key))groups.set(key,{key,name:product.family_name||product.name,category:product.category,items:[]});
    groups.get(key).items.push(product);
  }
  return Array.from(groups.values()).map(group=>{
    group.items.sort((a,b)=>String(a.variant_label||a.unit_label||a.name).localeCompare(String(b.variant_label||b.unit_label||b.name),"es"));
    return group;
  }).sort((a,b)=>a.category.localeCompare(b.category,"es")||a.name.localeCompare(b.name,"es"));
}
function openFactsImageLabel(product) {
  const source=String(product.image_source||"");
  if(source.includes("openbeautyfacts.org"))return "Open Beauty Facts · CC BY-SA 4.0";
  if(source.includes("openproductsfacts.org"))return "Open Products Facts · CC BY-SA 4.0";
  if(source.includes("openfoodfacts.org"))return "Open Food Facts · CC BY-SA 4.0";
  return "Fuente de imagen";
}
function imageMarkup(product) {
  const image=product.image_url;
  if(image) {
    const tag='<img src="'+esc(image)+'" alt="'+esc(product.name)+'" loading="lazy" decoding="async" fetchpriority="low" referrerpolicy="no-referrer">';
    const credit=String(product.image_source||"").match(/open(food|beauty|products)facts\.org/i)
      ? '<small class="image-license-caption">CC BY-SA 4.0 · Open Facts</small>' : "";
    return tag+credit;
  }
  return '<div class="catalog-image-missing"><span>'+(CATEGORY_ICONS[product.category]||"🛍️")+'</span><small>Foto exacta pendiente</small></div>';
}
function currentFamilyProduct(card) {
  const id=Number($(".family-variant",card)?.value||card.dataset.defaultProductId);
  return state.products.find(p=>Number(p.id)===id)||null;
}
function publicModeSummary(product) {
  return '<div class="sale-mode-list" aria-label="Modalidades de venta">'+(product.modes||["unit"]).map(mode=>{
    const label=mode==="amount"?"Al detalle · elige importe (precio por libra)":mode==="lb"?"Por libra":mode==="detail"?(product.detail_label||"Al detalle"):(product.unit_label||"Por unidad");
    const price=productPrice(product,mode);
    const shown=price>0?fmt(price)+(mode==="amount"||mode==="lb"?" / lb":""):"Precio por configurar";
    return '<span class="sale-mode-chip">'+esc(label)+': <strong>'+esc(shown)+'</strong></span>';
  }).join("")+'</div>';
}
function renderFamilyCard(family) {
  const first=family.items.find(item=>item.active===true&&num(item.stock)>0&&(item.modes||[]).some(mode=>["amount","lb","detail"].includes(mode)&&productPrice(item,mode)>0))||family.items.find(item=>(item.modes||[]).some(mode=>["amount","lb","detail"].includes(mode)))||family.items.find(item=>item.image_url)||family.items[0];
  const variantOptions=family.items.map(item=>'<option value="'+item.id+'" '+(Number(item.id)===Number(first.id)?"selected":"")+'>'+esc(item.variant_label||item.unit_label||item.name)+'</option>').join("");
  const mode=first.modes?.[0]||"unit";
  const price=productPrice(first,mode);
  const quantityMin=mode==="amount"?(num(first.amount_min)||10):mode==="unit"?1:0.01;
  const quantityStep=mode==="amount"?(num(first.amount_increment)||5):mode==="unit"?1:0.01;
  const quantityMax=mode==="amount"?num(first.stock)*num(first.price_lb):num(first.stock);
  const quantityDefault=mode==="amount"?quantityMin:1;
  const available=first.active===true&&price>0&&num(first.stock)>0;
  const stockText=first.active!==true?"No disponible":num(first.stock)<=0?"Agotado":"Disponible · "+num(first.stock)+" "+stockUnitLabel(first);
  const imageSource=first.image_source?'<a class="image-source-link" href="'+esc(first.image_source)+'" target="_blank" rel="noopener noreferrer">'+esc(openFactsImageLabel(first))+'</a>':"";
  return '<article class="product-card family-card" data-family-key="'+esc(family.key)+'" data-default-product-id="'+first.id+'" tabindex="0" role="group">'+
    '<button type="button" class="family-photo-button" data-open-family="'+esc(family.key)+'" aria-label="Ver '+esc(family.name)+'"><div class="product-photo">'+imageMarkup(first)+'</div></button>'+
    '<div class="product-content"><span class="product-category">'+esc(family.category)+'</span><h3>'+esc(family.name)+'</h3>'+
    '<div class="variant-caption">'+esc(first.variant_label||first.unit_label||first.name)+'</div>'+
    '<label class="variant-picker-label">Marca / tamaño / presentación<select class="family-variant" aria-label="Elegir presentación">'+variantOptions+'</select></label>'+
    '<div class="product-description">'+esc(first.description||"Producto del catálogo del colmado.")+'</div>'+
    '<div class="price-line"><strong class="price-current">'+fmt(price)+'</strong></div>'+publicModeSummary(first)+
    '<div class="stock-line '+(available?"":"out")+'">'+stockText+'</div>'+
    '<div class="product-controls"><select class="catalog-mode" aria-label="Forma de venta">'+publicModes(first)+'</select>'+
    '<input class="catalog-qty" aria-label="Cantidad" type="number" min="'+quantityMin+'" max="'+Math.max(0,quantityMax)+'" step="'+quantityStep+'" value="'+quantityDefault+'">'+
    '<button type="button" data-add-product="'+first.id+'" aria-label="Agregar '+esc(first.name)+'" '+(available?"":"disabled")+'>+</button></div>'+imageSource+
    '</div></article>';
}
function refreshFamilyCard(card) {
  const product=currentFamilyProduct(card);
  if(!product)return;
  const photo=$(".product-photo",card);
  photo.innerHTML=imageMarkup(product);
  $(".variant-caption",card).textContent=product.variant_label||product.unit_label||product.name;
  $(".product-description",card).textContent=product.description||"Producto del catálogo del colmado.";
  const modeSelect=$(".catalog-mode",card);
  modeSelect.innerHTML=publicModes(product);
  const price=productPrice(product,modeSelect.value||product.modes?.[0]||"unit");
  $(".price-current",card).textContent=fmt(price);
  const modeSummary=card.querySelector(".sale-mode-list");
  if(modeSummary)modeSummary.outerHTML=publicModeSummary(product);
  const available=product.active===true&&price>0&&num(product.stock)>0;
  const stock=$(".stock-line",card);
  stock.textContent=product.active!==true?"No disponible":num(product.stock)<=0?"Agotado":"Disponible · "+num(product.stock)+" "+stockUnitLabel(product);
  stock.classList.toggle("out",!available);
  const quantity=$(".catalog-qty",card);
  quantity.max=Math.max(.01,num(product.stock));
  applyQuantityInput(quantity,product,modeSelect.value);
  const add=$("[data-add-product]",card);
  add.dataset.addProduct=product.id;
  add.setAttribute("aria-label","Agregar "+product.name);
  add.disabled=!available;
}
let catalogRenderVersion=0;
function renderCatalog() {
  const renderVersion=++catalogRenderVersion;
  const term=state.search.toLowerCase();
  const families=getCatalogFamilies().filter(family=>{
    const matchesCat=state.category==="Todos"||family.category===state.category;
    const haystack=(family.name+" "+family.category+" "+family.items.map(p=>p.name+" "+p.variant_label+" "+p.description).join(" ")).toLowerCase();
    return matchesCat&&(!term||haystack.includes(term));
  });
  const productCount=families.reduce((sum,family)=>sum+family.items.length,0);
  const grid=$("#product-grid");
  $("#catalog-status").textContent=productCount
    ? productCount+" presentaciones disponibles en "+families.length+" familias. Mostrando productos progresivamente."
    : "No encontramos productos con esa búsqueda.";
  grid.replaceChildren();
  if(!families.length)return;
  const batchSize=36;
  let offset=0;
  const appendBatch=()=>{
    if(renderVersion!==catalogRenderVersion)return;
    const fragment=document.createDocumentFragment();
    const end=Math.min(offset+batchSize,families.length);
    for(;offset<end;offset++){
      const template=document.createElement("template");
      template.innerHTML=renderFamilyCard(families[offset]).trim();
      if(template.content.firstElementChild)fragment.append(template.content.firstElementChild);
    }
    grid.append(fragment);
    if(offset<families.length){
      if("requestIdleCallback" in window)requestIdleCallback(appendBatch,{timeout:120});
      else setTimeout(appendBatch,0);
    }else{
      $("#catalog-status").textContent=productCount+" presentaciones disponibles en "+families.length+" familias.";
    }
  };
  appendBatch();
}
function getFamilyByKey(key) {
  return getCatalogFamilies().find(family=>family.key===key)||null;
}
function renderProductDetail(family,productId,quantityValue) {
  if(!family)return;
  const product=family.items.find(item=>Number(item.id)===Number(productId))||family.items[0];
  state.selectedProduct=product;
  state.selectedFamilyKey=family.key;
  const variants=family.items.map(item=>'<option value="'+item.id+'" '+(Number(item.id)===Number(product.id)?"selected":"")+'>'+esc(item.variant_label||item.unit_label||item.name)+'</option>').join("");
  const modes=(product.modes||["unit"]).map(mode=>'<option value="'+esc(mode)+'">'+esc(modeLabel(product,mode))+' · '+fmt(productPrice(product,mode))+'</option>').join("");
  const photo=imageMarkup(product);
  const source=product.image_source?'<a class="image-source-link" href="'+esc(product.image_source)+'" target="_blank" rel="noopener noreferrer">'+esc(openFactsImageLabel(product))+'</a>':"";
  const mode=product.modes?.[0]||"unit";
  const quantityMin=mode==="amount"?(num(product.amount_min)||10):mode==="unit"?1:0.01;
  const price=productPrice(product,mode);
  const available=product.active===true&&price>0&&num(product.stock)>0;
  $("#product-detail-content").innerHTML=
    '<div class="detail-photo">'+photo+'</div><div class="detail-info"><span class="product-category">'+esc(product.category)+'</span>'+
    '<h2>'+esc(family.name)+'</h2><p>'+esc(product.description||"Producto del colmado.")+'</p>'+
    '<label>Marca / tamaño / presentación<select id="detail-variant">'+variants+'</select></label>'+
    '<label>Forma de venta<select id="detail-mode">'+modes+'</select></label>'+
    '<label>Cantidad<input id="detail-qty" type="number" min="'+quantityMin+'" max="'+Math.max(0,mode==="amount"?num(product.stock)*num(product.price_lb):num(product.stock))+'" step="'+(mode==="amount"?(num(product.amount_increment)||5):mode==="unit"?"1":"0.01")+'" value="'+esc(quantityValue||1)+'"></label>'+
    '<strong id="detail-price">'+fmt(price)+'</strong>'+
    '<span id="detail-stock" class="detail-stock">'+(available?"Disponible · "+num(product.stock)+" "+esc(stockUnitLabel(product)):"No disponible")+'</span>'+
    source+
    '<button class="button button-primary button-wide" type="button" id="detail-add" '+(available?"":"disabled")+'>Agregar al carrito</button></div>';
  applyQuantityInput($("#detail-qty"),product,mode);
}
function openProduct(productId) {
  const product=state.products.find(p=>Number(p.id)===Number(productId));
  if(!product)return;
  const family=getCatalogFamilies().find(group=>group.key===(product.family_key||("product-"+product.id)));
  if(!family)return;
  renderProductDetail(family,product.id,1);
  $("#product-detail-modal").hidden=false;
  document.body.style.overflow="hidden";
}
function updateProductDetailVariant() {
  const family=getFamilyByKey(state.selectedFamilyKey);
  if(family)renderProductDetail(family,$("#detail-variant").value,$("#detail-qty").value);
}
function cartItemKey(item) {return String(item.productId)+":"+item.mode;}
function addToCart(productId,mode,qty) {
  if(!customerProfile){
    pendingCustomerAdd={productId,mode,qty};
    showCustomerAuthMode("login");
    openModal("customer-auth-modal");
    toast("Para agregar productos, inicia sesión o crea tu cuenta en este colmado.");
    return;
  }
  const product=state.products.find(p=>Number(p.id)===Number(productId));
  if(!product||product.active!==true||productPrice(product,mode)<=0) return toast("Este producto todavía no está disponible.",true);
  if(num(product.stock)<=0) return toast("Este producto está agotado.",true);
  const amount=num(qty);
  if(amount<=0) return toast("Revisa la cantidad disponible.",true);
  if(mode==="amount"){
    const minimum=num(product.amount_min)||10;
    if(amount<minimum)return toast("Este producto está disponible desde RD$"+minimum.toFixed(2)+" en adelante.",true);
  }
  const stockQty=mode==="amount"?amount/num(product.price_lb):amount;
  if(stockQty>num(product.stock)) return toast("No hay suficiente existencia para ese importe.",true);
  if(mode==="unit"&&!Number.isInteger(amount)) return toast("Los productos por unidad requieren cantidades enteras.",true);
  const existing=state.cart.find(item=>cartItemKey(item)===String(product.id)+":"+mode);
  const nextQty=(existing?.qty||0)+(mode==="amount"?stockQty:amount);
  if(nextQty>num(product.stock)) return toast("No hay suficiente existencia para esa cantidad.",true);
  if(existing) existing.qty=nextQty;
  else state.cart.push({
    productId:product.id,name:product.name,familyName:product.family_name||product.name,
    variantLabel:product.variant_label||product.unit_label,image_url:product.image_url||"",image_is_reference:false,
    imageSource:product.image_source||"",mode,
    label:mode==="amount"?"lb":mode==="lb"?"lb":mode==="detail"?product.detail_label:product.unit_label,
    qty:mode==="amount"?stockQty:amount,unitPrice:productPrice(product,mode)
  });
  saveCart();
  renderCartCount();
  toast("Producto agregado al carrito.");
}
function cartTotals() {
  const subtotal=state.cart.reduce((sum,item)=>sum+item.qty*item.unitPrice,0);
  const itbis=state.settings.itbisEnabled?subtotal*num(state.settings.itbisRate)/100:0;
  const delivery=num(state.settings.deliveryFee);
  return {subtotal,itbis,delivery,total:subtotal+itbis+delivery};
}
function renderCartCount() {$("#cart-count").textContent=state.cart.reduce((sum,item)=>sum+item.qty,0);}
function openModal(id) {$("#"+id).hidden=false;document.body.style.overflow="hidden";}
function closeModal(id) {$("#"+id).hidden=true;document.body.style.overflow="";}
function renderCart() {
  $("#cart-items").innerHTML=state.cart.length?state.cart.map((item,index)=>`<div class="cart-item"><div class="cart-item-main">${item.image_url?`<img src="${esc(item.image_url)}" alt="${esc(item.name)}">`:`<span class="cart-item-placeholder">🛍️</span>`}<span><strong>${esc(item.familyName||item.name)}</strong><small>${esc(item.variantLabel||item.name)} · ${item.qty} ${esc(item.label)} × ${fmt(item.unitPrice)} c/u</small>${item.image_is_reference?'<small class="image-reference-note">Imagen ilustrativa</small>':""}</span></div><div><strong>${fmt(item.qty*item.unitPrice)}</strong><br><button type="button" data-remove-cart="${index}">Quitar</button></div></div>`).join(""):'<div class="empty-state"><strong>Tu carrito está vacío</strong>Agrega productos del catálogo para continuar.</div>';
  const containsAlcohol=state.cart.some(item=>state.products.find(product=>Number(product.id)===Number(item.productId))?.category==="Cervezas");
  const ageWrap=$("#age-verification-wrap"),ageCheck=$("#age-confirmed");
  ageWrap.hidden=!containsAlcohol;ageCheck.required=containsAlcohol;
  if(!containsAlcohol)ageCheck.checked=false;
  const totals=cartTotals();
  $("#cart-totals").innerHTML=`<div class="total-line"><span>Subtotal</span><strong>${fmt(totals.subtotal)}</strong></div><div class="total-line"><span>ITBIS ${state.settings.itbisEnabled?`(${num(state.settings.itbisRate)}%)`:"(no aplicado)"}</span><strong>${fmt(totals.itbis)}</strong></div><div class="total-line"><span>Delivery</span><strong>${fmt(totals.delivery)}</strong></div><div class="total-line grand"><span>Total</span><strong>${fmt(totals.total)}</strong></div>`;
  $("#checkout-form button[type=submit]").disabled=!state.cart.length;
}
function startCheckout() {
  renderCart();openModal("cart-modal");
  setTimeout(()=>window.ColmadoDeliveryMap?.refresh(),120);
}

function showCustomerAuthMode(mode){
  const registering=mode==="register";
  $("#customer-login-panel").hidden=registering;
  $("#customer-register-panel").hidden=!registering;
  $("#customer-auth-title").textContent=registering?"Crear cuenta":"Iniciar sesión";
}
async function customerLogin(register){
  const password=$(register?"#customer-register-password":"#customer-auth-password").value;
  const body={password};
  let endpoint="login";
  if(register){
    body.name=$("#customer-register-name").value.trim();
    body.email=$("#customer-register-email").value.trim();
    body.phone=$("#customer-register-phone").value.trim();
    endpoint="register";
  }else{
    body.identifier=$("#customer-login-identifier").value.trim();
  }
  try{
    const result=await post("/api/public/customers/"+endpoint+"/"+encodeURIComponent(state.businessSlug),body);
    customerProfile=result.customer;renderCustomerSession();
    try{await restoreCustomerCart();}catch(error){cartSyncReady=true;toast("No se pudo recuperar el carrito: "+error.message,true);}
    closeModal("customer-auth-modal");
    const queuedAdd=pendingCustomerAdd;pendingCustomerAdd=null;
    if(queuedAdd)addToCart(queuedAdd.productId,queuedAdd.mode,queuedAdd.qty);
    toast(register?"Cuenta creada correctamente.":"Sesión iniciada correctamente.");
  }catch(error){toast(error.message,true);}
}
async function customerLogout(){
  try{await post("/api/public/customers/logout/"+encodeURIComponent(state.businessSlug),{});customerProfile=null;cartSyncReady=false;renderCustomerSession();toast("Sesión cerrada.");}
  catch(error){toast(error.message,true);}
}
async function sendOrder(event) {
  event.preventDefault();
  if(!state.cart.length) return toast("Agrega productos antes de enviar.",true);
  if(!customerProfile){showCustomerAuthMode("login");openModal("customer-auth-modal");return toast("Inicia sesión o crea tu cuenta en este colmado.",true);}
  const containsAlcohol=state.cart.some(item=>state.products.find(product=>Number(product.id)===Number(item.productId))?.category==="Cervezas");
  if(containsAlcohol&&!$("#age-confirmed").checked) return toast("Debes confirmar que tienes 18 años o más para solicitar cerveza.",true);
  const popup=window.open("about:blank","_blank");
  try {
    const form=new FormData(event.currentTarget);
    const body={
      customerName:customerProfile.name,customerPhone:customerProfile.phone,
      address:form.get("address"),sector:form.get("sector"),note:[form.get("note"),(form.get("deliveryLatitude")&&form.get("deliveryLongitude"))?"Ubicación GPS: https://www.google.com/maps?q="+encodeURIComponent(form.get("deliveryLatitude")+","+form.get("deliveryLongitude")):""].filter(Boolean).join("\n"),
      deliveryLatitude:form.get("deliveryLatitude")||null,deliveryLongitude:form.get("deliveryLongitude")||null,
      paymentMethod:form.get("paymentMethod"),
      ageConfirmed:$("#age-confirmed").checked,
      items:state.cart.map(item=>({productId:item.productId,mode:item.mode,qty:item.qty}))
    };
    const profileUpdate=await api("/api/public/customers/me/"+encodeURIComponent(state.businessSlug),{method:"PATCH",body:JSON.stringify({name:customerProfile.name,phone:customerProfile.phone,address:body.address,sector:body.sector})});
    customerProfile=profileUpdate.customer;renderCustomerSession();
    const result=await post("/api/public/orders/"+encodeURIComponent(state.businessSlug),body);
    state.cart=[];saveCart();renderCartCount();renderCart();closeModal("cart-modal");
    toast("Pedido #"+result.order.id+" registrado en el sistema.");
    if(result.whatsappUrl&&popup) popup.location=result.whatsappUrl;
    else {if(popup)popup.close();toast("Pedido guardado. El colmado debe configurar su WhatsApp para enviar el mensaje.",true);}
  } catch(error) {if(popup)popup.close();toast(error.message,true);}
}

document.addEventListener("click",event=>{
  const target=event.target.closest("button");
  const productCard=event.target.closest(".product-card");
  if(productCard&&!event.target.closest("button,select,input,a")){const selected=currentFamilyProduct(productCard);if(selected)openProduct(selected.id);return;}
  if(!target)return;
  if(target.id==="cart-open")return startCheckout();
  if(target.id==="customer-account-open"){showCustomerAuthMode("login");openModal("customer-auth-modal");return;}
  if(target.id==="customer-login")return customerLogin(false);
  if(target.id==="customer-register")return showCustomerAuthMode("register");
  if(target.id==="customer-back-login")return showCustomerAuthMode("login");
  if(target.id==="customer-create-account")return customerLogin(true);
  if(target.id==="customer-logout")return customerLogout();
  if(target.dataset.category){state.category=target.dataset.category;renderCategories();renderCatalog();return;}
  if(target.dataset.openFamily){const card=target.closest(".family-card"),selected=card&&currentFamilyProduct(card);if(selected)openProduct(selected.id);return;}
  if(target.id==="detail-add"){const p=state.products.find(item=>Number(item.id)===Number($("#detail-variant").value));if(p)addToCart(p.id,$("#detail-mode").value,$("#detail-qty").value);closeModal("product-detail-modal");return;}
  if(target.dataset.addProduct){
    const card=target.closest(".product-card");
    addToCart(target.dataset.addProduct,$(".catalog-mode",card).value,$(".catalog-qty",card).value);return;
  }
  if(target.dataset.removeCart!==undefined){state.cart.splice(Number(target.dataset.removeCart),1);saveCart();renderCartCount();renderCart();return;}
  if(target.dataset.closeModal){closeModal(target.dataset.closeModal);return;}
});
document.addEventListener("change",event=>{
  if(event.target.id==="detail-variant"){updateProductDetailVariant();return;}
  if(event.target.id==="detail-mode"){
    const product=state.products.find(item=>Number(item.id)===Number($("#detail-variant").value));
    if(product)$("#detail-price").textContent=fmt(productPrice(product,event.target.value));
    applyQuantityInput($("#detail-qty"),product,event.target.value);
    return;
  }
  if(event.target.matches(".family-variant")){
    refreshFamilyCard(event.target.closest(".family-card"));return;
  }
  if(event.target.matches(".catalog-mode")){
    const card=event.target.closest(".family-card"),product=currentFamilyProduct(card);
    applyQuantityInput($(".catalog-qty",card),product,event.target.value);
    if(product)$(".price-current",card).textContent=fmt(productPrice(product,event.target.value));
  }
});
document.addEventListener("input",event=>{
  if(event.target.id==="product-search"){state.search=event.target.value;renderCatalog();}
});
document.addEventListener("error",event=>{
  const img=event.target;
  if(!(img instanceof HTMLImageElement)||!img.matches(".product-photo img,.detail-photo img,.cart-item-main img"))return;
  const fallback=document.createElement("div");
  fallback.className="catalog-image-missing";
  const symbol=document.createElement("span");
  symbol.textContent="📦";
  const caption=document.createElement("small");
  caption.textContent="Foto no disponible";
  fallback.append(symbol,caption);
  img.replaceWith(fallback);
},true);
document.addEventListener("submit",event=>{
  if(event.target.id==="checkout-form")return sendOrder(event);
});
document.addEventListener("click",event=>{
  if(event.target.classList.contains("modal-backdrop"))closeModal(event.target.id);
});

/* Mapa de entrega del carrito: OpenFreeMap + MapLibre, sin API key. */
(function initColmadoDeliveryMap(){
  const $=selector=>document.querySelector(selector);
  const form=$("#checkout-form"),mapElement=$("#colmado-delivery-map");
  if(!form||!mapElement)return;

  const MAPLIBRE_URL="https://unpkg.com/maplibre-gl@6.23.1/dist/maplibre-gl.mjs";
  const OPENFREEMAP_STYLE="https://tiles.openfreemap.org/styles/liberty";
  let maplibregl=null,map=null,marker=null,mapPromise=null,selectedPoint=null;

  const status=message=>{
    const element=$("#colmado-map-status");
    if(element)element.textContent=message;
  };

  async function ensureMap(){
    if(map){
      if(map.resize)map.resize();
      return map;
    }
    if(!mapPromise){
      mapPromise=(async()=>{
        status("Cargando mapa de calles…");
        const library=await import(MAPLIBRE_URL);
        maplibregl=library;
        map=new maplibregl.Map({
          container:mapElement,
          style:OPENFREEMAP_STYLE,
          center:[-69.98,18.5],
          zoom:11,
          attributionControl:true,
          renderWorldCopies:false
        });
        map.addControl(new maplibregl.NavigationControl({showCompass:false}),"top-left");
        map.on("load",()=>{
          status("Mapa listo. Puedes marcar el punto exacto o usar tu GPS.");
          map.resize();
          if(selectedPoint)placeMarker(selectedPoint.lat,selectedPoint.lon,17);
        });
        map.on("error",event=>{
          const message=event&&event.error&&event.error.message;
          if(message)console.warn("Error de mapa OpenFreeMap:",message);
        });
        map.on("click",event=>{
          const lat=event.lngLat.lat,lon=event.lngLat.lng;
          setPoint(lat,lon,17,"Punto seleccionado. Buscando la dirección…");
          reverseGeocode(lat,lon);
        });
        return map;
      })().catch(error=>{
        mapPromise=null;
        map=null;
        console.error("No se pudo iniciar OpenFreeMap:",error);
        status("No se pudo cargar el mapa. Puedes escribir la dirección manualmente e intentarlo de nuevo.");
        throw error;
      });
    }
    await mapPromise;
    setTimeout(()=>{if(map)map.resize();},180);
    return map;
  }

  function placeMarker(lat,lon,zoom=17){
    if(!map||!maplibregl)return;
    map.easeTo({center:[Number(lon),Number(lat)],zoom,duration:450});
    if(!marker){
      marker=new maplibregl.Marker({draggable:true,color:"#d94841"})
        .setLngLat([Number(lon),Number(lat)])
        .addTo(map);
      marker.on("dragend",()=>{
        const point=marker.getLngLat();
        selectedPoint={lat:point.lat,lon:point.lng};
        form.elements.deliveryLatitude.value=point.lat.toFixed(7);
        form.elements.deliveryLongitude.value=point.lng.toFixed(7);
        status("Marcador ajustado. Actualizando la dirección aproximada…");
        reverseGeocode(point.lat,point.lng);
      });
    }else{
      marker.setLngLat([Number(lon),Number(lat)]);
    }
  }

  async function setPoint(lat,lon,zoom=17,label="Punto seleccionado en el mapa."){
    selectedPoint={lat:Number(lat),lon:Number(lon)};
    form.elements.deliveryLatitude.value=selectedPoint.lat.toFixed(7);
    form.elements.deliveryLongitude.value=selectedPoint.lon.toFixed(7);
    status(label);
    try{
      await ensureMap();
      placeMarker(selectedPoint.lat,selectedPoint.lon,zoom);
    }catch(_){}
  }

  async function reverseGeocode(lat,lon){
    try{
      const url="https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat="+
        encodeURIComponent(lat)+"&lon="+encodeURIComponent(lon)+"&zoom=18";
      const response=await fetch(url,{headers:{Accept:"application/json"}});
      if(!response.ok)throw new Error("No se pudo convertir el punto en dirección.");
      const data=await response.json(),address=data.address||{};
      const street=[address.road,address.house_number].filter(Boolean).join(" ");
      const sector=address.suburb||address.neighbourhood||address.city_district||address.quarter||"";
      if(street)form.elements.address.value=street;
      if(sector)form.elements.sector.value=sector;
      status("Dirección aproximada completada desde el GPS. Comprueba calle y sector; puedes corregirlos manualmente.");
    }catch(_){
      status("Ubicación marcada. Completa o corrige la dirección manualmente; las coordenadas GPS se conservaron.");
    }
  }

  async function searchAddress(){
    const query=[form.elements.address.value,form.elements.sector.value,"República Dominicana"].filter(Boolean).join(", ");
    if(query.length<8){
      status("Escribe la calle y el sector antes de buscar.");
      return;
    }
    try{
      status("Buscando la dirección…");
      const url="https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=do&q="+encodeURIComponent(query);
      const response=await fetch(url,{headers:{Accept:"application/json"}});
      if(!response.ok)throw new Error("No se pudo buscar la dirección.");
      const results=await response.json();
      if(!results.length)throw new Error("No encontramos esa dirección. Ajusta el marcador manualmente.");
      const hit=results[0];
      await setPoint(hit.lat,hit.lon,17,"Dirección encontrada. Verifica que el marcador esté en el lugar correcto.");
      if(!form.elements.address.value)form.elements.address.value=hit.display_name;
    }catch(error){
      status(error.message||"No se pudo buscar la dirección.");
    }
  }

  $("#colmado-detect-location")?.addEventListener("click",()=>{
    if(!navigator.geolocation){
      status("Este navegador no permite detectar la ubicación.");
      return;
    }
    status("Solicitando permiso de ubicación al dispositivo…");
    navigator.geolocation.getCurrentPosition(position=>{
      const {latitude,longitude,accuracy}=position.coords;
      setPoint(latitude,longitude,18,"GPS detectado con precisión estimada de ±"+Math.round(accuracy)+" metros. Actualizando dirección…");
      reverseGeocode(latitude,longitude);
    },error=>{
      status(error.code===1
        ?"No diste permiso. Puedes escribir la dirección y buscarla manualmente."
        :"No se pudo obtener el GPS. Escribe la dirección o selecciona el punto en el mapa.");
    },{enableHighAccuracy:true,timeout:15000,maximumAge:0});
  });

  $("#colmado-search-address")?.addEventListener("click",searchAddress);
  window.ColmadoDeliveryMap={
    async refresh(){
      try{
        await ensureMap();
        setTimeout(()=>{if(map)map.resize();},180);
      }catch(_){}
    }
  };

  const observer=new MutationObserver(()=>{
    if(!$("#cart-modal")?.hidden)window.ColmadoDeliveryMap.refresh();
  });
  const modal=$("#cart-modal");
  if(modal)observer.observe(modal,{attributes:true,attributeFilter:["hidden"]});
})();
loadCatalog().catch(error=>{
  const status=$("#catalog-status");
  if(status)status.textContent="No se pudo cargar el catálogo: "+(error?.message||"error desconocido")+". Revisa que el servidor esté iniciado y vuelve a cargar la página.";
});
// El catálogo se carga al entrar. Evitamos descargar y reconstruir miles de productos cada cinco segundos.

