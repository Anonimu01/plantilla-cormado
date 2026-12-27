const $=s=>document.querySelector(s);
async function api(url,options={}) {
  const response=await fetch(url,{credentials:"same-origin",...options,headers:{"Content-Type":"application/json",...(options.headers||{})}});
  let data={};try{data=await response.json();}catch{}
  if(!response.ok)throw new Error(data.error||"No se pudo completar la operación.");
  return data;
}
const post=(url,body)=>api(url,{method:"POST",body:JSON.stringify(body)});
const accessMatch=window.location.pathname.match(/^\/acceso\/([^/]+)/);
const businessSlug=accessMatch?decodeURIComponent(accessMatch[1]):"";
function toast(message,error=false){
  const el=$("#toast");el.textContent=message;el.classList.toggle("error",error);el.classList.add("show");
  clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove("show"),3200);
}
async function prepareLogin(){
  try{await api("/api/admin/me");window.location.replace("/admin/panel");}
  catch{}
}
$("#auth-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const form=new FormData(event.currentTarget);
  try{
    await post("/api/login",{
      username:form.get("username"),email:form.get("username"),businessSlug,
      password:form.get("password"),pin:form.get("pin")
    });
    window.location.replace("/admin/panel");
  }catch(error){toast(error.message,true);}
});
prepareLogin();
