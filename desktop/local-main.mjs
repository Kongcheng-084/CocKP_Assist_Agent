import {copyNewRecords} from '../ui/auto-wall.mjs';
// The standalone release starts here directly. The cloud release opens legacy local data only when requested.
import {expandDescription} from '../lib/description-api.mjs';
import {app,BrowserWindow,protocol,net,session,ipcMain,dialog,shell,Menu,safeStorage} from 'electron';
import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';import {createRequire} from 'node:module';import crypto from 'node:crypto';
import {providerInfo,modelFor,providerError} from '../ui/providers.mjs';
import {Store,atomicWrite} from './store.mjs';import {extractRequest,MODEL} from '../lib/keeper-api.mjs';
import {ExtractionJobs,publishRun} from './extraction-jobs.mjs';
import {showTutorial,tutorialStart} from './tutorial.mjs';
const require=createRequire(import.meta.url),base=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const standalone=require('../package.json').keeperEdition==='standalone';
const core=require('../ui/core.js');
const dataArg=process.argv.find(x=>x.startsWith('--data-dir='));
const title=standalone?'KP 备团台 · 独立版':'KP 备团台';
app.setName(standalone?'KP备团台独立版':'KP备团台');
if(dataArg&&!app.isPackaged)app.setPath('userData',path.resolve(dataArg.slice(11)));
else app.setPath('userData',path.join(app.getPath('appData'),standalone?'KeeperPrepStandalone':'KeeperPrepDesk'));
const userData=app.getPath('userData'),root=standalone?path.join(userData,'library'):userData;
let store,jobs,win,allowClose=false,closing=false,pdfScope=null,draftScope=null;let connectionJob=null,descriptionBusy=false;
protocol.registerSchemesAsPrivileged([{scheme:'keeper',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true,stream:true}}]);
const lock=app.requestSingleInstanceLock();if(!lock)app.quit();else app.on('second-instance',()=>{win?.show();if(win?.isMinimized())win.restore();win?.focus();});
const trusted=url=>{try{const u=new URL(url);return u.protocol==='keeper:'&&u.hostname==='desk';}catch{return false;}};
const safeError=e=>String(e.message||'操作未完成').replace(/sk-[A-Za-z0-9_-]+/g,'[已隐藏密钥]');
async function openLibrary(){
  if(standalone){
    const initialized=await fs.stat(root).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});
    if(!initialized){
      const seed=await fs.readFile(path.join(base,'..','starter.kpproj'));
      await fs.mkdir(userData,{recursive:true});
      const staging=await fs.mkdtemp(path.join(userData,'library-setup-'));
      const draft=new Store(staging);
      const project=await draft.importBackup(seed,{keepTitle:true});
      await draft.activate(project._projectId);
      await fs.rename(staging,root);
    }
  }
  return new Store(root).init(core.sample());
}
function bind(name,fn){ipcMain.handle('keeper:'+name,async(event,...args)=>{if(!trusted(event.senderFrame?.url)||event.sender!==win?.webContents)throw new Error('拒绝外部调用。');try{return await fn(...args);}catch(e){throw new Error(safeError(e));}});}
async function key(providerId='openai'){const provider=providerInfo(providerId);try{const encrypted=await fs.readFile(path.join(root,provider.keyFile));const result=await safeStorage.decryptStringAsync(encrypted);return result.result;}catch(e){if(e.code==='ENOENT')return '';throw new Error('无法解密 '+provider.name+' 本机密钥，请在应用设置中重新保存。');}}
async function setKey(providerId,value){const provider=providerInfo(providerId);if(typeof value!=='string'||!/^[-A-Za-z0-9_.]{16,512}$/.test(value.trim()))throw new Error('密钥格式不正确，请粘贴完整的 '+provider.name+' API 密钥。');if(!await safeStorage.isAsyncEncryptionAvailable())throw new Error('Windows 安全存储暂不可用，密钥未保存。');const encrypted=await safeStorage.encryptStringAsync(value.trim());await atomicWrite(path.join(root,provider.keyFile),encrypted);return {provider:provider.id,configured:true};}
async function settings(selectedProvider){const s=await store.settings(),provider=providerInfo(selectedProvider||s.provider||'openai');let configured=false;try{configured=!!await key(provider.id);}catch{}return {provider:provider.id,providerName:provider.name,activeProvider:s.provider||'openai',model:modelFor(s,provider.id),proxy:s.proxy||'',configured,dataDirectory:root,version:app.getVersion()};}
async function setProxy(proxy){await session.defaultSession.setProxy(proxy?{mode:'fixed_servers',proxyRules:proxy,proxyBypassRules:'<local>'}:{mode:'system'});await session.defaultSession.closeAllConnections();}
async function activate(id){await store.activate(id);const state=await store.load(id);pdfScope=state._pdfScope||id;draftScope=null;return state;}
async function showError(title,message){await dialog.showMessageBox(win,{type:'error',title,message,buttons:['知道了']});}
// Serialize the end of a background run and the renderer's delayed saves.
let writing=Promise.resolve();
const freshRecords=new Map();
function serialize(fn){
 const result=writing.then(fn);
 writing=result.catch(()=>{});
 return result;
}
function installIpc(){
 bind('wallProject',id=>store.load(id));
 bind('bootstrap',async()=>{const s=await store.settings();let state;try{state=await activate(s.activeId);}catch{const list=await store.list();const usable=list.find(x=>!x.archived&&!x.damaged);state=usable?await activate(usable.id):await store.create(core.sample());if(!usable)await activate(state._projectId);}return {state,settings:await settings(),taskWarnings:jobs.loadWarnings.length};});
 bind('expandDescription',async spec=>{if(descriptionBusy)throw Error('已有描述正在扩写，请等待完成。');descriptionBusy=true;try{const config=await settings();return await expandDescription(spec,config,await key(config.provider),(url,options)=>net.fetch(url,options));}finally{descriptionBusy=false;}});
 bind('projects',()=>store.list());
 bind('extractionJobs',()=>jobs.list());bind('extractionJob',id=>jobs.get(id));
 bind('startExtraction',async spec=>{const state=await store.load(spec.projectId);if(state.pdf?.id!==(spec.documentId||undefined)||state.sourceName!==spec.sourceName)throw new Error('原文所属项目已变化，请重新检查。');const config=await settings();if(config.provider!==spec.provider||config.model!==spec.model)throw new Error('模型设置已变化，请重新检查本次输入。');if(!config.configured)throw new Error('请先保存所选服务商的密钥。');return jobs.start(spec);});
 bind('stopExtraction',id=>jobs.stop(id));bind('resumeExtraction',id=>jobs.resume(id));
 bind('repairExtractionDraft',(id,recordId,fact)=>jobs.repair(id,recordId,fact));
 bind('createProject',async state=>{const next=await store.create({...state,...(state.pdf&&draftScope?{_pdfScope:draftScope}:{})});return activate(next._projectId);});
 bind('saveProject',(id,s)=>serialize(async()=>{
   const fresh=freshRecords.get(id);
   if(fresh?.size){
     for(const group of s.aiGroups||[])fresh.delete(group.id);
     if(fresh.size)copyNewRecords(s,await store.load(id),fresh);
   }
   return store.save(id,s);
 }));bind('openProject',activate);
 bind('archiveProject',async(id,archived)=>{const s=await store.load(id);s._archived=!!archived;s.updatedAt=new Date().toISOString();await store.save(id,s);return true;});
 bind('beginPdfDraft',()=>{draftScope=crypto.randomUUID();pdfScope=draftScope;return true;});
 bind('endPdfDraft',async()=>{const s=await store.settings();pdfScope=(await store.load(s.activeId))._pdfScope||s.activeId;draftScope=null;return true;});
 bind('pdfGet',(kind,id)=>store.pdfGet(kind,id,pdfScope));bind('pdfPut',(kind,value)=>{const scope=pdfScope;return serialize(()=>store.pdfPut(kind,value,scope));});
 bind('mapAssetPut',(id,bytes)=>store.mapAssetPut(id,bytes));bind('mapAssetGet',(id,assetId)=>store.mapAssetGet(id,assetId));
 bind('history',id=>store.history(id));bind('restoreHistory',async(id,name)=>{await store.restoreHistory(id,name);return activate(id);});
 bind('backup',async id=>{await store.queue;await jobs.queue;const s=await store.load(id);const target=await dialog.showSaveDialog(win,{title:'保存完整项目备份',defaultPath:s.title.replace(/[<>:"/\\|?*]/g,'_')+'.kpproj',filters:[{name:'KP 备团项目',extensions:['kpproj']}]});if(target.canceled)return {canceled:true};const bytes=await store.backup(id);await atomicWrite(target.filePath,bytes);return {saved:true,path:target.filePath};});
 bind('restore',async()=>{const selected=await dialog.showOpenDialog(win,{title:'恢复项目备份',properties:['openFile'],filters:[{name:'KP 备团项目',extensions:['kpproj']}]});if(selected.canceled)return null;const bytes=await fs.readFile(selected.filePaths[0]);const next=await store.importBackup(bytes);await jobs.init();return activate(next._projectId);});
 bind('settings',settings);bind('setKey',setKey);
 bind('importKey',async providerId=>{const provider=providerInfo(providerId);const result=await dialog.showOpenDialog(win,{title:'选择存有 '+provider.keyEnv+' 的本地配置文件',properties:['openFile'],filters:[{name:'配置文件',extensions:['local','env','txt','vars']},{name:'所有文件',extensions:['*']}]});if(result.canceled)return {canceled:true};const stat=await fs.stat(result.filePaths[0]);if(stat.size>1024*1024)throw new Error('配置文件过大。');const text=await fs.readFile(result.filePaths[0],'utf8');let value;for(const line of text.split(/\r?\n/)){const pos=line.indexOf('=');if(pos>0&&line.slice(0,pos).trim()===provider.keyEnv){value=line.slice(pos+1).trim();if((value.startsWith('"')&&value.endsWith('"'))||(value.startsWith("'")&&value.endsWith("'")))value=value.slice(1,-1);break;}}if(!value)throw new Error('未在该文件中找到 '+provider.keyEnv+'。');return setKey(provider.id,value);});
 bind('saveSettings',async s=>{if(connectionJob)throw new Error('请等待连接测试完成。');const provider=providerInfo(s?.provider);if(typeof s.model!=='string'||!/^[a-zA-Z0-9._:-]{1,100}$/.test(s.model))throw new Error('模型名称无效。');const proxy=String(s.proxy||'').trim();if(proxy&&!/^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}$/.test(proxy))throw new Error('代理请填写 http://127.0.0.1:端口，留空使用系统代理。');const old=await store.settings(),models={...old.models,[provider.id]:s.model};if(jobs.running&&proxy!==(old.proxy||''))throw new Error('请先停止后台提取，再更改代理。');if(!models.openai&&old.model)models.openai=old.model;if(proxy!==(old.proxy||''))await setProxy(proxy);await store.patchSettings({provider:provider.id,models,proxy});return settings();});
 bind('testConnection',async()=>{if(connectionJob)throw new Error('连接测试正在进行。');const config=await settings(),provider=providerInfo(config.provider),secret=await key(provider.id);if(!secret)throw new Error('请先保存 '+provider.name+' 密钥。');connectionJob=new AbortController();const timer=setTimeout(()=>connectionJob.abort(),20000);try{const url=provider.id==='deepseek'?provider.modelsEndpoint:provider.modelsEndpoint+'/'+encodeURIComponent(config.model);const r=await net.fetch(url,{headers:{Authorization:'Bearer '+secret},signal:connectionJob.signal});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(providerError(provider.id,r.status,d));if(provider.id==='deepseek'&&!d.data?.some(m=>m.id===config.model))throw new Error('DeepSeek 已连接，但模型列表中没有 '+config.model+'，请检查模型名称。');return {ok:true,message:provider.name+' 连接成功，模型可访问。实际提取仍会检查余额与配额。'};}catch(e){if(e.message?.startsWith('net::')||e.name==='AbortError')throw new Error('连接 '+provider.name+' 超时或被网络阻断。请检查网络或本机 HTTP 代理。');throw e;}finally{clearTimeout(timer);connectionJob=null;}});
 bind('revealData',async()=>shell.openPath(root));
 bind('closeReady',async()=>{await store.queue;await jobs.shutdown();allowClose=true;win.close();});bind('closeFailed',async()=>{closing=false;await showError('资料未保存','关闭已取消。请先导出备份，检查本地磁盘后再退出。');});
}
const MIME={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.mjs':'text/javascript;charset=utf-8','.css':'text/css;charset=utf-8','.wasm':'application/wasm','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.gz':'application/octet-stream','.bcmap':'application/octet-stream'};
async function serve(request){const u=new URL(request.url);if(u.hostname!=='desk')return new Response('Forbidden',{status:403});
 if(standalone&&u.pathname==='/lightless-data.js')return new Response('',{headers:{'Content-Type':MIME['.js']}});
 if(u.pathname==='/api/extract'){const config=await settings();const secret=await key(config.provider);const normalized=new Request('https://keeper.desktop/api/extract',{method:request.method,headers:{origin:'https://keeper.desktop','oai-authenticated-user-id':'desktop-owner','content-type':'application/json'},...(request.method==='POST'?{body:await request.text()}:{}),signal:request.signal});return extractRequest(normalized,{AI_PROVIDER:config.provider,AI_API_KEY:typeof secret==='string'?secret:'',AI_MODEL:config.model},(url,options)=>net.fetch(url,options));}
 if(request.method!=='GET')return new Response('Method not allowed',{status:405});let relative;try{relative=decodeURIComponent(u.pathname);}catch{return new Response('Invalid path',{status:400});}
 const folder=path.join(base,'ui'),file=path.resolve(folder,'.'+(relative==='/'?'/index.html':relative));if(!file.startsWith(folder+path.sep))return new Response('Forbidden',{status:403});
 try{const bytes=await fs.readFile(file);return new Response(bytes,{headers:{'Content-Type':MIME[path.extname(file)]||'application/octet-stream','Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-src 'none'",'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}});}catch{return new Response('Not found',{status:404});}
}
if(lock)app.whenReady().then(async()=>{
 store=await openLibrary();
 jobs=await new ExtractionJobs({root,onComplete:job=>serialize(async()=>{
   const wall=await publishRun(store,job);
   if(!freshRecords.has(job.projectId))freshRecords.set(job.projectId,new Set());
   freshRecords.get(job.projectId).add(job.id);
   return wall;
 }),onChange:list=>{if(win&&!win.isDestroyed())win.webContents.send('keeper:extraction-changed',list);},prepare:async job=>{
  const secret=await key(job.provider);if(!secret)throw new Error('请先保存 '+job.providerName+' 密钥，再继续任务。');
  return async(input,signal)=>{const request=new Request('https://keeper.desktop/api/extract',{method:'POST',headers:{origin:'https://keeper.desktop','oai-authenticated-user-id':'desktop-job','content-type':'application/json'},body:JSON.stringify({...input,provider:job.provider,model:job.model}),signal});const r=await extractRequest(request,{AI_PROVIDER:job.provider,AI_API_KEY:secret,AI_MODEL:job.model,DESKTOP_JOB:true},(url,options)=>net.fetch(url,options));const data=await r.json();if(!r.ok)throw Object.assign(new Error(data.error||'提取未完成。'),{code:data.code,diagnostic:data.diagnostic});return data;};
 }}).init();
 installIpc();protocol.handle('keeper',serve);const s=await store.settings();await setProxy(s.proxy||'');
 session.defaultSession.setPermissionRequestHandler((_w,_p,cb)=>cb(false));session.defaultSession.setPermissionCheckHandler(()=>false);
 session.defaultSession.webRequest.onBeforeRequest((details,cb)=>{let allowed=false;try{const u=new URL(details.url);allowed=u.protocol==='keeper:'&&u.hostname==='desk'||['blob:','data:','devtools:'].includes(u.protocol)||u.protocol==='https:'&&['api.openai.com','api.deepseek.com'].includes(u.hostname);}catch{}cb({cancel:!allowed});});
 Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'文件',submenu:[{role:'close',label:'退出'}]},{label:'编辑',submenu:[{role:'undo',label:'撤销'},{role:'redo',label:'重做'},{type:'separator'},{role:'cut',label:'剪切'},{role:'copy',label:'复制'},{role:'paste',label:'粘贴'},{role:'selectAll',label:'全选'}]},{label:'视图',submenu:[{role:'resetZoom',label:'实际大小'},{role:'zoomIn',label:'放大'},{role:'zoomOut',label:'缩小'},{role:'togglefullscreen',label:'全屏'}]}]));
 win=new BrowserWindow({width:1320,height:900,minWidth:820,minHeight:620,show:false,title,icon:path.join(base,'desktop','icon.png'),backgroundColor:'#f8f4ee',autoHideMenuBar:true,webPreferences:{preload:path.join(base,'desktop','preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
 win.webContents.setWindowOpenHandler(({url})=>{if(url===tutorialStart&&trusted(win.webContents.getURL())){void showTutorial(win);return {action:'deny'};}try{const u=new URL(url);if(u.protocol==='https:'&&['platform.openai.com','developers.openai.com','platform.deepseek.com','api-docs.deepseek.com'].includes(u.hostname))shell.openExternal(url);}catch{}return {action:'deny'};});
 win.webContents.on('will-navigate',(event,url)=>{if(!trusted(url))event.preventDefault();});
 win.on('close',event=>{if(allowClose)return;event.preventDefault();if(closing)return;closing=true;win.webContents.send('keeper:before-close');setTimeout(async()=>{if(!closing||allowClose||win.isDestroyed())return;closing=false;const result=await dialog.showMessageBox(win,{type:'warning',message:'应用尚未完成保存。',detail:'建议继续等待，避免丢失最后的编辑。',buttons:['继续等待','直接退出'],defaultId:0,cancelId:0});if(result.response===1){allowClose=true;win.close();}},5000);});
 win.once('ready-to-show',()=>win.show());await win.loadURL('keeper://desk/index.html');
}).catch(e=>{dialog.showErrorBox('KP 备团台启动失败',safeError(e));app.exit(1);});
app.on('window-all-closed',()=>app.quit());
