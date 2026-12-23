const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const CATEGORIES = [
  "Provisiones / Granos","Carnes y Embutidos","Lácteos y Huevos","Bebidas y Refrescos",
  "Picadera / Dulces","Limpieza y Hogar","Cuidado Personal","Fiado / Combos"
];
const CATEGORY_ICONS = {
  "Provisiones / Granos":"🌾","Carnes y Embutidos":"🥩","Lácteos y Huevos":"🥛",
  "Bebidas y Refrescos":"🥤","Picadera / Dulces":"🍪","Limpieza y Hogar":"🧼",
  "Cuidado Personal":"🧴","Fiado / Combos":"🧺"
};
const AREA_INFO = {
  dashboard:["Resumen","▦"], productos:["Productos","▣"], caja:["Caja / Facturación","▤"],
  pedidos:["Pedidos / Delivery","⌁"], inventario:["Inventario","▥"], empleados:["Empleados","♙"],
  cuadre:["Tirar cuadre","◷"], configuracion:["Configuración","⚙"]
};
const state = {
  products:[], settings:{businessName:"Mi Colmado",deliveryFee:0,itbisEnabled:false,itbisRate:18},
  category:"Todos", search:"", cart:[], user:null, areas:[], view:"dashboard",
  adminProducts:[], invoices:[], employees:[], orders:[], inventory:[], productEditId:null, employeeEditId:null, posItems:[],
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
  $("#public-view").hidden=id!=="public";
  $("#public-header").hidden=id==="admin";
  $("#auth-view").hidden=id!=="auth";
  $("#admin-view").hidden=id!=="admin";
}
function activeOffer(product) {
  if(product.offer_price===null||product.offer_price===undefined) return false;
  const now=Date.now();
  return (!product.offer_start||new Date(product.offer_start).getTime()<=now)&&(!product.offer_end||new Date(product.offer_end).getTime()>=now);
}
function productPrice(product,mode) {
  const field=mode==="lb"?"price_lb":mode==="detail"?"price_detail":"price_unit";
  return activeOffer(product)?num(product.offer_price):num(product[field]);
}
function modeLabel(product,mode) {
  return mode==="lb"?"Por libra":mode==="detail"?(product.detail_label||"Porción"):(product.unit_label||"Unidad");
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
    const image=product.image_url?`<img src="${esc(product.image_url)}" alt="${esc(product.name)}" loading="lazy">`:`<span class="product-placeholder">${CATEGORY_ICONS[product.category]||"🛍️"}</span>`;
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
  $("#cart-items").innerHTML=state.cart.length?state.cart.map((item,index)=>`<div class="cart-item"><div><strong>${esc(item.name)}</strong><small>${item.qty} ${esc(item.label)} · ${fmt(item.unitPrice)} c/u</small></div><div><strong>${fmt(item.qty*item.unitPrice)}</strong><br><button type="button" data-remove-cart="${index}">Quitar</button></div></div>`).join(""):'<div class="empty-state"><strong>Tu carrito está vacío</strong>Agrega productos del catálogo para continuar.</div>';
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
  const data=await api("/api/admin/me");state.user=data.user;state.areas=data.user.role==="admin"?data.areas:(data.user.areas||[]);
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
  target.innerHTML=pageIntro("Resumen del negocio","Indicadores y actividad de hoy.")+
    `<div class="stats-grid">${stat("Ventas de hoy",fmt(data.salesToday),"▤","Facturación interna y pedidos entregados")}${stat("Facturas de mostrador",data.invoicesToday,"▧","Ventas registradas en caja")}${stat("Pedidos abiertos",data.openOrders,"⌁","Pedidos pendientes de completar")}${stat("Pedidos WhatsApp pendientes",data.pendingOrders,"◷","Esperando preparación")}${stat("Productos bajos de stock",data.lowStock,"▥","Requieren reposición")}${stat("Ganancia estimada",data.costsConfigured?fmt(data.estimatedProfitToday):"Configurar costos","↗",data.costsConfigured?"Ventas menos costo por modalidad":"Completa costos por modalidad en Productos")}</div>
    <div class="panel-card"><div class="panel-heading"><h3>Pedidos recientes</h3><button class="mini-button" data-admin-view="pedidos">Ver todos</button></div>
    ${data.recentOrders.length?`<div class="data-table-wrap"><table><thead><tr><th>Pedido</th><th>Cliente</th><th>Total</th><th>Estado</th><th>Fecha</th></tr></thead><tbody>${data.recentOrders.map(o=>`<tr><td class="table-title">#${o.id}</td><td>${esc(o.customer_name)}</td><td>${fmt(o.total)}</td><td><div style="display:grid;gap:5px"><input class="mini-select" style="width:125px" data-delivery-person="${o.id}" value="${esc(o.delivery_person||"")}" placeholder="Nombre repartidor"><input class="mini-select" style="width:100px" data-delivery-cost="${o.id}" type="number" min="0" step=".01" value="${num(o.delivery_cost)}" aria-label="Costo delivery"></div></td><td>${statusPill(o.status)}</td><td><div style="display:grid;gap:5px"><select class="mini-select" data-order-status="${o.id}">${["Pendiente","Preparando","En camino","Entregado","Cancelado"].map(s=>`<option ${o.status===s?"selected":""}>${s}</option>`).join("")}</select><button type="button" class="mini-button" data-save-delivery="${o.id}">Guardar delivery</button></div></td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state">Todavía no hay pedidos registrados.</div>'}
    <div class="inline-note">Los importes reflejan las ventas registradas en el sistema. La ganancia estimada requiere configurar el costo de compra de cada producto.</div></div>`;
}
function statusPill(status) {
  const cls=status==="Cancelado"?"danger":status==="Pendiente"?"warning":"";
  return `<span class="status-pill ${cls}">${esc(status)}</span>`;
}
function priceInput(name,label,value=0) {
  return `<div class="field"><label>${label}</label><input name="${name}" type="number" min="0" step="0.01" value="${esc(value)}"></div>`;
}
async function renderProducts(target) {
  const data=await api("/api/admin/products");state.adminProducts=data.products;
  const p=state.adminProducts.find(x=>Number(x.id)===Number(state.productEditId));
  const selectedModes=p?.modes||["unit"];
  target.innerHTML=pageIntro("Productos e inventario","Administra nombres, modalidades de venta, precios, ofertas y existencias.")+
    `<div class="panel-card"><div class="panel-heading"><div><h3>${p?"Editar producto":"Agregar producto"}</h3><p>Los cambios se reflejan en el catálogo público.</p></div>${p?'<button type="button" class="mini-button" data-cancel-edit>Cancelar edición</button>':""}</div>
    <form id="product-form"><div class="form-grid">
      <div class="field"><label>Nombre del producto *</label><input name="name" required value="${esc(p?.name||"")}" placeholder="Ej. Arroz selecto"></div>
      <div class="field"><label>Categoría *</label><select name="category" required>${CATEGORIES.map(c=>`<option ${p?.category===c?"selected":""}>${esc(c)}</option>`).join("")}</select></div>
      <div class="field"><label>Código / SKU</label><input name="sku" value="${esc(p?.sku||"")}"></div>
      <div class="field full"><label>Descripción</label><input name="description" value="${esc(p?.description||"")}" placeholder="Información breve para el cliente"></div>
      <div class="field full"><label>Imagen del producto (archivo o URL)</label><input name="image_file" type="file" accept="image/*"><input name="image_url" value="${esc(p?.image_url?.startsWith("data:")?"":p?.image_url||"")}" placeholder="https://... (opcional)"><small class="inline-note">Para guardar una imagen, selecciona un archivo JPG, PNG o WebP de hasta 700 KB.</small></div>
      <div class="field full"><label>Modalidades de venta</label><div class="check-row">
        <label><input type="checkbox" name="mode" value="lb" ${selectedModes.includes("lb")?"checked":""}> Por libra</label>
        <label><input type="checkbox" name="mode" value="detail" ${selectedModes.includes("detail")?"checked":""}> Al detalle / porción</label>
        <label><input type="checkbox" name="mode" value="unit" ${selectedModes.includes("unit")?"checked":""}> Unidad / paquete / caja</label>
      </div></div>
      ${priceInput("price_lb","Precio por libra (RD$)",p?.price_lb||0)}
      ${priceInput("price_detail","Precio al detalle (RD$)",p?.price_detail||0)}
      ${priceInput("price_unit","Precio por unidad (RD$)",p?.price_unit||0)}
      ${priceInput("cost_lb","Costo de compra por libra (RD$)",p?.cost_lb||0)}
      ${priceInput("cost_detail","Costo de compra al detalle (RD$)",p?.cost_detail||0)}
      ${priceInput("cost_unit","Costo de compra por unidad (RD$)",p?.cost_unit||0)}
      <div class="field"><label>Nombre del detalle</label><input name="detail_label" value="${esc(p?.detail_label||"Porción")}"></div>
      <div class="field"><label>Nombre de unidad</label><input name="unit_label" value="${esc(p?.unit_label||"Unidad")}"></div>
      ${priceInput("stock","Existencia actual",p?.stock||0)}
      ${priceInput("low_stock","Avisar cuando queden",p?.low_stock??5)}
      ${priceInput("offer_price","Precio de oferta (opcional)",p?.offer_price??"")}
      <div class="field"><label>Inicio de oferta</label><input name="offer_start" type="datetime-local" value="${p?.offer_start?new Date(p.offer_start).toISOString().slice(0,16):""}"></div>
      <div class="field"><label>Fin de oferta</label><input name="offer_end" type="datetime-local" value="${p?.offer_end?new Date(p.offer_end).toISOString().slice(0,16):""}"></div>
      <div class="field"><label>Estado</label><select name="active"><option value="true" ${p?.active!==false?"selected":""}>Activo</option><option value="false" ${p?.active===false?"selected":""}>Inactivo</option></select></div>
    </div><div class="form-actions"><button class="button button-primary" type="submit">${p?"Guardar cambios":"Crear producto"}</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Inventario de productos</h3><span class="muted">${state.adminProducts.length} registros</span></div>
    <div class="data-table-wrap"><table><thead><tr><th>Producto</th><th>Categoría</th><th>Precios</th><th>Stock</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>
    ${state.adminProducts.length?state.adminProducts.map(item=>`<tr><td><div style="display:flex;align-items:center;gap:9px">${item.image_url?`<img class="product-admin-image" src="${esc(item.image_url)}" alt="">`:'<span class="product-admin-image" style="display:grid;place-items:center">🛍️</span>'}<span class="table-title">${esc(item.name)}</span></div></td><td>${esc(item.category)}</td><td>${(item.modes||[]).map(m=>`<span class="mode-tag">${m==="lb"?"Libra":m==="detail"?"Detalle":"Unidad"} ${fmt(productPrice(item,m))}</span>`).join("")}</td><td>${num(item.stock)} ${num(item.stock)<=num(item.low_stock)?'<span class="status-pill warning">Bajo</span>':""}</td><td>${item.active?statusPill("Activo"):statusPill("Inactivo")}</td><td><div class="table-actions"><button class="mini-button" data-edit-product="${item.id}">Editar</button>${item.active?`<button class="mini-button" data-disable-product="${item.id}">Desactivar</button>`:""}</div></td></tr>`).join(""):'<tr><td colspan="6"><div class="empty-state">No hay productos. Agrega el primero con el formulario.</div></td></tr>'}</tbody></table></div></div>`;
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
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  try {
    let imageUrl=fd.get("image_url")||"";
    const file=form.elements.image_file.files[0];if(file) imageUrl=await readProductImage(file);else if(!imageUrl&&state.productEditId){const previous=state.adminProducts.find(p=>Number(p.id)===Number(state.productEditId));imageUrl=previous?.image_url||"";}
    const body={
      name:fd.get("name"),category:fd.get("category"),sku:fd.get("sku"),description:fd.get("description"),image_url:imageUrl,
      modes:$$('input[name="mode"]:checked',form).map(el=>el.value),
      price_lb:fd.get("price_lb"),price_detail:fd.get("price_detail"),price_unit:fd.get("price_unit"),cost_price:0,cost_lb:fd.get("cost_lb"),cost_detail:fd.get("cost_detail"),cost_unit:fd.get("cost_unit"),
      detail_label:fd.get("detail_label"),unit_label:fd.get("unit_label"),stock:fd.get("stock"),low_stock:fd.get("low_stock"),
      offer_price:fd.get("offer_price"),offer_start:fd.get("offer_start")||null,offer_end:fd.get("offer_end")||null,active:fd.get("active")==="true"
    };
    if(!body.modes.length) throw new Error("Selecciona al menos una modalidad.");
    if(state.productEditId) await put("/api/admin/products/"+state.productEditId,body);else await post("/api/admin/products",body);
    state.productEditId=null;await loadCatalog();await renderAdminView("productos");toast("Producto guardado correctamente.");
  } catch(error) {toast(error.message,true);}
}
async function renderPOS(target) {
  const [products,history]=await Promise.all([api("/api/admin/products"),api("/api/admin/invoices")]);
  state.adminProducts=products.products.filter(p=>p.active);state.invoices=history.invoices;
  target.innerHTML=pageIntro("Caja y facturación interna","Registra ventas presenciales o por teléfono. Cada venta descuenta inventario.")+
    `<div class="pos-layout"><div class="panel-card"><div class="panel-heading"><h3>Agregar productos a la venta</h3></div>
      <div class="form-stack"><label>Producto<select id="pos-product"><option value="">Selecciona un producto</option>${state.adminProducts.map(p=>`<option value="${p.id}">${esc(p.name)} · Stock ${num(p.stock)}</option>`).join("")}</select></label>
      <div class="form-two"><label>Modalidad<select id="pos-mode"><option value="unit">Unidad</option><option value="lb">Libra</option><option value="detail">Detalle</option></select></label><label>Cantidad<input id="pos-qty" type="number" min=".01" step=".01" value="1"></label></div>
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
    <div class="panel-card" style="margin-top:16px"><div class="panel-heading"><h3>Historial de facturas recientes</h3></div>${invoiceTable(state.invoices.slice(0,25))}</div>`;
  state.posItems=[];renderPOSLines();
}
function currentPosTotals() {
  const subtotal=state.posItems.reduce((s,item)=>s+item.qty*item.unitPrice,0);
  const discount=Math.min(subtotal,Math.max(0,num($("#pos-discount")?.value)));
  const itbis=state.settings.itbisEnabled?(subtotal-discount)*num(state.settings.itbisRate)/100:0;
  return {subtotal,discount,itbis,total:subtotal-discount+itbis};
}
function renderPOSLines() {
  const holder=$("#pos-lines");if(!holder)return;
  holder.innerHTML=state.posItems.length?state.posItems.map((item,index)=>`<div class="pos-row"><div class="pos-row-main"><strong>${esc(item.name)}</strong><small>${esc(modeLabel(item.product,item.mode))} · ${fmt(item.unitPrice)} c/u</small></div><input aria-label="Cantidad" data-pos-qty="${index}" type="number" min=".01" step=".01" value="${item.qty}"><strong>${fmt(item.qty*item.unitPrice)}</strong><button class="pos-remove" data-pos-remove="${index}" type="button">×</button></div>`).join(""):'<div class="empty-state">Añade productos para comenzar la factura.</div>';
  const t=currentPosTotals();
  $("#pos-total-preview").innerHTML=`<div class="total-line"><span>Subtotal</span><strong>${fmt(t.subtotal)}</strong></div><div class="total-line"><span>Descuento</span><strong>− ${fmt(t.discount)}</strong></div><div class="total-line"><span>ITBIS</span><strong>${fmt(t.itbis)}</strong></div><div class="total-line grand"><span>Total</span><strong>${fmt(t.total)}</strong></div>`;
  $("#pos-save").disabled=!state.posItems.length;
}
function invoiceTable(invoices) {
  return invoices.length?`<div class="data-table-wrap"><table><thead><tr><th>Factura</th><th>Cliente</th><th>Total</th><th>Pago</th><th>Fecha</th></tr></thead><tbody>${invoices.map(i=>`<tr><td class="table-title">#${i.id}</td><td>${esc(i.customer_name)}</td><td>${fmt(i.total)}</td><td>${esc(i.payment_method)}</td><td>${dateTime(i.created_at)}</td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state">No hay facturas registradas.</div>';
}
function addPOSProduct() {
  const id=Number($("#pos-product").value),product=state.adminProducts.find(p=>Number(p.id)===id);
  if(!product) return toast("Selecciona un producto.",true);
  const mode=$("#pos-mode").value;if(!(product.modes||[]).includes(mode)) return toast("Ese producto no tiene esa modalidad de venta.",true);
  const qty=num($("#pos-qty").value),price=productPrice(product,mode);
  if(qty<=0||qty>num(product.stock)) return toast("Cantidad fuera de la existencia disponible.",true);
  const existing=state.posItems.find(i=>i.productId===id&&i.mode===mode);
  if(existing){existing.qty+=qty;if(existing.qty>num(product.stock))return toast("No hay existencia suficiente.",true);}
  else state.posItems.push({productId:id,product,name:product.name,mode,qty,unitPrice:price});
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
      items:state.posItems.map(i=>({productId:i.productId,mode:i.mode,qty:i.qty}))
    });
    state.lastInvoice=result.invoice;state.posItems=[];await loadCatalog();
    $("#receipt-body").innerHTML=receiptHtml(result.invoice);openModal("receipt-modal");
    await renderAdminView("caja");toast("Factura #"+result.invoice.id+" guardada.");
  }catch(error){toast(error.message,true);}
}
function receiptHtml(invoice) {
  const items=invoice.items||[];
  return `<div class="receipt-head"><h3>${esc(state.settings.businessName||"Mi Colmado")}</h3><div>República Dominicana</div><small>Factura #${invoice.id} · ${dateTime(invoice.created_at)}</small></div>
    ${items.map(i=>`<div class="receipt-row"><span>${esc(i.name)}<br><small>${i.qty} ${esc(i.label)} × ${fmt(i.unitPrice)}</small></span><strong>${fmt(i.lineTotal)}</strong></div>`).join("")}
    <div class="receipt-row"><span>Subtotal</span><strong>${fmt(invoice.subtotal)}</strong></div><div class="receipt-row"><span>Descuento</span><strong>− ${fmt(invoice.discount)}</strong></div><div class="receipt-row"><span>ITBIS</span><strong>${fmt(invoice.itbis)}</strong></div>
    <div class="receipt-row receipt-total"><span>TOTAL</span><strong>${fmt(invoice.total)}</strong></div>
    <div class="receipt-row"><span>Pago</span><strong>${esc(invoice.payment_method)}</strong></div>
    ${invoice.payment_method==="Efectivo"?`<div class="receipt-row"><span>Recibido</span><strong>${fmt(invoice.cash_received)}</strong></div><div class="receipt-row"><span>Devuelta</span><strong>${fmt(invoice.change_due)}</strong></div>`:""}
    <p style="text-align:center;margin-top:22px">¡Gracias por su compra!</p>`;
}
async function renderOrders(target) {
  const data=await api("/api/admin/orders");state.orders=data.orders;
  target.innerHTML=pageIntro("Pedidos y delivery","Pedidos que llegaron desde el catálogo y se registraron antes de abrir WhatsApp.")+
    `<div class="panel-card"><div class="panel-heading"><h3>Control de pedidos</h3><span class="muted">${state.orders.length} registros recientes</span></div>
    ${state.orders.length?`<div class="data-table-wrap"><table><thead><tr><th>Pedido / Fecha</th><th>Cliente</th><th>Detalle</th><th>Total</th><th>Repartidor / costo delivery</th><th>Estado</th><th>Actualizar</th></tr></thead><tbody>${state.orders.map(o=>`<tr><td><strong class="table-title">#${o.id}</strong><br><small>${dateTime(o.created_at)}</small></td><td>${esc(o.customer_name)}<br><small>${esc(o.customer_phone)}</small><br><small>${esc(o.address)} ${esc(o.sector)}</small></td><td>${(o.items||[]).map(i=>`${esc(i.name)} (${i.qty} ${esc(i.label)})`).join("<br>")}</td><td><strong>${fmt(o.total)}</strong><br><small>${esc(o.payment_method)}</small></td><td>${statusPill(o.status)}</td><td><select class="mini-select" data-order-status="${o.id}">${["Pendiente","Preparando","En camino","Entregado","Cancelado"].map(s=>`<option ${o.status===s?"selected":""}>${s}</option>`).join("")}</select></td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state">No hay pedidos todavía. Los pedidos nuevos del catálogo aparecerán aquí.</div>'}
    <p class="inline-note">El inventario se descuenta una sola vez al marcar el pedido como Entregado. Un pedido cancelado no se descuenta.</p></div>`;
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
    <form id="inventory-form"><div class="data-table-wrap"><table><thead><tr><th>Producto</th><th>Stock sistema</th><th>Conteo real</th><th>Motivo / ajuste</th></tr></thead><tbody>${state.adminProducts.map(p=>`<tr><td class="table-title">${esc(p.name)}</td><td>${num(p.stock)}</td><td><input class="mini-select" style="width:95px" name="count_${p.id}" type="number" min="0" step=".001" value="${num(p.stock)}"></td><td><select class="mini-select" name="reason_${p.id}"><option>Conteo físico</option><option>Merma</option><option>Daño</option><option>Robo</option><option>Ajuste</option></select></td></tr>`).join("")}</tbody></table></div>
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
      <div class="field"><label>Teléfono</label><input name="phone" value="${esc(employee?.phone||"")}"></div>
      <div class="field"><label>${employee?"Nueva contraseña (opcional)":"Contraseña inicial *"}</label><input name="password" type="password" ${employee?"":"required"} minlength="8"></div>
      <div class="field"><label>PIN de acceso (opcional)</label><input name="pin" inputmode="numeric" minlength="4" maxlength="8" placeholder="Dejar vacío para conservarlo"></div>
      <div class="field"><label>Turno</label><input name="shift" value="${esc(employee?.shift||"")}" placeholder="Mañana / Tarde / Noche"></div>
      <div class="field full"><label>Áreas autorizadas</label><div class="check-row">${Object.entries(AREA_INFO).filter(([k])=>k!=="empleados"&&k!=="configuracion").map(([k,[label]])=>`<label><input type="checkbox" name="area" value="${k}" ${employee?.areas?.includes(k)?"checked":""}>${label}</label>`).join("")}</div></div>
    </div><div class="form-actions"><button class="button button-primary" type="submit">${employee?"Guardar cambios":"Crear empleado"}</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Personal registrado</h3></div>
    <div class="data-table-wrap"><table><thead><tr><th>Empleado</th><th>Usuario</th><th>Turno</th><th>Áreas</th><th>Estado</th><th>Acción</th></tr></thead><tbody>${state.employees.map(e=>`<tr><td class="table-title">${esc(e.name)}</td><td>${esc(e.username)}</td><td>${esc(e.shift||"—")}</td><td>${(e.areas||[]).map(a=>AREA_INFO[a]?.[0]||a).join(", ")||"Sin áreas"}</td><td>${e.active?statusPill("Activo"):statusPill("Inactivo")}</td><td>${e.role==="admin"?"—":`<div class="table-actions"><button class="mini-button" data-edit-employee="${e.id}">Editar</button><button class="mini-button" data-toggle-employee="${e.id}" data-active="${e.active}">${e.active?"Desactivar":"Activar"}</button></div>`}</td></tr>`).join("")}</tbody></table></div></div>`;
}
async function exportClosings() {
  try {
    const data=await api('/api/admin/closings');
    const rows=[['Fecha','Ventas RD
  const data=await api("/api/admin/closings");
  const today=new Date(),date=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
  target.innerHTML=pageIntro("Cuadre general de caja","Consolida facturas presenciales y pedidos marcados como entregados.",'<button class="button button-outline" type="button" id="export-closings">Exportar CSV</button>')+
    `<div class="panel-card"><div class="panel-heading"><div><h3>Tirar cuadre</h3><p>Compara el efectivo declarado con los cobros en efectivo del día.</p></div></div>
    <form id="closing-form"><div class="form-grid"><div class="field"><label>Fecha del cierre</label><input name="date" type="date" value="${date}" required></div><div class="field"><label>Efectivo contado en caja (RD$)</label><input name="cashDeclared" type="number" min="0" step=".01" value="0" required></div></div>
    <div class="form-actions"><button class="button button-primary" type="submit">Tirar cuadre y guardar cierre</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Historial de cierres</h3></div>${data.closings.length?`<div class="data-table-wrap"><table><thead><tr><th>Fecha</th><th>Ventas totales</th><th>Costo delivery</th><th>Neto menos delivery</th><th>Efectivo esperado</th><th>Efectivo declarado</th><th>Sobrante / faltante</th><th>Detalle</th></tr></thead><tbody>${data.closings.map(c=>`<tr><td>${esc(c.closing_date).slice(0,10)}</td><td><strong>${fmt(c.totals?.grandTotal)}</strong></td><td>${fmt(c.totals?.deliveryCosts||0)}</td><td><strong>${fmt(c.totals?.netAfterDeliveryCosts??c.totals?.grandTotal)}</strong></td><td>${fmt(c.cash_expected)}</td><td>${fmt(c.cash_declared)}</td><td>${num(c.difference)>=0?'<span class="status-pill">Sobrante</span>':'<span class="status-pill danger">Faltante</span>'} ${fmt(Math.abs(num(c.difference)))}</td><td>${Object.entries(c.totals?.payments||{}).map(([k,v])=>`${esc(k)} ${fmt(v)}`).join("<br>")}</td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state">No hay cierres guardados.</div>'}</div>`;
}
async function renderSettings(target) {
  const data=await api("/api/admin/settings");state.settings={...state.settings,...data.settings};const s=state.settings;
  target.innerHTML=pageIntro("Configuración general","Datos del colmado y valores que utiliza el catálogo público.")+
    `<div class="panel-card"><div class="panel-heading"><h3>Datos del negocio</h3></div><form id="settings-form"><div class="form-grid">
      <div class="field"><label>Nombre del colmado</label><input name="businessName" value="${esc(s.businessName)}" required></div>
      <div class="field"><label>RNC (opcional)</label><input name="rnc" value="${esc(s.rnc||"")}"></div>
      <div class="field"><label>Teléfono</label><input name="phone" value="${esc(s.phone||"")}"></div>
      <div class="field"><label>WhatsApp de pedidos</label><input name="whatsapp" value="${esc(s.whatsapp||"")}" placeholder="18090000000"></div>
      <div class="field"><label>Tarifa de delivery (RD$)</label><input name="deliveryFee" type="number" min="0" step=".01" value="${num(s.deliveryFee)}"></div>
      <div class="field"><label>ITBIS (%)</label><input name="itbisRate" type="number" min="0" max="100" step=".01" value="${num(s.itbisRate)}"></div>
      <div class="field full"><label>Dirección</label><input name="address" value="${esc(s.address||"")}"></div>
      <div class="field full"><label>Mensaje inicial de WhatsApp</label><textarea name="whatsappMessage" rows="2">${esc(s.whatsappMessage||"")}</textarea></div>
      <div class="field full"><div class="check-row"><label><input type="checkbox" name="itbisEnabled" ${s.itbisEnabled?"checked":""}> Aplicar ITBIS a las ventas</label></div></div>
    </div><div class="form-actions"><button class="button button-primary" type="submit">Guardar configuración</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Seguridad y persistencia</h3></div><p class="inline-note">La primera cuenta creada queda como administrador principal. Las cuentas de empleados usan permisos por área. Configura DATABASE_URL y SESSION_SECRET en el proveedor de alojamiento; utiliza una base PostgreSQL persistente y no compartas las credenciales.</p></div>`;
}
async function submitSettings(event) {
  event.preventDefault();const fd=new FormData(event.currentTarget);
  try {
    const result=await put("/api/admin/settings",{
      businessName:fd.get("businessName"),rnc:fd.get("rnc"),phone:fd.get("phone"),whatsapp:fd.get("whatsapp"),
      deliveryFee:fd.get("deliveryFee"),itbisRate:fd.get("itbisRate"),address:fd.get("address"),
      whatsappMessage:fd.get("whatsappMessage"),itbisEnabled:fd.get("itbisEnabled")==="on"
    });
    state.settings={...state.settings,...result.settings};await loadCatalog();toast("Configuración actualizada.");
  }catch(error){toast(error.message,true);}
}
async function submitInventory(event) {
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  const items=state.adminProducts.map(p=>({productId:p.id,countedStock:fd.get("count_"+p.id),reason:fd.get("reason_"+p.id)}));
  try {await post("/api/admin/inventory/counts",{notes:fd.get("notes"),items});await loadCatalog();await renderAdminView("inventario");toast("Toma de inventario guardada.");}
  catch(error){toast(error.message,true);}
}
async function submitEmployee(event) {
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  const body={name:fd.get('name'),username:fd.get('username'),phone:fd.get('phone'),password:fd.get('password'),pin:fd.get('pin'),shift:fd.get('shift'),active:true,areas:$$('input[name="area"]:checked',form).map(x=>x.value)};
  try {
    if(state.employeeEditId) await put('/api/admin/employees/'+state.employeeEditId,body);
    else await post('/api/admin/employees',body);
    state.employeeEditId=null;await renderAdminView('empleados');toast('Datos del empleado guardados.');
  }catch(error){toast(error.message,true);}
}
async function submitClosing(event) {
  event.preventDefault();const fd=new FormData(event.currentTarget);
  try {
    const result=await post("/api/admin/closings",{date:fd.get("date"),cashDeclared:fd.get("cashDeclared")});
    const c=result.closing;
    toast("Cuadre guardado. Diferencia: "+fmt(c.difference));
    await renderAdminView("cuadre");
  }catch(error){toast(error.message,true);}
}
async function logout() {
  try {await post("/api/logout",{});}catch{}
  state.user=null;showView("public");toast("Sesión cerrada.");
}
function goPublic() {showView("public");}
async function init() {
  try {await loadCatalog();}catch(error){$("#catalog-status").textContent="No se pudo conectar al servidor. Verifica la configuración de la base de datos.";}
  try {await loadAdminSession();}catch{showView("public");}
}

document.addEventListener("click",async event=>{
  const target=event.target.closest("button");if(!target)return;
  if(target.id==="admin-open") return openAuth();
  if(target.id==="cart-open") return startCheckout();
  if(target.id==="auth-back") return goPublic();
  if(target.id==="logout-button") return logout();
  if(target.id==="go-store"||target.id==="admin-brand") return goPublic();
  if(target.dataset.category){state.category=target.dataset.category;renderCategories();renderCatalog();return;}
  if(target.dataset.addProduct){
    const card=target.closest(".product-card");
    addToCart(target.dataset.addProduct,$(".catalog-mode",card).value,$(".catalog-qty",card).value);return;
  }
  if(target.dataset.removeCart!==undefined){state.cart.splice(Number(target.dataset.removeCart),1);renderCartCount();renderCart();return;}
  if(target.dataset.closeModal){closeModal(target.dataset.closeModal);return;}
  if(target.id==="receipt-print"){window.print();return;}
  if(target.id==="export-closings")return exportClosings();
  if(target.dataset.adminView){return renderAdminView(target.dataset.adminView);}
  if(target.dataset.editProduct){state.productEditId=Number(target.dataset.editProduct);return renderAdminView("productos");}
  if(target.dataset.cancelEdit!==undefined){state.productEditId=null;return renderAdminView("productos");}
  if(target.dataset.disableProduct){
    if(!confirm("¿Desactivar este producto del catálogo?"))return;
    try{await api("/api/admin/products/"+target.dataset.disableProduct,{method:"DELETE"});await loadCatalog();await renderAdminView("productos");toast("Producto desactivado.");}catch(error){toast(error.message,true);}return;
  }
  if(target.dataset.saveDelivery)return saveOrderDelivery(target.dataset.saveDelivery);
  if(target.id==="pos-add")return addPOSProduct();
  if(target.dataset.posRemove!==undefined){state.posItems.splice(Number(target.dataset.posRemove),1);return renderPOSLines();}
  if(target.id==="pos-save")return saveInvoice();
  if(target.dataset.editEmployee){state.employeeEditId=Number(target.dataset.editEmployee);return renderAdminView("empleados");}
  if(target.dataset.toggleEmployee){
    const employee=state.employees.find(e=>Number(e.id)===Number(target.dataset.toggleEmployee));
    try{await put("/api/admin/employees/"+employee.id,{name:employee.name,phone:employee.phone,areas:employee.areas,shift:employee.shift,active:!employee.active});await renderAdminView("empleados");toast("Estado de empleado actualizado.");}
    catch(error){toast(error.message,true);}return;
  }
});
document.addEventListener("change",async event=>{
  if(event.target.matches(".catalog-mode")) {
    const card=event.target.closest(".product-card"),product=state.products.find(p=>Number(p.id)===Number(card.dataset.productId));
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
    if(product){$("#pos-mode").innerHTML=(product.modes||[]).map(mode=>`<option value="${mode}">${esc(modeLabel(product,mode))}</option>`).join("");}
  }
  if(event.target.matches("[data-pos-qty]")) {
    const index=Number(event.target.dataset.posQty),qty=num(event.target.value);
    if(qty>0)state.posItems[index].qty=qty;renderPOSLines();
  }
  if(event.target.matches("#pos-payment")) {
    $("#pos-cash").disabled=event.target.value!=="Efectivo";
  }
});
document.addEventListener("input",event=>{
  if(event.target.id==="product-search"){state.search=event.target.value;renderCatalog();}
  if(event.target.id==="pos-discount"||event.target.id==="pos-cash")renderPOSLines();
});
document.addEventListener("submit",event=>{
  if(event.target.id==="auth-form")return submitAuth(event);
  if(event.target.id==="checkout-form")return sendOrder(event);
  if(event.target.id==="product-form")return saveProduct(event);
  if(event.target.id==="inventory-form")return submitInventory(event);
  if(event.target.id==="employee-form")return submitEmployee(event);
  if(event.target.id==="closing-form")return submitClosing(event);
  if(event.target.id==="settings-form")return submitSettings(event);
});
document.addEventListener("click",event=>{
  if(event.target.classList.contains("modal-backdrop"))closeModal(event.target.id);
});
init();
,'Delivery RD
  const data=await api("/api/admin/closings");
  const today=new Date(),date=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
  target.innerHTML=pageIntro("Cuadre general de caja","Consolida facturas presenciales y pedidos marcados como entregados.",'<button class="button button-outline" type="button" id="export-closings">Exportar CSV</button>')+
    `<div class="panel-card"><div class="panel-heading"><div><h3>Tirar cuadre</h3><p>Compara el efectivo declarado con los cobros en efectivo del día.</p></div></div>
    <form id="closing-form"><div class="form-grid"><div class="field"><label>Fecha del cierre</label><input name="date" type="date" value="${date}" required></div><div class="field"><label>Efectivo contado en caja (RD$)</label><input name="cashDeclared" type="number" min="0" step=".01" value="0" required></div></div>
    <div class="form-actions"><button class="button button-primary" type="submit">Tirar cuadre y guardar cierre</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Historial de cierres</h3></div>${data.closings.length?`<div class="data-table-wrap"><table><thead><tr><th>Fecha</th><th>Ventas totales</th><th>Costo delivery</th><th>Neto menos delivery</th><th>Efectivo esperado</th><th>Efectivo declarado</th><th>Sobrante / faltante</th><th>Detalle</th></tr></thead><tbody>${data.closings.map(c=>`<tr><td>${esc(c.closing_date).slice(0,10)}</td><td><strong>${fmt(c.totals?.grandTotal)}</strong></td><td>${fmt(c.totals?.deliveryCosts||0)}</td><td><strong>${fmt(c.totals?.netAfterDeliveryCosts??c.totals?.grandTotal)}</strong></td><td>${fmt(c.cash_expected)}</td><td>${fmt(c.cash_declared)}</td><td>${num(c.difference)>=0?'<span class="status-pill">Sobrante</span>':'<span class="status-pill danger">Faltante</span>'} ${fmt(Math.abs(num(c.difference)))}</td><td>${Object.entries(c.totals?.payments||{}).map(([k,v])=>`${esc(k)} ${fmt(v)}`).join("<br>")}</td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state">No hay cierres guardados.</div>'}</div>`;
}
async function renderSettings(target) {
  const data=await api("/api/admin/settings");state.settings={...state.settings,...data.settings};const s=state.settings;
  target.innerHTML=pageIntro("Configuración general","Datos del colmado y valores que utiliza el catálogo público.")+
    `<div class="panel-card"><div class="panel-heading"><h3>Datos del negocio</h3></div><form id="settings-form"><div class="form-grid">
      <div class="field"><label>Nombre del colmado</label><input name="businessName" value="${esc(s.businessName)}" required></div>
      <div class="field"><label>RNC (opcional)</label><input name="rnc" value="${esc(s.rnc||"")}"></div>
      <div class="field"><label>Teléfono</label><input name="phone" value="${esc(s.phone||"")}"></div>
      <div class="field"><label>WhatsApp de pedidos</label><input name="whatsapp" value="${esc(s.whatsapp||"")}" placeholder="18090000000"></div>
      <div class="field"><label>Tarifa de delivery (RD$)</label><input name="deliveryFee" type="number" min="0" step=".01" value="${num(s.deliveryFee)}"></div>
      <div class="field"><label>ITBIS (%)</label><input name="itbisRate" type="number" min="0" max="100" step=".01" value="${num(s.itbisRate)}"></div>
      <div class="field full"><label>Dirección</label><input name="address" value="${esc(s.address||"")}"></div>
      <div class="field full"><label>Mensaje inicial de WhatsApp</label><textarea name="whatsappMessage" rows="2">${esc(s.whatsappMessage||"")}</textarea></div>
      <div class="field full"><div class="check-row"><label><input type="checkbox" name="itbisEnabled" ${s.itbisEnabled?"checked":""}> Aplicar ITBIS a las ventas</label></div></div>
    </div><div class="form-actions"><button class="button button-primary" type="submit">Guardar configuración</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Seguridad y persistencia</h3></div><p class="inline-note">La primera cuenta creada queda como administrador principal. Las cuentas de empleados usan permisos por área. Configura DATABASE_URL y SESSION_SECRET en el proveedor de alojamiento; utiliza una base PostgreSQL persistente y no compartas las credenciales.</p></div>`;
}
async function submitSettings(event) {
  event.preventDefault();const fd=new FormData(event.currentTarget);
  try {
    const result=await put("/api/admin/settings",{
      businessName:fd.get("businessName"),rnc:fd.get("rnc"),phone:fd.get("phone"),whatsapp:fd.get("whatsapp"),
      deliveryFee:fd.get("deliveryFee"),itbisRate:fd.get("itbisRate"),address:fd.get("address"),
      whatsappMessage:fd.get("whatsappMessage"),itbisEnabled:fd.get("itbisEnabled")==="on"
    });
    state.settings={...state.settings,...result.settings};await loadCatalog();toast("Configuración actualizada.");
  }catch(error){toast(error.message,true);}
}
async function submitInventory(event) {
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  const items=state.adminProducts.map(p=>({productId:p.id,countedStock:fd.get("count_"+p.id),reason:fd.get("reason_"+p.id)}));
  try {await post("/api/admin/inventory/counts",{notes:fd.get("notes"),items});await loadCatalog();await renderAdminView("inventario");toast("Toma de inventario guardada.");}
  catch(error){toast(error.message,true);}
}
async function submitEmployee(event) {
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  const body={name:fd.get('name'),username:fd.get('username'),phone:fd.get('phone'),password:fd.get('password'),pin:fd.get('pin'),shift:fd.get('shift'),active:true,areas:$$('input[name="area"]:checked',form).map(x=>x.value)};
  try {
    if(state.employeeEditId) await put('/api/admin/employees/'+state.employeeEditId,body);
    else await post('/api/admin/employees',body);
    state.employeeEditId=null;await renderAdminView('empleados');toast('Datos del empleado guardados.');
  }catch(error){toast(error.message,true);}
}
async function submitClosing(event) {
  event.preventDefault();const fd=new FormData(event.currentTarget);
  try {
    const result=await post("/api/admin/closings",{date:fd.get("date"),cashDeclared:fd.get("cashDeclared")});
    const c=result.closing;
    toast("Cuadre guardado. Diferencia: "+fmt(c.difference));
    await renderAdminView("cuadre");
  }catch(error){toast(error.message,true);}
}
async function logout() {
  try {await post("/api/logout",{});}catch{}
  state.user=null;showView("public");toast("Sesión cerrada.");
}
function goPublic() {showView("public");}
async function init() {
  try {await loadCatalog();}catch(error){$("#catalog-status").textContent="No se pudo conectar al servidor. Verifica la configuración de la base de datos.";}
  try {await loadAdminSession();}catch{showView("public");}
}

document.addEventListener("click",async event=>{
  const target=event.target.closest("button");if(!target)return;
  if(target.id==="admin-open") return openAuth();
  if(target.id==="cart-open") return startCheckout();
  if(target.id==="auth-back") return goPublic();
  if(target.id==="logout-button") return logout();
  if(target.id==="go-store"||target.id==="admin-brand") return goPublic();
  if(target.dataset.category){state.category=target.dataset.category;renderCategories();renderCatalog();return;}
  if(target.dataset.addProduct){
    const card=target.closest(".product-card");
    addToCart(target.dataset.addProduct,$(".catalog-mode",card).value,$(".catalog-qty",card).value);return;
  }
  if(target.dataset.removeCart!==undefined){state.cart.splice(Number(target.dataset.removeCart),1);renderCartCount();renderCart();return;}
  if(target.dataset.closeModal){closeModal(target.dataset.closeModal);return;}
  if(target.id==="receipt-print"){window.print();return;}
  if(target.dataset.adminView){return renderAdminView(target.dataset.adminView);}
  if(target.dataset.editProduct){state.productEditId=Number(target.dataset.editProduct);return renderAdminView("productos");}
  if(target.dataset.cancelEdit!==undefined){state.productEditId=null;return renderAdminView("productos");}
  if(target.dataset.disableProduct){
    if(!confirm("¿Desactivar este producto del catálogo?"))return;
    try{await api("/api/admin/products/"+target.dataset.disableProduct,{method:"DELETE"});await loadCatalog();await renderAdminView("productos");toast("Producto desactivado.");}catch(error){toast(error.message,true);}return;
  }
  if(target.dataset.saveDelivery)return saveOrderDelivery(target.dataset.saveDelivery);
  if(target.id==="pos-add")return addPOSProduct();
  if(target.dataset.posRemove!==undefined){state.posItems.splice(Number(target.dataset.posRemove),1);return renderPOSLines();}
  if(target.id==="pos-save")return saveInvoice();
  if(target.dataset.editEmployee){state.employeeEditId=Number(target.dataset.editEmployee);return renderAdminView("empleados");}
  if(target.dataset.toggleEmployee){
    const employee=state.employees.find(e=>Number(e.id)===Number(target.dataset.toggleEmployee));
    try{await put("/api/admin/employees/"+employee.id,{name:employee.name,phone:employee.phone,areas:employee.areas,shift:employee.shift,active:!employee.active});await renderAdminView("empleados");toast("Estado de empleado actualizado.");}
    catch(error){toast(error.message,true);}return;
  }
});
document.addEventListener("change",async event=>{
  if(event.target.matches(".catalog-mode")) {
    const card=event.target.closest(".product-card"),product=state.products.find(p=>Number(p.id)===Number(card.dataset.productId));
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
    if(product){$("#pos-mode").innerHTML=(product.modes||[]).map(mode=>`<option value="${mode}">${esc(modeLabel(product,mode))}</option>`).join("");}
  }
  if(event.target.matches("[data-pos-qty]")) {
    const index=Number(event.target.dataset.posQty),qty=num(event.target.value);
    if(qty>0)state.posItems[index].qty=qty;renderPOSLines();
  }
  if(event.target.matches("#pos-payment")) {
    $("#pos-cash").disabled=event.target.value!=="Efectivo";
  }
});
document.addEventListener("input",event=>{
  if(event.target.id==="product-search"){state.search=event.target.value;renderCatalog();}
  if(event.target.id==="pos-discount"||event.target.id==="pos-cash")renderPOSLines();
});
document.addEventListener("submit",event=>{
  if(event.target.id==="auth-form")return submitAuth(event);
  if(event.target.id==="checkout-form")return sendOrder(event);
  if(event.target.id==="product-form")return saveProduct(event);
  if(event.target.id==="inventory-form")return submitInventory(event);
  if(event.target.id==="employee-form")return submitEmployee(event);
  if(event.target.id==="closing-form")return submitClosing(event);
  if(event.target.id==="settings-form")return submitSettings(event);
});
document.addEventListener("click",event=>{
  if(event.target.classList.contains("modal-backdrop"))closeModal(event.target.id);
});
init();
,'Neto menos delivery RD
  const data=await api("/api/admin/closings");
  const today=new Date(),date=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
  target.innerHTML=pageIntro("Cuadre general de caja","Consolida facturas presenciales y pedidos marcados como entregados.",'<button class="button button-outline" type="button" id="export-closings">Exportar CSV</button>')+
    `<div class="panel-card"><div class="panel-heading"><div><h3>Tirar cuadre</h3><p>Compara el efectivo declarado con los cobros en efectivo del día.</p></div></div>
    <form id="closing-form"><div class="form-grid"><div class="field"><label>Fecha del cierre</label><input name="date" type="date" value="${date}" required></div><div class="field"><label>Efectivo contado en caja (RD$)</label><input name="cashDeclared" type="number" min="0" step=".01" value="0" required></div></div>
    <div class="form-actions"><button class="button button-primary" type="submit">Tirar cuadre y guardar cierre</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Historial de cierres</h3></div>${data.closings.length?`<div class="data-table-wrap"><table><thead><tr><th>Fecha</th><th>Ventas totales</th><th>Costo delivery</th><th>Neto menos delivery</th><th>Efectivo esperado</th><th>Efectivo declarado</th><th>Sobrante / faltante</th><th>Detalle</th></tr></thead><tbody>${data.closings.map(c=>`<tr><td>${esc(c.closing_date).slice(0,10)}</td><td><strong>${fmt(c.totals?.grandTotal)}</strong></td><td>${fmt(c.totals?.deliveryCosts||0)}</td><td><strong>${fmt(c.totals?.netAfterDeliveryCosts??c.totals?.grandTotal)}</strong></td><td>${fmt(c.cash_expected)}</td><td>${fmt(c.cash_declared)}</td><td>${num(c.difference)>=0?'<span class="status-pill">Sobrante</span>':'<span class="status-pill danger">Faltante</span>'} ${fmt(Math.abs(num(c.difference)))}</td><td>${Object.entries(c.totals?.payments||{}).map(([k,v])=>`${esc(k)} ${fmt(v)}`).join("<br>")}</td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state">No hay cierres guardados.</div>'}</div>`;
}
async function renderSettings(target) {
  const data=await api("/api/admin/settings");state.settings={...state.settings,...data.settings};const s=state.settings;
  target.innerHTML=pageIntro("Configuración general","Datos del colmado y valores que utiliza el catálogo público.")+
    `<div class="panel-card"><div class="panel-heading"><h3>Datos del negocio</h3></div><form id="settings-form"><div class="form-grid">
      <div class="field"><label>Nombre del colmado</label><input name="businessName" value="${esc(s.businessName)}" required></div>
      <div class="field"><label>RNC (opcional)</label><input name="rnc" value="${esc(s.rnc||"")}"></div>
      <div class="field"><label>Teléfono</label><input name="phone" value="${esc(s.phone||"")}"></div>
      <div class="field"><label>WhatsApp de pedidos</label><input name="whatsapp" value="${esc(s.whatsapp||"")}" placeholder="18090000000"></div>
      <div class="field"><label>Tarifa de delivery (RD$)</label><input name="deliveryFee" type="number" min="0" step=".01" value="${num(s.deliveryFee)}"></div>
      <div class="field"><label>ITBIS (%)</label><input name="itbisRate" type="number" min="0" max="100" step=".01" value="${num(s.itbisRate)}"></div>
      <div class="field full"><label>Dirección</label><input name="address" value="${esc(s.address||"")}"></div>
      <div class="field full"><label>Mensaje inicial de WhatsApp</label><textarea name="whatsappMessage" rows="2">${esc(s.whatsappMessage||"")}</textarea></div>
      <div class="field full"><div class="check-row"><label><input type="checkbox" name="itbisEnabled" ${s.itbisEnabled?"checked":""}> Aplicar ITBIS a las ventas</label></div></div>
    </div><div class="form-actions"><button class="button button-primary" type="submit">Guardar configuración</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Seguridad y persistencia</h3></div><p class="inline-note">La primera cuenta creada queda como administrador principal. Las cuentas de empleados usan permisos por área. Configura DATABASE_URL y SESSION_SECRET en el proveedor de alojamiento; utiliza una base PostgreSQL persistente y no compartas las credenciales.</p></div>`;
}
async function submitSettings(event) {
  event.preventDefault();const fd=new FormData(event.currentTarget);
  try {
    const result=await put("/api/admin/settings",{
      businessName:fd.get("businessName"),rnc:fd.get("rnc"),phone:fd.get("phone"),whatsapp:fd.get("whatsapp"),
      deliveryFee:fd.get("deliveryFee"),itbisRate:fd.get("itbisRate"),address:fd.get("address"),
      whatsappMessage:fd.get("whatsappMessage"),itbisEnabled:fd.get("itbisEnabled")==="on"
    });
    state.settings={...state.settings,...result.settings};await loadCatalog();toast("Configuración actualizada.");
  }catch(error){toast(error.message,true);}
}
async function submitInventory(event) {
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  const items=state.adminProducts.map(p=>({productId:p.id,countedStock:fd.get("count_"+p.id),reason:fd.get("reason_"+p.id)}));
  try {await post("/api/admin/inventory/counts",{notes:fd.get("notes"),items});await loadCatalog();await renderAdminView("inventario");toast("Toma de inventario guardada.");}
  catch(error){toast(error.message,true);}
}
async function submitEmployee(event) {
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  const body={name:fd.get('name'),username:fd.get('username'),phone:fd.get('phone'),password:fd.get('password'),pin:fd.get('pin'),shift:fd.get('shift'),active:true,areas:$$('input[name="area"]:checked',form).map(x=>x.value)};
  try {
    if(state.employeeEditId) await put('/api/admin/employees/'+state.employeeEditId,body);
    else await post('/api/admin/employees',body);
    state.employeeEditId=null;await renderAdminView('empleados');toast('Datos del empleado guardados.');
  }catch(error){toast(error.message,true);}
}
async function submitClosing(event) {
  event.preventDefault();const fd=new FormData(event.currentTarget);
  try {
    const result=await post("/api/admin/closings",{date:fd.get("date"),cashDeclared:fd.get("cashDeclared")});
    const c=result.closing;
    toast("Cuadre guardado. Diferencia: "+fmt(c.difference));
    await renderAdminView("cuadre");
  }catch(error){toast(error.message,true);}
}
async function logout() {
  try {await post("/api/logout",{});}catch{}
  state.user=null;showView("public");toast("Sesión cerrada.");
}
function goPublic() {showView("public");}
async function init() {
  try {await loadCatalog();}catch(error){$("#catalog-status").textContent="No se pudo conectar al servidor. Verifica la configuración de la base de datos.";}
  try {await loadAdminSession();}catch{showView("public");}
}

document.addEventListener("click",async event=>{
  const target=event.target.closest("button");if(!target)return;
  if(target.id==="admin-open") return openAuth();
  if(target.id==="cart-open") return startCheckout();
  if(target.id==="auth-back") return goPublic();
  if(target.id==="logout-button") return logout();
  if(target.id==="go-store"||target.id==="admin-brand") return goPublic();
  if(target.dataset.category){state.category=target.dataset.category;renderCategories();renderCatalog();return;}
  if(target.dataset.addProduct){
    const card=target.closest(".product-card");
    addToCart(target.dataset.addProduct,$(".catalog-mode",card).value,$(".catalog-qty",card).value);return;
  }
  if(target.dataset.removeCart!==undefined){state.cart.splice(Number(target.dataset.removeCart),1);renderCartCount();renderCart();return;}
  if(target.dataset.closeModal){closeModal(target.dataset.closeModal);return;}
  if(target.id==="receipt-print"){window.print();return;}
  if(target.dataset.adminView){return renderAdminView(target.dataset.adminView);}
  if(target.dataset.editProduct){state.productEditId=Number(target.dataset.editProduct);return renderAdminView("productos");}
  if(target.dataset.cancelEdit!==undefined){state.productEditId=null;return renderAdminView("productos");}
  if(target.dataset.disableProduct){
    if(!confirm("¿Desactivar este producto del catálogo?"))return;
    try{await api("/api/admin/products/"+target.dataset.disableProduct,{method:"DELETE"});await loadCatalog();await renderAdminView("productos");toast("Producto desactivado.");}catch(error){toast(error.message,true);}return;
  }
  if(target.dataset.saveDelivery)return saveOrderDelivery(target.dataset.saveDelivery);
  if(target.id==="pos-add")return addPOSProduct();
  if(target.dataset.posRemove!==undefined){state.posItems.splice(Number(target.dataset.posRemove),1);return renderPOSLines();}
  if(target.id==="pos-save")return saveInvoice();
  if(target.dataset.editEmployee){state.employeeEditId=Number(target.dataset.editEmployee);return renderAdminView("empleados");}
  if(target.dataset.toggleEmployee){
    const employee=state.employees.find(e=>Number(e.id)===Number(target.dataset.toggleEmployee));
    try{await put("/api/admin/employees/"+employee.id,{name:employee.name,phone:employee.phone,areas:employee.areas,shift:employee.shift,active:!employee.active});await renderAdminView("empleados");toast("Estado de empleado actualizado.");}
    catch(error){toast(error.message,true);}return;
  }
});
document.addEventListener("change",async event=>{
  if(event.target.matches(".catalog-mode")) {
    const card=event.target.closest(".product-card"),product=state.products.find(p=>Number(p.id)===Number(card.dataset.productId));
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
    if(product){$("#pos-mode").innerHTML=(product.modes||[]).map(mode=>`<option value="${mode}">${esc(modeLabel(product,mode))}</option>`).join("");}
  }
  if(event.target.matches("[data-pos-qty]")) {
    const index=Number(event.target.dataset.posQty),qty=num(event.target.value);
    if(qty>0)state.posItems[index].qty=qty;renderPOSLines();
  }
  if(event.target.matches("#pos-payment")) {
    $("#pos-cash").disabled=event.target.value!=="Efectivo";
  }
});
document.addEventListener("input",event=>{
  if(event.target.id==="product-search"){state.search=event.target.value;renderCatalog();}
  if(event.target.id==="pos-discount"||event.target.id==="pos-cash")renderPOSLines();
});
document.addEventListener("submit",event=>{
  if(event.target.id==="auth-form")return submitAuth(event);
  if(event.target.id==="checkout-form")return sendOrder(event);
  if(event.target.id==="product-form")return saveProduct(event);
  if(event.target.id==="inventory-form")return submitInventory(event);
  if(event.target.id==="employee-form")return submitEmployee(event);
  if(event.target.id==="closing-form")return submitClosing(event);
  if(event.target.id==="settings-form")return submitSettings(event);
});
document.addEventListener("click",event=>{
  if(event.target.classList.contains("modal-backdrop"))closeModal(event.target.id);
});
init();
,'Efectivo esperado RD
  const data=await api("/api/admin/closings");
  const today=new Date(),date=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
  target.innerHTML=pageIntro("Cuadre general de caja","Consolida facturas presenciales y pedidos marcados como entregados.",'<button class="button button-outline" type="button" id="export-closings">Exportar CSV</button>')+
    `<div class="panel-card"><div class="panel-heading"><div><h3>Tirar cuadre</h3><p>Compara el efectivo declarado con los cobros en efectivo del día.</p></div></div>
    <form id="closing-form"><div class="form-grid"><div class="field"><label>Fecha del cierre</label><input name="date" type="date" value="${date}" required></div><div class="field"><label>Efectivo contado en caja (RD$)</label><input name="cashDeclared" type="number" min="0" step=".01" value="0" required></div></div>
    <div class="form-actions"><button class="button button-primary" type="submit">Tirar cuadre y guardar cierre</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Historial de cierres</h3></div>${data.closings.length?`<div class="data-table-wrap"><table><thead><tr><th>Fecha</th><th>Ventas totales</th><th>Costo delivery</th><th>Neto menos delivery</th><th>Efectivo esperado</th><th>Efectivo declarado</th><th>Sobrante / faltante</th><th>Detalle</th></tr></thead><tbody>${data.closings.map(c=>`<tr><td>${esc(c.closing_date).slice(0,10)}</td><td><strong>${fmt(c.totals?.grandTotal)}</strong></td><td>${fmt(c.totals?.deliveryCosts||0)}</td><td><strong>${fmt(c.totals?.netAfterDeliveryCosts??c.totals?.grandTotal)}</strong></td><td>${fmt(c.cash_expected)}</td><td>${fmt(c.cash_declared)}</td><td>${num(c.difference)>=0?'<span class="status-pill">Sobrante</span>':'<span class="status-pill danger">Faltante</span>'} ${fmt(Math.abs(num(c.difference)))}</td><td>${Object.entries(c.totals?.payments||{}).map(([k,v])=>`${esc(k)} ${fmt(v)}`).join("<br>")}</td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state">No hay cierres guardados.</div>'}</div>`;
}
async function renderSettings(target) {
  const data=await api("/api/admin/settings");state.settings={...state.settings,...data.settings};const s=state.settings;
  target.innerHTML=pageIntro("Configuración general","Datos del colmado y valores que utiliza el catálogo público.")+
    `<div class="panel-card"><div class="panel-heading"><h3>Datos del negocio</h3></div><form id="settings-form"><div class="form-grid">
      <div class="field"><label>Nombre del colmado</label><input name="businessName" value="${esc(s.businessName)}" required></div>
      <div class="field"><label>RNC (opcional)</label><input name="rnc" value="${esc(s.rnc||"")}"></div>
      <div class="field"><label>Teléfono</label><input name="phone" value="${esc(s.phone||"")}"></div>
      <div class="field"><label>WhatsApp de pedidos</label><input name="whatsapp" value="${esc(s.whatsapp||"")}" placeholder="18090000000"></div>
      <div class="field"><label>Tarifa de delivery (RD$)</label><input name="deliveryFee" type="number" min="0" step=".01" value="${num(s.deliveryFee)}"></div>
      <div class="field"><label>ITBIS (%)</label><input name="itbisRate" type="number" min="0" max="100" step=".01" value="${num(s.itbisRate)}"></div>
      <div class="field full"><label>Dirección</label><input name="address" value="${esc(s.address||"")}"></div>
      <div class="field full"><label>Mensaje inicial de WhatsApp</label><textarea name="whatsappMessage" rows="2">${esc(s.whatsappMessage||"")}</textarea></div>
      <div class="field full"><div class="check-row"><label><input type="checkbox" name="itbisEnabled" ${s.itbisEnabled?"checked":""}> Aplicar ITBIS a las ventas</label></div></div>
    </div><div class="form-actions"><button class="button button-primary" type="submit">Guardar configuración</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Seguridad y persistencia</h3></div><p class="inline-note">La primera cuenta creada queda como administrador principal. Las cuentas de empleados usan permisos por área. Configura DATABASE_URL y SESSION_SECRET en el proveedor de alojamiento; utiliza una base PostgreSQL persistente y no compartas las credenciales.</p></div>`;
}
async function submitSettings(event) {
  event.preventDefault();const fd=new FormData(event.currentTarget);
  try {
    const result=await put("/api/admin/settings",{
      businessName:fd.get("businessName"),rnc:fd.get("rnc"),phone:fd.get("phone"),whatsapp:fd.get("whatsapp"),
      deliveryFee:fd.get("deliveryFee"),itbisRate:fd.get("itbisRate"),address:fd.get("address"),
      whatsappMessage:fd.get("whatsappMessage"),itbisEnabled:fd.get("itbisEnabled")==="on"
    });
    state.settings={...state.settings,...result.settings};await loadCatalog();toast("Configuración actualizada.");
  }catch(error){toast(error.message,true);}
}
async function submitInventory(event) {
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  const items=state.adminProducts.map(p=>({productId:p.id,countedStock:fd.get("count_"+p.id),reason:fd.get("reason_"+p.id)}));
  try {await post("/api/admin/inventory/counts",{notes:fd.get("notes"),items});await loadCatalog();await renderAdminView("inventario");toast("Toma de inventario guardada.");}
  catch(error){toast(error.message,true);}
}
async function submitEmployee(event) {
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  const body={name:fd.get('name'),username:fd.get('username'),phone:fd.get('phone'),password:fd.get('password'),pin:fd.get('pin'),shift:fd.get('shift'),active:true,areas:$$('input[name="area"]:checked',form).map(x=>x.value)};
  try {
    if(state.employeeEditId) await put('/api/admin/employees/'+state.employeeEditId,body);
    else await post('/api/admin/employees',body);
    state.employeeEditId=null;await renderAdminView('empleados');toast('Datos del empleado guardados.');
  }catch(error){toast(error.message,true);}
}
async function submitClosing(event) {
  event.preventDefault();const fd=new FormData(event.currentTarget);
  try {
    const result=await post("/api/admin/closings",{date:fd.get("date"),cashDeclared:fd.get("cashDeclared")});
    const c=result.closing;
    toast("Cuadre guardado. Diferencia: "+fmt(c.difference));
    await renderAdminView("cuadre");
  }catch(error){toast(error.message,true);}
}
async function logout() {
  try {await post("/api/logout",{});}catch{}
  state.user=null;showView("public");toast("Sesión cerrada.");
}
function goPublic() {showView("public");}
async function init() {
  try {await loadCatalog();}catch(error){$("#catalog-status").textContent="No se pudo conectar al servidor. Verifica la configuración de la base de datos.";}
  try {await loadAdminSession();}catch{showView("public");}
}

document.addEventListener("click",async event=>{
  const target=event.target.closest("button");if(!target)return;
  if(target.id==="admin-open") return openAuth();
  if(target.id==="cart-open") return startCheckout();
  if(target.id==="auth-back") return goPublic();
  if(target.id==="logout-button") return logout();
  if(target.id==="go-store"||target.id==="admin-brand") return goPublic();
  if(target.dataset.category){state.category=target.dataset.category;renderCategories();renderCatalog();return;}
  if(target.dataset.addProduct){
    const card=target.closest(".product-card");
    addToCart(target.dataset.addProduct,$(".catalog-mode",card).value,$(".catalog-qty",card).value);return;
  }
  if(target.dataset.removeCart!==undefined){state.cart.splice(Number(target.dataset.removeCart),1);renderCartCount();renderCart();return;}
  if(target.dataset.closeModal){closeModal(target.dataset.closeModal);return;}
  if(target.id==="receipt-print"){window.print();return;}
  if(target.dataset.adminView){return renderAdminView(target.dataset.adminView);}
  if(target.dataset.editProduct){state.productEditId=Number(target.dataset.editProduct);return renderAdminView("productos");}
  if(target.dataset.cancelEdit!==undefined){state.productEditId=null;return renderAdminView("productos");}
  if(target.dataset.disableProduct){
    if(!confirm("¿Desactivar este producto del catálogo?"))return;
    try{await api("/api/admin/products/"+target.dataset.disableProduct,{method:"DELETE"});await loadCatalog();await renderAdminView("productos");toast("Producto desactivado.");}catch(error){toast(error.message,true);}return;
  }
  if(target.dataset.saveDelivery)return saveOrderDelivery(target.dataset.saveDelivery);
  if(target.id==="pos-add")return addPOSProduct();
  if(target.dataset.posRemove!==undefined){state.posItems.splice(Number(target.dataset.posRemove),1);return renderPOSLines();}
  if(target.id==="pos-save")return saveInvoice();
  if(target.dataset.editEmployee){state.employeeEditId=Number(target.dataset.editEmployee);return renderAdminView("empleados");}
  if(target.dataset.toggleEmployee){
    const employee=state.employees.find(e=>Number(e.id)===Number(target.dataset.toggleEmployee));
    try{await put("/api/admin/employees/"+employee.id,{name:employee.name,phone:employee.phone,areas:employee.areas,shift:employee.shift,active:!employee.active});await renderAdminView("empleados");toast("Estado de empleado actualizado.");}
    catch(error){toast(error.message,true);}return;
  }
});
document.addEventListener("change",async event=>{
  if(event.target.matches(".catalog-mode")) {
    const card=event.target.closest(".product-card"),product=state.products.find(p=>Number(p.id)===Number(card.dataset.productId));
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
    if(product){$("#pos-mode").innerHTML=(product.modes||[]).map(mode=>`<option value="${mode}">${esc(modeLabel(product,mode))}</option>`).join("");}
  }
  if(event.target.matches("[data-pos-qty]")) {
    const index=Number(event.target.dataset.posQty),qty=num(event.target.value);
    if(qty>0)state.posItems[index].qty=qty;renderPOSLines();
  }
  if(event.target.matches("#pos-payment")) {
    $("#pos-cash").disabled=event.target.value!=="Efectivo";
  }
});
document.addEventListener("input",event=>{
  if(event.target.id==="product-search"){state.search=event.target.value;renderCatalog();}
  if(event.target.id==="pos-discount"||event.target.id==="pos-cash")renderPOSLines();
});
document.addEventListener("submit",event=>{
  if(event.target.id==="auth-form")return submitAuth(event);
  if(event.target.id==="checkout-form")return sendOrder(event);
  if(event.target.id==="product-form")return saveProduct(event);
  if(event.target.id==="inventory-form")return submitInventory(event);
  if(event.target.id==="employee-form")return submitEmployee(event);
  if(event.target.id==="closing-form")return submitClosing(event);
  if(event.target.id==="settings-form")return submitSettings(event);
});
document.addEventListener("click",event=>{
  if(event.target.classList.contains("modal-backdrop"))closeModal(event.target.id);
});
init();
,'Efectivo declarado RD
  const data=await api("/api/admin/closings");
  const today=new Date(),date=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
  target.innerHTML=pageIntro("Cuadre general de caja","Consolida facturas presenciales y pedidos marcados como entregados.",'<button class="button button-outline" type="button" id="export-closings">Exportar CSV</button>')+
    `<div class="panel-card"><div class="panel-heading"><div><h3>Tirar cuadre</h3><p>Compara el efectivo declarado con los cobros en efectivo del día.</p></div></div>
    <form id="closing-form"><div class="form-grid"><div class="field"><label>Fecha del cierre</label><input name="date" type="date" value="${date}" required></div><div class="field"><label>Efectivo contado en caja (RD$)</label><input name="cashDeclared" type="number" min="0" step=".01" value="0" required></div></div>
    <div class="form-actions"><button class="button button-primary" type="submit">Tirar cuadre y guardar cierre</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Historial de cierres</h3></div>${data.closings.length?`<div class="data-table-wrap"><table><thead><tr><th>Fecha</th><th>Ventas totales</th><th>Costo delivery</th><th>Neto menos delivery</th><th>Efectivo esperado</th><th>Efectivo declarado</th><th>Sobrante / faltante</th><th>Detalle</th></tr></thead><tbody>${data.closings.map(c=>`<tr><td>${esc(c.closing_date).slice(0,10)}</td><td><strong>${fmt(c.totals?.grandTotal)}</strong></td><td>${fmt(c.totals?.deliveryCosts||0)}</td><td><strong>${fmt(c.totals?.netAfterDeliveryCosts??c.totals?.grandTotal)}</strong></td><td>${fmt(c.cash_expected)}</td><td>${fmt(c.cash_declared)}</td><td>${num(c.difference)>=0?'<span class="status-pill">Sobrante</span>':'<span class="status-pill danger">Faltante</span>'} ${fmt(Math.abs(num(c.difference)))}</td><td>${Object.entries(c.totals?.payments||{}).map(([k,v])=>`${esc(k)} ${fmt(v)}`).join("<br>")}</td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state">No hay cierres guardados.</div>'}</div>`;
}
async function renderSettings(target) {
  const data=await api("/api/admin/settings");state.settings={...state.settings,...data.settings};const s=state.settings;
  target.innerHTML=pageIntro("Configuración general","Datos del colmado y valores que utiliza el catálogo público.")+
    `<div class="panel-card"><div class="panel-heading"><h3>Datos del negocio</h3></div><form id="settings-form"><div class="form-grid">
      <div class="field"><label>Nombre del colmado</label><input name="businessName" value="${esc(s.businessName)}" required></div>
      <div class="field"><label>RNC (opcional)</label><input name="rnc" value="${esc(s.rnc||"")}"></div>
      <div class="field"><label>Teléfono</label><input name="phone" value="${esc(s.phone||"")}"></div>
      <div class="field"><label>WhatsApp de pedidos</label><input name="whatsapp" value="${esc(s.whatsapp||"")}" placeholder="18090000000"></div>
      <div class="field"><label>Tarifa de delivery (RD$)</label><input name="deliveryFee" type="number" min="0" step=".01" value="${num(s.deliveryFee)}"></div>
      <div class="field"><label>ITBIS (%)</label><input name="itbisRate" type="number" min="0" max="100" step=".01" value="${num(s.itbisRate)}"></div>
      <div class="field full"><label>Dirección</label><input name="address" value="${esc(s.address||"")}"></div>
      <div class="field full"><label>Mensaje inicial de WhatsApp</label><textarea name="whatsappMessage" rows="2">${esc(s.whatsappMessage||"")}</textarea></div>
      <div class="field full"><div class="check-row"><label><input type="checkbox" name="itbisEnabled" ${s.itbisEnabled?"checked":""}> Aplicar ITBIS a las ventas</label></div></div>
    </div><div class="form-actions"><button class="button button-primary" type="submit">Guardar configuración</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Seguridad y persistencia</h3></div><p class="inline-note">La primera cuenta creada queda como administrador principal. Las cuentas de empleados usan permisos por área. Configura DATABASE_URL y SESSION_SECRET en el proveedor de alojamiento; utiliza una base PostgreSQL persistente y no compartas las credenciales.</p></div>`;
}
async function submitSettings(event) {
  event.preventDefault();const fd=new FormData(event.currentTarget);
  try {
    const result=await put("/api/admin/settings",{
      businessName:fd.get("businessName"),rnc:fd.get("rnc"),phone:fd.get("phone"),whatsapp:fd.get("whatsapp"),
      deliveryFee:fd.get("deliveryFee"),itbisRate:fd.get("itbisRate"),address:fd.get("address"),
      whatsappMessage:fd.get("whatsappMessage"),itbisEnabled:fd.get("itbisEnabled")==="on"
    });
    state.settings={...state.settings,...result.settings};await loadCatalog();toast("Configuración actualizada.");
  }catch(error){toast(error.message,true);}
}
async function submitInventory(event) {
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  const items=state.adminProducts.map(p=>({productId:p.id,countedStock:fd.get("count_"+p.id),reason:fd.get("reason_"+p.id)}));
  try {await post("/api/admin/inventory/counts",{notes:fd.get("notes"),items});await loadCatalog();await renderAdminView("inventario");toast("Toma de inventario guardada.");}
  catch(error){toast(error.message,true);}
}
async function submitEmployee(event) {
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  const body={name:fd.get('name'),username:fd.get('username'),phone:fd.get('phone'),password:fd.get('password'),pin:fd.get('pin'),shift:fd.get('shift'),active:true,areas:$$('input[name="area"]:checked',form).map(x=>x.value)};
  try {
    if(state.employeeEditId) await put('/api/admin/employees/'+state.employeeEditId,body);
    else await post('/api/admin/employees',body);
    state.employeeEditId=null;await renderAdminView('empleados');toast('Datos del empleado guardados.');
  }catch(error){toast(error.message,true);}
}
async function submitClosing(event) {
  event.preventDefault();const fd=new FormData(event.currentTarget);
  try {
    const result=await post("/api/admin/closings",{date:fd.get("date"),cashDeclared:fd.get("cashDeclared")});
    const c=result.closing;
    toast("Cuadre guardado. Diferencia: "+fmt(c.difference));
    await renderAdminView("cuadre");
  }catch(error){toast(error.message,true);}
}
async function logout() {
  try {await post("/api/logout",{});}catch{}
  state.user=null;showView("public");toast("Sesión cerrada.");
}
function goPublic() {showView("public");}
async function init() {
  try {await loadCatalog();}catch(error){$("#catalog-status").textContent="No se pudo conectar al servidor. Verifica la configuración de la base de datos.";}
  try {await loadAdminSession();}catch{showView("public");}
}

document.addEventListener("click",async event=>{
  const target=event.target.closest("button");if(!target)return;
  if(target.id==="admin-open") return openAuth();
  if(target.id==="cart-open") return startCheckout();
  if(target.id==="auth-back") return goPublic();
  if(target.id==="logout-button") return logout();
  if(target.id==="go-store"||target.id==="admin-brand") return goPublic();
  if(target.dataset.category){state.category=target.dataset.category;renderCategories();renderCatalog();return;}
  if(target.dataset.addProduct){
    const card=target.closest(".product-card");
    addToCart(target.dataset.addProduct,$(".catalog-mode",card).value,$(".catalog-qty",card).value);return;
  }
  if(target.dataset.removeCart!==undefined){state.cart.splice(Number(target.dataset.removeCart),1);renderCartCount();renderCart();return;}
  if(target.dataset.closeModal){closeModal(target.dataset.closeModal);return;}
  if(target.id==="receipt-print"){window.print();return;}
  if(target.dataset.adminView){return renderAdminView(target.dataset.adminView);}
  if(target.dataset.editProduct){state.productEditId=Number(target.dataset.editProduct);return renderAdminView("productos");}
  if(target.dataset.cancelEdit!==undefined){state.productEditId=null;return renderAdminView("productos");}
  if(target.dataset.disableProduct){
    if(!confirm("¿Desactivar este producto del catálogo?"))return;
    try{await api("/api/admin/products/"+target.dataset.disableProduct,{method:"DELETE"});await loadCatalog();await renderAdminView("productos");toast("Producto desactivado.");}catch(error){toast(error.message,true);}return;
  }
  if(target.dataset.saveDelivery)return saveOrderDelivery(target.dataset.saveDelivery);
  if(target.id==="pos-add")return addPOSProduct();
  if(target.dataset.posRemove!==undefined){state.posItems.splice(Number(target.dataset.posRemove),1);return renderPOSLines();}
  if(target.id==="pos-save")return saveInvoice();
  if(target.dataset.editEmployee){state.employeeEditId=Number(target.dataset.editEmployee);return renderAdminView("empleados");}
  if(target.dataset.toggleEmployee){
    const employee=state.employees.find(e=>Number(e.id)===Number(target.dataset.toggleEmployee));
    try{await put("/api/admin/employees/"+employee.id,{name:employee.name,phone:employee.phone,areas:employee.areas,shift:employee.shift,active:!employee.active});await renderAdminView("empleados");toast("Estado de empleado actualizado.");}
    catch(error){toast(error.message,true);}return;
  }
});
document.addEventListener("change",async event=>{
  if(event.target.matches(".catalog-mode")) {
    const card=event.target.closest(".product-card"),product=state.products.find(p=>Number(p.id)===Number(card.dataset.productId));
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
    if(product){$("#pos-mode").innerHTML=(product.modes||[]).map(mode=>`<option value="${mode}">${esc(modeLabel(product,mode))}</option>`).join("");}
  }
  if(event.target.matches("[data-pos-qty]")) {
    const index=Number(event.target.dataset.posQty),qty=num(event.target.value);
    if(qty>0)state.posItems[index].qty=qty;renderPOSLines();
  }
  if(event.target.matches("#pos-payment")) {
    $("#pos-cash").disabled=event.target.value!=="Efectivo";
  }
});
document.addEventListener("input",event=>{
  if(event.target.id==="product-search"){state.search=event.target.value;renderCatalog();}
  if(event.target.id==="pos-discount"||event.target.id==="pos-cash")renderPOSLines();
});
document.addEventListener("submit",event=>{
  if(event.target.id==="auth-form")return submitAuth(event);
  if(event.target.id==="checkout-form")return sendOrder(event);
  if(event.target.id==="product-form")return saveProduct(event);
  if(event.target.id==="inventory-form")return submitInventory(event);
  if(event.target.id==="employee-form")return submitEmployee(event);
  if(event.target.id==="closing-form")return submitClosing(event);
  if(event.target.id==="settings-form")return submitSettings(event);
});
document.addEventListener("click",event=>{
  if(event.target.classList.contains("modal-backdrop"))closeModal(event.target.id);
});
init();
,'Diferencia RD
  const data=await api("/api/admin/closings");
  const today=new Date(),date=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
  target.innerHTML=pageIntro("Cuadre general de caja","Consolida facturas presenciales y pedidos marcados como entregados.",'<button class="button button-outline" type="button" id="export-closings">Exportar CSV</button>')+
    `<div class="panel-card"><div class="panel-heading"><div><h3>Tirar cuadre</h3><p>Compara el efectivo declarado con los cobros en efectivo del día.</p></div></div>
    <form id="closing-form"><div class="form-grid"><div class="field"><label>Fecha del cierre</label><input name="date" type="date" value="${date}" required></div><div class="field"><label>Efectivo contado en caja (RD$)</label><input name="cashDeclared" type="number" min="0" step=".01" value="0" required></div></div>
    <div class="form-actions"><button class="button button-primary" type="submit">Tirar cuadre y guardar cierre</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Historial de cierres</h3></div>${data.closings.length?`<div class="data-table-wrap"><table><thead><tr><th>Fecha</th><th>Ventas totales</th><th>Costo delivery</th><th>Neto menos delivery</th><th>Efectivo esperado</th><th>Efectivo declarado</th><th>Sobrante / faltante</th><th>Detalle</th></tr></thead><tbody>${data.closings.map(c=>`<tr><td>${esc(c.closing_date).slice(0,10)}</td><td><strong>${fmt(c.totals?.grandTotal)}</strong></td><td>${fmt(c.totals?.deliveryCosts||0)}</td><td><strong>${fmt(c.totals?.netAfterDeliveryCosts??c.totals?.grandTotal)}</strong></td><td>${fmt(c.cash_expected)}</td><td>${fmt(c.cash_declared)}</td><td>${num(c.difference)>=0?'<span class="status-pill">Sobrante</span>':'<span class="status-pill danger">Faltante</span>'} ${fmt(Math.abs(num(c.difference)))}</td><td>${Object.entries(c.totals?.payments||{}).map(([k,v])=>`${esc(k)} ${fmt(v)}`).join("<br>")}</td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state">No hay cierres guardados.</div>'}</div>`;
}
async function renderSettings(target) {
  const data=await api("/api/admin/settings");state.settings={...state.settings,...data.settings};const s=state.settings;
  target.innerHTML=pageIntro("Configuración general","Datos del colmado y valores que utiliza el catálogo público.")+
    `<div class="panel-card"><div class="panel-heading"><h3>Datos del negocio</h3></div><form id="settings-form"><div class="form-grid">
      <div class="field"><label>Nombre del colmado</label><input name="businessName" value="${esc(s.businessName)}" required></div>
      <div class="field"><label>RNC (opcional)</label><input name="rnc" value="${esc(s.rnc||"")}"></div>
      <div class="field"><label>Teléfono</label><input name="phone" value="${esc(s.phone||"")}"></div>
      <div class="field"><label>WhatsApp de pedidos</label><input name="whatsapp" value="${esc(s.whatsapp||"")}" placeholder="18090000000"></div>
      <div class="field"><label>Tarifa de delivery (RD$)</label><input name="deliveryFee" type="number" min="0" step=".01" value="${num(s.deliveryFee)}"></div>
      <div class="field"><label>ITBIS (%)</label><input name="itbisRate" type="number" min="0" max="100" step=".01" value="${num(s.itbisRate)}"></div>
      <div class="field full"><label>Dirección</label><input name="address" value="${esc(s.address||"")}"></div>
      <div class="field full"><label>Mensaje inicial de WhatsApp</label><textarea name="whatsappMessage" rows="2">${esc(s.whatsappMessage||"")}</textarea></div>
      <div class="field full"><div class="check-row"><label><input type="checkbox" name="itbisEnabled" ${s.itbisEnabled?"checked":""}> Aplicar ITBIS a las ventas</label></div></div>
    </div><div class="form-actions"><button class="button button-primary" type="submit">Guardar configuración</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Seguridad y persistencia</h3></div><p class="inline-note">La primera cuenta creada queda como administrador principal. Las cuentas de empleados usan permisos por área. Configura DATABASE_URL y SESSION_SECRET en el proveedor de alojamiento; utiliza una base PostgreSQL persistente y no compartas las credenciales.</p></div>`;
}
async function submitSettings(event) {
  event.preventDefault();const fd=new FormData(event.currentTarget);
  try {
    const result=await put("/api/admin/settings",{
      businessName:fd.get("businessName"),rnc:fd.get("rnc"),phone:fd.get("phone"),whatsapp:fd.get("whatsapp"),
      deliveryFee:fd.get("deliveryFee"),itbisRate:fd.get("itbisRate"),address:fd.get("address"),
      whatsappMessage:fd.get("whatsappMessage"),itbisEnabled:fd.get("itbisEnabled")==="on"
    });
    state.settings={...state.settings,...result.settings};await loadCatalog();toast("Configuración actualizada.");
  }catch(error){toast(error.message,true);}
}
async function submitInventory(event) {
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  const items=state.adminProducts.map(p=>({productId:p.id,countedStock:fd.get("count_"+p.id),reason:fd.get("reason_"+p.id)}));
  try {await post("/api/admin/inventory/counts",{notes:fd.get("notes"),items});await loadCatalog();await renderAdminView("inventario");toast("Toma de inventario guardada.");}
  catch(error){toast(error.message,true);}
}
async function submitEmployee(event) {
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  const body={name:fd.get('name'),username:fd.get('username'),phone:fd.get('phone'),password:fd.get('password'),pin:fd.get('pin'),shift:fd.get('shift'),active:true,areas:$$('input[name="area"]:checked',form).map(x=>x.value)};
  try {
    if(state.employeeEditId) await put('/api/admin/employees/'+state.employeeEditId,body);
    else await post('/api/admin/employees',body);
    state.employeeEditId=null;await renderAdminView('empleados');toast('Datos del empleado guardados.');
  }catch(error){toast(error.message,true);}
}
async function submitClosing(event) {
  event.preventDefault();const fd=new FormData(event.currentTarget);
  try {
    const result=await post("/api/admin/closings",{date:fd.get("date"),cashDeclared:fd.get("cashDeclared")});
    const c=result.closing;
    toast("Cuadre guardado. Diferencia: "+fmt(c.difference));
    await renderAdminView("cuadre");
  }catch(error){toast(error.message,true);}
}
async function logout() {
  try {await post("/api/logout",{});}catch{}
  state.user=null;showView("public");toast("Sesión cerrada.");
}
function goPublic() {showView("public");}
async function init() {
  try {await loadCatalog();}catch(error){$("#catalog-status").textContent="No se pudo conectar al servidor. Verifica la configuración de la base de datos.";}
  try {await loadAdminSession();}catch{showView("public");}
}

document.addEventListener("click",async event=>{
  const target=event.target.closest("button");if(!target)return;
  if(target.id==="admin-open") return openAuth();
  if(target.id==="cart-open") return startCheckout();
  if(target.id==="auth-back") return goPublic();
  if(target.id==="logout-button") return logout();
  if(target.id==="go-store"||target.id==="admin-brand") return goPublic();
  if(target.dataset.category){state.category=target.dataset.category;renderCategories();renderCatalog();return;}
  if(target.dataset.addProduct){
    const card=target.closest(".product-card");
    addToCart(target.dataset.addProduct,$(".catalog-mode",card).value,$(".catalog-qty",card).value);return;
  }
  if(target.dataset.removeCart!==undefined){state.cart.splice(Number(target.dataset.removeCart),1);renderCartCount();renderCart();return;}
  if(target.dataset.closeModal){closeModal(target.dataset.closeModal);return;}
  if(target.id==="receipt-print"){window.print();return;}
  if(target.dataset.adminView){return renderAdminView(target.dataset.adminView);}
  if(target.dataset.editProduct){state.productEditId=Number(target.dataset.editProduct);return renderAdminView("productos");}
  if(target.dataset.cancelEdit!==undefined){state.productEditId=null;return renderAdminView("productos");}
  if(target.dataset.disableProduct){
    if(!confirm("¿Desactivar este producto del catálogo?"))return;
    try{await api("/api/admin/products/"+target.dataset.disableProduct,{method:"DELETE"});await loadCatalog();await renderAdminView("productos");toast("Producto desactivado.");}catch(error){toast(error.message,true);}return;
  }
  if(target.dataset.saveDelivery)return saveOrderDelivery(target.dataset.saveDelivery);
  if(target.id==="pos-add")return addPOSProduct();
  if(target.dataset.posRemove!==undefined){state.posItems.splice(Number(target.dataset.posRemove),1);return renderPOSLines();}
  if(target.id==="pos-save")return saveInvoice();
  if(target.dataset.editEmployee){state.employeeEditId=Number(target.dataset.editEmployee);return renderAdminView("empleados");}
  if(target.dataset.toggleEmployee){
    const employee=state.employees.find(e=>Number(e.id)===Number(target.dataset.toggleEmployee));
    try{await put("/api/admin/employees/"+employee.id,{name:employee.name,phone:employee.phone,areas:employee.areas,shift:employee.shift,active:!employee.active});await renderAdminView("empleados");toast("Estado de empleado actualizado.");}
    catch(error){toast(error.message,true);}return;
  }
});
document.addEventListener("change",async event=>{
  if(event.target.matches(".catalog-mode")) {
    const card=event.target.closest(".product-card"),product=state.products.find(p=>Number(p.id)===Number(card.dataset.productId));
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
    if(product){$("#pos-mode").innerHTML=(product.modes||[]).map(mode=>`<option value="${mode}">${esc(modeLabel(product,mode))}</option>`).join("");}
  }
  if(event.target.matches("[data-pos-qty]")) {
    const index=Number(event.target.dataset.posQty),qty=num(event.target.value);
    if(qty>0)state.posItems[index].qty=qty;renderPOSLines();
  }
  if(event.target.matches("#pos-payment")) {
    $("#pos-cash").disabled=event.target.value!=="Efectivo";
  }
});
document.addEventListener("input",event=>{
  if(event.target.id==="product-search"){state.search=event.target.value;renderCatalog();}
  if(event.target.id==="pos-discount"||event.target.id==="pos-cash")renderPOSLines();
});
document.addEventListener("submit",event=>{
  if(event.target.id==="auth-form")return submitAuth(event);
  if(event.target.id==="checkout-form")return sendOrder(event);
  if(event.target.id==="product-form")return saveProduct(event);
  if(event.target.id==="inventory-form")return submitInventory(event);
  if(event.target.id==="employee-form")return submitEmployee(event);
  if(event.target.id==="closing-form")return submitClosing(event);
  if(event.target.id==="settings-form")return submitSettings(event);
});
document.addEventListener("click",event=>{
  if(event.target.classList.contains("modal-backdrop"))closeModal(event.target.id);
});
init();
,'Formas de pago']];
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
async function renderClosing(target) {
  const data=await api("/api/admin/closings");
  const today=new Date(),date=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
  target.innerHTML=pageIntro("Cuadre general de caja","Consolida facturas presenciales y pedidos marcados como entregados.",'<button class="button button-outline" type="button" id="export-closings">Exportar CSV</button>')+
    `<div class="panel-card"><div class="panel-heading"><div><h3>Tirar cuadre</h3><p>Compara el efectivo declarado con los cobros en efectivo del día.</p></div></div>
    <form id="closing-form"><div class="form-grid"><div class="field"><label>Fecha del cierre</label><input name="date" type="date" value="${date}" required></div><div class="field"><label>Efectivo contado en caja (RD$)</label><input name="cashDeclared" type="number" min="0" step=".01" value="0" required></div></div>
    <div class="form-actions"><button class="button button-primary" type="submit">Tirar cuadre y guardar cierre</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Historial de cierres</h3></div>${data.closings.length?`<div class="data-table-wrap"><table><thead><tr><th>Fecha</th><th>Ventas totales</th><th>Costo delivery</th><th>Neto menos delivery</th><th>Efectivo esperado</th><th>Efectivo declarado</th><th>Sobrante / faltante</th><th>Detalle</th></tr></thead><tbody>${data.closings.map(c=>`<tr><td>${esc(c.closing_date).slice(0,10)}</td><td><strong>${fmt(c.totals?.grandTotal)}</strong></td><td>${fmt(c.totals?.deliveryCosts||0)}</td><td><strong>${fmt(c.totals?.netAfterDeliveryCosts??c.totals?.grandTotal)}</strong></td><td>${fmt(c.cash_expected)}</td><td>${fmt(c.cash_declared)}</td><td>${num(c.difference)>=0?'<span class="status-pill">Sobrante</span>':'<span class="status-pill danger">Faltante</span>'} ${fmt(Math.abs(num(c.difference)))}</td><td>${Object.entries(c.totals?.payments||{}).map(([k,v])=>`${esc(k)} ${fmt(v)}`).join("<br>")}</td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state">No hay cierres guardados.</div>'}</div>`;
}
async function renderSettings(target) {
  const data=await api("/api/admin/settings");state.settings={...state.settings,...data.settings};const s=state.settings;
  target.innerHTML=pageIntro("Configuración general","Datos del colmado y valores que utiliza el catálogo público.")+
    `<div class="panel-card"><div class="panel-heading"><h3>Datos del negocio</h3></div><form id="settings-form"><div class="form-grid">
      <div class="field"><label>Nombre del colmado</label><input name="businessName" value="${esc(s.businessName)}" required></div>
      <div class="field"><label>RNC (opcional)</label><input name="rnc" value="${esc(s.rnc||"")}"></div>
      <div class="field"><label>Teléfono</label><input name="phone" value="${esc(s.phone||"")}"></div>
      <div class="field"><label>WhatsApp de pedidos</label><input name="whatsapp" value="${esc(s.whatsapp||"")}" placeholder="18090000000"></div>
      <div class="field"><label>Tarifa de delivery (RD$)</label><input name="deliveryFee" type="number" min="0" step=".01" value="${num(s.deliveryFee)}"></div>
      <div class="field"><label>ITBIS (%)</label><input name="itbisRate" type="number" min="0" max="100" step=".01" value="${num(s.itbisRate)}"></div>
      <div class="field full"><label>Dirección</label><input name="address" value="${esc(s.address||"")}"></div>
      <div class="field full"><label>Mensaje inicial de WhatsApp</label><textarea name="whatsappMessage" rows="2">${esc(s.whatsappMessage||"")}</textarea></div>
      <div class="field full"><div class="check-row"><label><input type="checkbox" name="itbisEnabled" ${s.itbisEnabled?"checked":""}> Aplicar ITBIS a las ventas</label></div></div>
    </div><div class="form-actions"><button class="button button-primary" type="submit">Guardar configuración</button></div></form></div>
    <div class="panel-card"><div class="panel-heading"><h3>Seguridad y persistencia</h3></div><p class="inline-note">La primera cuenta creada queda como administrador principal. Las cuentas de empleados usan permisos por área. Configura DATABASE_URL y SESSION_SECRET en el proveedor de alojamiento; utiliza una base PostgreSQL persistente y no compartas las credenciales.</p></div>`;
}
async function submitSettings(event) {
  event.preventDefault();const fd=new FormData(event.currentTarget);
  try {
    const result=await put("/api/admin/settings",{
      businessName:fd.get("businessName"),rnc:fd.get("rnc"),phone:fd.get("phone"),whatsapp:fd.get("whatsapp"),
      deliveryFee:fd.get("deliveryFee"),itbisRate:fd.get("itbisRate"),address:fd.get("address"),
      whatsappMessage:fd.get("whatsappMessage"),itbisEnabled:fd.get("itbisEnabled")==="on"
    });
    state.settings={...state.settings,...result.settings};await loadCatalog();toast("Configuración actualizada.");
  }catch(error){toast(error.message,true);}
}
async function submitInventory(event) {
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  const items=state.adminProducts.map(p=>({productId:p.id,countedStock:fd.get("count_"+p.id),reason:fd.get("reason_"+p.id)}));
  try {await post("/api/admin/inventory/counts",{notes:fd.get("notes"),items});await loadCatalog();await renderAdminView("inventario");toast("Toma de inventario guardada.");}
  catch(error){toast(error.message,true);}
}
async function submitEmployee(event) {
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
  const body={name:fd.get('name'),username:fd.get('username'),phone:fd.get('phone'),password:fd.get('password'),pin:fd.get('pin'),shift:fd.get('shift'),active:true,areas:$$('input[name="area"]:checked',form).map(x=>x.value)};
  try {
    if(state.employeeEditId) await put('/api/admin/employees/'+state.employeeEditId,body);
    else await post('/api/admin/employees',body);
    state.employeeEditId=null;await renderAdminView('empleados');toast('Datos del empleado guardados.');
  }catch(error){toast(error.message,true);}
}
async function submitClosing(event) {
  event.preventDefault();const fd=new FormData(event.currentTarget);
  try {
    const result=await post("/api/admin/closings",{date:fd.get("date"),cashDeclared:fd.get("cashDeclared")});
    const c=result.closing;
    toast("Cuadre guardado. Diferencia: "+fmt(c.difference));
    await renderAdminView("cuadre");
  }catch(error){toast(error.message,true);}
}
async function logout() {
  try {await post("/api/logout",{});}catch{}
  state.user=null;showView("public");toast("Sesión cerrada.");
}
function goPublic() {showView("public");}
async function init() {
  try {await loadCatalog();}catch(error){$("#catalog-status").textContent="No se pudo conectar al servidor. Verifica la configuración de la base de datos.";}
  try {await loadAdminSession();}catch{showView("public");}
}

document.addEventListener("click",async event=>{
  const target=event.target.closest("button");if(!target)return;
  if(target.id==="admin-open") return openAuth();
  if(target.id==="cart-open") return startCheckout();
  if(target.id==="auth-back") return goPublic();
  if(target.id==="logout-button") return logout();
  if(target.id==="go-store"||target.id==="admin-brand") return goPublic();
  if(target.dataset.category){state.category=target.dataset.category;renderCategories();renderCatalog();return;}
  if(target.dataset.addProduct){
    const card=target.closest(".product-card");
    addToCart(target.dataset.addProduct,$(".catalog-mode",card).value,$(".catalog-qty",card).value);return;
  }
  if(target.dataset.removeCart!==undefined){state.cart.splice(Number(target.dataset.removeCart),1);renderCartCount();renderCart();return;}
  if(target.dataset.closeModal){closeModal(target.dataset.closeModal);return;}
  if(target.id==="receipt-print"){window.print();return;}
  if(target.dataset.adminView){return renderAdminView(target.dataset.adminView);}
  if(target.dataset.editProduct){state.productEditId=Number(target.dataset.editProduct);return renderAdminView("productos");}
  if(target.dataset.cancelEdit!==undefined){state.productEditId=null;return renderAdminView("productos");}
  if(target.dataset.disableProduct){
    if(!confirm("¿Desactivar este producto del catálogo?"))return;
    try{await api("/api/admin/products/"+target.dataset.disableProduct,{method:"DELETE"});await loadCatalog();await renderAdminView("productos");toast("Producto desactivado.");}catch(error){toast(error.message,true);}return;
  }
  if(target.dataset.saveDelivery)return saveOrderDelivery(target.dataset.saveDelivery);
  if(target.id==="pos-add")return addPOSProduct();
  if(target.dataset.posRemove!==undefined){state.posItems.splice(Number(target.dataset.posRemove),1);return renderPOSLines();}
  if(target.id==="pos-save")return saveInvoice();
  if(target.dataset.editEmployee){state.employeeEditId=Number(target.dataset.editEmployee);return renderAdminView("empleados");}
  if(target.dataset.toggleEmployee){
    const employee=state.employees.find(e=>Number(e.id)===Number(target.dataset.toggleEmployee));
    try{await put("/api/admin/employees/"+employee.id,{name:employee.name,phone:employee.phone,areas:employee.areas,shift:employee.shift,active:!employee.active});await renderAdminView("empleados");toast("Estado de empleado actualizado.");}
    catch(error){toast(error.message,true);}return;
  }
});
document.addEventListener("change",async event=>{
  if(event.target.matches(".catalog-mode")) {
    const card=event.target.closest(".product-card"),product=state.products.find(p=>Number(p.id)===Number(card.dataset.productId));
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
    if(product){$("#pos-mode").innerHTML=(product.modes||[]).map(mode=>`<option value="${mode}">${esc(modeLabel(product,mode))}</option>`).join("");}
  }
  if(event.target.matches("[data-pos-qty]")) {
    const index=Number(event.target.dataset.posQty),qty=num(event.target.value);
    if(qty>0)state.posItems[index].qty=qty;renderPOSLines();
  }
  if(event.target.matches("#pos-payment")) {
    $("#pos-cash").disabled=event.target.value!=="Efectivo";
  }
});
document.addEventListener("input",event=>{
  if(event.target.id==="product-search"){state.search=event.target.value;renderCatalog();}
  if(event.target.id==="pos-discount"||event.target.id==="pos-cash")renderPOSLines();
});
document.addEventListener("submit",event=>{
  if(event.target.id==="auth-form")return submitAuth(event);
  if(event.target.id==="checkout-form")return sendOrder(event);
  if(event.target.id==="product-form")return saveProduct(event);
  if(event.target.id==="inventory-form")return submitInventory(event);
  if(event.target.id==="employee-form")return submitEmployee(event);
  if(event.target.id==="closing-form")return submitClosing(event);
  if(event.target.id==="settings-form")return submitSettings(event);
});
document.addEventListener("click",event=>{
  if(event.target.classList.contains("modal-backdrop"))closeModal(event.target.id);
});
init();
