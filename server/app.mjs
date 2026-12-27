import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {Store,projectId,documentId,projectValid} from '../desktop/store.mjs';
import {ExtractionJobs,publishRun} from '../desktop/extraction-jobs.mjs';
import {extractRequest} from '../lib/keeper-api.mjs';
import {expandDescription} from '../lib/description-api.mjs';
import {tutorialPage} from '../lib/tutorial-page.mjs';
import {providerInfo,modelFor,providerError} from '../ui/providers.mjs';
import {Auth,KeyVault,fail,validateConfig} from './security.mjs';

const base=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const require=createRequire(import.meta.url),sample=require('../ui/lightless-data.js');
const version=JSON.parse(await fs.readFile(path.join(base,'package.json'),'utf8')).version;
const revision=value=>crypto.createHash('sha256').update(JSON.stringify(value??null)).digest('hex');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.pfb':'application/octet-stream','.bcmap':'application/octet-stream','.gz':'application/octet-stream'};
const csp="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'";
async function body(req,limit){
  if(Number(req.headers['content-length'])>limit)throw fail(413,'文件或请求超过大小限制。');
  const parts=[];let size=0;
  for await(const part of req){size+=part.length;if(size>limit)throw fail(413,'文件或请求超过大小限制。');parts.push(part);}
  return Buffer.concat(parts);
}
async function jsonBody(req,limit=16*1024*1024){
  if(!String(req.headers['content-type']).startsWith('application/json'))throw fail(415,'需要 JSON 请求。');
  try{return JSON.parse(await body(req,limit));}catch(e){if(e.status)throw e;throw fail(400,'请求格式无效。');}
}
function json(res,data,status=200){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));}

