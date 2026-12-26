const assert = require("node:assert/strict");

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
const unique = Date.now().toString(36);
const slugA = "prueba-a-" + unique;
const slugB = "prueba-b-" + unique;

async function call(path, {method="GET",body,cookie,expected=200}={}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(body ? {"content-type":"application/json"} : {}),
      ...(cookie ? {cookie} : {})
    },
    ...(body ? {body:JSON.stringify(body)} : {})
  });
  let data = {};
  try { data = await response.json(); } catch {}
  assert.equal(response.status, expected,
    method + " " + path + " expected HTTP " + expected + " but received " + response.status + ": " + JSON.stringify(data));
  return {response,data};
}

async function register(slug,label) {
  const {response,data}=await call("/api/register",{
    method:"POST",expected:201,
    body:{
      businessName:"Colmado de prueba "+label,
      businessSlug:slug,
      ownerName:"Administrador "+label,
      username:"admin_"+label.toLowerCase(),
      email:"admin_"+label.toLowerCase()+"@example.test",
      password:"Prueba-segura-2026!"
    }
  });
  const setCookie=response.headers.get("set-cookie")||"";
  const cookie=setCookie.split(";")[0];
  assert.ok(cookie.startsWith("colmado_session="),"registration must establish tenant-bound session");
  assert.equal(data.business.slug,slug);
  assert.equal(data.business.catalogUrl,"/catalogo/"+slug);
  return cookie;
}

