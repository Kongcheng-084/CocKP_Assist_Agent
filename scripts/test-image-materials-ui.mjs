import {app} from 'electron';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createKeeperServer} from '../server/app.mjs';
import {passwordHash} from '../server/security.mjs';

const release=JSON.parse(await fs.readFile('package.json','utf8')).version;
const base=path.resolve(process.argv.includes('--release')?`release/${release}/win-unpacked/resources/app.asar`:'.');
const root=path.resolve('.runtime/material-ui-'+crypto.randomUUID());
const password='synthetic-material-ui-password';
const config={root:path.join(root,'server'),origin:'http://localhost:4176',
  passwordHash:await passwordHash(password),masterKey:crypto.randomBytes(32).toString('hex')};
const backend=await createKeeperServer(config);
await new Promise(resolve=>backend.server.listen(0,'127.0.0.1',resolve));
const port=backend.server.address().port;
config.origin='http://localhost:'+port;
const {id:instanceId}=JSON.parse(await fs.readFile(path.join(config.root,'.server-instance.json'),'utf8'));
const profile=path.join(root,'profile.json');
await fs.writeFile(profile,JSON.stringify({host:'localhost',user:'test',sshPort:22,localPort:port,remotePort:port,instanceId}));
process.argv.push('--cloud-profile='+profile,'--client-data-dir='+path.join(root,'client'));
const timeout=setTimeout(()=>{console.error('IMAGE_MATERIALS_UI_TIMEOUT');app.exit(1);},35000);

async function exercise(){
  const {cloudClientReady}=await import(pathToFileURL(path.join(base,'desktop/cloud-main.mjs')).href);
  const {window:win}=await cloudClientReady;
  const js=code=>win.webContents.executeJavaScript(code);
  const click=action=>js(`document.querySelector('[data-action="${action}"]').click()`);
  async function until(condition){
    for(let attempt=0;attempt<100;attempt++){
      try{if(await js(condition))return;}catch{}
      await new Promise(resolve=>setTimeout(resolve,60));
    }
    throw Error('Missing UI state: '+condition);
  }
  await until('!!document.querySelector("#login")');
  await js(`document.querySelector('#password').value=${JSON.stringify(password)};document.querySelector('#login').requestSubmit()`);
  await until('!!document.querySelector("[data-view=player]")');
  await js('document.querySelector("[data-view=player]").click()');
  assert.equal(await js('document.querySelector("h1").textContent'),'图片材料');
  assert.equal(await js('!!document.querySelector("#extraction-group")'),false);
  await js(`(async()=>{
    const canvas=document.createElement('canvas');canvas.width=360;canvas.height=216;
    const context=canvas.getContext('2d');context.fillStyle='#e7d8c5';context.fillRect(0,0,360,216);
    context.fillStyle='#593d2e';context.font='20px serif';context.fillText('To the Keeper',32,52);
    context.fillRect(32,78,240,2);context.fillRect(32,97,290,2);context.fillRect(32,116,208,2);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    const data=new DataTransfer();data.items.add(new File([blob],'clipboard.png',{type:'image/png'}));
    const drop=document.querySelector('#material-drop');drop.focus();
    window.imagePastePrevented=!drop.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  })()`);
  await until('!!document.querySelector(".material-card img[src]:not([hidden])")');
  assert.equal(await js('window.imagePastePrevented'),true);
  await js(`Object.defineProperty(navigator.clipboard,'write',{configurable:true,value:async items=>{
    const [item]=items, blob=await item.getType('image/png');
    const image=await createImageBitmap(blob);
    window.copiedImage={width:image.width,height:image.height,type:blob.type};
    image.close();
  }});void 0`);
  await click('material-copy');
  await until('!!window.copiedImage');
  assert.deepEqual(await js('window.copiedImage'),{width:360,height:216,type:'image/png'});
  await click('material-open');
  await until('!!document.querySelector("#material-preview img[src]:not([hidden])")');
  await click('material-zoom');
  assert.equal(await js('document.querySelector("#material-preview").classList.contains("is-original")'),true);
  await click('material-edit');
  await js('document.querySelector("#material-title").value="船长的来信";document.querySelector("#material-kind").value="信件";void 0');
  await click('material-save');
  await click('close');
  await js('document.querySelector("[data-action=material-filter][data-id=照片]").click()');
  assert.equal(await js('document.querySelectorAll(".material-card").length'),0);
  await js('document.querySelector("[data-action=material-filter][data-id=信件]").click()');
  assert.equal(await js('document.querySelector(".material-card h2").textContent'),'船长的来信');
  const id=(await backend.store.list())[0].id;
  await js('window.KeeperDesktopUI.flush().then(()=>window.keeperDesktop.syncNow())');
  const state=await backend.store.load(id),[material]=state.imageMaterials;
  assert.deepEqual([material.title,material.kind,material.width,material.height],['船长的来信','信件',360,216]);
  assert.ok((await backend.store.mapAssetGet(id,material.assetId)).length>0);
  const loaded=new Promise(resolve=>win.webContents.once('did-finish-load',resolve));
  await js('location.reload();void 0');
  await loaded;
  await until('!!document.querySelector(".material-card img[src]:not([hidden])")');
  if(process.argv.includes('--screenshot'))await fs.writeFile(path.resolve('.runtime/material-ui.png'),(await win.capturePage()).toPNG());
  await click('material-open');
  await click('material-edit');
  await click('material-delete');
  await click('material-delete-confirm');
  assert.equal(await js('document.querySelectorAll(".material-card").length'),0);
  await js('window.KeeperDesktopUI.flush().then(()=>window.keeperDesktop.syncNow())');
  assert.deepEqual((await backend.store.load(id)).imageMaterials,[]);
}
exercise().then(()=>{clearTimeout(timeout);console.log('IMAGE_MATERIALS_UI_PASSED png_clipboard preview rename filter sync reopen delete');app.exit(0);})
  .catch(error=>{clearTimeout(timeout);console.error(error.stack);app.exit(1);});
