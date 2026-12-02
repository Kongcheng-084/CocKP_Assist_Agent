// Focused browser smoke checks using the bundled Chromium. Synthetic data; no paid API calls.
import {app,BrowserWindow} from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {createKeeperServer} from '../server/app.mjs';
import {passwordHash} from '../server/security.mjs';
import * as M from '../ui/map-core.mjs';
const root=path.resolve('.runtime/server-ui-'+crypto.randomUUID());await fs.mkdir(root,{recursive:true});app.setPath('userData',path.join(root,'browser'));
const password='synthetic-browser-password',config={root:path.join(root,'data'),origin:'http://localhost:4176',passwordHash:await passwordHash(password),masterKey:crypto.randomBytes(32).toString('hex')};
const backend=await createKeeperServer(config,{fetchImpl:async()=>{throw Error('No live AI calls allowed');}});
await new Promise(r=>backend.server.listen(0,'127.0.0.1',r));config.origin='http://127.0.0.1:'+backend.server.address().port;
const id=(await backend.store.list())[0].id,state=await backend.store.load(id);state.view='facts';state.wall='scene';state.sceneView='map';state.descriptions=[{id:'test-desc',title:'雨中的车站',overview:'雨中的旧车站',text:'雨水顺着玻璃滑落，候车室里只有一排空椅。',tone:'克制写实',length:'细致'}];
const m=M.createMap(state,'manual','场景测试');for(const [i,f]of state.facts.filter(f=>f.category==='scene').slice(0,3).entries())M.addNode(state,'manual',m,f.id,{x:40+i*200,y:70});
const character=state.facts.find(f=>f.category==='npc');
character.text='守卫会先询问来访者身份，再决定是否放行。\n'.repeat(150);
character.stats=[{section:'属性',label:'STR',value:'60'}];
const characterNode=M.addNode(state,'manual',m,character.id,{x:40,y:250});
const clueNode=M.addNode(state,'manual',m,state.facts.find(f=>f.category==='clue').id,{x:240,y:250});
const descriptionNode=M.addNode(state,'manual',m,'test-desc',{x:440,y:250},'description');
await backend.store.save(id,state);
let win,step='startup';const errors=[];
const timeout=setTimeout(()=>{console.error('SERVER_UI_TIMEOUT '+step);app.exit(1);},45000);
async function run(){
await app.whenReady();win=new BrowserWindow({show:false,width:1400,height:980,webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});await win.webContents.session.setProxy({mode:'direct'});
win.webContents.on('console-message',(_event,...args)=>{const message=typeof args[0]==='object'?args[0].message:args[1];if(typeof message==='string'&&/Uncaught|Content Security Policy/.test(message))errors.push(message);});
const js=s=>win.webContents.executeJavaScript(s),pause=(ms=80)=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<100;i++){try{if(await fn())return;}catch{}await pause(50);}throw Error('Timed out at '+step);}
const click=selector=>js(`document.querySelector(${JSON.stringify(selector)}).click()`);
const mapNodeSelector=id=>`[data-map-node="${id}"]`;
const pressMapNode=id=>js(`document.querySelector(${JSON.stringify(mapNodeSelector(id))}).dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`);
async function clickMapNode(id) {
  const point=await js(`(()=>{const r=document.querySelector(${JSON.stringify(mapNodeSelector(id))}).getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
  for (const type of ['mouseDown','mouseUp']) win.webContents.sendInputEvent({type,button:'left',clickCount:1,...point});
  await pause();
}
async function checkCharacterColumns(selector) {
  assert.ok(await js(`(()=>{
    const details=document.querySelector(${JSON.stringify(selector)}), body=details?.querySelector('.character-detail-text'), stats=details?.querySelector('.character-detail-stats');
    if(!body||!stats||!stats.textContent.includes('STR')||!stats.textContent.includes('60'))return false;
    body.scrollTop=100;
    return body.offsetWidth>0&&stats.offsetLeft>=body.offsetLeft+body.offsetWidth&&body.offsetTop===stats.offsetTop&&body.scrollTop>0&&stats.scrollTop===0;
  })()`), '人物正文与属性应并列并可分别滚动');
}
async function screenshot(name){await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');await pause(200);await fs.writeFile(path.join(root,name+'.png'),(await win.webContents.capturePage()).toPNG());}
try{
  step='load-login';await win.loadURL(config.origin);
  step='login';assert.ok(await js('!!document.querySelector("#login")'));await js(`document.querySelector('#password').value=${JSON.stringify(password)};document.querySelector('#login').requestSubmit()`);await until(()=>js('!!window.KeeperDesktopUI&&!!document.querySelector(".map-stage")'));
  step='desktop';assert.ok(await js('document.querySelector(".map-stage").getBoundingClientRect().width>500'));assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false);await screenshot('desktop');
  step='mixed-card-connections';
  await click('[data-map-action=connect]');await clickMapNode(characterNode.id);await clickMapNode(clueNode.id);
  await click('[data-map-action=connect]');await pressMapNode(descriptionNode.id);await pressMapNode(characterNode.id);
  const edges=await js('window.KeeperDesktopUI.currentState().maps.manual.items[0].edges');
  assert.deepEqual(edges.map(edge=>[edge.from,edge.to,edge.kind]),[[characterNode.id,clueNode.id,'other'],[descriptionNode.id,characterNode.id,'other']]);
  await js('window.KeeperDesktopUI.flush()');
  assert.equal((await backend.store.load(id)).maps.manual.items[0].edges.length,2);
  await click('[data-map-action=preview]');await click('[data-map-action=fit]');
  const before=await js('window.KeeperDesktopUI.currentState().maps.manual.items[0].view');
  await js('document.querySelector("[data-map-node]").focus();document.querySelector("[data-map-node]").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}))');assert.ok(await js('!document.querySelector(".map-inspector").hidden'));
  assert.deepEqual(await js('window.KeeperDesktopUI.currentState().maps.manual.items[0].view'),before);
  step='desktop-character-columns';await pressMapNode(characterNode.id);await checkCharacterColumns('.map-inspector');
  await screenshot('desktop-character');
  step='phone';win.setContentSize(390,844);win.webContents.debugger.attach('1.3');
  await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await win.webContents.debugger.sendCommand('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});await pause();
  assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false);assert.ok(await js('document.querySelector(".map-stage").getBoundingClientRect().width>=340'));
  assert.ok(await js('document.querySelector(".map-inspector").getBoundingClientRect().width<=innerWidth'));await checkCharacterColumns('.map-inspector');await screenshot('phone-map');
  await click('[data-map-action=deselect]');await click('[data-map-action=expand]');await pause();
  const rect=await js('(()=>{const r=document.querySelector(".map-stage").getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()');
  const zoomBefore=await js('document.querySelector("#map-zoom").textContent');
  const points=gap=>[{x:rect.x+rect.width/2-gap,y:rect.y+Math.min(150,rect.height/2),id:1},{x:rect.x+rect.width/2+gap,y:rect.y+Math.min(150,rect.height/2),id:2}];
  await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points(40)});
  await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points(90)});
  await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await pause();
  assert.notEqual(await js('document.querySelector("#map-zoom").textContent'),zoomBefore);assert.deepEqual(await js('window.KeeperDesktopUI.currentState().maps.manual.items[0].view'),before);
  await click('[data-map-action=expand]');await click('[data-map-action=cards]');
  step='phone-card';await click('.evidence-title');assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false);assert.ok(await js('document.querySelector(".mosaic-tile.is-open .evidence-details").getBoundingClientRect().height>0'));await screenshot('phone-wall');
  await click('.evidence-title');await pause();assert.equal(await js('document.querySelector(".evidence-details").getBoundingClientRect().height'),0);await click('.evidence-title');
  await click('[data-action=edit]');assert.ok(await js('document.querySelector("#edit-text").getBoundingClientRect().width>300'));assert.ok(await js('document.querySelector(".modal-actions").getBoundingClientRect().bottom<=innerHeight+1'));await screenshot('phone-editor');await click('[data-action=close]');
  step='phone-character-wall';await click('#tab-npc');await click(`[data-evidence-id="${character.id}"] .evidence-title`);await checkCharacterColumns('.mosaic-tile.is-open');
  await click('[data-action=web-menu]');assert.ok(await js('document.body.classList.contains("mobile-nav-open")'));await click('[data-view=notes]');assert.equal(await js('document.body.classList.contains("mobile-nav-open")'),false);
  step='save-reload';await js('const n=document.querySelector("#kp-notes");n.value="手机同步测试";n.dispatchEvent(new Event("input",{bubbles:true}))');await js('window.KeeperDesktopUI.flush()');assert.equal((await backend.store.load(id)).notes,'手机同步测试');
  await win.loadURL(config.origin);await until(()=>js('!!document.querySelector("#kp-notes")'));assert.equal(await js('document.querySelector("#kp-notes").value'),'手机同步测试');
  step='conflict';const remote=await backend.store.load(id);remote.notes='另一台设备已更新';await backend.store.save(id,remote);
  await js('const n=document.querySelector("#kp-notes");n.value="本机尚未同步";n.dispatchEvent(new Event("input",{bubbles:true}));window.KeeperDesktopUI.flush().catch(()=>{})');await until(()=>js('document.querySelector("#web-notice")?.textContent.includes("其他设备")'));
  assert.equal((await backend.store.load(id)).notes,'另一台设备已更新');assert.ok((await js('window.keeperDesktop.recovery()')).length);await click('[data-action=web-recover]');await until(()=>js('document.querySelector(".breadcrumbs")?.textContent.includes("未同步副本")'));assert.equal(await js('document.querySelector("#kp-notes").value'),'本机尚未同步');
  await screenshot('phone-recovery');
  step='pdf-import';
  const stream='BT /F1 12 Tf 30 160 Td (Keeper server PDF test. A receipt lies on the desk.) Tj ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let pdf='%PDF-1.4\n',offsets=[0];for(const [i,o]of objects.entries()){offsets.push(pdf.length);pdf+=`${i+1} 0 obj\n${o}\nendobj\n`;}const xref=pdf.length;pdf+=`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n ').join('\n')}\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  await js(`window.KeeperPdfWorkspace.openFile(new File([${JSON.stringify(pdf)}],'server-test.pdf',{type:'application/pdf'}))`);
  await until(()=>js('!!document.querySelector("#pdf-modal-workspace #pdf-canvas")'));await click('[data-action=pdf-extract]');await until(()=>js('document.querySelector("#pdf-text")?.value.includes("Keeper server PDF")'));
  await click('[data-action=pdf-use]');await until(()=>js('window.KeeperDesktopUI.currentState().sourceName==="server-test.pdf"'));await js('window.KeeperDesktopUI.flush()');
  const imported=await js('window.KeeperDesktopUI.currentState()');assert.equal(imported.pdf.pageCount,1);assert.ok((await backend.store.pdfGet('pages',imported.pdf.id+':1',imported._pdfScope)).text.includes('receipt'));
  assert.deepEqual(errors,[]);console.log('SERVER_UI_PASSED desktop phone touch-zoom card-edit save-reload conflict-recovery pdf-import-extract');console.log('Screenshots: '+root);
  clearTimeout(timeout);win.destroy();await backend.close();app.exit(0);
}catch(e){console.error('SERVER_UI_FAILED '+step+' '+e.stack);if(win&&!win.isDestroyed())await screenshot('failure');console.error('Screenshots: '+root);win?.destroy();await backend.close();clearTimeout(timeout);app.exit(1);}
}
run().catch(e=>{console.error(e.message);app.exit(1);});