(async()=>{
  await call("/api/health");
  const cookieA=await register(slugA,"A");
  const cookieB=await register(slugB,"B");

  const [productsA,productsB]=await Promise.all([
    call("/api/admin/products",{cookie:cookieA}),
    call("/api/admin/products",{cookie:cookieB})
  ]);
  assert.ok(productsA.data.products.length>=900,"tenant A receives the catalog base");
  assert.equal(productsA.data.products.length,productsB.data.products.length,"both tenants receive independent catalog copies");

  const referenceFields=["catalog_key","name","category","image_url","image_source","image_license","modes","price_lb","price_detail","price_unit","stock","low_stock","active"];
  const projectCatalog=products=>products.filter(item=>item.catalog_key).map(item=>{
    const copy={};for(const key of referenceFields)copy[key]=item[key];
    return copy;
  }).sort((a,b)=>String(a.catalog_key).localeCompare(String(b.catalog_key)));
  assert.deepEqual(projectCatalog(productsA.data.products),projectCatalog(productsB.data.products),
    "each colmado must receive the base catalog with its original statuses, demo stock, prices, modes, and images");

  const productBody=(name,sku)=>({
    name,category:"Abarrotes y Granos",sku,description:"Artículo de prueba de aislamiento",
    image_url:"",modes:["unit"],price_unit:50,price_lb:0,price_detail:0,
    cost_price:0,cost_lb:0,cost_detail:0,cost_unit:20,
    detail_label:"Porción",unit_label:"Unidad",
    amount_min:10,amount_increment:5,amount_base_unit:"lb",
    stock:10,low_stock:1,active:true,offer_price:null,offer_start:null,offer_end:null
  });
  const createdA=await call("/api/admin/products",{method:"POST",cookie:cookieA,expected:201,body:productBody("Producto privado A","ISO-A-"+unique)});
  const createdB=await call("/api/admin/products",{method:"POST",cookie:cookieB,expected:201,body:productBody("Producto privado B","ISO-B-"+unique)});
  const idA=createdA.data.product.id,idB=createdB.data.product.id;

  const aProducts=(await call("/api/admin/products",{cookie:cookieA})).data.products;
  const bProducts=(await call("/api/admin/products",{cookie:cookieB})).data.products;
  assert.ok(aProducts.some(p=>p.id===idA));
  assert.ok(!aProducts.some(p=>p.id===idB),"tenant A must not see tenant B products");
  assert.ok(bProducts.some(p=>p.id===idB));
  assert.ok(!bProducts.some(p=>p.id===idA),"tenant B must not see tenant A products");

  await call("/api/admin/products/"+idA+"/availability",{method:"PATCH",cookie:cookieA,body:{active:false}});
  assert.equal((await call("/api/admin/products",{cookie:cookieA})).data.products.find(p=>p.id===idA).active,false,
    "tenant A can deactivate its own product with the existing control");
  await call("/api/admin/products/"+idA+"/availability",{method:"PATCH",cookie:cookieA,body:{active:true}});
  assert.equal((await call("/api/admin/products",{cookie:cookieA})).data.products.find(p=>p.id===idA).active,true,
    "tenant A can reactivate its own product with the existing control");

  await call("/api/admin/products/"+idB,{method:"DELETE",cookie:cookieA,expected:404});
  assert.equal((await call("/api/admin/products",{cookie:cookieB})).data.products.find(p=>p.id===idB).active,true,
    "tenant A must not deactivate tenant B product");

  await call("/api/admin/settings",{method:"PUT",cookie:cookieA,body:{
    businessName:"Colmado A actualizado",catalogPublished:true,logoUrl:"data:image/png;base64,aGVsbG8="
  }});
  const settingsA=(await call("/api/admin/settings",{cookie:cookieA})).data.settings;
  const settingsB=(await call("/api/admin/settings",{cookie:cookieB})).data.settings;
  assert.equal(settingsA.businessName,"Colmado A actualizado");
  assert.equal(settingsB.businessName,"Colmado de prueba B","business settings must remain independent");
  assert.ok(settingsA.logoUrl.startsWith("data:image/png;base64,"),"the owner can save the colmado logo");
  assert.equal(settingsB.logoUrl||"","", "the logo must not leak to another colmado");

  await call("/api/admin/invoices",{method:"POST",cookie:cookieA,expected:201,body:{
    customerName:"Prueba A",discount:0,paymentMethod:"Efectivo",cashReceived:100,
    items:[{productId:idA,mode:"unit",qty:1}]
  }});
  assert.equal((await call("/api/admin/invoices",{cookie:cookieB})).data.invoices.length,0,
    "invoices must be tenant isolated");

  await call("/api/public/orders/"+slugA,{method:"POST",expected:201,body:{
    customerName:"Cliente A",customerPhone:"8095550101",address:"Calle de prueba 123",sector:"Centro",
    note:"",paymentMethod:"Efectivo",items:[{productId:idA,mode:"unit",qty:1}]
  }});
  assert.equal((await call("/api/admin/orders",{cookie:cookieA})).data.orders.length,1);
  assert.equal((await call("/api/admin/orders",{cookie:cookieB})).data.orders.length,0,
    "orders must be tenant isolated");

  await call("/api/admin/inventory/counts",{method:"POST",cookie:cookieA,expected:201,body:{
    notes:"Prueba de aislamiento",items:[{productId:idA,countedStock:8,reason:"Prueba"}]
  }});
  assert.equal((await call("/api/admin/inventory/counts",{cookie:cookieB})).data.counts.length,0,
    "inventory counts must be tenant isolated");

  await call("/api/admin/closings",{method:"POST",cookie:cookieA,expected:201,body:{cashDeclared:0}});
  assert.equal((await call("/api/admin/closings",{cookie:cookieB})).data.closings.length,0,
    "cash closings must be tenant isolated");

  const publicA=await call("/api/public/catalog/"+slugA);
  assert.ok(publicA.data.products.some(p=>p.id===idA));
  await call("/api/public/catalog/"+slugB,{expected:404});
  const ownerPreviewB=await call("/api/public/catalog/"+slugB,{cookie:cookieB});
  assert.ok(ownerPreviewB.data.products.some(p=>p.id===idB),"owner can preview its own unpublished catalog");
  await call("/api/public/catalog/"+slugB,{cookie:cookieA,expected:404});

  const staffEmail="staff_"+unique+"@example.test";
  const employee=await call("/api/admin/employees",{method:"POST",cookie:cookieA,expected:201,body:{
    username:"staff_"+unique,email:staffEmail,name:"Empleado A",
    phone:"8095550102",password:"Clave-segura-2026!",pin:"",areas:["productos"],shift:"Mañana"
  }});
  assert.equal(employee.data.employee.business_id,undefined,"tenant id is not exposed in employee response");
  const employeesB=(await call("/api/admin/employees",{cookie:cookieB})).data.employees;
  assert.ok(!employeesB.some(item=>item.email===staffEmail),"tenant B must not see tenant A employee");

  console.log("PASS: two independent colmados; products, settings, invoices, orders, inventory, employees, and closings are isolated.");
})().catch(error=>{console.error(error);process.exitCode=1;});
