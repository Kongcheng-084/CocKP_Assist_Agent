import {LocalDB} from './local-db.mjs';
import {projectImageAssets} from './image-materials.mjs';

const megabyte=1024*1024;
const archiveUrl='/_keeper-local/';
async function codec(mode,body){
  const response=await fetch(archiveUrl+mode,{method:'POST',headers:{'X-Keeper-Local':'archive','Content-Type':mode==='pack'?'application/json':'application/octet-stream'},body});
  if(!response.ok)throw Error((await response.json().catch(()=>null))?.error||'无法处理本机备份（'+response.status+'）。');
  return response;
}
async function readAsset(record,url){
  if(record?.bytes)return new Uint8Array(record.bytes);
  const response=await fetch(archiveUrl+'cache'+url);
  return response.ok?new Uint8Array(await response.arrayBuffer()):null;
}

export async function backupLocalProject(db,state,pages,{expectedPages=[],jobs=[]}={}){
  const missing=[],mapImages=[];
  let document=null;
  if(state.pdf){
    const pdf=state.pdf,record=await db.get('document:'+pdf.id);
    const bytes=await readAsset(record,'/api/pdf/'+pdf.id);
    if(bytes)document={...record?.meta,...pdf,base64:bytes.toBase64()};
    else missing.push('原 PDF');
    const pageNumbers=new Set(pages.map(p=>p.page));
    const needed=new Set([...expectedPages,...state.blocks.filter(b=>b.documentId===pdf.id&&b.page).map(b=>b.page)]);
    for(const page of needed)if(!pageNumbers.has(page))missing.push('PDF 第 '+page+' 页的校对记录');
  }
  const id=state._projectId;
  for(const asset of projectImageAssets(state)){
    const record=await db.get('image:'+id+':'+asset);
    const bytes=await readAsset(record,'/api/map/'+id+'/'+asset);
    if(bytes)mapImages.push({id:asset,base64:bytes.toBase64()});
    else missing.push('图片 '+asset.slice(0,8));
  }
  if(missing.length)throw Error('本机缺少 '+missing.join('、')+'。联网打开相应 PDF、地图或图片材料后再备份。');
  const extractionJobs=jobs.filter(job=>job.projectId===id&&job.documentId===(state.pdf?.id||null));
  const response=await codec('pack',JSON.stringify({state,document,pages,mapImages,extractionJobs}));
  return response.blob();
}

export async function installLocalProject(db,archive){
  const {state:previous,document,pages,mapImages,extractionJobs}=archive;
  const id=crypto.randomUUID(),creationId=crypto.randomUUID();
  const state={...previous,_projectId:id,_clientCreationId:creationId,_pdfScope:crypto.randomUUID(),_archived:false,updatedAt:new Date().toISOString()};
  const entries=new Map([['project:'+id,{state,creationId,seq:1,dirty:true,kind:'project'}],['active',{value:id}]]);
  if(document){
    const {base64,...meta}=document;
    if(!await db.get('document:'+meta.id))entries.set('document:'+meta.id,{meta,bytes:Uint8Array.fromBase64(base64),dirty:true,seq:1,kind:'document'});
    const byNumber=new Map(pages.map(value=>[value.page,value]));
    for(let number=1;number<=meta.pageCount;number++){
      const value=byNumber.get(number)||null;
      entries.set('page:'+state._pdfScope+':'+meta.id+':'+number,{scope:state._pdfScope,value,dirty:!!value,seq:1,kind:'page'});
    }
  }
  for(const image of mapImages)entries.set('image:'+id+':'+image.id,{projectId:id,bytes:Uint8Array.fromBase64(image.base64),dirty:true,seq:1,kind:'image'});
  for(const job of extractionJobs)entries.set('archive-job:'+id+':'+job.id,{value:{...job,projectId:id}});
  await db.replace(entries);
  return state;
}

export async function restoreLocalProject(file,db=new LocalDB()){
  if(file.size>100*megabyte)throw Error('备份文件不能超过 100 MB。');
  const response=await codec('unpack',file);
  return installLocalProject(db,await response.json());
}
