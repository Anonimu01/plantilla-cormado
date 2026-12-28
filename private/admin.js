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
  "Ofertas y Combos":"🧺"
};
const AREA_INFO = {
  dashboard:["Resumen","▦"], productos:["Productos","▣"], caja:["Caja / Facturación","▤"],
  pedidos:["Pedidos / Delivery","⌁"], inventario:["Inventario","▥"], empleados:["Empleados","♙"],
  cuadre:["Tirar cuadre","◷"], configuracion:["Configuración","⚙"]
};
const state = {
  products:[], settings:{businessName:"Mi Colmado",deliveryFee:0,itbisEnabled:false,itbisRate:18},
  category:"Todos", search:"", cart:[], user:null, areas:[], view:"dashboard",
  adminProducts:[], invoices:[], employees:[], orders:[], inventory:[], productEditId:null, productFormOpen:false, productReturnTop:null, productReturnId:null, employeeEditId:null, posItems:[],
  lastInvoice:null
};
const fmt = (value) => new Intl.NumberFormat("es-DO",{style:"currency",currency:"DOP",minimumFractionDigits:2}).format(Number(value)||0);
const num = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const dateTime = (value) => value ? new Date(value).toLocaleString("es-DO",{dateStyle:"short",timeStyle:"short"}) : "—";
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
function showView(id) {
  if(id==="admin") $("#admin-view").hidden=false;
}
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
function adminImageSourceLabel(product) {
  const source=String(product.image_source||"");
  if(source.includes("openbeautyfacts.org"))return "Open Beauty Facts · CC BY-SA 4.0";
  if(source.includes("openproductsfacts.org"))return "Open Products Facts · CC BY-SA 4.0";
  if(source.includes("openfoodfacts.org"))return "Open Food Facts · CC BY-SA 4.0";
  return "Fuente externa";
}
function adminProductThumb(product,large=false) {
  const image=product.image_url;
  if(!image) return large
    ? '<span class="product-placeholder">'+(CATEGORY_ICONS[product.category]||"🛍️")+'<small>Foto exacta pendiente</small></span>'
    : '<span class="product-admin-image product-placeholder">🛍️</span>';
  const alt=esc(product.name);
  const facts=String(product.image_source||"").match(/open(food|beauty|products)facts\.org/i);
  const credit=facts?'<small class="image-license-caption">CC BY-SA 4.0</small>':"";
  if(large) return '<div class="admin-product-photo"><img src="'+esc(image)+'" alt="'+alt+'" loading="lazy" referrerpolicy="no-referrer">'+credit+'</div>';
  return '<span class="admin-thumb-wrap"><img class="product-admin-image" src="'+esc(image)+'" alt="'+alt+'" title="'+esc(adminImageSourceLabel(product))+'" loading="lazy" referrerpolicy="no-referrer">'+(facts?'<small>CC BY-SA</small>':"")+'</span>';
}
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
  return mode==="amount"?"Venta al detalle por importe":mode==="lb"?"Por libra":mode==="detail"?(product.detail_label||"Porción"):(product.unit_label||"Unidad");
}
function stockUnitLabel(product) {
  return (product?.modes||[]).includes("lb")?"lb":(product?.unit_label||"unidades");
}
function applyQuantityInput(input,mode) {
  if(!input)return;
  const whole=mode==="unit",step=whole?"1":"0.01";
  input.min=step;input.step=step;
  if(whole&&(!Number.isInteger(Number(input.value))||Number(input.value)<1))input.value="1";
}
function publicModes(product) {
  return (product.modes||["unit"]).map(mode=>`<option value="${esc(mode)}">${esc(modeLabel(product,mode))} · ${fmt(productPrice(product,mode))}</option>`).join("");
}
async function loadCatalog() {
  const data=await api("/api/public/catalog");
  state.products=data.products||[];state.settings={...state.settings,...data.settings};
  $("#brand-name").textContent=state.settings.businessName||"Mi Colmado";
  $("#footer-name").textContent=state.settings.businessName||"Mi Colmado";
  $("#admin-business-name").textContent=state.settings.businessName||"Mi Colmado";
  $("#header-phone").hidden=!state.settings.phone;
  $("#header-phone").textContent=state.settings.phone||"";
  $("#header-phone").href=state.settings.phone?"tel:"+state.settings.phone.replace(/[^\d+]/g,""):"#";
  $("#footer-address").textContent=state.settings.address||"";
  $("#footer-contact").textContent=state.settings.phone?"Tel. "+state.settings.phone:"";
  document.title=(state.settings.businessName||"Mi Colmado")+" | Catálogo";
  renderCategories();renderCatalog();
}
function renderCategories() {
  const cats=["Todos",...CATEGORIES];
  $("#category-list").innerHTML=cats.map(cat=>`<button class="category-chip ${state.category===cat?"active":""}" type="button" data-category="${esc(cat)}">${cat==="Todos"?"Todos":(CATEGORY_ICONS[cat]||"•")+" "+esc(cat)}</button>`).join("");
}
function renderCatalog() {
  const filtered=state.products.filter(p=>{
    const matchesCat=state.category==="Todos"||p.category===state.category;
    const term=state.search.toLowerCase();
    return matchesCat&&(!term||(p.name+" "+p.category+" "+p.description).toLowerCase().includes(term));
  });
  $("#catalog-status").textContent=filtered.length?`${filtered.length} producto(s) en el catálogo`:"No encontramos productos con esa búsqueda.";
  $("#product-grid").innerHTML=filtered.map(product=>{
    const mode=(product.modes||["unit"])[0],price=productPrice(product,mode),offer=activeOffer(product);
    const out=num(product.stock)<=0;
    const image=adminProductThumb(product,true);
    return `<article class="product-card" data-product-id="${product.id}">
      <div class="product-photo">${image}${offer?'<span class="product-badge">OFERTA</span>':""}</div>
      <div class="product-content">
        <span class="product-category">${esc(product.category)}</span><h3>${esc(product.name)}</h3>
        <div class="product-description">${esc(product.description||"Producto disponible en nuestro colmado.")}</div>
        <div class="price-line"><strong class="price-current">${fmt(price)}</strong>${offer?`<span class="price-old">${fmt(product[(mode==="lb"?"price_lb":mode==="detail"?"price_detail":"price_unit")])}</span>`:""}</div>
        <div class="stock-line ${out?"out":""}">${out?"Agotado / No disponible":"Disponible"}</div>
        <div class="product-controls">
          <select aria-label="Modalidad de venta" class="catalog-mode">${publicModes(product)}</select>
          <input aria-label="Cantidad" class="catalog-qty" type="number" min="0.01" max="${Math.max(.01,num(product.stock))}" step="0.01" value="1" ${out?"disabled":""}>
        <button type="button" data-add-product="${product.id}" aria-label="Agregar ${esc(product.name)}" ${out?"disabled":""}>+</button>
        </div>
      </div></article>`;
  }).join("");
}
function cartItemKey(item) {return `${item.productId}:${item.mode}`;}
function addToCart(productId,mode,qty) {
  const product=state.products.find(p=>Number(p.id)===Number(productId));
  if(!product||num(product.stock)<=0) return toast("Este producto está agotado.",true);
  const amount=num(qty);
  if(amount<=0||amount>num(product.stock)) return toast("Revisa la cantidad disponible.",true);
  if(mode==="unit"&&!Number.isInteger(amount)) return toast("Los productos por unidad requieren cantidades enteras.",true);
  const existing=state.cart.find(item=>cartItemKey(item)===`${product.id}:${mode}`);
  const nextQty=(existing?.qty||0)+amount;
  if(nextQty>num(product.stock)) return toast("No hay suficiente existencia para esa cantidad.",true);
  if(existing) existing.qty=nextQty;
  else state.cart.push({productId:product.id,name:product.name,mode,label:mode==="lb"?"lb":mode==="detail"?product.detail_label:product.unit_label,qty:amount,unitPrice:productPrice(product,mode)});
  renderCartCount();toast("Producto agregado al carrito.");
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
  $("#cart-items").innerHTML=state.cart.length?state.cart.map((item,index)=>`<div class="cart-item"><div><strong>${esc(item.name)}</strong><small>${item.qty} ${esc(item.label)} · ${fmt(item.unitPrice)} c/u</small></div><div><strong>${fmt(item.enteredAmount??item.qty*item.unitPrice)}</strong><br><button type="button" data-remove-cart="${index}">Quitar</button></div></div>`).join(""):'<div class="empty-state"><strong>Tu carrito está vacío</strong>Agrega productos del catálogo para continuar.</div>';
  const totals=cartTotals();
  $("#cart-totals").innerHTML=`<div class="total-line"><span>Subtotal</span><strong>${fmt(totals.subtotal)}</strong></div><div class="total-line"><span>ITBIS ${state.settings.itbisEnabled?`(${num(state.settings.itbisRate)}%)`:"(no aplicado)"}</span><strong>${fmt(totals.itbis)}</strong></div><div class="total-line"><span>Delivery</span><strong>${fmt(totals.delivery)}</strong></div><div class="total-line grand"><span>Total</span><strong>${fmt(totals.total)}</strong></div>`;
  $("#checkout-form button[type=submit]").disabled=!state.cart.length;
}
function startCheckout() {
  renderCart();openModal("cart-modal");
}
async function sendOrder(event) {
  event.preventDefault();
  if(!state.cart.length) return toast("Agrega productos antes de enviar.",true);
  const popup=window.open("about:blank","_blank");
  try {
    const form=new FormData(event.currentTarget);
    const body={
      customerName:form.get("customerName"),customerPhone:form.get("customerPhone"),
      address:form.get("address"),sector:form.get("sector"),note:form.get("note"),
      paymentMethod:form.get("paymentMethod"),
      items:state.cart.map(item=>({productId:item.productId,mode:item.mode,qty:item.qty}))
    };
    const result=await post("/api/public/orders",body);
    state.cart=[];renderCartCount();renderCart();closeModal("cart-modal");
    toast("Pedido #"+result.order.id+" registrado en el sistema.");
    if(result.whatsappUrl&&popup) popup.location=result.whatsappUrl;
    else {if(popup)popup.close();toast("Pedido guardado. El colmado debe configurar su WhatsApp para enviar el mensaje.",true);}
  } catch(error) {if(popup)popup.close();toast(error.message,true);}
}
async function openAuth() {
  try {
    const status=await api("/api/setup/status");
    const setup=status.needsSetup;
    $("#auth-title").textContent=setup?"Crear administrador principal":"Acceso administrativo";
    $("#auth-description").textContent=setup?"Esta será la cuenta principal con control total del sistema.":"Ingresa con tus credenciales para administrar el colmado.";
    $("#auth-name-wrap").hidden=!setup;
    $("#auth-name-wrap").querySelector("input").required=setup;
    $("#setup-hint").hidden=!setup;
    $("#auth-submit").textContent=setup?"Crear administrador":"Entrar al panel";
    $("#auth-form").dataset.setup=String(setup);
    showView("auth");
  } catch(error) {toast(error.message,true);}
}
async function submitAuth(event) {
  event.preventDefault();
  const form=new FormData(event.currentTarget),setup=$("#auth-form").dataset.setup==="true";
  try {
    await post(setup?"/api/setup":"/api/login",{
      name:form.get("name"),username:form.get("username"),password:form.get("password"),pin:form.get("pin")
    });
    await loadAdminSession();toast(setup?"Administrador creado correctamente.":"Sesión iniciada.");
  } catch(error) {toast(error.message,true);}
}
async function loadAdminSession() {
  const data=await api("/api/admin/me");
  state.user=data.user;state.areas=data.user.role==="admin"?data.areas:(data.user.areas||[]);
  const config=await api("/api/public/catalog");
  state.settings={...state.settings,...config.settings};
  const publishButton=$("#publish-catalog-global");if(publishButton)publishButton.textContent=state.settings.catalogPublished===false?"Publicar catálogo":"Despublicar catálogo";
  applyBrandTheme(state.settings);
  const adminLogo=$("#admin-business-logo"),adminMark=$("#admin-brand-mark");
  if(adminLogo){adminLogo.hidden=!state.settings.logoUrl;adminLogo.src=state.settings.logoUrl||"";}
  if(adminMark)adminMark.hidden=Boolean(state.settings.logoUrl);
  $("#user-name").textContent=state.user.name;$("#user-role").textContent=state.user.role==="admin"?"Administrador":"Empleado";
  $("#user-avatar").textContent=(state.user.name||"A").trim().charAt(0).toUpperCase();
  $("#admin-business-name").textContent=state.settings.businessName||"Mi Colmado";
  buildNav();showView("admin");const initial=state.areas.includes("dashboard")?"dashboard":(state.areas[0]||"");if(initial)await renderAdminView(initial);else $("#admin-content").innerHTML="<div class=\"empty-state\">Tu cuenta aún no tiene áreas asignadas. Solicita acceso al administrador.</div>";
}
function buildNav() {
  $("#admin-nav").innerHTML=Object.entries(AREA_INFO).filter(([key])=>state.areas.includes(key)).map(([key,[label,icon]])=>`<button class="nav-button ${state.view===key?"active":""}" type="button" data-admin-view="${key}"><span class="nav-icon">${icon}</span><span>${label}</span></button>`).join("");
}
async function renderAdminView(view) {
  state.view=view;buildNav();
  const [title]=AREA_INFO[view]||["Panel"];
  $("#admin-page-title").textContent=title;
  const target=$("#admin-content");target.innerHTML='<div class="empty-state">Cargando información…</div>';
  try {
    if(view==="dashboard") await renderDashboard(target);
    else if(view==="productos") await renderProducts(target);
    else if(view==="caja") await renderPOS(target);
    else if(view==="pedidos") await renderOrders(target);
    else if(view==="inventario") await renderInventory(target);
    else if(view==="empleados") await renderEmployees(target);
    else if(view==="cuadre") await renderClosing(target);
    else if(view==="configuracion") await renderSettings(target);
  } catch(error) {target.innerHTML=`<div class="panel-card empty-state"><strong>No se pudo cargar el área</strong>${esc(error.message)}</div>`;}
}
function pageIntro(title,description,action="") {
  return `<div class="page-intro"><div><h2>${title}</h2><p>${description}</p></div>${action}</div>`;
}
function stat(label,value,icon,foot="") {
  return `<div class="stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${icon}</span></div><div class="stat-value">${value}</div><div class="stat-foot">${foot}</div></div>`;
}
async function renderDashboard(target) {
  const data=await api("/api/admin/dashboard");
  const lowRows=(data.lowStockProducts||[]).map(p=>{
    const stock=num(p.stock),unit=(p.modes||[]).includes("lb")?"lb":(p.unit_label||"unidades");
    const label=stock<=0?"AGOTADO":"POR AGOTARSE";
    return `<div class="low-stock-row"><div class="low-stock-copy"><strong>${esc(p.name)}</strong><small>${esc(p.category)} · ${stock} ${esc(unit)} disponibles · alerta en ${num(p.low_stock)}</small></div><span class="status-pill ${stock<=0?"danger":"warning"}">${label}</span><button type="button" class="mini-button" data-edit-product="${p.id}">Actualizar existencia</button></div>`;
  }).join("");
  const stockAlert=(data.lowStockProducts||[]).length
    ?`<div class="panel-card stock-alert-panel"><div class="panel-heading"><div><h3>Inventario que necesita atención</h3><p>Actualiza las existencias antes de que se agoten.</p></div><span class="status-pill warning">${data.lowStock} avisos</span></div><div class="low-stock-list">${lowRows}</div></div>`
    :`<div class="panel-card stock-clear-panel"><strong>Inventario al día</strong><p>No hay productos por debajo de su nivel de alerta.</p></div>`;
  target.innerHTML=pageIntro("Resumen del negocio","Ventas separadas por día y actividad del colmado.")+
    `<div class="stats-grid">${stat("Ventas de hoy",fmt(data.salesToday),"▤","Facturas y pedidos entregados de hoy")}${stat("Ventas de ayer",fmt(data.salesYesterday),"◷","Cierre del día anterior")}${stat("Facturas de hoy",data.invoicesToday,"▧","Ventas registradas en caja")}${stat("Facturas de ayer",data.invoicesYesterday,"▧","Facturas del día anterior")}${stat("Pedidos abiertos",data.openOrders,"⌁","Pendientes de completar")}${stat("Productos bajos de stock",data.lowStock,"▥","Requieren reposición")}${stat("Ganancia estimada",data.costsConfigured?fmt(data.estimatedProfitToday):"Configurar costos","↗",data.costsConfigured?"Ventas menos costo por modalidad":"Completa costos por modalidad en Productos")}</div>
    ${stockAlert}
    <div class="panel-card"><div class="panel-heading"><h3>Ventas de hoy y ayer</h3><button class="mini-button" data-admin-view="caja">Ver historial por fecha</button></div>
    ${(data.recentSales||[]).length?`<div class="data-table-wrap"><table><thead><tr><th>Tipo</th><th>Venta</th><th>Cliente</th><th>Total</th><th>Pago</th><th>Fecha</th></tr></thead><tbody>${data.recentSales.map(v=>`<tr><td>${esc(v.source)}</td><td class="table-title">#${v.id}</td><td>${esc(v.customer_name)}</td><td><strong>${fmt(v.total)}</strong></td><td>${esc(v.payment_method)}</td><td>${dateTime(v.created_at)}</td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state">Todavía no hay ventas registradas hoy ni ayer.</div>'}
    <div class="inline-note">Las ventas se conservan en el historial; las de ayer quedan separadas del resumen de hoy y se pueden consultar por fecha en Caja.</div></div>
    <div class="panel-card"><div class="panel-heading"><h3>Pedidos recientes</h3><button class="mini-button" data-admin-view="pedidos">Ver todos</button></div>
    ${data.recentOrders.length?`<div class="data-table-wrap"><table><thead><tr><th>Pedido</th><th>Cliente</th><th>Total</th><th>Estado</th><th>Fecha</th></tr></thead><tbody>${data.recentOrders.map(o=>`<tr><td class="table-title">#${o.id}</td><td>${esc(o.customer_name)}</td><td>${fmt(o.total)}</td><td>${statusPill(o.status)}</td><td>${dateTime(o.created_at)}</td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state">Todavía no hay pedidos registrados.</div>'}
    <div class="inline-note">Los pedidos de la página reservan existencias al registrarse; si se cancelan, el inventario se devuelve automáticamente. La ganancia estimada requiere configurar los costos de compra.</div></div>`;
}
function statusPill(status) {
  const cls=["Cancelado","Agotado"].includes(status)?"danger":["Pendiente","Por agotarse","Bajo"].includes(status)?"warning":"";
  return `<span class="status-pill ${cls}">${esc(status)}</span>`;
}
function priceInput(name,label,value=0) {
  return `<div class="field"><label>${label}</label><input name="${name}" type="number" min="0" step="0.01" value="${esc(value)}"></div>`;
}
async function renderProducts(target) {
  const data=await api("/api/admin/products");state.adminProducts=data.products;
  const p=state.adminProducts.find(x=>Number(x.id)===Number(state.productEditId));
  const selectedModes=p?.modes||["unit"];
  const primaryMode=selectedModes[0]||"unit";
  const templateProducts=state.adminProducts.filter(item=>item.catalog_key&&!item.active&&!item.availability_managed);
  const templateRows=templateProducts.map(item=>{
    const mode=(item.modes||["unit"])[0];
    const field=mode==="lb"||mode==="amount"?"price_lb":mode==="detail"?"price_detail":"price_unit";
    const priceLabel=mode==="amount"?"Precio por libra (venta por importe) RD$":mode==="lb"?"Precio por libra RD$":mode==="detail"?"Precio al detalle RD$":"Precio por unidad RD$";
    const stockLabel=mode==="lb"||mode==="amount"?"Existencia en lb":"Existencia ("+(item.unit_label||"unidades")+")";
    const step=mode==="lb"||mode==="amount"?"0.01":"1";
    return `<tr data-catalog-setup-row data-catalog-search="${esc((item.name+" "+item.category).toLowerCase())}">
      <td><div class="catalog-setup-product">${adminProductThumb(item)}<span><strong class="table-title">${esc(item.name)}</strong><br><small>${esc(item.category)}</small></span></div></td>
      <td>${mode==="lb"?"Por libra":mode==="detail"?"Al detalle":esc(item.unit_label||"Unidad")}</td>
      <td><label class="catalog-quick-field"><span>${priceLabel}</span><input data-catalog-price type="number" min="0.01" step="0.01" value="${num(item[field])>0?num(item[field]):""}" placeholder="Coloca el precio"></label></td>
      <td><label class="catalog-quick-field"><span>${stockLabel}</span><input data-catalog-stock type="number" min="0" step="${step}" value="${num(item.stock)>0?num(item.stock):""}" placeholder="Cantidad"></label></td>
      <td><button class="button button-small button-primary" type="button" data-publish-product="${item.id}">${item.active?"Actualizar":"Publicar"}</button></td>
    </tr>`;
  }).join("");
  const setupPanel=`<details class="panel-card catalog-setup-details"><summary><span><strong>Catálogo base dominicano</strong><small>${templateProducts.length} productos pendientes de configurar o reponer</small></span><span class="summary-action">Abrir catálogo ↓</span></summary>
    <div class="catalog-setup-body"><p>Los productos ya están creados con su categoría y forma de venta. Solo coloca el precio y la existencia real de tu colmado; el catálogo público no mostrará los productos que sigan sin configurar.</p>
      <label class="search-box catalog-template-search"><span aria-hidden="true">⌕</span><input id="catalog-template-search" type="search" placeholder="Buscar arroz, cerveza, leche, detergente..."></label>
      <div class="data-table-wrap"><table><thead><tr><th>Producto</th><th>Presentación</th><th>Precio</th><th>Existencia</th><th>Acción</th></tr></thead><tbody>${templateRows||'<tr><td colspan="5"><div class="empty-state">No hay productos pendientes.</div></td></tr>'}</tbody></table></div>
    </div></details>`;
  const listedProducts=state.adminProducts;
  const productTableRows=listedProducts.map(item=>{
    const stock=num(item.stock),status=!item.active?"Inactivo":stock<=0?"Agotado":stock<=num(item.low_stock)?"Por agotarse":"Disponible";
    return `<tr data-product-row="${item.id}"><td><div style="display:flex;align-items:center;gap:9px">${adminProductThumb(item)}<span class="table-title">${esc(item.name)}</span></div></td><td>${esc(item.category)}</td><td>${(item.modes||[]).map(m=>`<span class="mode-tag">${m==="amount"?"Por importe":m==="lb"?"Libra":m==="detail"?"Detalle":"Unidad"} ${fmt(productPrice(item,m))}${m==="amount"||m==="lb"?" / lb":""}</span>`).join("")}</td><td>${stock} ${esc(stockUnitLabel(item))} ${stock<=num(item.low_stock)?'<span class="status-pill warning">Bajo</span>':""}</td><td>${statusPill(status)}</td><td><div class="table-actions"><button type="button" class="availability-switch ${item.active?"is-on":""}" role="switch" aria-checked="${item.active?"true":"false"}" data-toggle-product="${item.id}" data-active="${item.active?"true":"false"}"><span class="availability-switch-knob"></span><span>${item.active?"Activo":"Inactivo"}</span></button><button class="mini-button" data-edit-product="${item.id}">Editar</button></div></td></tr>`;
  }).join("");
  target.innerHTML=pageIntro("Productos e inventario","Catálogo preparado para colmados dominicanos: configura precios y cantidades reales.")+
    setupPanel+
    (state.productFormOpen||p?`<div class="panel-card" id="product-editor"><div class="panel-heading"><div><h3>${p?"Editar producto":"Agregar producto"}</h3><p>Los cambios se reflejan en el catálogo público.</p></div>${p?'<button type="button" class="mini-button" data-cancel-edit>Cancelar edición</button>':""}</div>
    <form id="product-form" novalidate><div class="form-grid">
      <div class="field"><label>Nombre del producto *</label><input name="name" required value="${esc(p?.name||"")}" placeholder="Ej. Arroz selecto"></div>
      <div class="field"><label>Categoría *</label><select name="category" required>${CATEGORIES.map(c=>`<option ${p?.category===c?"selected":""}>${esc(c)}</option>`).join("")}</select></div>
      <div class="field"><label>Código / SKU</label><input name="sku" value="${esc(p?.sku||"")}"></div>
      <div class="field full"><label>Descripción</label><input name="description" value="${esc(p?.description||"")}" placeholder="Información breve para el cliente"></div>
      <div class="field full"><label>Imagen del producto (archivo o URL)</label><input name="image_file" type="file" accept="image/*"><input name="image_url" value="${esc(p?.image_url?.startsWith("data:")?"":p?.image_url||"")}" placeholder="https://... (opcional)"><small class="inline-note">Para guardar la foto exacta, selecciona un archivo JPG, PNG o WebP de hasta 700 KB o pega una URL. Los productos sin foto propia muestran un marcador neutro; no se reutiliza la foto de otro producto. Las fotos de Open Facts incluyen su fuente y licencia CC BY-SA 4.0.</small></div>
      <div class="field full"><label>Modalidades de venta</label><small class="inline-note">La modalidad por unidad permite vender 1, 2, 5 o las piezas que el cliente quiera. Registra la existencia en la misma unidad: huevos individuales, sobres, potes, botellas, etc. La venta por importe calcula el peso usando el precio por libra.</small><div class="check-row">
        <label><input type="checkbox" name="mode" value="lb" ${selectedModes.includes("lb")?"checked":""}> Por libra</label>
        <label><input type="checkbox" name="mode" value="detail" ${selectedModes.includes("detail")?"checked":""}> Porción / fracción de peso</label>
        <label><input type="checkbox" name="mode" value="amount" ${selectedModes.includes("amount")?"checked":""}> Al detalle: el cliente elige cuánto gastar (calcula el peso)</label>
        <label><input type="checkbox" name="mode" value="unit" ${selectedModes.includes("unit")?"checked":""}> Por unidad al detalle (pieza, sobre, pote, botella, paquete o caja)</label>
      </div></div>
      ${priceInput("price_lb","Precio por libra (RD$)",p?.price_lb||0)}
      ${priceInput("price_detail","Precio al detalle (RD$)",p?.price_detail||0)}
      ${priceInput("price_unit","Precio por unidad (RD$)",p?.price_unit||0)}
      <div class="field"><label>Importe mínimo al detalle (RD$)</label><input name="amount_min" type="number" min="0.01" step="0.01" value="${esc(p?.amount_min??10)}"></div>
      <div class="field"><label>Unidad base para calcular</label><select name="amount_base_unit"><option value="lb" ${(p?.amount_base_unit||"lb")==="lb"?"selected":""}>Libra</option></select></div>
      <small class="inline-note">El cliente indica cuánto dinero desea gastar; el sistema calcula el peso con el precio por libra y descuenta ese peso del inventario.</small>
      ${priceInput("cost_lb","Costo de compra por libra (RD$)",p?.cost_lb||0)}
      ${priceInput("cost_detail","Costo de compra al detalle (RD$)",p?.cost_detail||0)}
      ${priceInput("cost_unit","Costo de compra por unidad (RD$)",p?.cost_unit||0)}
      <div class="field"><label>Nombre del detalle</label><input name="detail_label" value="${esc(p?.detail_label||"Porción")}"></div>
      <div class="field"><label>Nombre de unidad</label><input name="unit_label" value="${esc(p?.unit_label||"Unidad")}"></div>
      <div class="field"><label>Existencia actual (${esc(stockUnitLabel(p||{modes:selectedModes,unit_label:"Unidad"}))})</label><input name="stock" type="number" min="0" step="${primaryMode==="lb"?"0.01":"1"}" value="${esc(p?.stock||0)}"></div>
      ${priceInput("low_stock","Avisar cuando queden",p?.low_stock??5)}
      ${priceInput("offer_price","Precio de oferta (opcional)",p?.offer_price??"")}
      <div class="field"><label>Inicio de oferta</label><input name="offer_start" type="datetime-local" value="${p?.offer_start?new Date(p.offer_start).toISOString().slice(0,16):""}"></div>
      <div class="field"><label>Fin de oferta</label><input name="offer_end" type="datetime-local" value="${p?.offer_end?new Date(p.offer_end).toISOString().slice(0,16):""}"></div>
      <div class="field"><label>Estado</label><select name="active"><option value="true" ${p?.active!==false?"selected":""}>Activo</option><option value="false" ${p?.active===false?"selected":""}>Inactivo</option></select></div>
    </div><div class="form-actions"><button class="button button-primary" type="submit">${p?"Guardar cambios":"Crear producto"}</button></div></form></div>`:`<div class="panel-card"><div class="panel-heading"><div><h3>Productos e inventario</h3><p>Selecciona un producto para editarlo o crea uno nuevo.</p></div><button type="button" class="button button-primary" data-new-product>Agregar producto</button></div></div>`)+
    `<div class="panel-card"><div class="panel-heading"><h3>Inventario de productos</h3><span class="muted">${listedProducts.length} productos publicados / activos</span></div>
    <div class="data-table-wrap"><table><thead><tr><th>Producto</th><th>Categoría</th><th>Precios</th><th>Stock</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>
    ${productTableRows||'<tr><td colspan="6"><div class="empty-state">No hay productos. Agrega el primero con el formulario.</div></td></tr>'}</tbody></table></div></div>`;
}
async function readProductImage(file) {
  if(!file) return null;
  if(!file.type.startsWith("image/")) throw new Error("Selecciona un archivo de imagen.");
  if(file.size>700*1024) throw new Error("La imagen supera el límite de 700 KB.");
  return await new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error("No se pudo leer la imagen."));reader.readAsDataURL(file);
  });
}
async function saveProduct(event) {
  event.preventDefault();
  const form=event.currentTarget;
  if(form.dataset.saving==="true") return;
  const submitButton=form.querySelector('button[type="submit"]');
  const originalLabel=submitButton?.textContent||"Guardar cambios";
  const fd=new FormData(form);
  if(!String(fd.get("name")||"").trim()) return toast("Escribe el nombre del producto.",true);
  if(!String(fd.get("category")||"").trim()) return toast("Selecciona la categoría del producto.",true);
  form.dataset.saving="true";
  if(submitButton){submitButton.disabled=true;submitButton.textContent="Guardando cambios…";}
  try {
    let imageUrl=fd.get("image_url")||"";
    const file=form.elements.image_file.files[0];
    if(file) imageUrl=await readProductImage(file);
    else if(!imageUrl&&state.productEditId){
      const previous=state.adminProducts.find(p=>Number(p.id)===Number(state.productEditId));
      imageUrl=previous?.image_url||"";
    }
    const modes=$$('input[name="mode"]:checked',form).map(el=>el.value);
    if(!modes.length) throw new Error("Selecciona al menos una modalidad de venta.");
    if(modes.includes("lb")&&num(fd.get("price_lb"))<=0) throw new Error("Indica un precio mayor que cero por libra.");
    if(modes.includes("detail")&&num(fd.get("price_detail"))<=0) throw new Error("Indica un precio mayor que cero para la venta al detalle.");
    if(modes.includes("unit")&&num(fd.get("price_unit"))<=0) throw new Error("Indica un precio mayor que cero por unidad.");
    if(modes.includes("amount")&&(num(fd.get("price_lb"))<=0||num(fd.get("amount_min"))<=0)) throw new Error("Para vender por importe, indica el precio por libra y el importe mínimo.");
    const body={
      name:fd.get("name"),category:fd.get("category"),sku:fd.get("sku"),description:fd.get("description"),image_url:imageUrl,
      modes,price_lb:fd.get("price_lb"),price_detail:fd.get("price_detail"),price_unit:fd.get("price_unit"),
      cost_price:0,cost_lb:fd.get("cost_lb"),cost_detail:fd.get("cost_detail"),cost_unit:fd.get("cost_unit"),
      detail_label:fd.get("detail_label"),unit_label:fd.get("unit_label"),amount_min:fd.get("amount_min"),
      amount_base_unit:fd.get("amount_base_unit"),
      stock:fd.get("stock"),low_stock:fd.get("low_stock"),offer_price:fd.get("offer_price"),
      offer_start:fd.get("offer_start")||null,offer_end:fd.get("offer_end")||null,active:fd.get("active")==="true"
    };
    if(state.productEditId) await put("/api/admin/products/"+state.productEditId,body);
    else await post("/api/admin/products",body);
    const returnId=state.productReturnId;
    const returnTop=state.productReturnTop;
    state.productEditId=null;
    state.productFormOpen=false;
    await renderAdminView("productos");
    const returnRow=returnId?$("#admin-content [data-product-row=\""+returnId+"\"]"):null;
    if(returnRow&&returnTop!==null) window.scrollBy({top:returnRow.getBoundingClientRect().top-returnTop,behavior:"instant"});
    state.productReturnTop=null;
    state.productReturnId=null;
    toast("Cambios guardados correctamente. El producto está actualizado.");
  } catch(error) {
    toast(error.message||"No se pudieron guardar los cambios. Inténtalo de nuevo.",true);
    if(submitButton){submitButton.disabled=false;submitButton.textContent=originalLabel;}
  } finally {
    form.dataset.saving="false";
  }
}

function printerConfigKey(){const shop=state.settings.businessSlug||state.settings.businessName||"colmado";return "colmado-printer:"+String(shop).toLowerCase().replace(/[^a-z0-9-]/g,"-");}
function getPrinterConfig(){const defaults={bridgeUrl:"http://127.0.0.1:17890",token:"",host:"192.168.1.100",port:"9100",autoPrint:false,autoDrawer:false};try{return {...defaults,...JSON.parse(localStorage.getItem(printerConfigKey())||"{}")};}catch{return defaults;}}
function printerPanelHtml(){
 const c=getPrinterConfig();
 return '<section class="panel-card printer-panel"><div class="panel-heading"><div><h3>Impresora y gaveta</h3><p>Configuración local por cada colmado y dispositivo.</p></div><span class="status-pill">Módulo de impresión</span></div>'+
 '<div class="printer-grid"><label>Conector local (URL)<input id="printer-bridge-url" value="'+esc(c.bridgeUrl)+'" placeholder="http://127.0.0.1:17890"></label>'+
 '<label>Clave del conector<input id="printer-bridge-token" type="password" value="'+esc(c.token)+'" autocomplete="off" placeholder="Clave mostrada al iniciar el conector"></label>'+
 '<label>IP de impresora de red<input id="printer-host" value="'+esc(c.host)+'" inputmode="decimal" placeholder="192.168.1.100"></label>'+
 '<label>Puerto TCP<input id="printer-port" type="number" min="1" max="65535" value="'+esc(c.port)+'"></label></div>'+
 '<div class="printer-options"><label><input id="printer-auto-print" type="checkbox" '+(c.autoPrint?"checked":"")+'> Imprimir automáticamente después de guardar la venta</label>'+
 '<label><input id="printer-auto-drawer" type="checkbox" '+(c.autoDrawer?"checked":"")+'> Abrir gaveta después de guardar la venta</label></div>'+
 '<div class="printer-actions"><button class="button button-outline" id="printer-save" type="button">Guardar configuración</button>'+
 '<button class="button button-outline" id="printer-test-connection" type="button">Probar conexión</button>'+
 '<button class="button button-outline" id="printer-test-print" type="button">Imprimir prueba</button>'+
 '<button class="button button-outline" id="printer-test-drawer" type="button">Probar gaveta</button></div>'+
 '<p class="inline-note">Para USB o Bluetooth, instala la impresora con sus controladores en el equipo y usa «Imprimir ticket» para elegirla en el diálogo del navegador. La impresión automática y la apertura de gaveta por este conector requieren una impresora ESC/POS de red accesible por IP. La gaveta solo recibe la señal después de que el servidor confirma y guarda la venta.</p></section>';
}
function savePrinterConfig(){
 const config={bridgeUrl:$("#printer-bridge-url")?.value.trim()||"http://127.0.0.1:17890",token:$("#printer-bridge-token")?.value.trim()||"",host:$("#printer-host")?.value.trim()||"",port:$("#printer-port")?.value.trim()||"9100",autoPrint:!!$("#printer-auto-print")?.checked,autoDrawer:!!$("#printer-auto-drawer")?.checked};
 try{localStorage.setItem(printerConfigKey(),JSON.stringify(config));return config;}catch{throw new Error("El navegador no permitió guardar la configuración local.");}
}
async function printerRequest(path,body){
 const c=getPrinterConfig();if(!c.token)throw new Error("Escribe la clave del conector local y guarda la configuración.");
 const response=await fetch(c.bridgeUrl.replace(/\/+$/,"")+path,{method:body?"POST":"GET",headers:{"X-Bridge-Token":c.token,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
 let data={};try{data=await response.json();}catch{}if(!response.ok)throw new Error(data.error||"El conector local no respondió correctamente.");return data;
}
function bytesToBase64(bytes){let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));return btoa(binary);}
function receiptPrinterText(invoice){
 const lines=[state.settings.businessName||"Mi Colmado","FACTURA #"+invoice.id,dateTime(invoice.created_at),"--------------------------------"];
 for(const item of invoice.items||[]){lines.push(String(item.name||"Producto").slice(0,32));lines.push(String(item.qty)+" "+String(item.label||"")+" x "+fmt(item.unitPrice));lines.push("  "+fmt(item.lineTotal));}
 lines.push("--------------------------------","Subtotal: "+fmt(invoice.subtotal),"Descuento: "+fmt(invoice.discount),"ITBIS: "+fmt(invoice.itbis),"TOTAL: "+fmt(invoice.total),"Pago: "+String(invoice.payment_method||""));
 if(invoice.payment_method==="Efectivo")lines.push("Recibido: "+fmt(invoice.cash_received),"Devuelta: "+fmt(invoice.change_due));
 lines.push("","Gracias por su compra!","","");
 return lines.join("\n").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^\x20-\x7E\n]/g,"");
}
function loadPrinterLogo(url){return new Promise(resolve=>{if(!url)return resolve(null);const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>resolve(null);img.src=url;});}
async function buildEscPosReceipt(invoice){
 const parts=[Uint8Array.from([0x1b,0x40])],logo=await loadPrinterLogo(state.settings.logoUrl);
 if(logo){try{
  const width=384,height=Math.max(1,Math.min(160,Math.round(width*logo.height/logo.width))),canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext("2d",{willReadFrequently:true});ctx.fillStyle="#fff";ctx.fillRect(0,0,width,height);ctx.drawImage(logo,0,0,width,height);
  const pixels=ctx.getImageData(0,0,width,height).data,bytesPerRow=width/8,raster=new Uint8Array(bytesPerRow*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const p=(y*width+x)*4,gray=(pixels[p]*299+pixels[p+1]*587+pixels[p+2]*114)/1000;if(gray<160)raster[y*bytesPerRow+(x>>3)]|=0x80>>(x&7);}
  parts.push(Uint8Array.from([0x1b,0x61,0x01,0x1d,0x76,0x30,0x00,bytesPerRow&255,(bytesPerRow>>8)&255,height&255,(height>>8)&255]),raster,Uint8Array.from([0x0a,0x1b,0x61,0x00]));
 }catch{}}
 parts.push(new TextEncoder().encode(receiptPrinterText(invoice)+"\n\n"),Uint8Array.from([0x1d,0x56,0x00]));
 const total=parts.reduce((sum,p)=>sum+p.length,0),out=new Uint8Array(total);let offset=0;for(const part of parts){out.set(part,offset);offset+=part.length;}return out;
}
async function sendPrinterJob(invoice){
 const c=getPrinterConfig();if(!c.autoPrint&&!c.autoDrawer)return;
 let printError=null;
 if(c.autoPrint){try{const bytes=await buildEscPosReceipt(invoice);await printerRequest("/print",{host:c.host,port:Number(c.port)||9100,data:bytesToBase64(bytes)});}catch(error){printError=error;}}
 if(c.autoDrawer){try{await printerRequest("/drawer",{host:c.host,port:Number(c.port)||9100});await post("/api/admin/cash-drawer/open",{source:"printer_auto",invoiceId:invoice.id,cashReceived:invoice.payment_method==="Efectivo"?invoice.cash_received:0,changeDue:invoice.payment_method==="Efectivo"?invoice.change_due:0});}catch(error){printError=printError||error;}}
 if(printError)toast("Venta guardada. Impresora/gaveta: "+printError.message,true);
 else toast("Venta guardada; "+(c.autoPrint?"ticket enviado ":"")+(c.autoDrawer?"y señal de gaveta enviada":""));
}

