import {app,BrowserWindow} from 'electron';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {createKeeperServer} from '../server/app.mjs';
import {passwordHash} from '../server/security.mjs';

const root=await fs.mkdtemp(path.join(os.tmpdir(),'keeper-merge-'));
app.setPath('userData',path.join(root,'client'));
const password=crypto.randomUUID();
const config={root:path.join(root,'store'),origin:'http://localhost:4176',passwordHash:await passwordHash(password),masterKey:crypto.randomBytes(32).toString('hex')};
const backend=await createKeeperServer(config);
const handler=backend.server.listeners('request')[0];
const desktopHtml=(await fs.readFile(new URL('../ui/index.html',import.meta.url),'utf8')).replace('src="desktop-bootstrap.mjs"','src="local-first-bootstrap.mjs"').replace('</head>','<link rel="stylesheet" href="web.css"></head>');
backend.server.removeListener('request',handler);
backend.server.on('request',(req,res)=>{
  if(req.url==='/desktop-test'){res.setHeader('Content-Type','text/html;charset=utf-8');res.end(desktopHtml);}
  else handler(req,res);
});
await new Promise(r=>backend.server.listen(0,'127.0.0.1',r));
const origin=config.origin='http://localhost:'+backend.server.address().port;
const project=(await backend.store.list())[0].id;
const initial=await backend.store.load(project);
const [one,two]=initial.facts;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(check,reason){
  for(let i=0;i<160;i++){if(await check())return;await pause(40);}
  throw Error(reason);
}
const windows=[];
async function open(desktop){
  const win=new BrowserWindow({show:false,webPreferences:{partition:crypto.randomUUID(),backgroundThrottling:false}});
  windows.push(win);
  win.webContents.on('will-prevent-unload',event=>event.preventDefault());
  const session=win.webContents.session;
  const login=await fetch(origin+'/api/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({password})});
  assert.equal(login.status,200);
  await session.cookies.set({url:origin,name:'keeper_session',value:login.headers.get('set-cookie').split(';')[0].split('=')[1]});
  await win.loadURL(origin+(desktop?'/desktop-test':'/'));
  const js=s=>win.webContents.executeJavaScript(s);
  await until(()=>js('!!window.KeeperDesktopUI&&!!document.querySelector(".save-state")'),'client did not open: '+await js('document.body.innerText.slice(0,200)'));
  js.reload=()=>win.webContents.reload();
  return js;
}
function action(js,name,id){
  return js(`(()=>{const b=document.createElement('button');b.dataset.action=${JSON.stringify(name)};b.dataset.id=${JSON.stringify(id||'')};document.body.append(b);b.click();b.remove()})()`);
}
async function edit(js,id,text){
  await action(js,'edit',id);
  await js('document.querySelector("#edit-text").value='+JSON.stringify(text));
  await action(js,'save-edit',id);
}
const read=async id=>(await backend.store.load(project)).facts.find(f=>f.id===id).text;
const save=js=>js('document.querySelector(".manual-save").click()');
async function run(){
await app.whenReady();
try{
  const browser=await open(false),desktop=await open(true);
  await edit(browser,one.id,'网页草稿');
  await pause(800);await browser('window.dispatchEvent(new Event("online"));document.dispatchEvent(new Event("visibilitychange"))');
  assert.equal(await read(one.id),one.text);
  await edit(desktop,two.id,'桌面独立卡片');
  await until(async()=>await read(two.id)==='桌面独立卡片','desktop did not publish');
  await save(browser);
  await until(async()=>await read(one.id)==='网页草稿','independent web save failed');
  assert.equal(await read(two.id),'桌面独立卡片');
  await edit(browser,one.id,'网页新版本');
  await save(browser);await until(async()=>await read(one.id)==='网页新版本','second web save');
  await edit(desktop,one.id,'桌面冲突版本');
  await until(()=>desktop('!!document.querySelector("dialog[open]")'),'desktop conflict missing');
  const desktopStyle=await desktop('[getComputedStyle(document.querySelector("dialog")).backgroundColor,getComputedStyle(document.querySelector("dialog .button[type=submit]")).borderRadius]');
  const prompt=await desktop('document.querySelector("dialog").innerText');
  assert.ok(prompt.includes('桌面冲突版本')&&prompt.includes('网页新版本')&&prompt.includes('修改时间'));
  await desktop('document.querySelector("[data-version-later]").click()');
  assert.equal(await read(one.id),'网页新版本');
  await action(desktop,'local-sync-now');
  await until(()=>desktop('!!document.querySelector("dialog[open]")'),'could not reopen postponed conflict');
  await desktop('document.querySelectorAll("dialog input")[0].click();document.querySelector("dialog form").requestSubmit()');
  await until(async()=>await read(one.id)==='桌面冲突版本','local choice failed');
  await edit(browser,one.id,'网页另一个版本');await save(browser);
  await until(()=>browser('!!document.querySelector("dialog[open]")'),'browser conflict missing');
  const webStyle=await browser('[getComputedStyle(document.querySelector("dialog")).backgroundColor,getComputedStyle(document.querySelector("dialog .button[type=submit]")).borderRadius]');
  assert.deepEqual(webStyle,desktopStyle);
  await browser('document.querySelector(".version-editor input").click();const box=document.querySelector(".version-editor textarea");box.value="手动合并两版";box.dispatchEvent(new Event("input"));document.querySelector("[data-version-later]").click()');
  await until(()=>browser('!!document.querySelector("#web-notice")&&!document.querySelector("dialog")'),'postponed browser conflict not reported');
  browser.reload();
  await until(()=>browser('!!document.querySelector("[data-action=web-resume]")'),'project draft did not survive refresh');
  await action(browser,'web-resume');
  await until(()=>browser('!!document.querySelector("dialog[open]")'),'saved draft did not reopen the conflict');
  assert.equal(await browser('document.querySelector(".version-editor textarea").value'),'手动合并两版');
  await browser('document.querySelector("dialog form").requestSubmit()');
  await until(()=>browser('!window.KeeperDesktopUI.hasUnsaved()'),'unsaved after choosing server');
  assert.equal(await browser('window.KeeperDesktopUI.currentState().facts.find(f=>f.id==='+JSON.stringify(one.id)+').text'),'手动合并两版');
  assert.equal(await read(one.id),'手动合并两版');
  const doc='a'.repeat(64),pageKey=doc+':1',page={key:pageKey,documentId:doc,page:1,text:'网页校对'};
  await browser('window.keeperDesktop.pdfGet("pages",'+JSON.stringify(pageKey)+')');
  await browser('window.keeperDesktop.pdfPut("pages",'+JSON.stringify(page)+')');
  assert.equal(await backend.store.pdfGet('pages',pageKey,initial._pdfScope||project),null);
  await backend.store.pdfPut('pages',{...page,text:'其他设备校对',_modifiedAt:new Date().toISOString()},initial._pdfScope||project);
  browser.reload();
  await until(()=>browser('!!document.querySelector(".manual-save")&&!document.querySelector(".manual-save").disabled'),'buffered PDF page did not survive refresh');
  await save(browser);
  await until(()=>browser('!!document.querySelector("dialog[open]")'),'PDF conflict missing');
  await browser('document.querySelectorAll("dialog input")[0].click();document.querySelector("dialog form").requestSubmit()');
  await until(async()=>(await backend.store.pdfGet('pages',pageKey,initial._pdfScope||project))?.text==='网页校对','PDF save failed');
  console.log('PASS buffered PDF page, PDF conflict and explicit save');
  console.log('PASS web manual save, independent cards, desktop conflict with postponement, web conflict, visible accepted result');
} catch(error){console.error(error);process.exitCode=1;}
finally{for(const win of windows)win.destroy();await backend.close();app.exit(process.exitCode||0);}


}
run().catch(error=>{console.error(error);app.exit(1);});
