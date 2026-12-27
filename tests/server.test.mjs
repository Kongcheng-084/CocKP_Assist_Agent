import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {createKeeperServer} from '../server/app.mjs';
import {passwordHash,validateConfig} from '../server/security.mjs';
import * as M from '../ui/map-core.mjs';
const password='synthetic-test-password-123';
const fakeKey='synthetic-provider-key-123456';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==','base64');
async function until(fn){for(let i=0;i<200;i++){if(await fn())return;await new Promise(r=>setTimeout(r,10));}throw Error('Timed out');}
function mock(input){const b=input.blocks[0];return {result:{facts:input.context?.review_only?[]:[{category:'clue',title:'旧收据',text:b.text,nature:'source',sources:[{block_id:b.block_id,quote:b.text}]}],issues:[],coverage:{processed_block_ids:input.context?.review_only?[]:input.blocks.map(b=>b.block_id),unreadable_block_ids:[]}},usage:{input_tokens:1,output_tokens:1}};}
test('self-hosted server: auth, persistence, conflicts, files, jobs and restart',async t=>{
  const testBase=path.resolve('.runtime/server-tests');await fs.mkdir(testBase,{recursive:true});const root=await fs.mkdtemp(path.join(testBase,'keeper-server-'));
  const config={root,origin:'http://localhost:4176',passwordHash:await passwordHash(password),masterKey:crypto.randomBytes(32).toString('hex')};
  let app,base,calls=0,hold=false;
  async function start(){app=await createKeeperServer(config,{fetchImpl:async()=>{throw Error('No live API calls permitted');},prepareJob:async()=>async(input,signal)=>{calls++;if(hold)await new Promise((resolve,reject)=>{if(signal.aborted)reject(Error('stopped'));else signal.addEventListener('abort',()=>reject(Error('stopped')),{once:true});});await new Promise(r=>setTimeout(r,5));return mock(input);}});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+app.server.address().port;}
  await start();
  t.after(async()=>{await app.close();assert.ok(root.startsWith(testBase+path.sep));await fs.rm(root,{recursive:true,force:true});});
  async function client(){const r=await fetch(base+'/api/login',{method:'POST',headers:{Origin:config.origin,'Content-Type':'application/json'},body:JSON.stringify({password})});assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0],s=await(await fetch(base+'/api/session',{headers:{Cookie:cookie}})).json();
    const headers={Cookie:cookie,Origin:config.origin,'X-CSRF-Token':s.csrf};return {headers,request:(url,options={})=>fetch(base+url,{...options,headers:{...headers,...options.headers}}),rpc:async(name,...args)=>{const res=await fetch(base+'/api/rpc/'+name,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(args)}),data=await res.json();return {status:res.status,...data};}};
  }
  let a,b,state,id,backup,task;
  await t.test('private materials, CSRF, cookie and HTTPS checks',async()=>{
    assert.match(await(await fetch(base+'/')).text(),/登录密码/);
    assert.equal((await fetch(base+'/api/rpc/projects',{method:'POST'})).status,401);
    assert.equal((await fetch(base+'/lightless-data.js')).status,401);
    assert.equal((await fetch(base+'/tutorial')).status,401);
    assert.equal((await fetch(base+'/api/login',{method:'POST',headers:{Origin:'https://other.example','Content-Type':'application/json'},body:'{}'})).status,403);
    a=await client();b=await client();
    assert.equal((await a.request('/api/rpc/projects',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':'bad'},body:'[]'})).status,403);
    assert.equal((await a.request('/.env')).status,404);
    assert.equal((await a.request('/%2e%2e%5cserver%5capp.mjs')).status,404);
    assert.match(await(await a.request('/')).text(),/web-bootstrap.mjs/);
    const tutorial=await a.request('/tutorial');
    assert.equal(tutorial.headers.get('x-frame-options'),'SAMEORIGIN');
    assert.match(tutorial.headers.get('content-security-policy'),/frame-ancestors 'self'/);
    assert.match(tutorial.headers.get('content-security-policy'),/connect-src 'none'/);
    const guide=await tutorial.text();
    assert.match(guide,/data-keeper-tutorial/);
    assert.match(guide,/tutorial-bootstrap\.mjs/);
    assert.doesNotMatch(guide,/web-bootstrap\.mjs|lightless-data\.js/);
    assert.equal((await a.request('/')).headers.get('x-frame-options'),'DENY');
    assert.throws(()=>validateConfig({...config,origin:'http://public.example'}),/HTTPS/);
  });
  await t.test('two devices cannot overwrite each other; data survives opening another project',async()=>{
    const boot=(await a.rpc('bootstrap')).result;state=boot.state;id=state._projectId;
    const [first,second]=await Promise.all([a.rpc('saveProject',id,{...state,notes:'电脑修改'},boot.revision),b.rpc('saveProject',id,{...state,notes:'手机修改'},boot.revision)]);
    assert.deepEqual([first.status,second.status].sort(),[200,409]);
    const saved=(await a.rpc('openProject',id)).result;assert.ok(['电脑修改','手机修改'].includes(saved.state.notes));
    const other=(await b.rpc('createProject',{...state,title:'独立项目'})).result;assert.notEqual(other.state._projectId,id);
    assert.equal((await a.rpc('bootstrap',id)).result.state._projectId,id);
    state=saved.state;
  });
  await t.test('binary PDF upload, annotation scopes and stale page protection',async()=>{
    const bytes=Buffer.from('%PDF-1.4\nsynthetic fixture'),doc=crypto.createHash('sha256').update(bytes).digest('hex');
    const meta={id:doc,name:'合成测试.pdf',pageCount:1,size:bytes.length};
    const uploaded=await a.request('/api/pdf',{method:'POST',headers:{'X-Document-Meta':Buffer.from(JSON.stringify(meta)).toString('base64url')},body:bytes});assert.equal(uploaded.status,200);
    assert.deepEqual(Buffer.from(await(await a.request('/api/pdf/'+doc)).arrayBuffer()),bytes);
    const s1=(await a.rpc('beginPdfDraft')).result,s2=(await b.rpc('beginPdfDraft')).result,key=doc+':1';
    const initial=(await a.rpc('pdfGet','pages',key,s1)).result,value={key,documentId:doc,page:1,text:'已校对',revision:1};
    assert.equal((await a.rpc('pdfPut','pages',value,s1,initial.revision)).status,200);
    assert.equal((await b.rpc('pdfPut','pages',{...value,text:'过期修改'},s1,initial.revision)).status,409);
    assert.equal((await b.rpc('pdfGet','pages',key,s2)).result.value,null);
    const current=(await a.rpc('openProject',id)).result;state={...current.state,pdf:{id:doc,name:meta.name,pageCount:1,size:meta.size},_pdfScope:s1};
    const created=(await a.rpc('createProject',state,s1)).result;state=created.state;id=state._projectId;
  });
  await t.test('map image, encrypted keys and portable project backup round trip',async()=>{
    assert.equal((await a.rpc('setKey','deepseek',fakeKey)).status,200);
    await a.rpc('saveSettings',{provider:'deepseek',model:'deepseek-flash'});
    const settings=(await a.rpc('settings')).result;assert.equal(settings.configured,true);assert.ok(!JSON.stringify(settings).includes(fakeKey));
    assert.ok(!(await fs.readFile(path.join(root,'secrets','deepseek.sealed'))).includes(Buffer.from(fakeKey)));
    const uploaded=await(await a.request('/api/map/'+id,{method:'POST',body:png})).json();assert.ok(uploaded.id);
    const current=(await a.rpc('openProject',id)).result;state=current.state;
    const map=M.createMap(state,'manual','测试地图');map.background={assetId:uploaded.id,width:1,height:1,x:0,y:0,w:200,h:200,rotation:0,opacity:1,locked:true,source:{kind:'image',name:'test.png'}};
    assert.equal((await a.rpc('saveProject',id,state,current.revision)).status,200);
    const downloaded=await a.request('/api/backup/'+id);assert.equal(downloaded.status,200);backup=Buffer.from(await downloaded.arrayBuffer());assert.ok(!gunzipSync(backup).includes(Buffer.from(fakeKey)));
    const restored=await(await a.request('/api/restore',{method:'POST',body:backup})).json();assert.notEqual(restored.state._projectId,id);assert.equal(restored.state.maps.manual.items[0].background.assetId,uploaded.id);
    assert.deepEqual(Buffer.from(await(await b.request('/api/map/'+restored.state._projectId+'/'+uploaded.id)).arrayBuffer()),png);
    const recovered=await(await a.request('/api/import-draft',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...state,notes:'未同步的修改'})})).json();
    assert.equal(recovered.state.notes,'未同步的修改');assert.notEqual(recovered.state._pdfScope,state._pdfScope);
    const key=state.pdf.id+':1',page=(await a.rpc('pdfGet','pages',key,recovered.state._pdfScope)).result;
    assert.equal((await a.rpc('pdfPut','pages',{...page.value,text:'仅修改副本'},recovered.state._pdfScope,page.revision)).status,200);
    assert.equal((await a.rpc('pdfGet','pages',key,state._pdfScope)).result.value.text,'已校对');
  });
  await t.test('background extraction continues after browser logout; server state survives restart',async()=>{
    const started=await a.rpc('startExtraction',{projectId:id,documentId:state.pdf.id,sourceName:state.sourceName,provider:'deepseek',model:'deepseek-flash',input:{title:'测试',blocks:[{block_id:state.pdf.id.slice(0,18)+'-p1-b1',text:'已校对',number:1,pdf_page:1,revision:1,parse_status:'text'}]},range:{start:1,end:1}});
    assert.equal(started.status,200);task=started.result.id;
    assert.equal((await a.request('/api/logout',{method:'POST'})).status,200);
    await until(()=>app.jobs.get(task).status==='completed');assert.ok(calls>0);
    assert.equal((await b.rpc('extractionJob',task)).result.status,'completed');
    await app.close();await start();b=await client();
    assert.equal((await b.rpc('extractionJob',task)).result.status,'completed');
    assert.equal((await b.rpc('settings','deepseek')).result.configured,true);
    const after=(await b.rpc('openProject',id)).result.state;
    assert.equal(after.maps.manual.items.length,1);
    const imported=after.facts.filter(f=>f.aiRunId===task);
    assert.equal(imported.length,1);
    assert.equal(imported[0].title,'旧收据');
    assert.deepEqual(after.aiImports[task],[0]);
    assert.equal(after.aiGroups.find(g=>g.id===task).wall.added,1);
  });
  await t.test('shutdown waits for the active checkpoint and restart does not send paid requests',async()=>{
    hold=true;const spec=app.jobs.get(task),running=(await b.rpc('startExtraction',spec)).result;await until(()=>app.jobs.running===running.id);
    await app.close();const before=calls;hold=false;await start();b=await client();
    assert.equal((await b.rpc('extractionJob',running.id)).result.status,'paused');assert.equal(calls,before);
  });
});

