import {saveMerged} from './project-merge.mjs';
import {chooseVersions} from './version-dialog.mjs';
import {manualAssets} from './manual-assets.mjs';
const bases=new Map();
// Browser transport for the existing desktop UI. No credentials are returned by the server.
document.documentElement.classList.add('keeper-web');
let csrf='',project=null,pdfScope=null,draftScope=null,eventSource;
const localMode=window.__keeperLocalFirst===true;
async function authorize(){if(!csrf)csrf=(await(await request('/api/session')).json()).csrf;}
const revisions=new Map(),pageRevisions=new Map(),listeners=new Set();
const tabId=sessionStorage.getItem('keeper-tab')||crypto.randomUUID();sessionStorage.setItem('keeper-tab',tabId);
let dbPromise,localQueue=Promise.resolve();
function db(){return dbPromise??=new Promise((resolve,reject)=>{const r=indexedDB.open('keeper-web-recovery',1);r.onupgradeneeded=()=>r.result.createObjectStore('drafts',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(Error('浏览器无法保存未同步草稿。'));});}
async function local(method,value){const d=await db();return new Promise((resolve,reject)=>{const tx=d.transaction('drafts',method==='getAll'?'readonly':'readwrite'),r=tx.objectStore('drafts')[method](value);tx.oncomplete=()=>resolve(r.result);tx.onerror=()=>reject(tx.error);});}
const localSerial=fn=>{const r=localQueue.then(fn);localQueue=r.catch(()=>{});return r;};
async function request(url,options={},retryCsrf=true){
  let r;try{r=await fetch(url,{...options,credentials:'same-origin',headers:{...(options.method==='POST'?{'X-CSRF-Token':csrf}:{}),...options.headers}});}catch{throw Error('网络连接中断，修改暂未同步。请保留此页面，恢复连接后重试。');}
  if(!r.ok){
    if(r.status===401)csrf='';
    const e=await r.json().catch(()=>({}));
    if(retryCsrf&&options.method==='POST'&&r.status===403&&e.code==='CSRF'){
      csrf='';await authorize();
      return request(url,options,false);
    }
    throw Object.assign(Error(e.error||'操作未完成。'),{status:r.status,code:e.code});
  }
  return r;
}
async function rpc(name,...args){return (await (await request('/api/rpc/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)})).json()).result;}
function activate(result){project=result.state._projectId;bases.set(project,structuredClone(result.state));revisions.set(project,result.revision);localStorage.setItem('keeper-web-project',project);pdfScope=result.state._pdfScope||project;draftScope=null;return result.state;}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
function pick(accept){return new Promise(resolve=>{const input=document.createElement('input');input.type='file';input.accept=accept;input.hidden=true;document.body.append(input);const finish=file=>{input.remove();resolve(file);};input.addEventListener('change',()=>finish(input.files[0]),{once:true});input.addEventListener('cancel',()=>finish(null),{once:true});input.click();});}
async function recovery(){await localQueue;return (await local('getAll')).filter(d=>d.state._projectId===project).sort((a,b)=>b.at-a.at);}
let D={
  mode:'server',
  bootstrap:async()=>{const result=await rpc('bootstrap',localStorage.getItem('keeper-web-project'));activate(result);return result;},
  projects:async()=>{const list=await rpc('projects');return list;},
  openProject:async id=>activate(await rpc('openProject',id)),
  createProject:async s=>activate(await rpc('createProject',s,draftScope)),
  rememberDraft:s=>localSerial(()=>local('put',{id:tabId+':'+s._projectId,state:s,at:Date.now(),revision:revisions.get(s._projectId)})),
  saveProject:async(id,s)=>{
    const r=await saveMerged({
      base:bases.get(id),state:s,revision:revisions.get(id),
      read:()=>rpc('openProject',id),write:(next,rev)=>rpc('saveProject',id,next,rev),choose:chooseVersions
    });
    revisions.set(id,r.revision);bases.set(id,structuredClone(r.state));
    await localSerial(async()=>{const drafts=await local('getAll'),current=drafts.find(d=>d.id===tabId+':'+id);if(current&&JSON.stringify(current.state)===JSON.stringify(s))await local('delete',current.id);else if(current)await local('put',{...current,revision:r.revision});});
    return r;
  },
  archiveProject:async(id,value)=>{const r=await rpc('openProject',id);return rpc('archiveProject',id,value,r.revision);},
  beginPdfDraft:async()=>{draftScope=await rpc('beginPdfDraft');pdfScope=draftScope;return true;},
  endPdfDraft:async()=>{draftScope=null;pdfScope=(await rpc('openProject',project)).state._pdfScope||project;return true;},
  pdfGet:async(kind,id)=>{
    if(kind==='documents'){const meta=await rpc('pdfMeta',id);if(!meta)return null;return {...meta,bytes:new Uint8Array(await(await request('/api/pdf/'+id)).arrayBuffer())};}
    const currentScope=pdfScope,r=await rpc('pdfGet',kind,id,currentScope);pageRevisions.set(currentScope+':'+id,r.revision);return r.value;
  },
  pdfPut:async(kind,value)=>{
    if(kind==='documents'){
      const {bytes,...meta}=value,encoded=btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(meta)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
      return new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.open('POST','/api/pdf');x.setRequestHeader('X-CSRF-Token',csrf);x.setRequestHeader('X-Document-Meta',encoded);x.setRequestHeader('Content-Type','application/pdf');
        const cancel=()=>x.abort();window.addEventListener('keeper-cancel-upload',cancel,{once:true});
        x.upload.onprogress=e=>window.dispatchEvent(new CustomEvent('keeper-upload-progress',{detail:{loaded:e.loaded,total:e.total}}));
        x.onload=()=>{if(x.status>=200&&x.status<300)resolve(true);else{let message='上传失败，请重试。';try{message=JSON.parse(x.responseText).error||message;}catch{}reject(Error(message));}};
        x.onerror=()=>reject(Error('上传中断，请检查网络后重试。'));x.onabort=()=>reject(new DOMException('上传已取消','AbortError'));x.onloadend=()=>window.removeEventListener('keeper-cancel-upload',cancel);x.send(bytes);
      });
    }
    const currentScope=pdfScope,k=currentScope+':'+value.key;
    // A new draft has no pages. Existing pages must be read before modification.
    if(!pageRevisions.has(k)){const old=await rpc('pdfGet',kind,value.key,currentScope);if(old.value&&!draftScope)throw Error('请重新打开原文后再修改这一页。');pageRevisions.set(k,old.revision);}
    const r=await rpc('pdfPut',kind,value,currentScope,pageRevisions.get(k));pageRevisions.set(k,r.revision);return true;
  },
  mapAssetGet:async(id,asset)=>new Uint8Array(await(await request('/api/map/'+id+'/'+asset)).arrayBuffer()),
  mapAssetPut:async(id,bytes)=>(await request('/api/map/'+id,{method:'POST',headers:{'Content-Type':'image/png'},body:bytes})).json(),
  backup:async id=>{const r=await request('/api/backup/'+id);const name=r.headers.get('Content-Disposition')?.match(/filename\*=UTF-8''(.+)$/)?.[1];download(await r.blob(),name?decodeURIComponent(name):'KP备团项目.kpproj');return {saved:true};},
  restore:async()=>{const file=await pick('.kpproj,.kp-draft.json');if(!file)return null;if(file.size>100*1024*1024)throw Error('备份文件不能超过 100 MB。');const isDraft=file.name.endsWith('.kp-draft.json'),r=await request(isDraft?'/api/import-draft':'/api/restore',{method:'POST',headers:{'Content-Type':isDraft?'application/json':'application/octet-stream'},body:file});return activate(await r.json());},
  history:id=>rpc('history',id),restoreHistory:async(id,name)=>activate(await rpc('restoreHistory',id,name,revisions.get(id))),
  settings:id=>rpc('settings',id),saveSettings:s=>rpc('saveSettings',s),setKey:(id,key)=>rpc('setKey',id,key),testConnection:()=>rpc('testConnection'),
  expandDescription:spec=>rpc('expandDescription',spec),
  extractionJobs:()=>rpc('extractionJobs'),extractionJob:id=>rpc('extractionJob',id),startExtraction:s=>rpc('startExtraction',s),stopExtraction:id=>rpc('stopExtraction',id),resumeExtraction:id=>rpc('resumeExtraction',id),repairExtractionDraft:(...args)=>rpc('repairExtractionDraft',...args),
  onExtractionChanged:fn=>{listeners.add(fn);return ()=>listeners.delete(fn);},onClose:()=>{},
  recovery,
  exportDraft:async()=>{const s=window.KeeperDesktopUI.currentState();download(new Blob([JSON.stringify(s)],{type:'application/json'}),s.title+'.kp-draft.json');},
  openRecovery:async()=>{const d=(await recovery())[0];if(!d)throw Error('没有未同步草稿。');const r=await request('/api/import-draft',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d.state)});activate(await r.json());await local('delete',d.id);window.KeeperDesktopUI.allowReload();location.reload();},
  discardRecovery:async()=>{for(const d of await recovery())await local('delete',d.id);},
  changePassword:async data=>{
    await authorize();
    const response=await request('/api/password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    csrf=(await response.json()).csrf;
  },
  logout:async()=>{await request('/api/logout',{method:'POST'});eventSource?.close();location.reload();}
};
async function saveWebPage(value,scope){
  const key=scope+':'+value.key;
  let rev=pageRevisions.get(key);
  for(let attempt=0;attempt<8;attempt++){
    if(rev){
      try{const result=await rpc('pdfPut','pages',value,scope,rev);pageRevisions.set(key,result.revision);return;}
      catch(error){if(error.code!=='PAGE_CONFLICT')throw error;}
    }
    const fresh=await rpc('pdfGet','pages',value.key,scope);
    if(fresh.value&&JSON.stringify(fresh.value)!==JSON.stringify(value)){
      const choices=await chooseVersions([{key:'page:'+value.page,mine:value,cloud:fresh.value}],{},{});
      if(!choices)throw Error('PDF 校对仍待保存。');
      if(choices.get('page:'+value.page)==='cloud'){
        window.KeeperPdfWorkspace?.acceptSavedPage?.(fresh.value);
        pageRevisions.set(key,fresh.revision);return;
      }
    }
    rev=fresh.revision;
  }
  throw Error('此页正在被其他设备编辑，请稍后重试保存。');
}
if(!localMode)manualAssets(D,{getScope:()=>pdfScope,getDraft:()=>draftScope,changed:()=>window.KeeperDesktopUI?.paint(),savePage:saveWebPage});
if(localMode){const {localFirst}=await import('./local-first.mjs');D=localFirst(D,{authorize,request,activate,download,pick});}
window.keeperDesktop=Object.freeze(D);
window.addEventListener('keeper-upload-progress',e=>{const bar=document.getElementById('pdf-opening-bar'),label=document.getElementById('pdf-opening-detail');if(bar&&e.detail.total){bar.value=e.detail.loaded/e.detail.total;if(label)label.textContent=`${(e.detail.loaded/1048576).toFixed(1)} / ${(e.detail.total/1048576).toFixed(1)} MB 已上传`;}});
document.addEventListener('click',e=>{if(e.target.closest('[data-action="close"]')&&document.getElementById('pdf-opening'))window.dispatchEvent(new Event('keeper-cancel-upload'));});
document.addEventListener('click',e=>{if(!matchMedia('(pointer:coarse)').matches)return;const tile=e.target.closest('.mosaic-tile');queueMicrotask(()=>{if(tile&&e.target.closest('.evidence-title')&&!tile.classList.contains('is-open')){tile.classList.remove('is-peeking');document.activeElement?.blur();}else if(!tile&&document.activeElement?.closest('.mosaic-tile'))document.activeElement.blur();});});
try{
  if(!localMode)await authorize();
  await import('./desktop-bootstrap.mjs');
  const connectEvents=()=>{eventSource=new EventSource('/api/events');eventSource.addEventListener('jobs',e=>{const list=JSON.parse(e.data);for(const fn of listeners)fn(list);});eventSource.addEventListener('project',e=>{const change=JSON.parse(e.data);if(change.id===project)window.dispatchEvent(new CustomEvent('keeper-remote-change',{detail:change}));});eventSource.addEventListener('page',e=>{if(localMode&&JSON.parse(e.data).scope===pdfScope)window.dispatchEvent(new Event('keeper-remote-change'));});eventSource.addEventListener('open',()=>{if(localMode)window.dispatchEvent(new Event('keeper-remote-change'));});};
  if(localMode)authorize().then(connectEvents).catch(()=>{});else connectEvents();
  document.addEventListener('visibilitychange',()=>{if(localMode&&document.visibilityState==='hidden')window.KeeperDesktopUI?.flush().catch(()=>{});});
  window.addEventListener('beforeunload',e=>{if(window.KeeperDesktopUI?.hasUnsaved()){e.preventDefault();e.returnValue='';}});
  window.addEventListener('online',()=>localMode&&window.KeeperDesktopUI?.retrySave());
  window.KeeperDesktopUI?.showRecovery();
}catch(e){document.getElementById('app').textContent=e.message;if(e.status===401)location.replace('/login');}
