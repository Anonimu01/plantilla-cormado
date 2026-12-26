const $=s=>document.querySelector(s);
function toast(message,error=false){const el=$("#toast");el.textContent=message;el.classList.toggle("error",error);el.classList.add("show");}
function makeSlug(value){return String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,60);}
async function readLogo(file){
  if(!file)return "";
  if(!["image/png","image/jpeg","image/webp"].includes(file.type))throw new Error("El logo debe ser PNG, JPG o WebP.");
  if(file.size>700*1024)throw new Error("El logo no puede superar 700 KB.");
  return await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error("No se pudo leer el logo."));reader.readAsDataURL(file);});
}
const businessName=$('input[name="businessName"]'),slugInput=$('input[name="businessSlug"]');
businessName.addEventListener("input",()=>{if(!slugInput.dataset.edited)slugInput.value=makeSlug(businessName.value);});
slugInput.addEventListener("input",()=>{slugInput.dataset.edited="true";slugInput.value=makeSlug(slugInput.value);});
$("#register-form").addEventListener("submit",async event=>{
 event.preventDefault();const form=event.currentTarget,fd=new FormData(form),button=$("#register-submit");button.disabled=true;
 try{
  const logoUrl=await readLogo(form.elements.logo_file.files[0]);
  const response=await fetch("/api/register",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({businessName:fd.get("businessName"),businessSlug:fd.get("businessSlug"),ownerName:fd.get("ownerName"),username:fd.get("username"),email:fd.get("email"),password:fd.get("password"),logoUrl})});
  let data={};try{data=await response.json();}catch{}
  if(!response.ok)throw new Error(data.error||"No se pudo crear el colmado.");
  window.location.replace("/admin/panel");
 }catch(error){toast(error.message,true);button.disabled=false;}
});