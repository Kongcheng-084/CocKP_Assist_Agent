import {validDescriptions} from '../ui/descriptions.mjs';
import {validMapState} from '../ui/map-core.mjs';
import {projectImageAssets,validImageMaterials} from '../ui/image-materials.mjs';
import {checkedPng} from './map-assets.mjs';
import {validReviewStep} from '../ui/review-plan.mjs';
import {validFocus} from '../ui/extraction-recovery.mjs';
import fs from 'node:fs/promises';import path from 'node:path';import crypto from 'node:crypto';import {gzipSync,gunzipSync} from 'node:zlib';
import '../ui/character-data.js';
const Characters=globalThis.KeeperCharacters;
import {validateDocument} from '../ui/extraction-plan.mjs';
const UUID=/^[a-f0-9-]{36}$/,HASH=/^[a-f0-9]{64}$/;
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,200}$/.test(id);
const validFact=f=>f&&validId(f.id)&&(f.layer===undefined||Number.isSafeInteger(f.layer))&&typeof f.title==='string'&&f.title.length<=120&&typeof f.text==='string'&&f.text.length<=15000&&['truth','npc','scene','clue','timeline'].includes(f.category)&&Array.isArray(f.sources)&&f.sources.every(validId)&&(f.character_type===undefined||Object.hasOwn(Characters.types,f.character_type))&&(f.stats===undefined||Characters.validStats(f.stats));
const validGroupId=id=>id==='manual'||UUID.test(id);
const validWallOrders=s=>s.wallOrders===undefined||s.wallOrders&&typeof s.wallOrders==='object'&&!Array.isArray(s.wallOrders)&&Object.entries(s.wallOrders).every(([group,walls])=>validGroupId(group)&&walls&&typeof walls==='object'&&!Array.isArray(walls)&&Object.entries(walls).every(([wall,ids])=>['truth','npc','scene','clue','timeline'].includes(wall)&&Array.isArray(ids)&&ids.length<=50000&&ids.every(validId)&&new Set(ids).size===ids.length));
const validGroups=s=>(s.aiGroups===undefined||Array.isArray(s.aiGroups)&&s.aiGroups.every(g=>g&&UUID.test(g.id)&&(!g.at||typeof g.at==='string')&&(!g.model||typeof g.model==='string')&&(!g.providerName||typeof g.providerName==='string')))&&(s.activeExtractionId===undefined||validGroupId(s.activeExtractionId))&&(s.packs===undefined||s.packs&&typeof s.packs==='object'&&!Array.isArray(s.packs)&&Object.entries(s.packs).every(([id,p])=>validGroupId(id)&&p?.groupId===id&&Array.isArray(p.facts)&&p.facts.every(f=>validFact(f)&&(f.aiRunId||'manual')===id)));
export function projectValid(s){return s&&s.version===1&&typeof s.title==='string'&&s.title.length<=160&&typeof s.notes==='string'&&Array.isArray(s.blocks)&&Array.isArray(s.facts)&&s.blocks.every(b=>b&&validId(b.id)&&typeof b.text==='string')&&s.facts.every(validFact)&&validGroups(s)&&validWallOrders(s)&&validMapState(s.maps)&&validDescriptions(s.descriptions)&&validImageMaterials(s.imageMaterials)&&(!s.pack||Array.isArray(s.pack.facts)&&s.pack.facts.every(validFact))&&(!s.pdf||HASH.test(s.pdf.id)&&Number.isInteger(s.pdf.pageCount)&&s.pdf.pageCount>=1&&s.pdf.pageCount<=200)&&(!s.aiRuns||Array.isArray(s.aiRuns)&&s.aiRuns.every(r=>r&&UUID.test(r.id)&&r.result&&Array.isArray(r.result.facts)&&Array.isArray(r.result.issues)&&r.input&&Array.isArray(r.input.blocks)));}
export function projectId(id){if(typeof id!=='string'||!UUID.test(id))throw new Error('项目编号无效。');return id;}
export function documentId(id){if(typeof id!=='string'||!HASH.test(id))throw new Error('PDF 编号无效。');return id;}
export async function readJson(file,fallback){try{return JSON.parse(await fs.readFile(file,'utf8'));}catch(e){if(e.code==='ENOENT'&&arguments.length>1)return fallback;throw new Error('资料文件无法读取，请从备份恢复：'+path.basename(file));}}
export async function atomicWrite(file,data,options){await fs.mkdir(path.dirname(file),{recursive:true});const tmp=file+'.'+crypto.randomUUID()+'.tmp';try{await fs.writeFile(tmp,data,options);await fs.rename(tmp,file);}catch(e){await fs.rm(tmp,{force:true}).catch(()=>{});throw e;}}
export class Store{
 constructor(root){this.root=root;this.queue=Promise.resolve();}
 serial(fn){const task=this.queue.then(fn);this.queue=task.catch(()=>{});return task;}
 async init(sample){await fs.mkdir(path.join(this.root,'projects'),{recursive:true});await fs.mkdir(path.join(this.root,'documents'),{recursive:true});const list=await this.list();if(!list.length){const state=await this.create(sample);await this.activate(state._projectId);}return this;}
 settings(){return readJson(path.join(this.root,'settings.json'),{});}
 async patchSettings(patch){return this.serial(async()=>{const s={...await this.settings(),...patch};await atomicWrite(path.join(this.root,'settings.json'),JSON.stringify(s));return s;});}
 async activate(id){projectId(id);await this.load(id);await this.patchSettings({activeId:id});}
 async list(){const entries=await fs.readdir(path.join(this.root,'projects'),{withFileTypes:true});const list=[];for(const entry of entries){if(!entry.isDirectory()||!UUID.test(entry.name))continue;try{const s=await this.load(entry.name);list.push({id:entry.name,title:s.title,sourceName:s.sourceName,players:s.players??'',duration:s.duration??'',updatedAt:s.updatedAt,facts:s.facts.length,approved:s.facts.filter(f=>f.approved).length,archived:!!s._archived});}catch{list.push({id:entry.name,title:'需恢复的项目',damaged:true,archived:false});}}return list.sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));}
 async load(id){const data=await readJson(path.join(this.root,'projects',projectId(id),'project.json'));if(!projectValid(data))throw new Error('项目格式损坏，请从备份或历史记录恢复。');const ids=[...new Set(data.facts.map(f=>f.aiRunId).filter(Boolean))];data.aiGroups=data.aiGroups||[];for(const runId of ids){if(!UUID.test(runId)||data.aiGroups.some(g=>g.id===runId))continue;const job=await readJson(path.join(this.root,'extraction-jobs',runId+'.json'),null).catch(()=>null),legacy=data.aiRuns?.find(r=>r.id===runId),meta=job?.projectId===id?job:legacy;data.aiGroups.push({id:runId,at:meta?.at||null,model:meta?.model||'',providerName:meta?.providerName||''});}if(data.aiGroups.every(g=>g.at))data.aiGroups.sort((a,b)=>a.at.localeCompare(b.at));return data;}
 async create(state){if(!projectValid(state))throw new Error('项目资料格式不完整。');const id=crypto.randomUUID(),next={...state,_projectId:id,_archived:false,updatedAt:new Date().toISOString()};await this.save(id,next);return next;}
 async save(id,state){projectId(id);if(!projectValid(state)||state._projectId!==id)throw new Error('项目编号或资料格式不匹配。');const text=JSON.stringify(state);if(Buffer.byteLength(text)>15*1024*1024)throw new Error('项目资料过大，请先导出备份。');return this.serial(async()=>{const folder=path.join(this.root,'projects',id),file=path.join(folder,'project.json');await fs.mkdir(folder,{recursive:true});try{const old=await fs.readFile(file);if(!old.equals(Buffer.from(text))){const history=path.join(folder,'history');await fs.mkdir(history,{recursive:true});await atomicWrite(path.join(history,Date.now()+'-'+crypto.randomUUID()+'.json'),old);const entries=(await fs.readdir(history)).filter(x=>x.endsWith('.json')).sort();for(const item of entries.slice(0,-10))await fs.rm(path.join(history,item));}}catch(e){if(e.code!=='ENOENT')throw e;}await atomicWrite(file,text);return {savedAt:state.updatedAt};});}
 async history(id){projectId(id);const dir=path.join(this.root,'projects',id,'history');try{return (await fs.readdir(dir)).filter(x=>/^\d+-[a-f0-9-]+\.json$/.test(x)).sort().reverse().map(name=>({name,at:new Date(Number(name.split('-')[0])).toISOString()}));}catch(e){if(e.code==='ENOENT')return [];throw e;}}
 async restoreHistory(id,name){projectId(id);if(!/^\d+-[a-f0-9-]+\.json$/.test(name))throw new Error('历史版本无效。');const old=await readJson(path.join(this.root,'projects',id,'history',name));if(!projectValid(old))throw new Error('历史版本格式无效。');const stale=new Set();if(old.pdf){for(const b of old.blocks){if(b.documentId!==old.pdf.id||!b.page)continue;const page=await this.pdfGet('pages',b.documentId+':'+b.page,old._pdfScope||id);if(!page||page.revision!==b.pageRevision||!page.text.includes(b.text)){b.sourceStale=true;stale.add(b.id);}}}if(stale.size){for(const f of old.facts)if(f.sources.some(id=>stale.has(id))){f.approved=false;f.playerApproved=false;}old.revision++;}old.updatedAt=new Date().toISOString();await this.save(id,old);return old;}
 async pdfGet(store,key,scope='shared'){
  if(store==='documents'){documentId(key);const dir=path.join(this.root,'documents',key),meta=await readJson(path.join(dir,'document.json'),null);if(!meta)return null;const bytes=await fs.readFile(path.join(dir,'original.pdf'));return {...meta,bytes:new Uint8Array(bytes)};}
  if(store==='pages'){const {id,page}=parsePageKey(key);return readJson(path.join(this.pageFolder(scope,id),page+'.json'),null);}
  throw new Error('未知资料类型。');
 }
 pageFolder(scope,id){if(scope!=='shared')projectId(scope);return path.join(this.root,'annotations',scope,id);}
 async pdfPut(store,value,scope='shared'){
  if(store==='documents'){const id=documentId(value.id),bytes=Buffer.from(value.bytes||[]);if(bytes.length>50*1024*1024||!bytes.subarray(0,1024).includes(Buffer.from('%PDF-'))||crypto.createHash('sha256').update(bytes).digest('hex')!==id)throw new Error('PDF 文件校验失败。');if(!Number.isInteger(value.pageCount)||value.pageCount<1||value.pageCount>200)throw new Error('PDF 页数超出范围。');const {bytes:ignored,file,...meta}=value;return this.serial(async()=>{const dir=path.join(this.root,'documents',id);await atomicWrite(path.join(dir,'original.pdf'),bytes);await atomicWrite(path.join(dir,'document.json'),JSON.stringify(meta));});}
  if(store==='pages'){const {id,page}=parsePageKey(value.key);if(value.documentId!==id||value.page!==page||typeof value.text!=='string'||value.text.length>500000)throw new Error('PDF 页资料无效。');const text=JSON.stringify(value);if(text.length>1500000)throw new Error('单页文字过多。');const dir=this.pageFolder(scope,id);return this.serial(()=>atomicWrite(path.join(dir,page+'.json'),text));}
  throw new Error('未知资料类型。');
 }
 async mapAssetPut(id,value){projectId(id);await this.load(id);const image=checkedPng(value),folder=path.join(this.root,'projects',id,'map-assets');return this.serial(async()=>{await fs.mkdir(folder,{recursive:true});const names=await fs.readdir(folder);let size=0;for(const name of names)if(/^[a-f0-9]{64}\.png$/.test(name))size+=(await fs.stat(path.join(folder,name))).size;if(!names.includes(image.id+'.png')&&size+image.bytes.length>80*1024*1024)throw Error('本项目底图已超过 80 MB，请在新项目中继续整理。');await atomicWrite(path.join(folder,image.id+'.png'),image.bytes);return {id:image.id,width:image.width,height:image.height};});}
 async mapAssetGet(id,assetId){projectId(id);documentId(assetId);const bytes=await fs.readFile(path.join(this.root,'projects',id,'map-assets',assetId+'.png'));const image=checkedPng(bytes);if(image.id!==assetId)throw Error('底图校验失败，请从备份恢复。');return new Uint8Array(bytes);}
 async backup(id,override){await this.queue;const stored=await this.load(id);if(override&&(!projectValid(override)||override._projectId!==id))throw new Error('草稿的项目编号或资料格式无效。');const state=override||stored;let document=null,pages=[];if(state.pdf){const doc=await this.pdfGet('documents',state.pdf.id);if(!doc)throw new Error('原 PDF 缺失，请先关联原文件再备份。');const {bytes,...meta}=doc;document={...meta,base64:Buffer.from(bytes).toString('base64')};for(let p=1;p<=doc.pageCount;p++){const page=await this.pdfGet('pages',doc.id+':'+p,state._pdfScope||id);if(page)pages.push(page);}}
  const extractionJobs=[];const folder=path.join(this.root,'extraction-jobs');let files=[];try{files=await fs.readdir(folder);}catch(e){if(e.code!=='ENOENT')throw e;}for(const name of files){if(!/^[a-f0-9-]{36}\.json$/.test(name))continue;const j=await readJson(path.join(folder,name));if(j.projectId===id)extractionJobs.push(taskSnapshot(j));}
  const mapImages=[];for(const assetId of projectImageAssets(state)){const bytes=await this.mapAssetGet(id,assetId);mapImages.push({id:assetId,base64:Buffer.from(bytes).toString('base64')});}
  return packProject({state,document,pages,mapImages,extractionJobs});
 }
 async importBackup(bytes,options){
  const {state,document,pages,mapImages,extractionJobs}=unpackProject(bytes,options);
  if(document){
    const {base64,...meta}=document;
    const old=await this.pdfGet('documents',meta.id);
    if(!old)await this.pdfPut('documents',{...meta,bytes:Buffer.from(base64,'base64')});
    for(const page of pages)await this.pdfPut('pages',page,state._pdfScope);
  }
  const restored=await this.create(state);
  for(const image of mapImages)await this.mapAssetPut(restored._projectId,Buffer.from(image.base64,'base64'));
  for(const job of extractionJobs){
    job.projectId=restored._projectId;
    await atomicWrite(path.join(this.root,'extraction-jobs',job.id+'.json'),JSON.stringify(job));
  }
  return restored;
 }
}