test('password change verifies the old password, rotates sessions and persists across restart',async t=>{
  const testBase=path.resolve('.runtime/server-tests');
  await fs.mkdir(testBase,{recursive:true});
  const root=await fs.mkdtemp(path.join(testBase,'keeper-password-'));
  const newPassword='kpT6!e';
  const config={root,origin:'http://localhost:4176',passwordHash:await passwordHash(password),masterKey:crypto.randomBytes(32).toString('hex')};
  let app,base;
  async function start(overrides={}){
    app=await createKeeperServer({...config,...overrides});
    await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
    base='http://127.0.0.1:'+app.server.address().port;
  }
  await start();
  t.after(async()=>{await app.close();assert.ok(root.startsWith(testBase+path.sep));await fs.rm(root,{recursive:true,force:true});});
  const headers={Origin:config.origin,'Content-Type':'application/json'};
  const post=(url,data,extra={})=>fetch(base+url,{method:'POST',headers:{...headers,...extra},body:JSON.stringify(data)});
  const session=(cookie)=>fetch(base+'/api/session',{headers:{Cookie:cookie}});
  async function login(value){
    const response=await post('/api/login',{password:value});
    assert.equal(response.status,200);
    const cookie=response.headers.get('set-cookie').split(';')[0];
    return {cookie,csrf:(await(await session(cookie)).json()).csrf};
  }
  const a=await login(password),b=await login(password);
  const data={currentPassword:password,newPassword,confirmPassword:newPassword};
  const change=(patch={},csrf=a.csrf)=>post('/api/password',{...data,...patch},{Cookie:a.cookie,'X-CSRF-Token':csrf});
  assert.equal((await post('/api/password',data)).status,401);
  assert.equal((await change({},'invalid')).status,403);
  const tooShort=await change({newPassword:'kpT6!',confirmPassword:'kpT6!'});
  assert.equal(tooShort.status,400);
  assert.match((await tooShort.json()).error,/6–256/);
  assert.equal((await change({confirmPassword:'different'})).status,400);
  assert.equal((await change({currentPassword:'wrong'})).status,400);
  assert.equal((await session(a.cookie)).status,200);
  const changes=await Promise.all([change(),change()]);
  assert.deepEqual(changes.map(r=>r.status).sort(),[200,401]);
  const changed=changes.find(r=>r.ok),cookie=changed.headers.get('set-cookie').split(';')[0],{csrf}=await changed.json();
  assert.notEqual(cookie,a.cookie);assert.notEqual(csrf,a.csrf);
  assert.equal((await session(a.cookie)).status,401);
  assert.equal((await session(b.cookie)).status,401);
  assert.equal((await post('/api/rpc/projects',[],{Cookie:cookie,'X-CSRF-Token':csrf})).status,200);
  assert.equal((await post('/api/login',{password})).status,401);
  const saved=await fs.readFile(path.join(root,'auth-password.json'),'utf8');
  assert.ok(!saved.includes(password)&&!saved.includes(newPassword));
  if(process.platform!=='win32')assert.equal((await fs.stat(path.join(root,'auth-password.json'))).mode&0o777,0o600);
  await app.close();await start();await login(newPassword);
  assert.equal((await post('/api/login',{password})).status,401);
  await app.close();await start({passwordHash:await passwordHash(password)});await login(password);
});
