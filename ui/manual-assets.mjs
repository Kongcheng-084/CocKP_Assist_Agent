// Save attachments before submitting the project that references them.
export function manualAssets(api,{getProject,getScope,getDraft,changed,pageBase,savePage,drafts}){
  const pending=new Map(),pdfGet=api.pdfGet,pdfPut=api.pdfPut,mapGet=api.mapAssetGet,mapPut=api.mapAssetPut;
  const key=(scope,kind,id)=>JSON.stringify([scope,kind,id]);
  async function stage(kind,id,value){
    const project=getProject(),scope=getScope(),assetKey=key(scope,kind,id);
    const previous=pending.get(assetKey);
    const entry={id:previous?.id,assetKey,project,scope,kind,value,nonce:crypto.randomUUID(),temporary:!!getDraft(),
      base:previous?previous.base:kind==='pages'?pageBase(scope,id):undefined};
    if(!entry.temporary)await drafts.put(entry);
    pending.set(assetKey,entry);changed();
  }
  api.restoreAssets=async()=>{
    const project=getProject(),scope=getScope();
    for(const entry of await drafts.list(project)){
      if(entry.scope===scope&&!pending.has(entry.assetKey))pending.set(entry.assetKey,entry);
    }
    changed();
  };
  api.inPdfDraft=()=>!!getDraft();
  api.hasPendingAssets=()=>pending.size>0;
  api.saveAssets=async()=>{
    let deferred=0;
    for(const [id,entry] of [...pending]){
      let result;
      if(entry.kind==='pages'){
        result=await savePage(entry);
        if(result.deferred){deferred++;continue;}
      }else if(entry.kind==='documents')await pdfPut(entry.kind,entry.value);
      else await mapPut(entry.project,entry.value);
      if(pending.get(id)!==entry)continue;
      if(!entry.temporary)await drafts.remove(entry);
      if(pending.get(id)!==entry)continue;
      pending.delete(id);
      if(result&&JSON.stringify(result.value)!==JSON.stringify(entry.value))
        window.KeeperPdfWorkspace?.acceptSavedPage?.(result.value);
    }
    changed();return deferred;
  };
  api.pdfGet=async(kind,id)=>structuredClone(pending.get(key(getScope(),kind,id))?.value)||pdfGet(kind,id);
  api.pdfPut=async(kind,raw)=>{
    const value=structuredClone(raw);
    if(kind==='pages')value._modifiedAt=new Date().toISOString();
    await stage(kind,kind==='documents'?value.id:value.key,value);
    return true;
  };
  const originalEnd=api.endPdfDraft,originalCreate=api.createProject;
  api.endPdfDraft=async()=>{
    const scope=getDraft();
    if(scope)for(const [id,entry] of pending)if(entry.temporary&&entry.scope===scope)pending.delete(id);
    changed();return originalEnd();
  };
  api.createProject=async state=>{if(getDraft()&&await api.saveAssets())throw Error('请先处理 PDF 校对冲突。');return originalCreate(state);};
  api.mapAssetGet=async(project,id)=>pending.get(key(getScope(),'map',id))?.value||mapGet(project,id);
  api.mapAssetPut=async(project,data)=>{
    const bytes=new Uint8Array(data),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
    await stage('map',id,bytes);
    return {id,width:view.getUint32(16),height:view.getUint32(20)};
  };
}