export function packProject({state,document,pages,mapImages,extractionJobs=[]}){
 const payload=JSON.stringify({mapImages,format:'keeper-project',version:1,state,document,pages,extractionJobs:extractionJobs.map(taskSnapshot),exportedAt:new Date().toISOString()});
 if(Buffer.byteLength(payload)>160*1024*1024)throw Error('完整项目备份超过 160 MB。');
 const compressed=gzipSync(payload);
 if(compressed.length>100*1024*1024)throw Error('压缩后的项目备份超过 100 MB。');
 return compressed;
}

export function unpackProject(bytes,{keepTitle=false}={}){
 if(bytes.length>100*1024*1024)throw new Error('备份文件过大。');let data;try{data=JSON.parse(gunzipSync(bytes,{maxOutputLength:160*1024*1024}));}catch{throw new Error('无法读取此备份文件。');}if(data.format!=='keeper-project'||data.version!==1||!projectValid(data.state)||!Array.isArray(data.pages)||data.pages.length>200)throw new Error('备份格式不受支持。');
 if(data.mapImages!==undefined&&(!Array.isArray(data.mapImages)||data.mapImages.length>1000))throw Error('备份中的图片无效。');
 const images=new Set();
 let imageSize=0;
 for(const entry of data.mapImages||[]){
   const image=checkedPng(Buffer.from(entry.base64||'','base64'));
   if(image.id!==entry.id||images.has(image.id))throw Error('备份中的图片不一致。');
   imageSize+=image.bytes.length;images.add(image.id);
 }
 if(imageSize>80*1024*1024)throw Error('备份中的图片过大。');
 for(const assetId of projectImageAssets(data.state))if(!images.has(assetId))throw Error('备份缺少地图底图或图片材料。');
 if(data.extractionJobs!==undefined&&(!Array.isArray(data.extractionJobs)))throw new Error('备份中的提取任务无效。');
 const taskCopies=(data.extractionJobs||[]).map(taskSnapshot);for(const j of taskCopies){projectId(j.id);if(j.projectId!==data.state._projectId||j.documentId!==(data.state.pdf?.id||null)||!['openai','deepseek'].includes(j.provider)||typeof j.model!=='string'||!/^[\w.:-]{1,100}$/.test(j.model)||!Array.isArray(j.steps)||j.steps.length>20000||j.steps.some(s=>!['overview','detail','audit','review'].includes(s.stage)||!Array.isArray(s.target_ids)||!validFocus(s,j.input.blocks)||!validReviewStep(s,j)))throw new Error('备份中的任务与原文不一致。');validateDocument(j.input);}
 const scope=crypto.randomUUID();
 if(data.document){
   const {base64,...meta}=data.document;
   const pdf=Buffer.from(base64||'','base64');
   documentId(meta.id);
   if(data.state.pdf?.id!==meta.id||data.state.pdf.pageCount!==meta.pageCount||pdf.length>50*1024*1024||!pdf.subarray(0,1024).includes(Buffer.from('%PDF-'))||crypto.createHash('sha256').update(pdf).digest('hex')!==meta.id)throw Error('备份中的 PDF 不一致。');
   const seen=new Set();
   for(const p of data.pages){
     if(p.documentId!==meta.id||!Number.isInteger(p.page)||p.page<1||p.page>meta.pageCount||seen.has(p.page)||p.key!==meta.id+':'+p.page||typeof p.text!=='string'||p.text.length>500000||JSON.stringify(p).length>1500000)throw Error('备份中的页面资料无效。');
     seen.add(p.page);
   }
 }else if(data.state.pdf||data.pages.length)throw Error('备份缺少原 PDF。');
 const allRunIds=new Set([...taskCopies.map(j=>j.id),...(data.state.aiGroups||[]).map(g=>g.id),...data.state.facts.map(f=>f.aiRunId).filter(Boolean),...(data.state.aiRuns||[]).map(r=>r.id),...Object.keys(data.state.wallOrders||{}).filter(id=>id!=='manual'),...Object.keys(data.state.maps||{}).filter(id=>id!=='manual')]),taskIds=new Map([...allRunIds].map(id=>[id,crypto.randomUUID()])),state={...data.state,_pdfScope:scope,title:keepTitle?data.state.title:data.state.title.slice(0,150)+'（恢复）'};
 if(state.maps)state.maps=Object.fromEntries(Object.entries(state.maps).map(([id,maps])=>[taskIds.get(id)||id,maps]));
 if(state.wallOrders)state.wallOrders=Object.fromEntries(Object.entries(state.wallOrders).map(([id,walls])=>[taskIds.get(id)||id,walls]));
 if(state.aiImports)state.aiImports=Object.fromEntries(Object.entries(state.aiImports).map(([id,v])=>[taskIds.get(id)||id,v]));const remapFacts=facts=>{for(const f of facts||[])if(taskIds.has(f.aiRunId))f.aiRunId=taskIds.get(f.aiRunId);};remapFacts(state.facts);for(const g of state.aiGroups||[])g.id=taskIds.get(g.id)||g.id;if(taskIds.has(state.activeExtractionId))state.activeExtractionId=taskIds.get(state.activeExtractionId);for(const r of state.aiRuns||[])r.id=taskIds.get(r.id)||r.id;for(const p of new Set([state.pack,state.legacyPack,...Object.values(state.packs||{})]))if(p){if(taskIds.has(p.groupId))p.groupId=taskIds.get(p.groupId);remapFacts(p.facts);if(p.inputSignature){try{const signature=JSON.parse(p.inputSignature);remapFacts(signature[0]);p.inputSignature=JSON.stringify(signature);}catch{delete p.inputSignature;}}}if(state.packs)state.packs=Object.fromEntries(Object.entries(state.packs).map(([id,p])=>[taskIds.get(id)||id,p]));
 for(const job of taskCopies){
   job.id=taskIds.get(job.id);
   if(job.status==='completed')continue;
   job.status='paused';job.error='从备份恢复，点击继续后处理剩余批次。';
   for(const step of job.steps)if(step.status!=='done')step.status='pending';
 }
 return {state,document:data.document,pages:data.pages,mapImages:data.mapImages||[],extractionJobs:taskCopies};
}
export function parsePageKey(key){const match=typeof key==='string'&&key.match(/^([a-f0-9]{64}):(\d{1,3})$/);if(!match||Number(match[2])<1||Number(match[2])>200)throw new Error('页码无效。');return {id:match[1],page:Number(match[2])};}
function taskSnapshot(j){const keys=['version','policyVersion','id','projectId','documentId','sourceName','input','range','missingPages','provider','providerName','model','at','updatedAt','status','steps','result','usage','failedUsage','failureHistory','reviewSnapshot','reviewPlanVersion','imported'];return Object.fromEntries(keys.filter(k=>j[k]!==undefined).map(k=>[k,j[k]]));}
