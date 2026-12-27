import {copyNewRecords} from './auto-wall.mjs';
import {saveMerged,saveMergedPage,replay} from './project-merge.mjs';
import {chooseVersions} from './version-dialog.mjs';
import {LocalDB} from './local-db.mjs';
import {projectImageAssets} from './image-materials.mjs';
import {backupLocalProject,restoreLocalProject} from './local-project-archive.mjs';
const clone=v=>structuredClone(v),hash=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',value))].map(n=>n.toString(16).padStart(2,'0')).join('');
const pagePrefix=state=>state.pdf?'page:'+(state._pdfScope||state._projectId)+':'+state.pdf.id+':':null;
function belongsTo(state,key){
  if(!state)return false;
  const prefix=pagePrefix(state);
  return key==='project:'+state._projectId||!!prefix&&(key.startsWith(prefix)||key==='document:'+state.pdf.id)||
    key.startsWith('image:'+state._projectId+':')&&projectImageAssets(state).includes(key.split(':').at(-1));
}
export function localFirst(base,{authorize,request,activate,download,pick,db=new LocalDB()}){
  const D={...base,localFirst:true},changed=new Set();
  let active=null,working=null,online=null,lastError='',loginRequired=false,running=false,wake,booting=true,remoteNew=false,checkedAt=null,checking=null,adopting=false;
  const rpc=async(name,...args)=>(await(await request('/api/rpc/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)})).json()).result;
  const remote=async(name,...args)=>{await authorize();return ['openProject','pdfMeta','syncProject'].includes(name)?rpc(name,...args):base[name](...args);};
  const event=()=>{for(const fn of changed)fn();window.dispatchEvent(new Event('keeper-sync-state'));};
  function connected(){online=true;lastError='';loginRequired=false;}
  function disconnected(error){
    online=false;loginRequired=error.status===401;
    lastError=loginRequired?'云端登录已过期，请重新登录。':error.message;
  }
  async function status(){
    const [project,pending,conflicts]=await Promise.all([db.get('project:'+active),db.keys('pending'),db.keys('conflicting')]);
    const related=keys=>keys.filter(key=>belongsTo(project?.state,key)).length;
    return {pending:pending.length,conflicts:conflicts.length,projectPending:related(pending),projectConflicts:related(conflicts),deferred:project?.deferred||0,online,loginRequired,running,error:lastError,remoteNew,checkedAt};
  }
  async function projectPending(id){
    const project=await db.get('project:'+id);
    return (await db.keys('pending')).some(key=>belongsTo(project?.state,key));
  }
  function schedule(ms=1800){clearTimeout(wake);wake=setTimeout(()=>sync().catch(()=>{}),ms);}
  async function cacheProject(result){const id=result.state._projectId;await db.mutate('project:'+id,old=>old?.dirty?old:{state:result.state,revision:result.revision,seq:(old?.seq||0)+1,dirty:false});return result;}
  async function opened(id){const old=await db.get('project:'+id);if(old)return {state:clone(old.state),revision:old.revision};return cacheProject(await remote('openProject',id));}
  async function commit(item,patch={}){await db.mutate(item.key,current=>{if(!current)return current;return {...current,...patch,dirty:current.seq!==item.seq,conflict:false,error:''};});}
  function checkCloud(){
    if(booting||adopting)return;
    if(checking)return checking;
    const id=active;
    checking=(async()=>{
      try{
        const local=await db.get('project:'+id);
        if(!local?.revision){await request('/api/session');connected();return;}
        const manifest=await remote('syncProject',id).catch(async error=>{
          if(error.status!==404)throw error;
          return {revision:(await remote('openProject',id)).revision};
        });
        const prefix=pagePrefix(local.state),cached=prefix&&manifest.pageRevisions?await db.all(prefix):[];
        if(id!==active||adopting)return;
        const newest=await db.get('project:'+id);
        if(id!==active||adopting)return;
        remoteNew=manifest.revision!==newest?.revision||cached.some(page=>{
          const revision=manifest.pageRevisions[page.key.split(':').at(-1)];
          return page.value?revision!==page.revision:!!revision;
        });
        if(manifest.pageRevisions)await db.put('manifest:'+id,{value:manifest});
        checkedAt=Date.now();connected();
      }catch(error){if(id===active&&!adopting)disconnected(error);}
      finally{checking=null;event();}
    })();
    return checking;
  }
  async function background(){
    try{
      const list=await remote('projects');await db.put('library',{value:list});
      for(const p of list){if(!await db.get('project:'+p.id))await cacheProject(await remote('openProject',p.id));}
      await checkCloud();
    }catch(error){disconnected(error);event();}
  }
  async function sync(){
    if(running)return working;if(booting||adopting)return status();
    running=true;event();
    working=(async()=>{
      try{
        await request('/api/session');await authorize();connected();
        let items=(await db.dirty()).filter(x=>!x.conflict);
        // Reserve client-generated IDs before uploading assets that belong to them.
        for(const item of items.filter(x=>x.key.startsWith('project:')&&!x.revision)){
          const created=await (await request('/api/rpc/createLocalProject',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify([item.state._projectId,item.state,item.creationId])})).json();
          await db.mutate(item.key,current=>({...current,revision:created.result.revision}));
        }
        items=(await db.dirty()).filter(x=>!x.conflict).sort((a,b)=>(a.kind==='project'?2:a.kind==='page'?1:0)-(b.kind==='project'?2:b.kind==='page'?1:0));
        for(const item of items){
          try{
            if(item.kind==='image')await remote('mapAssetPut',item.projectId,new Uint8Array(item.bytes));
            else if(item.kind==='document')await remote('pdfPut','documents',{...item.meta,bytes:new Uint8Array(item.bytes)});
            else if(item.kind==='page'){
              const result=await saveMergedPage({
                value:item.value,base:item.base,revision:item.revision,
                read:()=>rpc('pdfGet','pages',item.value.key,item.scope),
                write:(value,revision)=>rpc('pdfPut','pages',value,item.scope,revision),
                choose:async conflicts=>belongsTo((await db.get('project:'+active))?.state,item.key)?
                  chooseVersions(conflicts,{},{},active):null
              });
              if(result.deferred)throw Object.assign(Error('PDF 校对等待选择冲突版本。'),{code:'MERGE_PENDING'});
              const saved=await db.mutate(item.key,current=>{
                const dirty=current.seq!==item.seq;
                const same=JSON.stringify(result.value)===JSON.stringify(item.value);
                if(dirty&&!same)return {...current,dirty,conflict:false};
                return {...current,value:dirty?current.value:result.value,base:dirty?result.value:undefined,
                  dirty,revision:result.revision,conflict:false,error:''};
              });
              if(!saved.dirty&&JSON.stringify(result.value)!==JSON.stringify(item.value))
                window.KeeperPdfWorkspace?.acceptSavedPage?.(result.value);
              continue;
            }else if(item.kind==='project'){
              const holdRelated=(await db.keys('pending')).some(key=>key!==item.key&&belongsTo(item.state,key));
              const id=item.state._projectId;
              const result=await saveMerged({
                base:item.base,state:item.state,revision:item.revision,compareFirst:item.compareFirst,holdRelated,
                read:()=>remote('openProject',id),write:(state,rev)=>rpc('saveProject',id,state,rev),
                choose:(...args)=>active===id?chooseVersions(...args):null
              });
              await db.mutate(item.key,current=>{
                const edited=current.seq!==item.seq;
                const dirty=edited||!!result.deferred;
                return {...current,state:edited?replay(item.state,current.state,result.state):result.state,
                  base:result.deferred?result.base:edited?result.state:undefined,
                  revision:result.revision,compareFirst:!!result.deferred,dirty,conflict:!!result.deferred,
                  deferred:result.deferred||0,error:result.deferred?'剩余修改已保留，等待核对。':''};
              });
              window.dispatchEvent(new CustomEvent('keeper-merged',{detail:{sent:item.state,saved:result.state}}));
              continue;
            }
            await commit(item);
          }catch(e){
            if(e.status===401||e.status>=500||!e.status&&!e.code)throw e;
            await db.mutate(item.key,current=>({...current,conflict:['CONFLICT','PAGE_CONFLICT','MERGE_PENDING'].includes(e.code),error:e.message}));lastError=e.message;
          }
        }
      }catch(error){disconnected(error);}
      finally{running=false;event();}
    })();await working;return status();
  }
  function use(result){active=result.state._projectId;remoteNew=false;checkedAt=null;activate(result);db.put('active',{value:active}).catch(()=>{});return clone(result.state);}
  D.bootstrap=async()=>{
    const remembered=(await db.get('active'))?.value,local=remembered&&await db.get('project:'+remembered);
    let result;try{result=local?{state:clone(local.state),revision:local.revision}:await cacheProject(await remote('bootstrap'));}catch(e){location.replace('/login');throw e;}
    use(result);booting=false;schedule();setTimeout(background,0);return {...result,settings:{mode:'server'},taskWarnings:0};
  };
  D.projects=async()=>{
    const list=(await db.get('library'))?.value||[],cached=await db.all('project:');
    const map=new Map(list.map(p=>[p.id,p]));
    for(const {state:s} of cached){
      map.set(s._projectId,{id:s._projectId,title:s.title,players:s.players??'',duration:s.duration??'',
        facts:s.facts.length,archived:!!s._archived,updatedAt:s.updatedAt});
    }
    return [...map.values()];
  };
  D.saveProject=async(id,state)=>{if(adopting)throw Error('正在采用云端版本，请稍后保存。');await db.mutate('project:'+id,old=>{if(!old)throw Error('缺少本机项目，请重新打开。');return {...old,base:old.dirty?old.base:old.state,kind:'project',state:clone(state),dirty:true,seq:old.seq+1};});event();schedule();return {savedAt:state.updatedAt,local:true};};
  D.createProject=async state=>{const id=crypto.randomUUID(),creationId=crypto.randomUUID(),s={...clone(state),_projectId:id,_clientCreationId:creationId,_archived:false,updatedAt:new Date().toISOString(),_pdfScope:state._pdfScope||crypto.randomUUID()};await db.put('project:'+id,{kind:'project',state:s,revision:null,creationId,dirty:true,seq:1});use({state:s,revision:null});event();schedule();return s;};
  D.archiveProject=async(id,value)=>{const s=(await opened(id)).state;s._archived=!!value;s.updatedAt=new Date().toISOString();await D.saveProject(id,s);return true;};
  let scope,draft;
  D.beginPdfDraft=async()=>{scope=draft=crypto.randomUUID();return true;};
  D.endPdfDraft=async()=>{draft=null;scope=(await db.get('project:'+active)).state._pdfScope||active;return true;};
  const getScope=async()=>scope||((await db.get('project:'+active)).state._pdfScope||active);
  const originalUse=use;
  D.openProject=async id=>{scope=null;draft=null;const state=originalUse(await opened(id));checkCloud();return state;};
  const originalCreate=D.createProject;D.createProject=async s=>{const result=await originalCreate({...s,...(draft?{_pdfScope:draft}:{})});scope=result._pdfScope;draft=null;return result;};
  D.pdfGet=async(kind,id)=>{
    if(kind==='documents'){
      const local=await db.get('document:'+id);if(local)return {...local.meta,bytes:new Uint8Array(local.bytes)};
      const project=(await db.all('project:')).find(p=>p.state.pdf?.id===id),meta=project?.state.pdf||await remote('pdfMeta',id);
      if(!meta)return null;
      const bytes=await(await request('/api/pdf/'+id)).arrayBuffer();await db.put('document:'+id,{meta,bytes,dirty:false,seq:1,kind:'document'});return {...meta,bytes:new Uint8Array(bytes)};
    }
    const scope=await getScope(),key='page:'+scope+':'+id,local=await db.get(key);if(local)return clone(local.value);
    const result=await rpc('pdfGet',kind,id,scope);
    const saved=await db.mutate(key,current=>current||{value:result.value,revision:result.revision,scope,dirty:false,seq:1,kind:'page'});
    return saved.value;
  };
  D.pdfPut=async(kind,value)=>{
    if(adopting)throw Error('正在采用云端版本，请稍后保存校对结果。');
    if(kind==='documents'){const {bytes,...meta}=value;await db.mutate('document:'+value.id,old=>({meta,bytes:clone(bytes),dirty:true,kind:'document',seq:(old?.seq||0)+1}));}
    else{const scope=await getScope();await db.mutate('page:'+scope+':'+value.key,old=>({...old,scope,base:old?.dirty?old.base:old?.value,value:{...clone(value),_modifiedAt:new Date().toISOString()},kind:'page',dirty:true,seq:(old?.seq||0)+1}));}
    event();schedule();return true;
  };
  D.mapAssetGet=async(id,asset)=>{const key='image:'+id+':'+asset,local=await db.get(key);if(local)return new Uint8Array(local.bytes);const bytes=await(await request('/api/map/'+id+'/'+asset)).arrayBuffer();await db.put(key,{bytes,dirty:false,kind:'image',seq:1,projectId:id});return new Uint8Array(bytes);};
  D.mapAssetPut=async(id,value)=>{const bytes=new Uint8Array(value),asset=await hash(bytes);if(bytes.length<33||bytes.length>6*1024*1024||new DataView(bytes.buffer,bytes.byteOffset).getUint32(0)!==0x89504e47)throw Error('底图格式无效。');await db.put('image:'+id+':'+asset,{bytes,projectId:id,dirty:true,kind:'image',seq:1});event();schedule();return {id:asset,width:new DataView(bytes.buffer,bytes.byteOffset).getUint32(16),height:new DataView(bytes.buffer,bytes.byteOffset).getUint32(20)};};
  for(const name of ['settings','saveSettings','setKey','testConnection','expandDescription','history','extractionJobs','extractionJob','stopExtraction','resumeExtraction','repairExtractionDraft'])D[name]=async(...args)=>{
    try{const result=await remote(name,...args);if(['settings','extractionJobs','extractionJob'].includes(name))await db.put('read:'+name+':'+JSON.stringify(args),{value:result});return result;}
    catch(e){if(['settings','extractionJobs','extractionJob'].includes(name)){const cached=await db.get('read:'+name+':'+JSON.stringify(args));if(cached)return cached.value;if(name==='extractionJobs')return [];}throw e;}
  };
  const remoteExtractionJob=D.extractionJob;
  D.extractionJob=async id=>(await db.get('archive-job:'+active+':'+id))?.value||remoteExtractionJob(id);
  D.archivedExtractions=async(id)=>(await db.all('archive-job:'+id+':')).map(record=>record.value);
  async function localTasks(id){
    const records=await db.all('read:extractionJob:');
    const jobs=new Map(records.map(entry=>[entry.value.id,entry.value]));
    for(const job of await D.archivedExtractions(id))jobs.set(job.id,job);
    return [...jobs.values()].filter(job=>job.projectId===id);
  }
  async function saveLocalCopy(archive){
    const state=await restoreLocalProject(archive,db);
    scope=null;draft=null;use({state,revision:null});event();schedule();
    return state;
  }
  D.localBackupFile=async id=>{
    const local=await db.get('project:'+id);
    if(!local)throw Error('本机尚无此模组，请先打开模组。');
    const prefix=pagePrefix(local.state);
    const cached=prefix?await db.all(prefix):[];
    const manifest=(await db.get('manifest:'+id))?.value;
    const expectedPages=manifest&&manifest.revision===local.revision?Object.keys(manifest.pageRevisions).map(Number):[];
    return backupLocalProject(db,local.state,cached.map(page=>page.value).filter(Boolean),{expectedPages,jobs:await localTasks(id)});
  };
  D.backupLocal=async id=>{
    const archive=await D.localBackupFile(id),{state}=await db.get('project:'+id);
    download(archive,state.title.replace(/[<>:"/\\|?*]/g,'_')+'.kpproj');
  };
  D.restoreLocal=async(file=undefined)=>{file??=await pick('.kpproj');return file?saveLocalCopy(file):null;};
  D.localHistory=async id=>(await db.all('history:'+id+':')).map(record=>({
    key:record.key,at:record.at||Number(record.key.split(':').at(-1)),restorable:Array.isArray(record.pages)
  })).sort((a,b)=>b.at-a.at);
  D.restoreLocalHistory=async(id,key)=>{
    if(!key.startsWith('history:'+id+':'))throw Error('历史版本不属于当前模组。');
    const record=await db.get(key);
    if(!Array.isArray(record?.pages))throw Error('此版本仅保留项目草稿，请先下载草稿。');
    const archive=await backupLocalProject(db,record.state,record.pages,{jobs:await localTasks(id)});
    return saveLocalCopy(archive);
  };
  D.exportLocalHistory=async(id,key)=>{
    if(!key.startsWith('history:'+id+':'))throw Error('历史版本不属于当前模组。');
    const record=await db.get(key);
    if(!record?.state)throw Error('本机历史不存在。');
    download(new Blob([JSON.stringify(record.state)],{type:'application/json'}),'本机历史.kp-draft.json');
  };
  // Only append new AI records. Other cloud edits still go through normal
  // revision checks, including any edits in progress in the local window.
  D.wallProject=async(id,ids)=>{
    const {state}=await remote('openProject',id);
    await db.mutate('project:'+id,old=>{
      if(!old||!copyNewRecords(old.state,state,ids))return old;
      if(old.base)copyNewRecords(old.base,state,ids);
      return {...old,seq:old.seq+1};
    });
    return state;
  };
  D.startExtraction=async s=>{await sync();if(await projectPending(s.projectId))throw Error('请先完成本项目资料同步，再开始云端提取。');return remote('startExtraction',s);};
  D.backup=async id=>{await sync();if(await projectPending(id))throw Error('本项目还有待同步资料。请处理同步后再导出云端备份。');return remote('backup',id);};
  D.restore=async()=>{await sync();const state=await remote('restore');if(!state)return null;await cacheProject(await remote('openProject',state._projectId));return D.openProject(state._projectId);};
  D.restoreHistory=async(...args)=>{await sync();if(await projectPending(args[0]))throw Error('请先同步本项目，再恢复云端历史。');const state=await remote('restoreHistory',...args);if(state._projectId===active)return D.refreshCloud();await cacheProject(await remote('openProject',state._projectId));return D.openProject(state._projectId);};
  D.rememberDraft=async()=>{}; // saveProject is itself the durable local write.
  D.recovery=async()=>[];D.discardRecovery=async()=>{};
  D.logout=async()=>{try{await remote('logout');}finally{location.assign('/login');}};
  D.localSyncStatus=status;
  D.reviewConflicts=async()=>{
    const current=await db.get('project:'+active);
    for(const item of await db.dirty()){
      if(item.conflict&&belongsTo(current?.state,item.key))await db.mutate(item.key,latest=>({...latest,conflict:false}));
    }
  };
  D.syncNow=async({pullCloud=false}={})=>{
    const id=active;
    await sync();
    if(online)await checkCloud();
    if(pullCloud&&online&&remoteNew&&id===active&&await D.refreshCloud({onlyIfClean:true}))return {pulled:true};
    return status();
  };
  D.onSyncChanged=fn=>{changed.add(fn);return ()=>changed.delete(fn);};
  D.refreshCloud=async({onlyIfClean=false}={})=>{
    if(adopting)return false;
    const id=active;
    const clean=async()=>!window.KeeperDesktopUI?.hasUnsaved()&&!await projectPending(id);
    adopting=true;
    try{
      await working;await checking;
      if(active!==id||onlyIfClean&&!await clean())return false;
      const projectKey='project:'+id,local=await db.get(projectKey);
      const prefix=pagePrefix(local.state),cached=prefix?await db.all(prefix):[];
      const numbers=cached.map(page=>Number(page.key.split(':').at(-1)));
      const fresh=await remote('syncProject',id,numbers).catch(async error=>{
        if(error.status!==404)throw error;
        const result=await remote('openProject',id),pdf=result.state.pdf;
        const wanted=new Set([...numbers,...result.state.blocks.filter(b=>b.documentId===pdf?.id&&b.page).map(b=>b.page)]);
        const pages=[];
        for(const number of wanted)if(pdf&&number<=pdf.pageCount)pages.push(await rpc('pdfGet','pages',pdf.id+':'+number,result.state._pdfScope||id));
        return {...result,pages};
      });
      if(active!==id)throw Error('已切换项目，请重新确认要采用的云端版本。');
      const nextPrefix=pagePrefix(fresh.state),entries=new Map(),expect=new Map();
      for(const page of cached){
        expect.set(page.key,[page.key,page.seq,page.revision]);
        if(prefix===nextPrefix||page.dirty)entries.set(page.key,undefined);
      }
      for(const page of fresh.pages){
        if(!page.value)continue;
        const key=nextPrefix+page.value.page;
        if(!expect.has(key)){const previous=await db.get(key);expect.set(key,[key,previous?.seq,previous?.revision]);}
        entries.set(key,{...page,scope:fresh.state._pdfScope||id,dirty:false,seq:(expect.get(key)[1]||0)+1,kind:'page'});
      }
      for(const number of numbers){
        if(!nextPrefix||number>fresh.state.pdf.pageCount)continue;
        const key=nextPrefix+number;
        if(entries.get(key))continue;
        if(!expect.has(key)){const previous=await db.get(key);expect.set(key,[key,previous?.seq,previous?.revision]);}
        entries.set(key,{value:null,scope:fresh.state._pdfScope||id,dirty:false,seq:(expect.get(key)[1]||0)+1,kind:'page'});
      }
      const at=Date.now();
      entries.set('history:'+id+':'+at,{state:local.state,pages:cached.map(page=>page.value).filter(Boolean),revision:local.revision,at});
      entries.set(projectKey,{state:fresh.state,revision:fresh.revision,seq:local.seq+1,dirty:false});
      if(onlyIfClean&&(active!==id||!await clean()))return false;
      await db.replace(entries,[[projectKey,local.seq,local.revision],...expect.values()]);
      remoteNew=false;location.reload();return true;
    }finally{adopting=false;}
  };
  setInterval(()=>{if(!booting)D.syncNow().catch(()=>{});},30000);
  window.addEventListener('keeper-remote-change',()=>checkCloud());
  window.addEventListener('online',()=>D.syncNow().catch(()=>{}));
  return D;
}
