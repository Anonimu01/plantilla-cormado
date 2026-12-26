const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const CATEGORIES = [
  "Abarrotes y Granos","Enlatados y Conservas","Carnes y Embutidos",
  "Frutas, Víveres y Vegetales","Lácteos y Huevos","Panadería y Desayuno",
  "Bebidas y Refrescos","Cervezas","Snacks y Dulces","Congelados y Helados",
  "Limpieza y Hogar","Cuidado Personal y Bebé","Ofertas y Combos"
];
const CATEGORY_ICONS = {
  "Abarrotes y Granos":"🌾","Enlatados y Conservas":"🥫","Carnes y Embutidos":"🥩",
  "Frutas, Víveres y Vegetales":"🥑","Lácteos y Huevos":"🥛","Panadería y Desayuno":"🥖",
  "Bebidas y Refrescos":"🥤","Cervezas":"🍺","Snacks y Dulces":"🍪",
  "Congelados y Helados":"🧊","Limpieza y Hogar":"🧼","Cuidado Personal y Bebé":"🧴",
  "Ofertas y Combos":"🧺"
};
const state = {
  products:[],
  settings:{businessName:"Mi Colmado",deliveryFee:0,itbisEnabled:false,itbisRate:18},
  category:"Todos",search:"",cart:[],selectedProduct:null,selectedFamilyKey:null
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
  return mode==="lb"?"Por libra":mode==="amount"?"Por monto (RD$)":mode==="detail"?(product.detail_label||"Porción"):(product.unit_label||"Unidad");
}
function quantityOptions(mode,stock,selected=1) {
  const candidates=mode==="amount"?[10,20,50,100,200]:mode==="lb"?[0.25,0.5,1,1.5,2,3,5,10]:mode==="detail"?[1,2,3,5,10,20]:[1,2,3,4,5,6,12];
  const values=mode==="amount"?candidates:candidates.filter(value=>value<=num(stock));
  if(selected>0&&(mode==="amount"||selected<=num(stock))&&!values.includes(num(selected)))values.push(num(selected));
  if(!values.length&&num(stock)>0&&mode!=="amount")values.push(num(stock));
  values.sort((a,b)=>a-b);
  return values.map(value=>'<option value="'+value+'" '+(num(value)===num(selected)?"selected":"")+'>'+value+(mode==="lb"?(value===1?" libra":" libras"):"")+'</option>').join("");
}
function publicModes(product) {
  return (product.modes||["unit"]).map(mode=>`<option value="${esc(mode)}">${esc(modeLabel(product,mode))} · ${mode==="amount"?fmt(productPrice(product,"lb"))+" por libra":fmt(productPrice(product,mode))}</option>`).join("");
}
async function loadCatalog() {
  const previousControls=new Map($$(".family-card").map(card=>[
    card.dataset.familyKey,
    {variant:$(".family-variant",card)?.value,mode:$(".catalog-mode",card)?.value,qty:$(".catalog-qty",card)?.value}
  ]));
  const data=await api("/api/public/catalog?preview=true");
  state.products=data.products||[];
  state.settings={...state.settings,...data.settings};
  $("#alcohol-legal-note").hidden=!state.products.some(product=>product.category==="Cervezas");
  $("#brand-name").textContent=state.settings.businessName||"Mi Colmado";
  $("#footer-name").textContent=state.settings.businessName||"Mi Colmado";
  $("#header-phone").hidden=!state.settings.phone;
  $("#header-phone").textContent=state.settings.phone||"";
  $("#header-phone").href=state.settings.phone?"tel:"+state.settings.phone.replace(/[^\\d+]/g,""):"#";
  $("#footer-address").textContent=state.settings.address||"";
  $("#footer-contact").textContent=state.settings.phone?"Tel. "+state.settings.phone:"";
  document.title=(state.settings.businessName||"Mi Colmado")+" | Catálogo";
  renderCategories();
  renderCatalog();
  for(const card of $$(".family-card")){
    const previous=previousControls.get(card.dataset.familyKey);
    if(!previous)continue;
    const variant=$(".family-variant",card),mode=$(".catalog-mode",card),quantity=$(".catalog-qty",card);
    if(variant&&[...variant.options].some(option=>option.value===previous.variant))variant.value=previous.variant;
    refreshFamilyCard(card);
    if(mode&&[...mode.options].some(option=>option.value===previous.mode))mode.value=previous.mode;
    if(quantity&&previous.qty)quantity.value=previous.qty;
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
function imageMarkup(product) {
  if(product.image_url) return '<img src="'+esc(product.image_url)+'" alt="'+esc(product.name)+'" loading="lazy" referrerpolicy="no-referrer">';
  return '<div class="catalog-image-missing"><span>'+(CATEGORY_ICONS[product.category]||"🛍️")+'</span><small>Foto por incorporar</small></div>';
}
function currentFamilyProduct(card) {
  const id=Number($(".family-variant",card)?.value||card.dataset.defaultProductId);
  return state.products.find(p=>Number(p.id)===id)||null;
}
function renderFamilyCard(family) {
  const first=family.items.find(item=>item.image_url)||family.items[0];
  const variantOptions=family.items.map(item=>'<option value="'+item.id+'" '+(Number(item.id)===Number(first.id)?"selected":"")+'>'+esc(item.variant_label||item.unit_label||item.name)+'</option>').join("");
  const mode=first.modes?.[0]||"unit";
  const price=productPrice(first,mode);
  const available=first.active===true&&price>0&&num(first.stock)>0;
  const stockText=first.active!==true?"No disponible":num(first.stock)<=0?"Agotado":"Disponible · "+num(first.stock)+" "+(first.unit_label||"unidades");
  const imageSource=first.image_source?'<a class="image-source-link" href="'+esc(first.image_source)+'" target="_blank" rel="noopener noreferrer">Fuente de imagen</a>':"";
  return '<article class="product-card family-card" data-family-key="'+esc(family.key)+'" data-default-product-id="'+first.id+'" tabindex="0" role="group">'+
    '<button type="button" class="family-photo-button" data-open-family="'+esc(family.key)+'" aria-label="Ver '+esc(family.name)+'"><div class="product-photo">'+imageMarkup(first)+'</div></button>'+
    '<div class="product-content"><span class="product-category">'+esc(family.category)+'</span><h3>'+esc(family.name)+'</h3>'+
    '<div class="variant-caption">'+esc(first.variant_label||first.unit_label||first.name)+'</div>'+
    '<label class="variant-picker-label">Marca / tamaño / presentación<select class="family-variant" aria-label="Elegir presentación">'+variantOptions+'</select></label>'+
    '<div class="product-description">'+esc(first.description||"Producto del catálogo del colmado.")+'</div>'+
    '<div class="price-line"><strong class="price-current">'+fmt(price)+'</strong></div>'+
    '<div class="stock-line '+(available?"":"out")+'">'+stockText+'</div>'+
    '<div class="product-controls"><select class="catalog-mode" aria-label="Forma de venta">'+publicModes(first)+'</select>'+
    '<select class="catalog-qty" aria-label="Cantidad">'+quantityOptions(mode,first.stock,1)+'</select>'+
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
  const available=product.active===true&&price>0&&num(product.stock)>0;
  const stock=$(".stock-line",card);
  stock.textContent=product.active!==true?"No disponible":num(product.stock)<=0?"Agotado":"Disponible · "+num(product.stock)+" "+(product.unit_label||"unidades");
  stock.classList.toggle("out",!available);
  const quantity=$(".catalog-qty",card);
  quantity.innerHTML=quantityOptions(modeSelect.value||product.modes?.[0]||"unit",product.stock,num(quantity.value)||1);
  const add=$("[data-add-product]",card);
  add.dataset.addProduct=product.id;
  add.setAttribute("aria-label","Agregar "+product.name);
  add.disabled=!available;
}
function renderCatalog() {
  const term=state.search.toLowerCase();
  const families=getCatalogFamilies().filter(family=>{
    const matchesCat=state.category==="Todos"||family.category===state.category;
    const haystack=(family.name+" "+family.category+" "+family.items.map(p=>p.name+" "+p.variant_label+" "+p.description).join(" ")).toLowerCase();
    return matchesCat&&(!term||haystack.includes(term));
  });
  const productCount=families.reduce((sum,family)=>sum+family.items.length,0);
  $("#catalog-status").textContent=productCount
    ? productCount+" presentaciones disponibles en "+families.length+" familias. Selecciona la marca y el tamaño antes de agregar."
    : "No encontramos productos con esa búsqueda.";
  $("#product-grid").innerHTML=families.map(renderFamilyCard).join("");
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
  const modes=(product.modes||["unit"]).map(mode=>'<option value="'+esc(mode)+'">'+esc(modeLabel(product,mode))+" · "+(mode==="amount"?fmt(productPrice(product,"lb"))+" por libra":fmt(productPrice(product,mode)))+"</option>").join("");
  const photo=product.image_url?'<img src="'+esc(product.image_url)+'" alt="'+esc(product.name)+'" referrerpolicy="no-referrer">':'<div class="catalog-image-missing detail-missing"><span>'+(CATEGORY_ICONS[product.category]||"🛍️")+'</span><small>Foto por incorporar</small></div>';
  const source=product.image_source?'<a class="image-source-link" href="'+esc(product.image_source)+'" target="_blank" rel="noopener noreferrer">Ver fuente de imagen</a>':"";
  const mode=product.modes?.[0]||"unit";
  const price=productPrice(product,mode);
  const available=product.active===true&&price>0&&num(product.stock)>0;
  $("#product-detail-content").innerHTML=
    '<div class="detail-photo">'+photo+'</div><div class="detail-info"><span class="product-category">'+esc(product.category)+'</span>'+
    '<h2>'+esc(family.name)+'</h2><p>'+esc(product.description||"Producto del colmado.")+'</p>'+
    '<label>Marca / tamaño / presentación<select id="detail-variant">'+variants+'</select></label>'+
    '<label>Forma de venta<select id="detail-mode">'+modes+'</select></label>'+
    '<label>Cantidad<select id="detail-qty">'+quantityOptions(mode,product.stock,num(quantityValue)||1)+'</select></label>'+
    '<strong id="detail-price">'+fmt(price)+'</strong>'+
    '<span id="detail-stock" class="detail-stock">'+(available?"Disponible · "+num(product.stock)+" "+esc(product.unit_label||"unidades"):"No disponible")+'</span>'+
    source+
    '<button class="button button-primary button-wide" type="button" id="detail-add" '+(available?"":"disabled")+'>Agregar al carrito</button></div>';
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
  const product=state.products.find(p=>Number(p.id)===Number(productId));
  if(!product||product.active!==true||productPrice(product,mode)<=0) return toast("Este producto todavía no está disponible.",true);
  if(num(product.stock)<=0) return toast("Este producto está agotado.",true);
  const requested=num(qty);
  const amount=mode==="amount"?Math.round((requested/productPrice(product,"lb"))*1000)/1000:requested;
  if(requested<=0||amount>num(product.stock)) return toast("Revisa el monto o la cantidad disponible.",true);
  const existing=state.cart.find(item=>cartItemKey(item)===String(product.id)+":"+mode);
  const nextQty=(existing?.qty||0)+amount;
  if(nextQty>num(product.stock)) return toast("No hay suficiente existencia para esa cantidad.",true);
  if(existing){existing.qty=nextQty;if(mode==="amount")existing.amount=moneySafe(num(existing.amount)+requested);}
  else state.cart.push({
    productId:product.id,name:product.name,familyName:product.family_name||product.name,
    variantLabel:product.variant_label||product.unit_label,image_url:product.image_url||"",
    imageSource:product.image_source||"",mode,
    label:mode==="lb"||mode==="amount"?"lb":mode==="detail"?product.detail_label:product.unit_label,
    qty:amount,amount:mode==="amount"?Math.round(requested*100)/100:null,unitPrice:productPrice(product,mode)
  });
  renderCartCount();
  toast("Producto agregado al carrito.");
}
function cartTotals() {
  const subtotal=state.cart.reduce((sum,item)=>sum+(item.mode==="amount"?num(item.amount):item.qty*item.unitPrice),0);
  const itbis=state.settings.itbisEnabled?subtotal*num(state.settings.itbisRate)/100:0;
  const delivery=num(state.settings.deliveryFee);
  return {subtotal,itbis,delivery,total:subtotal+itbis+delivery};
}
function renderCartCount() {$("#cart-count").textContent=state.cart.reduce((sum,item)=>sum+(item.mode==="amount"?1:item.qty),0);}
function openModal(id) {$("#"+id).hidden=false;document.body.style.overflow="hidden";}
function closeModal(id) {$("#"+id).hidden=true;document.body.style.overflow="";}
function renderCart() {
  $("#cart-items").innerHTML=state.cart.length?state.cart.map((item,index)=>`<div class="cart-item"><div class="cart-item-main">${item.image_url?`<img src="${esc(item.image_url)}" alt="${esc(item.name)}">`:`<span class="cart-item-placeholder">🛍️</span>`}<span><strong>${esc(item.familyName||item.name)}</strong><small>${esc(item.variantLabel||item.name)} · ${item.mode==="amount"?"Compra por "+fmt(item.amount):item.qty+" "+esc(item.label)+" × "+fmt(item.unitPrice)+" c/u"}</small></span></div><div><strong>${fmt(item.mode==="amount"?item.amount:item.qty*item.unitPrice)}</strong><br><button type="button" data-remove-cart="${index}">Quitar</button></div></div>`).join(""):'<div class="empty-state"><strong>Tu carrito está vacío</strong>Agrega productos del catálogo para continuar.</div>';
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
}
async function sendOrder(event) {
  event.preventDefault();
  if(!state.cart.length) return toast("Agrega productos antes de enviar.",true);
  const containsAlcohol=state.cart.some(item=>state.products.find(product=>Number(product.id)===Number(item.productId))?.category==="Cervezas");
  if(containsAlcohol&&!$("#age-confirmed").checked) return toast("Debes confirmar que tienes 18 años o más para solicitar cerveza.",true);
  const popup=window.open("about:blank","_blank");
  try {
    const form=new FormData(event.currentTarget);
    const body={
      customerName:form.get("customerName"),customerPhone:form.get("customerPhone"),
      address:form.get("address"),sector:form.get("sector"),note:form.get("note"),
      paymentMethod:form.get("paymentMethod"),
      ageConfirmed:$("#age-confirmed").checked,
      items:state.cart.map(item=>({productId:item.productId,mode:item.mode,qty:item.qty,amount:item.amount}))
    };
    const result=await post("/api/public/orders",body);
    state.cart=[];renderCartCount();renderCart();closeModal("cart-modal");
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
  if(target.dataset.category){state.category=target.dataset.category;renderCategories();renderCatalog();return;}
  if(target.dataset.openFamily){const card=target.closest(".family-card"),selected=card&&currentFamilyProduct(card);if(selected)openProduct(selected.id);return;}
  if(target.id==="detail-add"){const p=state.products.find(item=>Number(item.id)===Number($("#detail-variant").value));if(p)addToCart(p.id,$("#detail-mode").value,$("#detail-qty").value);closeModal("product-detail-modal");return;}
  if(target.dataset.addProduct){
    const card=target.closest(".product-card");
    addToCart(target.dataset.addProduct,$(".catalog-mode",card).value,$(".catalog-qty",card).value);return;
  }
  if(target.dataset.removeCart!==undefined){state.cart.splice(Number(target.dataset.removeCart),1);renderCartCount();renderCart();return;}
  if(target.dataset.closeModal){closeModal(target.dataset.closeModal);return;}
});
document.addEventListener("change",event=>{
  if(event.target.id==="detail-variant"){updateProductDetailVariant();return;}
  if(event.target.id==="detail-mode"){
    const product=state.products.find(item=>Number(item.id)===Number($("#detail-variant").value));
    if(product){$("#detail-price").textContent=fmt(productPrice(product,event.target.value));$("#detail-qty").innerHTML=quantityOptions(event.target.value,product.stock,1);}
    return;
  }
  if(event.target.matches(".family-variant")){
    refreshFamilyCard(event.target.closest(".family-card"));return;
  }
  if(event.target.matches(".catalog-mode")){
    const card=event.target.closest(".family-card"),product=currentFamilyProduct(card);
    if(product){$(".price-current",card).textContent=fmt(productPrice(product,event.target.value));const quantity=$(".catalog-qty",card);quantity.innerHTML=quantityOptions(event.target.value,product.stock,1);}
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
loadCatalog().catch(error=>{
  const status=$("#catalog-status");
  if(status)status.textContent="No se pudo cargar el catálogo: "+(error?.message||"error desconocido")+". Revisa que el servidor esté iniciado y vuelve a cargar la página.";
});
setInterval(()=>{
  if(document.visibilityState==="visible") loadCatalog().catch(()=>{});
},15000);
