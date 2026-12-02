// Hold edits to the open web project until its owner presses Save.
export function manualAssets(api,{getScope,getDraft,changed,savePage}){
  const pending=new Map(),pdfGet=api.pdfGet,pdfPut=api.pdfPut,mapGet=api.mapAssetGet,mapPut=api.mapAssetPut;
  const key=(kind,id)=>JSON.stringify([getScope(),kind,id]);
  function stage(id,value,upload){
    pending.set(id,{value,upload});changed();
  }
  api.inPdfDraft=()=>!!getDraft();
  api.hasPendingAssets=()=>pending.size>0;
  api.saveAssets=async()=>{
    for(const [id,entry] of [...pending]){
      await entry.upload();
      if(pending.get(id)===entry)pending.delete(id);
    }
    changed();
  };
  api.pdfGet=async(kind,id)=>structuredClone(pending.get(key(kind,id))?.value)||pdfGet(kind,id);
  api.pdfPut=async(kind,raw)=>{
    const value=structuredClone(raw);
    if(kind==='pages')value._modifiedAt=new Date().toISOString();
    // A new import has an isolated PDF scope. Stage it until the user confirms creation.
    const id=kind==='documents'?value.id:value.key,scope=getScope();
    stage(key(kind,id),value,()=>kind==='pages'?savePage(value,scope):pdfPut(kind,value));
    return true;
  };
  const originalEnd=api.endPdfDraft,originalCreate=api.createProject;
  api.endPdfDraft=async()=>{
    const scope=getDraft();
    if(scope)for(const id of pending.keys())if(JSON.parse(id)[0]===scope)pending.delete(id);
    changed();return originalEnd();
  };
  api.createProject=async state=>{if(getDraft())await api.saveAssets();return originalCreate(state);};
  api.mapAssetGet=async(project,id)=>pending.get(key('map',project+':'+id))?.value||mapGet(project,id);
  api.mapAssetPut=async(project,data)=>{
    const bytes=new Uint8Array(data),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
    stage(key('map',project+':'+id),bytes,()=>mapPut(project,bytes));
    return {id,width:view.getUint32(16),height:view.getUint32(20)};
  };
}
