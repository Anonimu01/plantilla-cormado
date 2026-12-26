const $=s=>document.querySelector(s);
async function api(url,options={}) {
  const response=await fetch(url,{credentials:"same-origin",...options,headers:{"Content-Type":"application/json",...(options.headers||{})}});
  let data={};try{data=await response.json();}catch{}
  if(!response.ok)throw new Error(data.error||"No se pudo completar la operación.");
  return data;
}
const post=(url,body)=>api(url,{method:"POST",body:JSON.stringify(body)});
function toast(message,error=false){
  const el=$("#toast");el.textContent=message;el.classList.toggle("error",error);el.classList.add("show");
  clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove("show"),3200);
}
async function prepareLogin(){
  try{
    const pathParts=window.location.pathname.split("/").filter(Boolean);
    const routeSlug=pathParts[0]==="acceso"?pathParts[1]:null;
    const status=await api("/api/setup/status"+(routeSlug?"?businessSlug="+encodeURIComponent(routeSlug):""));
    const setup=Boolean(status.needsSetup);
    $("#auth-title").textContent=setup?"Crear administrador del colmado":"Acceso administrativo";
    $("#auth-description").textContent=setup?"Esta cuenta administrará únicamente este colmado.":"Ingresa con tus credenciales para administrar tu colmado.";
    $("#auth-name-wrap").hidden=!setup;
    $("#auth-name-wrap").querySelector("input").required=setup;
    $("#setup-hint").hidden=!setup;
    $("#auth-submit").textContent=setup?"Crear administrador":"Entrar al panel";
    $("#auth-form").dataset.setup=String(setup);
    if(!setup){
      try{await api("/api/admin/me");window.location.replace("/admin/panel");}
      catch{}
    }
  }catch(error){toast(error.message,true);}
}
$("#auth-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const form=new FormData(event.currentTarget);
  const setup=event.currentTarget.dataset.setup==="true";
  const password=String(form.get("password")||"");
  if(setup&&password.length<10){toast("La contraseña debe tener al menos 10 caracteres.",true);return;}
  try{
    const pathParts=window.location.pathname.split("/").filter(Boolean);
    const businessSlug=pathParts[0]==="acceso"?pathParts[1]:null;
    await post(setup?"/api/setup":"/api/login",{
      name:form.get("name"),username:form.get("username"),email:form.get("username"),password,pin:form.get("pin"),businessSlug
    });
    window.location.replace("/admin/panel");
  }catch(error){toast(error.message,true);}
});
prepareLogin();
