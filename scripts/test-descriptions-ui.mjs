import {app} from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {createKeeperServer} from '../server/app.mjs';
import {passwordHash} from '../server/security.mjs';
import {DESCRIPTION_TONES} from '../ui/descriptions.mjs';

const base=process.argv.includes('--release')?path.resolve('release/'+JSON.parse(await fs.readFile('package.json','utf8')).version+'/win-unpacked/resources/app.asar'):path.resolve('.');
const root=path.resolve('.runtime/description-ui-'+crypto.randomUUID());
const password='synthetic-description-password';
const config={root:path.join(root,'server'),origin:'http://localhost:4176',passwordHash:await passwordHash(password),masterKey:crypto.randomBytes(32).toString('hex')};
const requests=[];
const resultText='雨滴敲在候车室的窗上。';
const backend=await createKeeperServer(config,{fetchImpl:async(_url,options)=>{
 const payload=JSON.parse(options.body);assert.equal(payload.model,'test-model');requests.push(JSON.parse(payload.messages[1].content));
 return Response.json({choices:[{finish_reason:'stop',message:{content:resultText}}]});
}});
await new Promise(resolve=>backend.server.listen(0,'127.0.0.1',resolve));
const port=backend.server.address().port;config.origin='http://localhost:'+port;
const instanceId=JSON.parse(await fs.readFile(path.join(config.root,'.server-instance.json'),'utf8')).id;
const profile=path.join(root,'profile.json');
await fs.writeFile(profile,JSON.stringify({host:'localhost',user:'test',sshPort:22,localPort:port,remotePort:port,instanceId}));
process.argv.push('--cloud-profile='+profile,'--client-data-dir='+path.join(root,'client'));
const timeout=setTimeout(()=>{console.error('Description UI timeout');app.exit(1);},40000);
async function checkCardControls(win,js,click){
 const press=async (key,opts={})=>js(`!document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{
   key:${JSON.stringify(key)},bubbles:true,cancelable:true,...${JSON.stringify(opts)}
 }))`);
 const save=async()=>assert.ok(await press('s',{ctrlKey:true}));
 await js('document.querySelector("[data-view=facts]").click();document.querySelector("[data-id=clue][data-action=wall]").click()');
 await click('custom-fact');
 await js('document.querySelector("#custom-title").value="滚动测试";document.querySelector("#custom-text").value="测试长卡片。".repeat(480)');
 await save();await save();await js('window.KeeperDesktopUI.flush()');
 assert.equal(await js('window.KeeperDesktopUI.currentState().facts.filter(f=>f.title==="滚动测试").length'),1);
 assert.ok(await js('!!document.querySelector("#custom-text")'));
 await press('Escape');
 const id=await js('window.KeeperDesktopUI.currentState().facts.find(f=>f.title==="滚动测试").id');
 const tile=`document.querySelector('[data-evidence-id="${id}"]')`;
 await js(`${tile}.scrollIntoView({block:"center"});${tile}.querySelector(".evidence-title").click()`);
 const pinned=await js(`(()=>{
   const card=${tile},body=card.querySelector('.evidence-scroll'),paper=card.querySelector('.evidence-paper');
   const controls=Array.from(card.querySelectorAll('[data-action=edit],[data-action=delete-fact]'));
   const positions=()=>controls.map(b=>b.getBoundingClientRect().bottom);
   const initial=positions(),box=paper.getBoundingClientRect();
   body.scrollTop=body.scrollHeight;
   return initial.length===2&&body.scrollTop>0&&box.bottom<=innerHeight&&
     initial.every((y,i)=>y>box.bottom-35&&y<=box.bottom&&y===positions()[i]);
 })()`);
 assert.ok(pinned,'Long card controls must stay at the bottom');
 const edit=()=>js(`${tile}.querySelector('[data-action=edit]').click()`);
 await edit();
 const origin=()=>js('(()=>{const {x,y}=document.querySelector(".card-editor").getBoundingClientRect();return [x,y]})()');
 const [x,y]=await origin();
 const mouse=(type,dx,dy)=>win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',
   {type,x:x+100+dx,y:y+24+dy,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
 win.webContents.debugger.attach();
 try{await mouse('mousePressed',0,0);await mouse('mouseMoved',60,50);await mouse('mouseReleased',60,50);}
 finally{win.webContents.debugger.detach();}
 const [mx,my]=await origin();
 assert.ok(Math.abs(mx-x-60)<=1&&Math.abs(my-y-50)<=1,'Drag the editor by the header');
 await click('editor-size');await click('editor-size');assert.deepEqual(await origin(),[x,y]);
 await js('document.querySelector("#edit-text").value="不保存";document.querySelector(".overlay-backdrop").click()');
 assert.equal(await js('document.querySelector("#edit-text").value'),'不保存');
 await js('document.querySelector("#edit-text").focus()');
 await press('Escape',{isComposing:true});assert.ok(await js('!!document.querySelector("#edit-text")'));
 assert.ok(await press('Escape'));assert.ok(await js('!document.querySelector(".card-editor")'));
 await edit();
 assert.ok(await js('document.querySelector("#edit-text").value.startsWith("测试长卡片")'));
 await js('document.querySelector("#edit-text").value=""');await save();
 assert.ok(await js('!!document.querySelector("#edit-text")'));
 await js('document.querySelector("#edit-text").value="保存测试";document.querySelector("#edit-text").focus()');
 await js('window.editedText=document.querySelector("#edit-text");editedText.setSelectionRange(1,3)');
 await save();await js('window.KeeperDesktopUI.flush()');
 assert.ok(await js('document.activeElement===editedText&&editedText.selectionStart===1&&editedText.selectionEnd===3'));
 await press('Escape');
 assert.equal(await js(`window.keeperDesktop.bootstrap().then(b=>b.state.facts.find(f=>f.id==="${id}").text)`),'保存测试');
 await js(`${tile}.querySelector('[data-action=delete-fact]').click()`);await click('confirm-delete-fact');
 await js('window.KeeperDesktopUI.flush()');
 console.log('CARD_CONTROLS_PASSED pinnedFooter drag backdrop IME escape validation ctrlS');
}
async function exercise() {
 const {cloudClientReady}=await import(pathToFileURL(path.join(base,'desktop/cloud-main.mjs')));
 const {window:win}=await cloudClientReady;
 const js=s=>win.webContents.executeJavaScript(s),click=a=>js('document.querySelector('+JSON.stringify('[data-action="'+a+'"]')+').click()'),pause=()=>new Promise(r=>setTimeout(r,80));
 async function until(fn){for(let i=0;i<125;i++){try{if(await fn())return;}catch{}await pause();}throw Error('Expected desktop control did not appear');}
 await until(()=>js('!!document.querySelector("#login")'));
 await js(`document.querySelector('#password').value=${JSON.stringify(password)};document.querySelector('#login').requestSubmit()`);
 await until(()=>js('!!document.querySelector("[data-view=facts]")'));
 assert.equal(await js('window.keeperDesktop.localFirst'),true);
 await checkCardControls(win,js,click);
 await js(`(async()=>{await window.keeperDesktop.setKey('deepseek','synthetic-test-key-0123456789');await window.keeperDesktop.saveSettings({provider:'deepseek',model:'test-model'});})()`);
 await js('document.querySelector("[data-view=facts]").click();document.querySelector("[data-action=wall][data-id=descriptions]").click()');assert.equal(await js('!!document.querySelector("[data-view=descriptions]")'),false);assert.equal(await js('document.querySelectorAll(".wall-tab").length'),6);assert.deepEqual(await js('Array.from(document.querySelectorAll(".page-heading button"),b=>b.textContent.trim())'),['自定义事实']);
 await click('custom-fact');assert.equal(await js('document.querySelector("#custom-category").value'),'description');
 await js('for(const [key,value] of [["title","候车室"],["overview","旧候车室，下着雨。"],["text","原有手写正文"]]){const e=document.querySelector((key==="overview"?"#desc-":"#custom-")+key);e.value=value;e.dispatchEvent(new Event("input",{bubbles:true}));}');
 await js(`window.testFetch=window.fetch;
   window.fetch=(url,options)=>String(url).endsWith('/api/rpc/settings')?
     new Promise(resolve=>{window.releaseSettings=()=>resolve(window.testFetch(url,options));}):
     window.testFetch(url,options);void 0;`);
 const descriptionDialogMs=await js(`(()=>{
   const start=performance.now();document.querySelector('[data-action=desc-generate]').click();
   if(!document.querySelector('[data-action=desc-run]:disabled')||!document.querySelector('#desc-connection'))return null;
   return performance.now()-start;
 })()`);
 assert.notEqual(descriptionDialogMs,null);
 assert.equal(requests.length,0);
 await click('desc-resume');
 await js('window.releaseSettings()');
 await pause();
 assert.ok(await js('!!document.querySelector("#desc-overview") && !document.querySelector("#desc-connection")'));
 await click('desc-generate');
 await js('window.releaseSettings();window.fetch=window.testFetch;void 0');
 await until(()=>js('!!document.querySelector("[data-action=desc-run]:enabled")'));
 await click('desc-run');
 for(let i=0;i<40&&!await js('!!document.querySelector("[data-action=desc-adopt]")');i++)await pause();assert.equal(await js('document.querySelector("#custom-text").value'),'原有手写正文');assert.equal(requests.length,1);
 await click('desc-adopt');assert.equal(await js('document.querySelector("#custom-text").value'),'雨滴敲在候车室的窗上。');await click('custom-save');await js('window.KeeperDesktopUI.flush()');
 const before=await js('window.keeperDesktop.bootstrap().then(b=>b.state)');assert.equal(before.descriptions.length,1);assert.equal(before.descriptions[0].text,'雨滴敲在候车室的窗上。');
 const loaded=new Promise(r=>win.webContents.once('did-finish-load',r));await js('location.reload();void 0');await loaded;
 await until(()=>js('document.querySelector(".evidence-title")?.textContent.includes("候车室")'));
 await click('peek');await pause();assert.equal(await js('getComputedStyle(document.querySelector(".evidence-details")).display'),'block');
 // Cancel must not write to an existing description.
 await click('desc-edit');await js('document.querySelector("#desc-text").value="不保存的修改";document.querySelector("#desc-text").dispatchEvent(new Event("input",{bubbles:true}))');await click('desc-cancel');assert.equal(await js('window.keeperDesktop.bootstrap().then(b=>b.state.descriptions[0].text)'),'雨滴敲在候车室的窗上。');
 const mapClick=a=>js('document.querySelector('+JSON.stringify('[data-map-action="'+a+'"]')+').click()');
 await js('document.querySelector("[data-action=wall][data-id=scene]").click();document.querySelector("[data-map-action=map]").click()');await mapClick('new');await mapClick('create-map');
 await js('document.querySelector("[data-map-action=filter][data-id=description]").click()');await mapClick('add');assert.ok(await js('document.querySelector(".map-node").textContent.includes("描述")'));assert.equal(await js('document.querySelector("[data-map-action=edit-fact]").textContent'),'编辑描述');
 await mapClick('edit-fact');await js('document.querySelector("#desc-text").value="地图上同步的完整描写";document.querySelector("#desc-text").dispatchEvent(new Event("input",{bubbles:true}))');
 await js('document.querySelector("#desc-text").dispatchEvent(new KeyboardEvent("keydown",{key:"s",ctrlKey:true,bubbles:true,cancelable:true}))');
 assert.ok(await js('document.querySelector("#desc-text").value.includes("地图上同步")'));
 await js('document.querySelector("#desc-text").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
 assert.ok(await js('document.querySelector(".map-fact-text").textContent.includes("地图上同步")'));
 await js('const dt=new DataTransfer(),card=document.querySelector("[data-map-fact]"),stage=document.querySelector(".map-stage"),r=stage.getBoundingClientRect();card.dispatchEvent(new DragEvent("dragstart",{bubbles:true,dataTransfer:dt}));stage.dispatchEvent(new DragEvent("drop",{bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.x+100,clientY:r.y+100}));');assert.equal(await js('document.querySelectorAll(".map-node").length'),2);
 await mapClick('preview');await js('document.querySelector("#map-preview-search").value="候车室";document.querySelector("#map-preview-search").dispatchEvent(new Event("input",{bubbles:true}));document.querySelector("[data-map-action=locate]").click()');assert.equal(await js('document.querySelector(".map-fact-text").textContent'),'地图上同步的完整描写');assert.equal(await js('!!document.querySelector("[data-map-action=fact-source]")'),false);
 await js('window.KeeperDesktopUI.flush()');const withMap=await js('window.keeperDesktop.bootstrap().then(b=>b.state)');assert.ok(withMap.maps.manual.items[0].nodes.every(n=>n.sourceType==='description'));assert.deepEqual(withMap.facts,before.facts);
 await mapClick('edit-mode');await js('document.querySelector("[data-action=wall][data-id=descriptions]").click()');await click('desc-delete');await click('desc-confirm-delete');await js('window.KeeperDesktopUI.flush()');assert.equal(await js('window.keeperDesktop.bootstrap().then(b=>b.state.descriptions.length)'),0);
 // Start on another wall and create a module-wide description through the common button.
 await js('document.querySelector("[data-action=wall][data-id=clue]").click()');
 await click('custom-fact');
 assert.equal(await js('getComputedStyle(document.querySelector("[data-action=desc-generate]")).display'),'none');
 await js(`const cat=document.querySelector('#custom-category');
 document.querySelector('#custom-title').value='灯光';document.querySelector('#custom-text').value='窗外的灯光。';document.querySelector('#custom-layer').value='7';
 cat.value='description';cat.dispatchEvent(new Event('change',{bubbles:true}));
 document.querySelector('#desc-overview').value='旧灯塔里的候车室';document.querySelector('#desc-tone').value='悬疑不安';document.querySelector('#desc-length').value='简洁';
 for(const value of ['clue','description']){cat.value=value;cat.dispatchEvent(new Event('change',{bubbles:true}));}`);
 assert.equal(await js('document.querySelector("[data-action=desc-generate]").checkVisibility()'),true);
 await click('desc-generate');await until(()=>js('!!document.querySelector("[data-action=desc-run]:enabled")'));await click('desc-resume');
 assert.equal(await js('document.querySelector("#custom-text").value'),'窗外的灯光。');assert.equal(requests.length,1);
 await click('desc-generate');await until(()=>js('!!document.querySelector("[data-action=desc-run]:enabled")'));await click('desc-run');
 await until(()=>js('!!document.querySelector("[data-action=desc-adopt]")'));await click('desc-adopt');
 assert.deepEqual(requests[1],{overview:'旧灯塔里的候车室',tone:'悬疑不安',toneGuidance:DESCRIPTION_TONES.悬疑不安,length:'约 150–250 字'});
 assert.equal(await js('document.querySelector("#custom-title").value'),'灯光');
 assert.equal(await js('document.querySelector("#custom-text").value'),resultText);
 await click('custom-save');await js('window.KeeperDesktopUI.flush()');
 const manual=await js('window.keeperDesktop.bootstrap().then(b=>b.state)');
 assert.equal(manual.wall,'descriptions');assert.equal(manual.descriptions[0].text,resultText);assert.equal(manual.descriptions.length,1);assert.equal(manual.descriptions[0].layer,7);assert.deepEqual(manual.facts,before.facts);
 await click('custom-fact');assert.equal(await js('document.querySelector("#custom-category").value'),'description');await click('close');
 await js('document.querySelector("[data-action=wall][data-id=scene]").click()');await mapClick('map');await mapClick('new');await mapClick('create-map');
 await js('document.querySelector("[data-map-action=filter][data-id=description]").click()');
 async function place() {
   await mapClick('add');
   await js(`document.querySelector('[data-map-field=x]').value='10';document.querySelector('[data-map-field=y]').value='20';`);await mapClick('apply-node');
   return js('document.querySelector(".map-node.is-selected").dataset.mapNode');
 }
 const first=await place(),second=await place();
 const front=()=>js(`(()=>{const r=document.querySelector('.map-node').getBoundingClientRect();return document.elementFromPoint(r.x+20,r.y+20)?.closest('[data-map-node]')?.dataset.mapNode})()`);
 assert.equal(await front(),second);
 await js('document.querySelector("[data-map-field=layer]").value="-3"');await mapClick('apply-node');
 assert.equal(await front(),first);await mapClick('preview');assert.equal(await front(),first);
 await mapClick('edit-mode');await mapClick('undo');assert.equal(await front(),second);
 await mapClick('redo');assert.equal(await front(),first);
 await js('window.KeeperDesktopUI.flush()');
 const reloaded=await js('window.keeperDesktop.bootstrap().then(b=>b.state)');
 const restored=reloaded.maps.manual.items.find(m=>m.id===reloaded.maps.manual.activeId);
 assert.equal(restored.nodes.find(n=>n.id===second).layer,-3);
 // Sample a pixel inside both rectangles in the PNG emitted by the real exporter.
 const colors=await js(`(async()=>{
   const {exportMapPng}=await import('./map-export.mjs');
   const map=${JSON.stringify(restored)},src=()=>({title:'灯光',layer:7});
   map.nodes[0].color='sand';map.nodes[1].color='sage';
   const original=HTMLAnchorElement.prototype.click;
   async function pixel() {
     let bitmap;
     HTMLAnchorElement.prototype.click=function(){bitmap=fetch(this.href).then(r=>r.blob()).then(blob=>createImageBitmap(blob));};
     await exportMapPng(map,src);const image=await bitmap;
     const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
     const ctx=c.getContext('2d');ctx.drawImage(image,0,0);image.close();return [...ctx.getImageData(81,126,1,1).data];
   }
   try{const lower=await pixel();map.nodes[1].layer=7;return [lower,await pixel()];}finally{HTMLAnchorElement.prototype.click=original;}
 })()`);
 assert.deepEqual(colors,[[234,216,195,255],[220,225,209,255]]);
 await js('document.querySelector("[data-action=wall][data-id=clue]").click()');await click('custom-fact');
 await js(`document.querySelector('#custom-title').value='测试线索';document.querySelector('#custom-text').value='正文';`);
 await click('custom-save');await js('window.KeeperDesktopUI.flush()');
 const id=await js('window.keeperDesktop.bootstrap().then(b=>b.state.facts.at(-1).id)');
 await js(`document.querySelector('[data-action=edit][data-id="${id}"]').click();document.querySelector('#edit-layer').value='-8';`);
 await click('save-edit');await js('window.KeeperDesktopUI.flush()');
 const changed=await js('window.keeperDesktop.bootstrap().then(b=>b.state.facts.at(-1))');
 assert.equal(changed.layer,-8);assert.equal(changed.approved,undefined);
 await js('window.keeperDesktop.syncNow()');
 const synced=(await backend.store.load(manual._projectId)).descriptions;
 assert.equal(synced.filter(d=>d.title==='灯光'&&d.layer===7&&d.text===resultText).length,1);
 assert.equal(requests.length,2);
 const pdfId='a'.repeat(64), pdfProject=await backend.store.create({...manual,title:'提取范围测试',pdf:{id:pdfId,name:'范围测试.pdf',pageCount:13}});
 const pdfLoaded=new Promise(r=>win.webContents.once('did-finish-load',r));
 await js(`window.keeperDesktop.openProject(${JSON.stringify(pdfProject._projectId)}).then(()=>location.reload());void 0`);
 await pdfLoaded;
 await until(()=>js('!!document.querySelector("[data-action=ai-open]")'));
 const extractionDialogMs=await js(`(()=>{
   const original=window.fetch;
   window.pdfReads=[];
   window.fetch=(url,options)=>{
     if(String(url).endsWith('/api/rpc/settings'))return new Promise(resolve=>{window.releaseSettings=()=>resolve(original(url,options));});
     if(String(url).endsWith('/api/rpc/pdfGet')){
       const [kind,id]=JSON.parse(options.body);
       window.pdfReads.push({kind,id});
       return new Promise(resolve=>{window.releasePage=()=>resolve(Response.json({result:{value:{
         key:id,documentId:${JSON.stringify(pdfId)},page:3,status:'text',method:'text',revision:1,text:'第 3 页原文。'
       },revision:'test-revision'}}));});
     }
     if(String(url).endsWith('/api/rpc/pdfMeta')||String(url).startsWith('/api/pdf/'))window.pdfReads.push({url});
     return original(url,options);
   };
   const start=performance.now();document.querySelector('[data-action=ai-open]').click();
   if(!document.querySelector('[data-action=ai-preview]:disabled')||!document.querySelector('#ai-scope'))return null;
   const elapsed=performance.now()-start;
   const scope=document.querySelector('#ai-scope');scope.value='range';scope.dispatchEvent(new Event('change',{bubbles:true}));
   document.querySelector('#ai-start').value='3';document.querySelector('#ai-end').value='3';
   return elapsed;
 })()`);
 assert.notEqual(extractionDialogMs,null);
 assert.deepEqual(await js('window.pdfReads'),[]);
 await js('window.releaseSettings()');
 await until(()=>js('!!document.querySelector("[data-action=ai-preview]:enabled")'));
 await click('ai-preview');
 assert.match(await js('document.querySelector("#ai-input-status").textContent'),/正在准备/);
 await until(()=>js('window.pdfReads.length>0'));
 assert.deepEqual(await js('window.pdfReads'),[{kind:'pages',id:pdfId+':3'}]);
 await js('window.releasePage()');
 await until(()=>js('!!document.querySelector("[data-action=ai-run]:enabled")'));
 assert.match(await js('document.querySelector(".ai-input").textContent'),/第 3 页原文/);
 await click('ai-back');
 assert.deepEqual(await js('["#ai-scope","#ai-start","#ai-end"].map(s=>document.querySelector(s).value)'),['range','3','3']);
 assert.equal(requests.length,2);
 console.log('AI_DIALOG_TIMING '+JSON.stringify({descriptionDialogMs,extractionDialogMs}));
 clearTimeout(timeout);console.log('DESCRIPTION_UI_PASSED desktop_local_first one_entry two_creation_paths mock_deepseek adopt_save_sync edit_map_layers');app.exit(0);
}
exercise().catch(error=>{console.error(error.stack);clearTimeout(timeout);app.exit(1);});
