// Synthetic server and isolated client profile. No real projects or paid AI calls.
import {app,BrowserWindow} from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {createKeeperServer} from '../server/app.mjs';
import {passwordHash} from '../server/security.mjs';
const root=path.resolve('.runtime/cloud-ui-'+crypto.randomUUID());await fs.mkdir(root,{recursive:true});
const password='synthetic-cloud-client-password';
const config={root:path.join(root,'server'),origin:'http://localhost:4176',passwordHash:await passwordHash(password),masterKey:crypto.randomBytes(32).toString('hex')};
const backend=await createKeeperServer(config,{fetchImpl:async()=>{throw Error('No paid requests');}});
await new Promise(r=>backend.server.listen(0,'127.0.0.1',r));const port=backend.server.address().port;config.origin='http://localhost:'+port;
const health=JSON.parse(await fs.readFile(path.join(config.root,'.server-instance.json'),'utf8'));
const profile=path.join(root,'profile.json');await fs.writeFile(profile,JSON.stringify({host:'localhost',user:'test',sshPort:22,localPort:port,remotePort:port,instanceId:health.id}));
process.argv.push('--cloud-profile='+profile,'--client-data-dir='+path.join(root,'client'));
let done=false;app.on('before-quit',e=>{if(!done)e.preventDefault();});
const timeout=setTimeout(()=>{console.error('CLOUD_CLIENT_TIMEOUT');app.exit(1);},45000);
const progress=setInterval(()=>console.log('CLOUD_CLIENT_PROGRESS '+JSON.stringify(BrowserWindow.getAllWindows().map(w=>({url:w.webContents.getURL(),title:w.getTitle()})))),10000);progress.unref();
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function run(){try{
  console.log('CLOUD_CLIENT_START');const {cloudClientReady}=await import('../desktop/cloud-main.mjs');const {window:win,connection}=await cloudClientReady;console.log('CLOUD_CLIENT_LOADED');const js=s=>win.webContents.executeJavaScript(s);
  async function until(fn){for(let i=0;i<100;i++){try{if(await fn())return;}catch{}await pause(50);}throw Error('Wait timed out');}
  assert.equal(connection.child,null);assert.equal(await js('typeof require'),'undefined');assert.equal(await js('typeof window.keeperDesktop'),'undefined');
  assert.ok(await js('!!document.querySelector("#login")'));
  await js(`document.querySelector('#password').value=${JSON.stringify(password)};document.querySelector('#login').requestSubmit()`);
  await until(()=>js('!!window.KeeperDesktopUI&&!!document.querySelector(".save-state")'));
  assert.equal(await js('window.keeperDesktop.mode'),'server');assert.match(win.getTitle(),/云端/);
  const state=await js('window.KeeperDesktopUI.currentState()');
  await js('const state=window.KeeperDesktopUI.currentState();state.notes="客户端关闭前保存";window.KeeperDesktopUI.saveSnapshot(state)');
  // Close within the debounce period: the desktop must flush to the server.
  win.close();await until(()=>win.isDestroyed());
  assert.equal((await backend.store.load(state._projectId)).notes,'客户端关闭前保存');
  assert.equal((await fetch(config.origin+'/healthz')).status,200);
  assert.equal(await fs.stat(path.join(root,'client','projects')).then(()=>true,()=>false),false);
  const identity=(await(await fetch(config.origin+'/healthz')).json()).instanceId;await backend.close();
  const reopened=await createKeeperServer(config);assert.equal(JSON.parse(await fs.readFile(path.join(config.root,'.server-instance.json'),'utf8')).id,identity);await reopened.close();
  console.log('CLOUD_CLIENT_PASSED login cloud-data close-flush no-local-project-store persistent-server-identity');
  clearTimeout(timeout);done=true;app.exit(0);
}catch(e){console.error('CLOUD_CLIENT_FAILED '+e.stack);await backend.close().catch(()=>{});clearTimeout(timeout);done=true;app.exit(1);}}
run().catch(e=>{console.error(e.message);app.exit(1);});