async function renderPOS(target) {
  const historyDate=new Date().toLocaleDateString("en-CA",{timeZone:"America/Santo_Domingo"});
  const [products,history]=await Promise.all([api("/api/admin/products"),api("/api/admin/invoices?date="+encodeURIComponent(historyDate))]);
  // La caja debe permitir localizar todo el catálogo; los artículos sin activar o sin stock se muestran, pero no se pueden facturar.\n  state.adminProducts=products.products;state.invoices=history.invoices;
  target.innerHTML=pageIntro("Caja y facturación interna","Registra ventas presenciales o por teléfono. Cada venta descuenta inventario.")+
    printerPanelHtml()+`<div class="panel-card" style="margin-bottom:16px"><div class="panel-heading"><h3>Movimiento manual de caja</h3><p>Registra dinero que entra o sale después de una apertura de gaveta.</p></div><form id="cash-movement-form" class="form-grid"><div class="field"><label>Movimiento</label><select name="type"><option value="cash_in">Entrada de dinero</option><option value="cash_out">Salida de dinero</option></select></div><div class="field"><label>Importe (RD$)</label><input name="amount" type="number" min=".01" step=".01" required></div><div class="field"><label>Motivo</label><input name="reason" maxlength="180" required placeholder="Ej. retiro para pagar proveedor"></div><div class="form-actions"><button class="button button-outline" type="submit">Registrar movimiento</button></div></form></div><div class="pos-layout"><div class="panel-card"><div class="panel-heading"><h3>Agregar productos a la venta</h3></div>
      <div class="form-stack"><label>Buscar producto por nombre<input id="pos-product-search" type="search" autocomplete="off" placeholder="Escribe el nombre del producto..."></label><label>Producto<select id="pos-product" size="5"><option value="">Los productos aparecerán al buscar</option></select></label>
      <div class="form-two"><label>Modalidad<select id="pos-mode"><option value="unit">Unidad</option><option value="lb">Libra</option><option value="detail">Detalle</option><option value="amount">Al detalle por importe</option></select></label><label>Cantidad<input id="pos-qty" type="number" min="1" step="1" value="1"></label></div>
      <button class="button button-primary" type="button" id="pos-add">Agregar a la factura +</button></div>
      <div class="panel-heading" style="margin-top:25px"><h3>Productos de la factura</h3></div><div id="pos-lines" class="pos-list"></div>
    </div>
    <div class="panel-card"><div class="panel-heading"><h3>Resumen y pago</h3></div>
      <div class="form-stack"><label>Cliente<input id="pos-customer" value="Venta de mostrador"></label>
      <label>Descuento (RD$)<input id="pos-discount" type="number" min="0" step=".01" value="0"></label>
      <label>Método de pago<select id="pos-payment"><option>Efectivo</option><option>Transferencia</option><option>Tarjeta</option><option>Fiado</option></select></label>
      <label>Efectivo recibido (RD$)<input id="pos-cash" type="number" min="0" step=".01" value="0"></label>
      <div id="pos-total-preview"></div><button id="pos-save" type="button" class="button button-primary button-wide">Guardar factura e imprimir</button>
      <small class="form-hint">El total se recalcula en el servidor usando los precios guardados. El descuento se aplica como monto en RD$.</small></div>
    </div></div>
    <div class="panel-card" style="margin-top:16px"><div class="panel-heading"><div><h3>Historial de ventas</h3><p>Consulta las facturas guardadas de cualquier fecha.</p></div><label>Buscar por fecha<input id="invoice-history-date" type="date" value="${historyDate}"></label></div><div id="invoice-history-results">${invoiceTable(state.invoices)}</div></div>`;
  const productSelect=$("#pos-product");
  state.posItems=[];filterPOSProducts();renderPOSLines();
}
function filterPOSProducts(query="") {
  const select=$("#pos-product");if(!select)return;
  const normalize=value=>String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("es").trim();
  const term=normalize(query);
  const matches=state.adminProducts.filter(product=>!term||[product.name,product.category,product.family_name,product.variant_label,product.sku,product.description].some(value=>normalize(value).includes(term)));
  select.innerHTML=matches.length
    ?'<option value="">Selecciona un producto ('+matches.length+' del catálogo)</option>'+matches.map(product=>{
      const available=product.active&&num(product.stock)>0;
      const status=!product.active?" · No activado":num(product.stock)<=0?" · Agotado":" · Disponible";
      return '<option value="'+product.id+'" '+(available?"":"disabled")+'>'+esc(product.name)+' · Stock '+num(product.stock)+' '+esc(stockUnitLabel(product))+status+'</option>';
    }).join("")
    :'<option value="">No se encontraron productos</option>';
}
function currentPosTotals() {
  const subtotal=state.posItems.reduce((s,item)=>s+(item.enteredAmount??item.qty*item.unitPrice),0);
  const discount=Math.min(subtotal,Math.max(0,num($("#pos-discount")?.value)));
  const itbis=state.settings.itbisEnabled?(subtotal-discount)*num(state.settings.itbisRate)/100:0;
  return {subtotal,discount,itbis,total:subtotal-discount+itbis};
}
function renderPOSLines() {
  const holder=$("#pos-lines");if(!holder)return;
  holder.innerHTML=state.posItems.length?state.posItems.map((item,index)=>`<div class="pos-row"><div class="pos-row-main"><strong>${esc(item.name)}</strong><small>${esc(modeLabel(item.product,item.mode))} · ${fmt(item.unitPrice)} c/u</small></div><input aria-label="Cantidad" data-pos-qty="${index}" type="number" min="${item.mode==="unit"?"1":"0.01"}" step="${item.mode==="unit"?"1":"0.01"}" value="${item.enteredAmount??item.qty}"><strong>${fmt(item.enteredAmount??item.qty*item.unitPrice)}</strong><button class="pos-remove" data-pos-remove="${index}" type="button">×</button></div>`).join(""):'<div class="empty-state">Añade productos para comenzar la factura.</div>';
  const t=currentPosTotals();
  $("#pos-total-preview").innerHTML=`<div class="total-line"><span>Subtotal</span><strong>${fmt(t.subtotal)}</strong></div><div class="total-line"><span>Descuento</span><strong>− ${fmt(t.discount)}</strong></div><div class="total-line"><span>ITBIS</span><strong>${fmt(t.itbis)}</strong></div><div class="total-line grand"><span>Total</span><strong>${fmt(t.total)}</strong></div>`;
  $("#pos-save").disabled=!state.posItems.length;
}
function invoiceTable(invoices) {
  return invoices.length?`<div class="data-table-wrap"><table><thead><tr><th>Tipo</th><th>Número</th><th>Cliente</th><th>Total</th><th>Pago</th><th>Fecha</th></tr></thead><tbody>${invoices.map(i=>`<tr><td>${esc(i.source||"Factura")}</td><td class="table-title">#${i.id}</td><td>${esc(i.customer_name)}</td><td><strong>${fmt(i.total)}</strong></td><td>${esc(i.payment_method)}</td><td>${dateTime(i.created_at)}</td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state">No hay ventas registradas para esa fecha.</div>';
}
function addPOSProduct() {
  const id=Number($("#pos-product").value),product=state.adminProducts.find(p=>Number(p.id)===id);
  if(!product) return toast("Selecciona un producto.",true);
  if(!product.active||num(product.stock)<=0) return toast("Este producto no está activado o no tiene existencia. Actívalo y registra su stock antes de facturarlo.",true);
  const mode=$("#pos-mode").value;if(!(product.modes||[]).includes(mode)) return toast("Ese producto no tiene esa modalidad de venta.",true);
  const entered=num($("#pos-qty").value),price=productPrice(product,mode);
  if(entered<=0) return toast("Cantidad o importe inválido.",true);
  if(mode==="unit"&&!Number.isInteger(entered)) return toast("Los productos por unidad requieren cantidades enteras.",true);
  if(mode==="amount"){
    const minimum=num(product.amount_min)||10,increment=num(product.amount_increment)||5,steps=(entered-minimum)/increment;
    if(entered<minimum||Math.abs(steps-Math.round(steps))>0.000001)return toast("El mínimo es RD$"+minimum.toFixed(2)+" y el incremento es RD$"+increment.toFixed(2)+".",true);
  }
  const qty=mode==="amount"?entered/num(product.price_lb):entered;
  if(qty>num(product.stock)) return toast("Cantidad fuera de la existencia disponible.",true);
  const existing=state.posItems.find(i=>i.productId===id&&i.mode===mode);
  if(existing){existing.qty+=qty;if(existing.qty>num(product.stock))return toast("No hay existencia suficiente.",true);if(mode==="amount")existing.enteredAmount+=entered;}
  else state.posItems.push({productId:id,product,name:product.name,mode,qty,unitPrice:price,enteredAmount:mode==="amount"?entered:null});
  renderPOSLines();
}
async function saveInvoice() {
  if(!state.posItems.length)return toast("Agrega productos a la factura.",true);
  try {
    const result=await post("/api/admin/invoices",{
      customerName:$("#pos-customer").value,
      discount:$("#pos-discount").value,
      paymentMethod:$("#pos-payment").value,
      cashReceived:$("#pos-cash").value,
      items:state.posItems.map(i=>({productId:i.productId,mode:i.mode,qty:i.mode==="amount"?i.enteredAmount:i.qty}))
    });
    state.lastInvoice=result.invoice;state.posItems=[];
    $("#receipt-body").innerHTML=receiptHtml(result.invoice);openModal("receipt-modal");
    await renderAdminView("caja");toast("Factura #"+result.invoice.id+" guardada.");await sendPrinterJob(result.invoice);
  }catch(error){toast(error.message,true);}
}
function receiptHtml(invoice) {
  const items=invoice.items||[];
  return `<div class="receipt-head">${state.settings.logoUrl?`<img class="receipt-logo" src="${esc(state.settings.logoUrl)}" alt="Logo de ${esc(state.settings.businessName||"colmado")}">`:""}<h3>${esc(state.settings.businessName||"Mi Colmado")}</h3><div>República Dominicana</div><small>Factura #${invoice.id} · ${dateTime(invoice.created_at)}</small></div>
    ${items.map(i=>`<div class="receipt-row"><span>${esc(i.name)}<br><small>${i.qty} ${esc(i.label)} × ${fmt(i.unitPrice)}</small></span><strong>${fmt(i.lineTotal)}</strong></div>`).join("")}
    <div class="receipt-row"><span>Subtotal</span><strong>${fmt(invoice.subtotal)}</strong></div><div class="receipt-row"><span>Descuento</span><strong>− ${fmt(invoice.discount)}</strong></div><div class="receipt-row"><span>ITBIS</span><strong>${fmt(invoice.itbis)}</strong></div>
    <div class="receipt-row receipt-total"><span>TOTAL</span><strong>${fmt(invoice.total)}</strong></div>
    <div class="receipt-row"><span>Pago</span><strong>${esc(invoice.payment_method)}</strong></div>
    ${invoice.payment_method==="Efectivo"?`<div class="receipt-row"><span>Recibido</span><strong>${fmt(invoice.cash_received)}</strong></div><div class="receipt-row"><span>Devuelta</span><strong>${fmt(invoice.change_due)}</strong></div>`:""}
    <p style="text-align:center;margin-top:22px">¡Gracias por su compra!</p>`;
}
async function renderOrders(target) {
  const data=await api("/api/admin/orders");state.orders=data.orders;
  target.innerHTML=pageIntro("Pedidos y delivery","Los pedidos web reservan inventario al registrarse; al cancelarlos, las existencias regresan automáticamente.")+
    `<div class="panel-card"><div class="panel-heading"><h3>Control de pedidos</h3><span class="muted">${state.orders.length} registros recientes</span></div>
    ${state.orders.length?`<div class="data-table-wrap"><table><thead><tr><th>Pedido / Fecha</th><th>Cliente</th><th>Detalle</th><th>Total</th><th>Repartidor / costo delivery</th><th>Estado</th><th>Actualizar</th></tr></thead><tbody>${state.orders.map(o=>`<tr><td><strong class="table-title">#${o.id}</strong><br><small>${dateTime(o.created_at)}</small></td><td>${esc(o.customer_name)}<br><small>${esc(o.customer_phone)}</small><br><small>${esc(o.address)} ${esc(o.sector)}</small></td><td>${(o.items||[]).map(i=>`${esc(i.name)} (${i.qty} ${esc(i.label)})`).join("<br>")}${(o.items||[]).some(i=>i.category==="Cervezas")?`<br><span class="status-pill warning">${o.age_confirmed?"Cliente confirma 18+ · verificar cédula":"Verificar edad antes de entregar"}</span>`:""}</td><td><strong>${fmt(o.total)}</strong><br><small>${esc(o.payment_method)}</small></td><td>${statusPill(o.status)}</td><td><select class="mini-select" data-order-status="${o.id}">${["Pendiente","Preparando","En camino","Entregado","Cancelado"].map(s=>`<option ${o.status===s?"selected":""}>${s}</option>`).join("")}</select></td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state">No hay pedidos todavía. Los pedidos nuevos del catálogo aparecerán aquí.</div>'}
    <p class="inline-note">El pedido reserva existencia cuando se registra desde la página. Si se cancela, la existencia se devuelve automáticamente. Al entregarlo, no se vuelve a descontar.</p></div>`;
}
async function saveOrderDelivery(orderId) {
  const person=document.querySelector('[data-delivery-person="'+orderId+'"]')?.value||'';
  const cost=document.querySelector('[data-delivery-cost="'+orderId+'"]')?.value||0;
  const status=document.querySelector('[data-order-status="'+orderId+'"]')?.value||'Pendiente';
  try {
    await api('/api/admin/orders/'+orderId,{method:'PATCH',body:JSON.stringify({status,deliveryPerson:person,deliveryCost:cost})});
    toast('Delivery del pedido #'+orderId+' actualizado.');
    await renderAdminView('pedidos');
  } catch(error) {toast(error.message,true);await renderAdminView('pedidos');}
}
async function renderInventory(target) {
  const data=await api("/api/admin/products");state.adminProducts=data.products.filter(p=>p.active);
  const history=await api("/api/admin/inventory/counts");
  target.innerHTML=pageIntro("Pasar inventario","Cuenta las existencias físicas y registra diferencias, mermas o ajustes.")+
    `<div class="panel-card"><div class="panel-heading"><div><h3>Conteo físico rápido</h3><p>El conteo guardado actualiza las existencias del sistema.</p></div></div>
    <form id="inventory-form"><div class="data-table-wrap"><table><thead><tr><th>Producto</th><th>Stock sistema</th><th>Conteo real</th><th>Motivo / ajuste</th></tr></thead><tbody>${state.adminProducts.map(p=>`<tr><td class="table-title">${esc(p.name)}</td><td>${num(p.stock)} ${esc(stockUnitLabel(p))}</td><td><input class="mini-select" style="width:95px" name="count_${p.id}" type="number" min="0" step="${(p.modes||[]).length===1&&p.modes[0]==="unit"?"1":"0.01"}" value="${num(p.stock)}"></td><td><select class="mini-select" name="reason_${p.id}"><option>Conteo físico</option><option>Merma</option><option>Daño</option><option>Robo</option><option>Ajuste</option></select></td></tr>`).join("")}</tbody></table></div>
    <div class="field" style="margin-top:14px"><label>Notas de la toma</label><input name="notes" placeholder="Ej. Inventario de cierre del turno"></div><div class="form-actions"><button class="button button-primary" type="submit">Guardar toma de inventario</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Historial de tomas</h3></div>${history.counts.length?history.counts.map(c=>`<div class="cart-item"><div><strong>Toma #${c.id}</strong><small>${dateTime(c.created_at)} · ${(c.items||[]).length} productos · ${esc(c.notes)}</small><small>${(c.items||[]).filter(i=>i.difference!==0).slice(0,4).map(i=>`${esc(i.name)}: ${i.difference>0?"+":""}${i.difference}`).join(" · ")}</small></div></div>`).join(""):'<div class="empty-state">Todavía no se han guardado tomas de inventario.</div>'}</div>`;
}
async function renderEmployees(target) {
  const data=await api("/api/admin/employees");state.employees=data.employees;
  const employee=state.employees.find(e=>Number(e.id)===Number(state.employeeEditId));
  target.innerHTML=pageIntro("Empleados y áreas","Crea, modifica y asigna funciones específicas a cada persona.")+
    `<div class="panel-card"><div class="panel-heading"><h3>${employee?"Editar empleado":"Registrar empleado"}</h3></div>
    <form id="employee-form"><div class="form-grid">
      <div class="field"><label>Nombre completo *</label><input name="name" required value="${esc(employee?.name||"")}"></div>
      <div class="field"><label>Usuario *</label><input name="username" required minlength="3" autocomplete="off" value="${esc(employee?.username||"")}" ${employee?"readonly":""}></div>
      <div class="field"><label>Correo electrónico *</label><input name="email" type="email" required autocomplete="email" value="${esc(employee?.email||"")}" placeholder="empleado@correo.com"></div>
      <div class="field"><label>Teléfono</label><input name="phone" value="${esc(employee?.phone||"")}"></div>
      <div class="field"><label>${employee?"Nueva contraseña (opcional)":"Contraseña inicial *"}</label><input name="password" type="password" ${employee?"":"required"} minlength="8"></div>
      <div class="field"><label>PIN de acceso (opcional)</label><input name="pin" inputmode="numeric" minlength="4" maxlength="8" placeholder="Dejar vacío para conservarlo"></div>
      <div class="field"><label>Turno</label><input name="shift" value="${esc(employee?.shift||"")}" placeholder="Mañana / Tarde / Noche"></div>
      <div class="field full"><label>Áreas autorizadas</label><div class="check-row">${Object.entries(AREA_INFO).filter(([k])=>k!=="empleados"&&k!=="configuracion").map(([k,[label]])=>`<label><input type="checkbox" name="area" value="${k}" ${employee?.areas?.includes(k)?"checked":""}>${label}</label>`).join("")}</div></div>
    </div><div class="form-actions"><button class="button button-primary" type="submit">${employee?"Guardar cambios":"Crear empleado"}</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Personal registrado</h3></div>
    <div class="data-table-wrap"><table><thead><tr><th>Empleado</th><th>Correo / usuario</th><th>Acceso</th><th>Turno</th><th>Áreas</th><th>Estado</th><th>Acción</th></tr></thead><tbody>${state.employees.map(e=>`<tr><td class="table-title">${esc(e.name)}</td><td>${esc(e.email||"Sin correo")}<br><small>${esc(e.username)}</small></td><td><button type="button" class="mini-button" data-copy-employee-link>Copiar enlace</button></td><td>${esc(e.shift||"—")}</td><td>${(e.areas||[]).map(a=>AREA_INFO[a]?.[0]||a).join(", ")||"Sin áreas"}</td><td>${e.active?statusPill("Activo"):statusPill("Inactivo")}</td><td>${e.role==="admin"?"—":`<div class="table-actions"><button class="mini-button" data-edit-employee="${e.id}">Editar</button><button class="mini-button" data-toggle-employee="${e.id}" data-active="${e.active}">${e.active?"Desactivar":"Activar"}</button></div>`}</td></tr>`).join("")}</tbody></table></div></div>`;
}
async function exportClosings() {
  try {
    const data=await api('/api/admin/closings');
    const rows=[['Fecha','Ventas RD$','Delivery RD$','Neto menos delivery RD$','Efectivo esperado RD$','Efectivo declarado RD$','Diferencia RD$','Formas de pago']];
    for(const item of data.closings){
      const payments=Object.entries(item.totals?.payments||{}).map(([key,value])=>key+': '+value).join(' | ');
      rows.push([String(item.closing_date).slice(0,10),item.totals?.grandTotal||0,item.totals?.deliveryCosts||0,item.totals?.netAfterDeliveryCosts??item.totals?.grandTotal??0,item.cash_expected,item.cash_declared,item.difference,payments]);
    }
    const csv='\uFEFF'+rows.map(row=>row.map(value=>'"'+String(value??'').replace(/"/g,'""')+'"').join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='cuadres-colmado.csv';document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
    toast('Historial de cuadres exportado.');
  } catch(error){toast(error.message,true);}
}
function cashDrawerReportHtml(closing){
  const t=closing?.totals||{},sales=t.salesByChannel||{},sessions=t.drawerSessions||[],alerts=t.drawerAlerts||[];
  if(!closing)return '';
  const rows=sessions.map(s=>{const ins=(s.movements||[]).filter(m=>m.type==='cash_in'),outs=(s.movements||[]).filter(m=>m.type==='cash_out');
    const totalIn=ins.reduce((v,m)=>v+num(m.amount),0),totalOut=outs.reduce((v,m)=>v+num(m.amount),0);
    const detail=(s.movements||[]).map(m=>(m.type==='cash_in'?'Entrada: ':'Salida/devuelta: ')+fmt(m.amount)+' · '+esc(m.reason)).join('<br>')||'Sin movimientos';
    return '<tr><td>'+dateTime(s.opened_at)+'</td><td>'+esc(s.source)+'</td><td>'+fmt(totalIn)+'</td><td>'+fmt(totalOut)+'</td><td>'+detail+'</td></tr>';}).join('');
  return '<div class="panel-card"><div class="panel-heading"><h3>Detalle del último cuadre · '+esc(closing.closing_date).slice(0,10)+'</h3></div>'+
    '<div class="form-grid"><div><strong>Ventas en efectivo</strong><p>'+fmt(t.payments?.Efectivo||0)+'</p></div><div><strong>Ventas con tarjeta</strong><p>'+fmt(t.payments?.Tarjeta||0)+'</p></div><div><strong>Ventas por pedidos</strong><p>'+fmt(sales.pedidos?.amount||0)+' · '+(sales.pedidos?.count||0)+' pedidos</p></div><div><strong>Ventas de mostrador</strong><p>'+fmt(sales.mostrador?.amount||0)+' · '+(sales.mostrador?.count||0)+' facturas</p></div></div>'+
    '<h4>Registro de aperturas de caja</h4>'+(rows?'<div class="data-table-wrap"><table><thead><tr><th>Hora de apertura</th><th>Origen</th><th>Entrada</th><th>Salida / devuelta</th><th>Detalle</th></tr></thead><tbody>'+rows+'</tbody></table></div>':'<div class="empty-state">No hay aperturas registradas para este día.</div>')+
    (alerts.length?'<div class="panel-card"><h4>Alertas de caja</h4>'+alerts.map(a=>'<p class="status-pill danger">Caja abierta sin movimiento · '+dateTime(a.openedAt)+'</p>').join('')+'</div>':'')+'</div>';
}
async function renderClosing(target) {
  const data=await api("/api/admin/closings");
  const date=new Date().toLocaleDateString("en-CA",{timeZone:"America/Santo_Domingo"});
  target.innerHTML=pageIntro("Cuadre general de caja","Consolida facturas presenciales y pedidos marcados como entregados.",'<button class="button button-outline" type="button" id="export-closings">Exportar CSV</button>')+
    cashDrawerReportHtml(state.showClosingReport?data.closings[0]:null)+`<div class="panel-card"><div class="panel-heading"><div><h3>Tirar cuadre</h3><p>Compara el efectivo declarado con los cobros en efectivo del día.</p></div></div>
    <form id="closing-form"><div class="form-grid"><div class="field"><label>Fecha del cierre</label><input name="date" type="date" value="${date}" required></div><div class="field"><label>Efectivo contado en caja (RD$)</label><input name="cashDeclared" type="number" min="0" step=".01" value="0" required></div></div>
    <div class="form-actions"><button class="button button-primary" type="submit">Tirar cuadre y guardar cierre</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Historial de cierres</h3></div>${data.closings.length?`<div class="data-table-wrap"><table><thead><tr><th>Fecha</th><th>Ventas totales</th><th>Costo delivery</th><th>Neto menos delivery</th><th>Efectivo esperado</th><th>Efectivo declarado</th><th>Sobrante / faltante</th><th>Detalle</th></tr></thead><tbody>${data.closings.map(c=>`<tr><td>${esc(c.closing_date).slice(0,10)}</td><td><strong>${fmt(c.totals?.grandTotal)}</strong></td><td>${fmt(c.totals?.deliveryCosts||0)}</td><td><strong>${fmt(c.totals?.netAfterDeliveryCosts??c.totals?.grandTotal)}</strong></td><td>${fmt(c.cash_expected)}</td><td>${fmt(c.cash_declared)}</td><td>${num(c.difference)>=0?'<span class="status-pill">Sobrante</span>':'<span class="status-pill danger">Faltante</span>'} ${fmt(Math.abs(num(c.difference)))}</td><td>${Object.entries(c.totals?.payments||{}).map(([k,v])=>`${esc(k)} ${fmt(v)}`).join("<br>")}</td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state">No hay cierres guardados.</div>'}</div>`;
  const closingForm=target.querySelector("#closing-form");
  if(closingForm) closingForm.addEventListener("submit",submitClosing);
}
async function renderSettings(target) {
  const data=await api("/api/admin/settings");state.settings={...state.settings,...data.settings};const s=state.settings;
  target.innerHTML=pageIntro("Configuración general","Datos del colmado y valores que utiliza el catálogo público.")+
    `<div class="panel-card"><div class="panel-heading"><h3>Datos del negocio</h3></div><div class="form-actions"><button class="button button-primary" type="button" id="publish-catalog">${s.catalogPublished===false?"Publicar catálogo":"Catálogo publicado · Despublicar"}</button><a class="button button-outline" href="/catalogo/${esc(s.businessSlug||"mi-colmado")}" target="_blank" rel="noopener">Abrir catálogo ↗</a><button class="button button-outline" type="button" id="copy-catalog-link">Copiar URL pública</button><p class="inline-note">URL pública: <strong>${esc(window.location.origin+"/catalogo/"+(s.businessSlug||"mi-colmado"))}</strong></p></div><p class="inline-note">${s.catalogPublished===false?"El catálogo está oculto para clientes. Publícalo cuando esté listo.":"El catálogo está visible para clientes."}</p><form id="settings-form"><div class="form-grid">
      <div class="field"><label>Nombre del colmado</label><input name="businessName" value="${esc(s.businessName)}" required></div>
      <div class="field full"><label>Logo del colmado</label><input name="logo_file" type="file" accept="image/png,image/jpeg,image/webp"><small class="inline-note">Este logo pertenece únicamente a este colmado.</small>${s.logoUrl?`<img class="settings-logo-preview" src="${esc(s.logoUrl)}" alt="Logo actual">`:""}</div>
      <div class="field"><label>RNC (opcional)</label><input name="rnc" value="${esc(s.rnc||"")}"></div>
      <div class="field"><label>Teléfono</label><input name="phone" value="${esc(s.phone||"")}"></div>
      <div class="field"><label>WhatsApp de pedidos</label><input name="whatsapp" value="${esc(s.whatsapp||"")}" placeholder="18090000000"></div>
      <div class="field"><label>Tarifa de delivery (RD$)</label><input name="deliveryFee" type="number" min="0" step=".01" value="${num(s.deliveryFee)}"></div>
      <div class="field"><label>ITBIS (%)</label><input name="itbisRate" type="number" min="0" max="100" step=".01" value="${num(s.itbisRate)}"></div>
      <div class="field"><label>Enlace corto del colmado</label><input name="businessSlug" required minlength="3" maxlength="60" value="${esc(s.businessSlug||"mi-colmado")}" placeholder="mi-colmado"><small class="inline-note">Acceso de empleados: /acceso/${esc(s.businessSlug||"mi-colmado")}</small></div>
      <div class="field full"><label>Color principal del catálogo</label><input name="brandColor" type="color" value="${/^#[0-9a-f]{6}$/i.test(s.brandColor||"")?s.brandColor:"#123c2c"}"><small class="inline-note">Este color reemplaza el verde en botones, encabezados y detalles. Elige un tono o toca una muestra:</small><div class="brand-color-palette">${["#123c2c","#1565c0","#d32f2f","#7b1fa2","#111111","#ef6c00","#00897b","#c2185b","#5d4037","#607d8b","#fbc02d","#43a047"].map(color=>`<button type="button" class="brand-color-swatch" data-color-target="brandColor" data-color="${color}" style="--swatch:${color}" aria-label="Elegir color ${color}" title="${color}"></button>`).join("")}</div></div>
      <div class="field full"><label>Color secundario</label><input name="accentColor" type="color" value="${/^#[0-9a-f]{6}$/i.test(s.accentColor||"")?s.accentColor:"#e6ae48"}"><small class="inline-note">Color para acentos y elementos complementarios.</small><div class="brand-color-palette">${["#e6ae48","#ffffff","#90caf9","#ff8a80","#ce93d8","#80cbc4","#ffcc80","#f48fb1"].map(color=>`<button type="button" class="brand-color-swatch" data-color-target="accentColor" data-color="${color}" style="--swatch:${color}" aria-label="Elegir color secundario ${color}" title="${color}"></button>`).join("")}</div></div>
      <div class="field full"><label>Color de fondo</label><input name="backgroundColor" type="color" value="${/^#[0-9a-f]{6}$/i.test(s.backgroundColor||"")?s.backgroundColor:"#f7f8f5"}"><div class="brand-color-palette">${["#f7f8f5","#ffffff","#fff3e0","#e3f2fd","#fce4ec","#ede7f6","#e8f5e9","#263238","#111111","#1b1b1b"].map(color=>`<button type="button" class="brand-color-swatch" data-color-target="backgroundColor" data-color="${color}" style="--swatch:${color}" aria-label="Elegir color de fondo ${color}" title="${color}"></button>`).join("")}</div></div>
      <div class="field full"><label>Color de las tarjetas</label><input name="surfaceColor" type="color" value="${/^#[0-9a-f]{6}$/i.test(s.surfaceColor||"")?s.surfaceColor:"#ffffff"}"><div class="brand-color-palette">${["#ffffff","#f5f5f5","#fff8e1","#e1f5fe","#f3e5f5","#e8eaf6","#e8f5e9","#263238","#303030","#000000"].map(color=>`<button type="button" class="brand-color-swatch" data-color-target="surfaceColor" data-color="${color}" style="--swatch:${color}" aria-label="Elegir color de las tarjetas ${color}" title="${color}"></button>`).join("")}</div></div>
      <div class="field full"><label>Color del texto</label><input name="textColor" type="color" value="${/^#[0-9a-f]{6}$/i.test(s.textColor||"")?s.textColor:"#17241e"}"><div class="brand-color-palette">${["#17241e","#000000","#263238","#ffffff","#37474f","#0d47a1","#4a148c","#b71c1c","#1b5e20","#5d4037"].map(color=>`<button type="button" class="brand-color-swatch" data-color-target="textColor" data-color="${color}" style="--swatch:${color}" aria-label="Elegir color del texto ${color}" title="${color}"></button>`).join("")}</div></div>
      <div class="field"><label>Tema claro u oscuro</label><select name="themeMode"><option value="light" ${s.themeMode!=="dark"?"selected":""}>Claro</option><option value="dark" ${s.themeMode==="dark"?"selected":""}>Oscuro</option></select></div>
      <div class="field full"><label>Dirección</label><input name="address" value="${esc(s.address||"")}"></div>
      <div class="field full"><label>Mensaje inicial de WhatsApp</label><textarea name="whatsappMessage" rows="2">${esc(s.whatsappMessage||"")}</textarea></div>
      <div class="field full"><div class="check-row"><label><input type="checkbox" name="itbisEnabled" ${s.itbisEnabled?"checked":""}> Aplicar ITBIS a las ventas</label></div></div>
    </div><div class="form-actions"><button class="button button-primary" type="submit">Guardar configuración</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Seguridad y persistencia</h3></div><p class="inline-note">La primera cuenta creada queda como administrador principal. Las cuentas de empleados usan permisos por área. Configura DATABASE_URL y SESSION_SECRET en el proveedor de alojamiento; utiliza una base PostgreSQL persistente y no compartas las credenciales.</p></div>`;
}
async function submitSettings(event) {
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  try {
    let logoUrl=state.settings.logoUrl||"";
    const logoFile=form.elements.logo_file?.files?.[0];
    if(logoFile)logoUrl=await readProductImage(logoFile);
    const result=await put("/api/admin/settings",{
      logoUrl,
      businessName:fd.get("businessName"),rnc:fd.get("rnc"),phone:fd.get("phone"),whatsapp:fd.get("whatsapp"),
      deliveryFee:fd.get("deliveryFee"),itbisRate:fd.get("itbisRate"),address:fd.get("address"),
      whatsappMessage:fd.get("whatsappMessage"),itbisEnabled:fd.get("itbisEnabled")==="on",
      businessSlug:fd.get("businessSlug"),brandColor:fd.get("brandColor"),accentColor:fd.get("accentColor"),backgroundColor:fd.get("backgroundColor"),surfaceColor:fd.get("surfaceColor"),textColor:fd.get("textColor"),themeMode:fd.get("themeMode")
    });
    state.settings={...state.settings,...result.settings};applyBrandTheme(state.settings);
    const adminLogo=$("#admin-business-logo"),adminMark=$("#admin-brand-mark");
    if(adminLogo){adminLogo.hidden=!state.settings.logoUrl;adminLogo.src=state.settings.logoUrl||"";}
    if(adminMark)adminMark.hidden=Boolean(state.settings.logoUrl);
    await renderAdminView("configuracion");
    toast("Configuración actualizada.");
  }catch(error){toast(error.message,true);}
}
async function submitInventory(event) {
  event.preventDefault();
  const form=event.currentTarget;
  if(!form || form.dataset.saving==="true") return;
  const button=form.querySelector('button[type="submit"]');
  const originalLabel=button?.textContent||"Guardar toma de inventario";
  const fd=new FormData(form);
  const items=state.adminProducts.map(p=>({
    productId:p.id,
    countedStock:fd.get("count_"+p.id),
    reason:fd.get("reason_"+p.id)
  }));
  form.dataset.saving="true";
  if(button){button.disabled=true;button.textContent="Guardando inventario…";}
  try {
    await post("/api/admin/inventory/counts",{notes:fd.get("notes"),items});
    await renderAdminView("inventario");
    toast("Toma de inventario guardada correctamente.");
  } catch(error) {
    toast(error.message||"No se pudo guardar la toma de inventario.",true);
    if(button){button.disabled=false;button.textContent=originalLabel;}
  } finally {
    form.dataset.saving="false";
  }
}
async function submitEmployee(event) {
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  const currentEmployee=state.employees.find(e=>Number(e.id)===Number(state.employeeEditId));
  const body={name:fd.get('name'),username:fd.get('username'),email:fd.get('email'),phone:fd.get('phone'),password:fd.get('password'),pin:fd.get('pin'),shift:fd.get('shift'),active:currentEmployee?.active??true,areas:$('input[name="area"]:checked',form).map(x=>x.value)};
  try {
    if(state.employeeEditId) await put('/api/admin/employees/'+state.employeeEditId,body);
    else await post('/api/admin/employees',body);
    state.employeeEditId=null;await renderAdminView('empleados');toast('Datos del empleado guardados.');
  }catch(error){toast(error.message,true);}
}
async function submitCashMovement(event){
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  try{await post('/api/admin/cash-drawer/movements',{type:fd.get('type'),amount:fd.get('amount'),reason:fd.get('reason')});form.reset();toast('Movimiento registrado; el detalle aparecerá en Cuadre.');}
  catch(error){toast(error.message||'No se pudo registrar el movimiento.',true);}
}
async function submitClosing(event) {
  event.preventDefault();const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),original=button?.textContent,fd=new FormData(form);
  if(button){button.disabled=true;button.textContent="Calculando y guardando cuadre…";}
  try {
    const result=await post("/api/admin/closings",{date:fd.get("date"),cashDeclared:fd.get("cashDeclared")});state.showClosingReport=true;
    const c=result.closing,totals=c.totals||{};
    toast("Cuadre guardado. Ventas: "+fmt(totals.grandTotal)+" · Efectivo esperado: "+fmt(c.cash_expected)+" · Diferencia: "+fmt(c.difference));
    await renderAdminView("cuadre");
  }catch(error){toast(error.message||"No se pudo guardar el cuadre.",true);if(button){button.disabled=false;button.textContent=original||"Tirar cuadre y guardar cierre";}}
}
async function logout() {
  try {await post("/api/logout",{});}catch{}
  state.user=null;window.location.replace("/admin");
}
function goPublic() {window.location.href="/catalogo/"+encodeURIComponent(state.settings.businessSlug||"mi-colmado");}
async function init() {
  try {await loadAdminSession();}
  catch {window.location.replace("/admin");}
}

document.addEventListener("click",async event=>{
  const target=event.target.closest("button");if(!target)return;
  if(target.type==="submit"&&(target.closest("#product-form")||target.closest("#inventory-form"))){
    event.preventDefault();
    const form=target.closest("#product-form, #inventory-form");
    if(form.id==="product-form") return saveProduct({preventDefault(){},currentTarget:form});
    return submitInventory({preventDefault(){},currentTarget:form});
  }
  if(target.matches(".brand-color-swatch")){
    const form=$("#settings-form"),input=form?.elements[target.dataset.colorTarget];
    if(input){input.value=target.dataset.color;input.dispatchEvent(new Event("change",{bubbles:true}));form.querySelectorAll(".brand-color-swatch").forEach(button=>button.classList.toggle("selected",button===target));}
    return;
  }
  if(target.id==="admin-open") return openAuth();
  if(target.id==="cart-open") return startCheckout();
  if(target.id==="auth-back") return goPublic();
  if(target.id==="logout-button") return logout();
  if(target.id==="go-store"||target.id==="admin-brand") return goPublic();
  if(target.id==="publish-catalog-global"||target.id==="publish-catalog"){
    target.disabled=true;
    try{const published=state.settings.catalogPublished===false;const result=await put("/api/admin/settings",{catalogPublished:published});state.settings={...state.settings,...result.settings};toast(published?"Catálogo publicado para los clientes.":"Catálogo despublicado.");await renderAdminView("configuracion");}
    catch(error){target.disabled=false;toast(error.message,true);}return;
  }
  if(target.dataset.category){state.category=target.dataset.category;renderCategories();renderCatalog();return;}
  if(target.dataset.addProduct){
    const card=target.closest(".product-card");
    addToCart(target.dataset.addProduct,$(".catalog-mode",card).value,$(".catalog-qty",card).value);return;
  }
  if(target.dataset.removeCart!==undefined){state.cart.splice(Number(target.dataset.removeCart),1);renderCartCount();renderCart();return;}
  if(target.dataset.closeModal){closeModal(target.dataset.closeModal);return;}
  if(target.id==="printer-save"){try{savePrinterConfig();toast("Configuración de impresión guardada en este dispositivo.");}catch(error){toast(error.message,true);}return;}
  if(target.id==="printer-test-connection"){try{const result=await printerRequest("/health");toast("Conector local conectado: "+(result.name||"listo")+".");}catch(error){toast(error.message,true);}return;}
  if(target.id==="printer-test-print"){try{const c=getPrinterConfig(),bytes=Uint8Array.from([0x1b,0x40,0x1b,0x61,0x01,...new TextEncoder().encode("PRUEBA DE IMPRESION\n"+(state.settings.businessName||"Mi Colmado")+"\n\n"),0x1d,0x56,0x00]);await printerRequest("/print",{host:c.host,port:Number(c.port)||9100,data:bytesToBase64(bytes)});toast("Prueba enviada a la impresora.");}catch(error){toast(error.message,true);}return;}
  if(target.id==="printer-test-drawer"){try{const c=getPrinterConfig();await printerRequest("/drawer",{host:c.host,port:Number(c.port)||9100});await post("/api/admin/cash-drawer/open",{source:"printer_test",note:"Apertura de prueba"});toast("Señal enviada y apertura registrada para el cuadre.");}catch(error){toast(error.message,true);}return;}
  if(target.id==="receipt-print"){
    const receipt=$("#receipt-body");
    if(!receipt)return toast("No se encontró el contenido de la factura.",true);
    const frame=document.createElement("iframe");
    frame.setAttribute("aria-hidden","true");
    frame.style.cssText="position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    const business=state.settings.businessName||"Colmado";
    const printDocument='<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Factura - '+esc(business)+'</title><style>'+
      '@page{size:auto;margin:8mm}*{box-sizing:border-box}html,body{margin:0;padding:0;width:100%;background:#fff;color:#000;font-family:Arial,sans-serif;font-size:12px}body{padding:0}.receipt-head{text-align:center;margin:0 0 12px}.receipt-head h3{font-size:18px;margin:5px 0;color:#000}.receipt-head small{display:block;margin-top:5px}.receipt-logo{display:block;max-width:150px;max-height:90px;object-fit:contain;margin:0 auto 9px}.receipt-row{display:flex;justify-content:space-between;gap:12px;padding:6px 0;border-bottom:1px dashed #bbb;break-inside:avoid;page-break-inside:avoid}.receipt-row>span{min-width:0;overflow-wrap:anywhere}.receipt-row strong{text-align:right;white-space:nowrap}.receipt-total{font-size:16px;font-weight:bold;border-top:1px solid #000;border-bottom:2px solid #000;margin-top:5px;padding:9px 0}.receipt-body{display:block;width:100%;margin:0;padding:0}img{break-inside:avoid;page-break-inside:avoid}'+
      '</style></head><body><main class="receipt-body">'+receipt.innerHTML+'</main></body></html>';
    document.body.appendChild(frame);
    const cleanup=()=>{setTimeout(()=>frame.remove(),500);};
    frame.onload=()=>{try{frame.contentWindow.focus();frame.contentWindow.print();frame.contentWindow.addEventListener("afterprint",cleanup,{once:true});setTimeout(cleanup,60000);}catch(error){cleanup();toast("No se pudo abrir la impresión: "+error.message,true);}};
    frame.srcdoc=printDocument;
    return;
  }
  if(target.id==="export-closings")return exportClosings();
  if(target.id==="copy-catalog-link"){const link=window.location.origin+"/catalogo/"+(state.settings.businessSlug||"mi-colmado");try{await navigator.clipboard.writeText(link);toast("URL pública copiada: "+link);}catch{toast(link);}return;}
  if(target.dataset.adminView){return renderAdminView(target.dataset.adminView);}
  if(target.dataset.publishProduct){
    const row=target.closest("[data-catalog-setup-row]");
    const price=row?.querySelector("[data-catalog-price]")?.value??"";
    const stock=row?.querySelector("[data-catalog-stock]")?.value??"";
    target.disabled=true;
    try{
      await api("/api/admin/products/"+target.dataset.publishProduct+"/quick-setup",{method:"PATCH",body:JSON.stringify({price,stock})});
      await renderAdminView("productos");
      toast("Producto publicado o existencia actualizada.");
    }catch(error){target.disabled=false;toast(error.message,true);}
    return;
  }
  if(target.dataset.newProduct){state.productEditId=null;state.productFormOpen=true;await renderAdminView("productos");$("#product-editor")?.scrollIntoView({behavior:"smooth",block:"start"});$("#product-form [name=name]")?.focus({preventScroll:true});return;}
  if(target.dataset.editProduct){const editRow=target.closest("[data-product-row]");state.productReturnTop=editRow?.getBoundingClientRect().top??null;state.productReturnId=Number(target.dataset.editProduct);state.productEditId=state.productReturnId;state.productFormOpen=true;await renderAdminView("productos");$("#product-editor")?.scrollIntoView({behavior:"smooth",block:"start"});$("#product-form [name=name]")?.focus({preventScroll:true});return;}
  if(target.dataset.cancelEdit!==undefined){state.productEditId=null;state.productFormOpen=false;return renderAdminView("productos");}
  if(target.dataset.toggleProduct){
    const nextActive=target.dataset.active!=="true";
    try{
      await api("/api/admin/products/"+target.dataset.toggleProduct+"/availability",{method:"PATCH",body:JSON.stringify({active:nextActive})});
      await renderAdminView("productos");
      toast(nextActive?"Producto activo y visible en el catálogo.":"Producto inactivo y oculto del catálogo.");
    }catch(error){toast(error.message,true);}
    return;
  }
  if(target.dataset.disableProduct){
    if(!confirm("¿Desactivar este producto del catálogo?"))return;
    try{await api("/api/admin/products/"+target.dataset.disableProduct,{method:"DELETE"});await renderAdminView("productos");toast("Producto desactivado.");}catch(error){toast(error.message,true);}return;
  }
  if(target.dataset.saveDelivery)return saveOrderDelivery(target.dataset.saveDelivery);
  if(target.id==="pos-add")return addPOSProduct();
  if(target.dataset.posRemove!==undefined){state.posItems.splice(Number(target.dataset.posRemove),1);return renderPOSLines();}
  if(target.id==="pos-save")return saveInvoice();
  if(target.dataset.copyEmployeeLink!==undefined){const link=window.location.origin+"/acceso/"+(state.settings.businessSlug||"mi-colmado");try{await navigator.clipboard.writeText(link);toast("Enlace de acceso copiado: "+link);}catch{toast(link);}return;}
  if(target.dataset.editEmployee){state.employeeEditId=Number(target.dataset.editEmployee);return renderAdminView("empleados");}
  if(target.dataset.toggleEmployee){
    const employee=state.employees.find(e=>Number(e.id)===Number(target.dataset.toggleEmployee));
    try{await put("/api/admin/employees/"+employee.id,{name:employee.name,email:employee.email,phone:employee.phone,areas:employee.areas,shift:employee.shift,active:!employee.active});await renderAdminView("empleados");toast("Estado de empleado actualizado.");}
    catch(error){toast(error.message,true);}return;
  }
});
document.addEventListener("change",async event=>{
  if(event.target.matches(".catalog-mode")) {
    const card=event.target.closest(".product-card"),product=state.products.find(p=>Number(p.id)===Number(card.dataset.productId));
    applyQuantityInput($(".catalog-qty",card),event.target.value);
    const price=productPrice(product,event.target.value),line=$(".price-current",card);
    line.textContent=fmt(price);
  }
  if(event.target.matches("[data-order-status]")) {
    const orderId=event.target.dataset.orderStatus,row=event.target.closest("tr");
    try {
      await api("/api/admin/orders/"+orderId,{method:"PATCH",body:JSON.stringify({status:event.target.value,deliveryPerson:row.querySelector("[data-delivery-person]")?.value||"",deliveryCost:row.querySelector("[data-delivery-cost]")?.value||0})});
      toast("Estado del pedido actualizado.");await renderAdminView("pedidos");
    } catch(error) {toast(error.message,true);await renderAdminView("pedidos");}
    return;
  }
  if(event.target.matches("#pos-product")) {
    const product=state.adminProducts.find(p=>Number(p.id)===Number(event.target.value));
    if(product){$("#pos-mode").innerHTML=(product.modes||[]).map(mode=>`<option value="${mode}">${esc(modeLabel(product,mode))}</option>`).join("");applyQuantityInput($("#pos-qty"),$("#pos-mode").value||"unit");}
  }
  if(event.target.matches("#pos-mode")) applyQuantityInput($("#pos-qty"),event.target.value);
  if(event.target.matches("[data-pos-qty]")) {
    const index=Number(event.target.dataset.posQty),qty=num(event.target.value);
    const item=state.posItems[index];
    if(item?.mode==="unit"&&!Number.isInteger(qty)){toast("Los productos por unidad requieren cantidades enteras.",true);return renderPOSLines();}
    if(item?.mode==="amount"){
      const minimum=num(item.product.amount_min)||10,increment=num(item.product.amount_increment)||5,steps=(qty-minimum)/increment;
      if(qty<minimum||Math.abs(steps-Math.round(steps))>0.000001){toast("Revisa el importe mínimo y sus incrementos.",true);return renderPOSLines();}
      const weight=qty/num(item.product.price_lb);
      if(weight>num(item.product.stock)){toast("No hay existencia suficiente para ese importe.",true);return renderPOSLines();}
      item.enteredAmount=qty;item.qty=weight;
    } else if(qty>0) item.qty=qty;
    renderPOSLines();
  }
  if(event.target.matches("#pos-payment")) {
    $("#pos-cash").disabled=event.target.value!=="Efectivo";
  }
});
document.addEventListener("input",event=>{
  if(event.target.id==="pos-product-search"){filterPOSProducts(event.target.value);return;}
  if(event.target.matches('#settings-form input[name="businessName"]')){
    const slugInput=$('#settings-form input[name="businessSlug"]');
    if(slugInput&&!slugInput.dataset.manual)slugInput.value=String(event.target.value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,60);
  }
  if(event.target.matches('#settings-form input[name="businessSlug"]'))event.target.dataset.manual="true";
  if(event.target.id==="product-search"){state.search=event.target.value;renderCatalog();}
  if(event.target.id==="catalog-template-search"){
    const term=event.target.value.trim().toLowerCase();
    document.querySelectorAll("[data-catalog-setup-row]").forEach(row=>{row.hidden=!row.dataset.catalogSearch.includes(term);});
  }
  if(event.target.id==="pos-discount"||event.target.id==="pos-cash")renderPOSLines();
});
document.addEventListener("change",async event=>{
  if(event.target.matches('#settings-form select[name="themeMode"]')){
    const selectedMode=event.target.value;
    const previousMode=state.settings.themeMode||"light";
    state.settings={...state.settings,themeMode:selectedMode};
    applyBrandTheme(state.settings);
    try{
      const result=await put("/api/admin/settings",{themeMode:selectedMode});
      state.settings={...state.settings,...result.settings};
      applyBrandTheme(state.settings);
      toast("Tema "+(selectedMode==="dark"?"oscuro":"claro")+" guardado y aplicado al catálogo.");
    }catch(error){
      state.settings={...state.settings,themeMode:previousMode};
      event.target.value=previousMode;
      applyBrandTheme(state.settings);
      toast(error.message||"No se pudo guardar el tema.",true);
    }
  }
});
document.addEventListener("change",async event=>{
  const input=event.target;
  if(input.id==="invoice-history-date"){
    const holder=$("#invoice-history-results");if(holder)holder.innerHTML='<div class="empty-state">Buscando ventas de esa fecha…</div>';
    try{const data=await api("/api/admin/invoices?date="+encodeURIComponent(input.value));state.invoices=data.invoices||[];if(holder)holder.innerHTML=invoiceTable(state.invoices);}
    catch(error){if(holder)holder.innerHTML='<div class="empty-state">'+esc(error.message)+'</div>';toast(error.message,true);}
    return;
  }
  if(!input.matches('#settings-form input[type="color"]'))return;
  const key=input.name,value=input.value;
  if(!["brandColor","accentColor","backgroundColor","surfaceColor","textColor"].includes(key))return;
  const previous=state.settings[key];
  state.settings={...state.settings,[key]:value};
  applyBrandTheme(state.settings);
  input.disabled=true;
  try{
    const result=await put("/api/admin/settings",{[key]:value});
    state.settings={...state.settings,...result.settings};
    applyBrandTheme(state.settings);
    toast("Color guardado y aplicado al catálogo.");
  }catch(error){
    state.settings={...state.settings,[key]:previous};
    input.value=previous||"#ffffff";
    applyBrandTheme(state.settings);
    toast(error.message||"No se pudo guardar el color.",true);
  }finally{input.disabled=false;}
});
document.addEventListener("submit",event=>{
  if(event.target.id==="auth-form")return submitAuth(event);
  if(event.target.id==="checkout-form")return sendOrder(event);
  if(event.target.id==="product-form")return saveProduct(event);
  if(event.target.id==="inventory-form")return submitInventory(event);
  if(event.target.id==="employee-form")return submitEmployee(event);
  if(event.target.id==="cash-movement-form")return submitCashMovement(event);
  if(event.target.id==="settings-form")return submitSettings(event);
},true);
document.addEventListener("click",event=>{
  if(event.target.classList.contains("modal-backdrop"))closeModal(event.target.id);
});
init();
setInterval(()=>{
  if(document.visibilityState==="visible"&&state.view==="dashboard") {
    renderAdminView("dashboard").catch(()=>{});
  }
},30000);
