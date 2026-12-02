const form=document.getElementById('login'),status=document.getElementById('status');
const restoreButton=document.getElementById('restore-local'),restoreFile=document.getElementById('restore-local-file');
restoreButton?.addEventListener('click',()=>restoreFile.click());
restoreFile?.addEventListener('change',async()=>{
  const [file]=restoreFile.files;
  if(!file)return;
  restoreButton.disabled=true;
  status.textContent='正在恢复本机备份…';
  try{
    const {restoreLocalProject}=await import('./local-project-archive.mjs');
    await restoreLocalProject(file);
    location.replace('/');
  }catch(error){status.textContent=error.message;}
  finally{restoreButton.disabled=false;restoreFile.value='';}
});
form.addEventListener('submit',async e=>{e.preventDefault();const button=form.querySelector('button');button.disabled=true;status.textContent='正在登录…';try{const r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:form.password.value})});const data=await r.json();if(!r.ok)throw Error(data.error||'登录失败。');form.password.value='';location.replace('/');}catch(e){status.textContent=e.message==='Failed to fetch'?'无法连接服务器，请检查网络。':e.message;button.disabled=false;}});