// One process owns a data directory. All owner mutations share this lock, including revision checks.
export async function createKeeperServer(config,{fetchImpl=fetch,prepareJob}={}){
  validateConfig(config);
  const store=await new Store(config.root).init(structuredClone(sample));
  const identityFile=path.join(config.root,'.server-instance.json');
  try{await fs.writeFile(identityFile,JSON.stringify({id:crypto.randomUUID()}),{flag:'wx',mode:0o600});}catch(e){if(e.code!=='EEXIST')throw e;}
  const instanceId=JSON.parse(await fs.readFile(identityFile,'utf8')).id;
  if(typeof instanceId!=='string'||!/^[a-f0-9-]{36}$/.test(instanceId))throw Error('服务器身份记录损坏，请从备份恢复。');
  const vault=new KeyVault(path.join(config.root,'secrets'),config.masterKey),auth=await new Auth(config).init(),streams=new Set();
  let mutationQueue=Promise.resolve(),descriptionBusy=false,connectionBusy=false,closing=false;
  const serial=fn=>{const next=mutationQueue.then(fn);mutationQueue=next.catch(()=>{});return next;};
  const emit=(event,data)=>{for(const stream of streams)if(!stream.res.destroyed)stream.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);};
  const jobs=await new ExtractionJobs({root:config.root,onComplete:job=>serial(()=>publishRun(store,job,changed)),onChange:list=>emit('jobs',list),prepare:prepareJob|| (async job=>{
    const secret=await vault.get(job.provider);if(!secret)throw Error('请先在应用设置中保存 '+job.providerName+' 密钥。');
    return async(input,signal)=>{
      const request=new Request('https://keeper.server/api/extract',{method:'POST',headers:{origin:'https://keeper.server','oai-authenticated-user-id':'server-owner','content-type':'application/json'},body:JSON.stringify({...input,provider:job.provider,model:job.model}),signal});
      const r=await extractRequest(request,{AI_PROVIDER:job.provider,AI_API_KEY:secret,AI_MODEL:job.model,DESKTOP_JOB:true},fetchImpl),data=await r.json();
      if(!r.ok)throw Object.assign(Error(data.error||'提取未完成。'),{code:data.code,diagnostic:data.diagnostic});return data;
    };
  })}).init();
  async function settings(selected){const s=await store.settings(),p=providerInfo(selected||s.provider||'openai');return {provider:p.id,providerName:p.name,activeProvider:s.provider||'openai',model:modelFor(s,p.id),configured:!!await vault.get(p.id),proxy:'',version,mode:'server',passwordChange:true};}
  async function opened(id){const state=await store.load(id);return {state,revision:revision(state)};}
  async function check(id,expected){const current=await store.load(id);if(typeof expected!=='string'||revision(current)!==expected)throw fail(409,'其他设备已修改这个项目。当前修改已留在本机，请先下载未同步修改，再重新载入。','CONFLICT');return current;}
  function changed(id,s){emit('project',{id,revision:revision(s)});}
  function scope(value){return projectId(value);}
  async function syncProject(id,requested){
    if(requested!==undefined&&(!Array.isArray(requested)||requested.length>200||requested.some(page=>!Number.isInteger(page)||page<1||page>200)))throw fail(400,'同步页码无效。');
    return serial(async()=>{
      const result=await opened(id),pageRevisions={},pages=[];
      const {state}=result;
      if(state.pdf){
        const {id:document,pageCount}=state.pdf,pdfScope=state._pdfScope||id;
        const folder=store.pageFolder(pdfScope,document);
        const names=await fs.readdir(folder).catch(error=>{if(error.code==='ENOENT')return [];throw error;});
        const wanted=new Set(requested||[]);
        if(requested)for(const block of state.blocks)if(block.documentId===document&&block.page)wanted.add(block.page);
        for(const name of names){
          if(!/^\d{1,3}\.json$/.test(name))continue;
          const number=Number(name.slice(0,-5));
          if(number<1||number>pageCount)continue;
          const value=await store.pdfGet('pages',document+':'+number,pdfScope);
          if(value){const rev=revision(value);pageRevisions[number]=rev;if(wanted.has(number))pages.push({value,revision:rev});}
        }
      }
      return {revision:result.revision,pageRevisions,...(requested?{state,pages}:{})};
    });
  }
  const rpc={
    bootstrap:async preferred=>{const s=await store.settings();let id=preferred||s.activeId;try{await store.load(id);}catch{const list=await store.list();id=list.find(p=>!p.damaged&&!p.archived)?.id;if(!id)id=(await store.create(structuredClone(sample)))._projectId;}return {...await opened(id),taskWarnings:jobs.loadWarnings.length};},
    projects:()=>store.list(),openProject:opened,syncProject,
    createProject:async(s,pdfScope)=>{if(pdfScope)scope(pdfScope);const next=await store.create({...s,...(s.pdf&&pdfScope?{_pdfScope:pdfScope}:{})});return opened(next._projectId);},
    createLocalProject:(id,s,creationId)=>serial(async()=>{
      projectId(id);projectId(creationId);if(s?._projectId!==id||s._clientCreationId!==creationId||!projectValid(s))throw fail(400,'本机项目格式无效。');if(s._pdfScope)scope(s._pdfScope);
      let exists=true;try{await fs.access(path.join(config.root,'projects',id,'project.json'));}catch(e){if(e.code==='ENOENT')exists=false;else throw e;}
      if(exists){const existing=await store.load(id);if(existing._clientCreationId!==creationId)throw fail(409,'项目编号已被占用，请保留本机资料。','CONFLICT');return opened(id);}
      await store.save(id,s);return opened(id);
    }),
    saveProject:(id,s,expected)=>serial(async()=>{const current=await check(id,expected);if(s._pdfScope!==current._pdfScope)throw fail(400,'项目的 PDF 范围不能在保存时更改。');await store.save(id,s);const result=await opened(id);changed(id,result.state);return {revision:result.revision,savedAt:s.updatedAt};}),
    archiveProject:(id,archived,expected)=>serial(async()=>{const s=await check(id,expected);s._archived=!!archived;s.updatedAt=new Date().toISOString();await store.save(id,s);changed(id,s);return true;}),
    beginPdfDraft:()=>crypto.randomUUID(),endPdfDraft:()=>true,
    pdfGet:async(kind,id,pdfScope)=>{scope(pdfScope);if(kind!=='pages')throw fail(400,'PDF 原文件请通过文件接口读取。');const value=await store.pdfGet(kind,id,pdfScope);return {value,revision:revision(value)};},
    pdfPut:(kind,value,pdfScope,expected)=>serial(async()=>{scope(pdfScope);if(kind!=='pages')throw fail(400,'PDF 原文件请通过文件接口上传。');const current=await store.pdfGet(kind,value.key,pdfScope);if(revision(current)!==expected)throw fail(409,'该 PDF 页已在其他设备上修改，请重新打开原文后再校对。','PAGE_CONFLICT');await store.pdfPut(kind,value,pdfScope);emit('page',{scope:pdfScope});return {revision:revision(value)};}),
    pdfMeta:async id=>{documentId(id);try{return JSON.parse(await fs.readFile(path.join(config.root,'documents',id,'document.json'),'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}},
    history:id=>store.history(id),
    restoreHistory:(id,name,expected)=>serial(async()=>{await check(id,expected);await store.restoreHistory(id,name);const result=await opened(id);changed(id,result.state);return result;}),
    settings,saveSettings:async s=>{const p=providerInfo(s?.provider);if(typeof s.model!=='string'||!/^[\w.:-]{1,100}$/.test(s.model))throw fail(400,'模型名称无效。');const old=await store.settings();await store.patchSettings({provider:p.id,models:{...old.models,[p.id]:s.model}});return settings();},
    setKey:(id,value)=>vault.set(id,value),
    testConnection:async()=>{if(connectionBusy)throw fail(409,'连接测试正在进行。');connectionBusy=true;try{const s=await settings(),p=providerInfo(s.provider),key=await vault.get(p.id);if(!key)throw fail(400,'请先保存密钥。');const r=await fetchImpl(p.modelsEndpoint+(p.id==='openai'?'/'+encodeURIComponent(s.model):''),{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(20000)}),d=await r.json().catch(()=>({}));if(!r.ok)throw fail(400,providerError(p.id,r.status,d));if(p.id==='deepseek'&&!d.data?.some(m=>m.id===s.model))throw fail(400,'服务已连接，但模型名称不在可用列表中。');return {ok:true,message:p.name+' 连接成功，模型可访问。'};}finally{connectionBusy=false;}},
    expandDescription:async spec=>{if(descriptionBusy)throw fail(409,'已有描述正在扩写，请等待完成。');descriptionBusy=true;try{const s=await settings();return await expandDescription(spec,s,await vault.get(s.provider),fetchImpl);}finally{descriptionBusy=false;}},
    extractionJobs:()=>jobs.list(),extractionJob:id=>jobs.get(id),
    startExtraction:async spec=>{const state=await store.load(spec.projectId),s=await settings();if(state.pdf?.id!==(spec.documentId||undefined)||state.sourceName!==spec.sourceName)throw fail(409,'原文所属项目已变化，请重新检查。');if(s.provider!==spec.provider||s.model!==spec.model)throw fail(409,'模型设置已变化，请重新检查本次输入。');if(!s.configured)throw fail(400,'请先保存所选服务商的密钥。');return jobs.start(spec);},
    stopExtraction:id=>jobs.stop(id),resumeExtraction:id=>jobs.resume(id),repairExtractionDraft:(id,recordId,fact)=>jobs.repair(id,recordId,fact)
  };
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',csp);res.setHeader('X-Frame-Options','DENY');
    if(config.origin.startsWith('https:'))res.setHeader('Strict-Transport-Security','max-age=31536000');
    try{
      if(closing)throw fail(503,'服务正在重启，请稍后重试。');
      const u=new URL(req.url,'http://local');let pathname;try{pathname=decodeURIComponent(u.pathname);}catch{throw fail(400,'地址无效。');}
      if(pathname==='/healthz'&&req.method==='GET')return json(res,{ok:true,instanceId,mode:'server',version});
      if(pathname==='/api/login'&&req.method==='POST'){auth.mutation(req);const data=await jsonBody(req,4096),s=await auth.login(req,data.password);res.setHeader('Set-Cookie',auth.cookie(s.token));return json(res,{ok:true});}
      const publicFile=['/web-login.mjs','/web-login.css'].includes(pathname),session=auth.session(req);
      if(!session&&!pathname.startsWith('/api/')&&!publicFile){if(pathname==='/'||pathname==='/index.html'||pathname==='/login'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(await fs.readFile(path.join(base,'ui','web-login.html')));}throw fail(401,'请先登录。');}
      if(pathname.startsWith('/api/')){
        auth.require(req);
        if(req.method==='POST')auth.mutation(req,session);
        if(pathname==='/api/session'&&req.method==='GET')return json(res,{csrf:session.csrf,version});
        if(pathname==='/api/password'&&req.method==='POST'){
          const data=await jsonBody(req,8192);
          if(!data||typeof data!=='object'||Array.isArray(data))throw fail(400,'请求格式无效。');
          return await serial(async()=>{
            auth.mutation(req,auth.require(req));
            const updated=await auth.changePassword(req,data);
            for(const stream of streams)if(!auth.sessions.has(stream.session.token))stream.res.end();
            res.setHeader('Set-Cookie',auth.cookie(updated.token));
            return json(res,{csrf:updated.csrf});
          });
        }
        if(pathname==='/api/logout'&&req.method==='POST'){auth.sessions.delete(session.token);for(const stream of streams)if(stream.session===session)stream.res.end();res.setHeader('Set-Cookie',auth.cookie('',0));return json(res,{ok:true});}
        if(pathname==='/api/events'&&req.method==='GET'){
          if([...streams].filter(s=>s.session===session).length>=8)throw fail(429,'打开的页面过多，请关闭部分标签页。');
          res.writeHead(200,{'Content-Type':'text/event-stream','Connection':'keep-alive','X-Accel-Buffering':'no'});res.write(`event: jobs\ndata: ${JSON.stringify(jobs.list())}\n\n`);
          const stream={res,session};streams.add(stream);const pulse=setInterval(()=>{if(session.expires<Date.now()||!auth.sessions.has(session.token))res.end();else res.write(': heartbeat\n\n');},20000);pulse.unref();res.on('close',()=>{clearInterval(pulse);streams.delete(stream);});return;
        }
        if(pathname.startsWith('/api/rpc/')&&req.method==='POST'){const name=pathname.slice(9);if(!Object.hasOwn(rpc,name))throw fail(404,'没有这项操作。');const args=await jsonBody(req);if(!Array.isArray(args)||args.length>8)throw fail(400,'参数格式无效。');return json(res,{result:(await rpc[name](...args))??null});}
        if(pathname.startsWith('/api/pdf/')&&req.method==='GET'){const id=documentId(pathname.slice(9));const file=await fs.readFile(path.join(config.root,'documents',id,'original.pdf'));res.setHeader('Content-Type','application/pdf');return res.end(file);}
        if(pathname==='/api/pdf'&&req.method==='POST'){const bytes=await body(req,50*1024*1024);let meta;try{meta=JSON.parse(Buffer.from(String(req.headers['x-document-meta']),'base64url').toString());}catch{throw fail(400,'PDF 信息无效。');}await store.pdfPut('documents',{...meta,bytes});return json(res,{ok:true});}
        if(pathname.startsWith('/api/map/')&&req.method==='GET'){const [id,asset]=pathname.slice(9).split('/');const bytes=await store.mapAssetGet(id,asset);res.setHeader('Content-Type','image/png');return res.end(bytes);}
        if(pathname.startsWith('/api/map/')&&req.method==='POST'){const id=projectId(pathname.slice(9));return json(res,await store.mapAssetPut(id,await body(req,6*1024*1024)));}
        if(pathname.startsWith('/api/backup/')&&req.method==='GET'){const id=projectId(pathname.slice(12));await jobs.queue;const bytes=await store.backup(id),s=await store.load(id);res.setHeader('Content-Type','application/octet-stream');res.setHeader('Content-Disposition',`attachment; filename="keeper.kpproj"; filename*=UTF-8''${encodeURIComponent(s.title.replace(/[<>:"/\\|?*\r\n]/g,'_')+'.kpproj')}`);return res.end(bytes);}
        if(pathname==='/api/restore'&&req.method==='POST'){const bytes=await body(req,100*1024*1024);const result=await serial(async()=>{const next=await store.importBackup(bytes);await jobs.init();return opened(next._projectId);});return json(res,result);}
        if(pathname==='/api/import-draft'&&req.method==='POST'){const state=await jsonBody(req);const result=await serial(async()=>{await jobs.queue;const archive=await store.backup(state._projectId,state),next=await store.importBackup(archive);next.title=state.title.slice(0,140)+'（未同步副本）';await store.save(next._projectId,next);await jobs.init();return opened(next._projectId);});return json(res,result);}
        throw fail(404,'没有这个接口。');
      }
      if(!['GET','HEAD'].includes(req.method))throw fail(405,'请求方式不支持。');
      if(pathname==='/tutorial'){
        const html=tutorialPage(await fs.readFile(path.join(base,'ui','index.html'),'utf8'));
        res.setHeader('X-Frame-Options','SAMEORIGIN');
        res.setHeader('Content-Security-Policy',csp.replace("frame-ancestors 'none'","frame-ancestors 'self'").replace("connect-src 'self' blob:","connect-src 'none'").replace("form-action 'self'","form-action 'none'"));
        res.setHeader('Content-Type','text/html; charset=utf-8');
        res.setHeader('Content-Length',Buffer.byteLength(html));
        return res.end(req.method==='HEAD'?undefined:html);
      }
      const folder=path.join(base,'ui'),relative=pathname==='/'||pathname==='/login'?'/index.html':pathname;
      if(relative.split(/[\\/]/).some(s=>s.startsWith('.'))||relative.includes('\\'))throw fail(404,'未找到文件。');
      const file=path.resolve(folder,'.'+relative);if(!file.startsWith(folder+path.sep))throw fail(404,'未找到文件。');
      let bytes=await fs.readFile(file);
      if(relative==='/index.html')bytes=Buffer.from(bytes.toString().replace('src="desktop-bootstrap.mjs"','src="web-bootstrap.mjs"').replace('</head>','<link rel="stylesheet" href="web.css"></head>'));
      if(relative.startsWith('/vendor/'))res.setHeader('Cache-Control','private, max-age=86400');
      res.setHeader('Content-Type',MIME[path.extname(file)]||'application/octet-stream');res.setHeader('Content-Length',bytes.length);res.end(req.method==='HEAD'?undefined:bytes);
    }catch(error){
      if(res.headersSent){res.end();return;}
      const status=error.status||(error.code==='ENOENT'?404:400);
      let message=String(error.message||'操作未完成。').replace(/sk-[\w.-]+/g,'[已隐藏密钥]');
      if(error.code&&['ENOENT','EACCES','EPERM','ENOSPC','EISDIR'].includes(error.code))message=error.code==='ENOENT'?'文件不存在。':'服务器无法读写资料，请检查磁盘空间和目录权限。';
      if(error instanceof TypeError||error instanceof SyntaxError||['AbortError','TimeoutError'].includes(error.name))message='请求未完成，请检查输入或服务器网络后重试。';
      json(res,{error:message,code:error.code},status);
    }
  });
  server.requestTimeout=300000;server.headersTimeout=15000;server.maxHeadersCount=60;
  async function close(){closing=true;for(const {res} of streams)res.end();await jobs.shutdown();await mutationQueue;await store.queue;server.closeIdleConnections();await new Promise(resolve=>server.close(resolve));}
  return {server,close,store,jobs,auth};
}
