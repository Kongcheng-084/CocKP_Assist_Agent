import {app,BrowserWindow,Menu,dialog,shell,session} from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {CloudConnection} from './cloud-connection.mjs';
import {LocalContent} from './local-content.mjs';
import {showTutorial,tutorialStart} from './tutorial.mjs';
const directory=path.dirname(fileURLToPath(import.meta.url));
app.setName('KP备团台');
const dataArg=process.argv.find(a=>a.startsWith('--client-data-dir='));
app.setPath('userData',!app.isPackaged&&dataArg?path.resolve(dataArg.slice(18)):path.join(app.getPath('appData'),'KeeperPrepClient'));
let win,connection,checking=false,ready=false,online=false,allowClose=false,closing=false,timer,quitting=false;
const initial=pathToFileURL(path.join(directory,'cloud-loading.html')).href;
const isCloud=url=>{try{return new URL(url).origin===connection?.origin;}catch{return false;}};
const isAllowed=url=>url===initial||isCloud(url);
const external=new Set(['platform.openai.com','developers.openai.com','platform.deepseek.com','api-docs.deepseek.com']);
const logFile=path.join(app.getPath('userData'),'connection.log');
async function log(text){await fs.appendFile(logFile,new Date().toISOString()+' '+text+'\n').catch(()=>{});}
function title(connected){if(win&&!win.isDestroyed())win.setTitle('KP 备团台 · 本机优先'+(connected?'':' · 云端离线'));}
async function check({interactive=false}={}){
  if(checking||quitting)return;checking=true;
  try{
    await connection.connect();if(quitting)return;
    if(!ready){await win.loadURL(connection.origin);ready=true;}
    else if(!online&&isCloud(win.webContents.getURL()))await win.webContents.executeJavaScript('if(document.querySelector(".desktop-start-error"))location.reload();else window.keeperDesktop?.syncNow?.().catch(()=>{})').catch(()=>{});
    online=true;title(true);
  }catch(e){
    online=false;title(false);await log(e.message);
    if(interactive&&!quitting){
      const answer=await dialog.showMessageBox(win,{type:'warning',message:'暂时无法连接云端',detail:e.message,buttons:['重试连接','查看连接日志','关闭'],defaultId:0,cancelId:2});
      if(answer.response===0)setTimeout(()=>check({interactive:true}),0);
      if(answer.response===1)await shell.openPath(logFile);
      if(answer.response===2)win.close();
    }
  }finally{checking=false;}
}
async function flushBeforeClose(){
  if(!isCloud(win.webContents.getURL()))return;
  // Remote pages receive no Node APIs, filesystem access or IPC bridge.
  let timeout;
  try{await Promise.race([win.webContents.executeJavaScript('(async()=>{window.dispatchEvent(new Event("keeper-before-close"));if(window.KeeperDesktopUI)await window.KeeperDesktopUI.retrySave();})()'),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('保存尚未完成。')),10000);})]);}
  finally{clearTimeout(timeout);}
}
async function closeWindow(event){
  if(allowClose)return;
  event.preventDefault();if(closing)return;closing=true;
  try{await flushBeforeClose();allowClose=true;win.close();}
  catch{
    const result=await dialog.showMessageBox(win,{type:'warning',message:'本机保存尚未完成',detail:'请返回编辑，先下载未保存的草稿。直接退出可能丢失最后的修改。',buttons:['返回继续编辑','仍然退出'],defaultId:0,cancelId:0});
    if(result.response===1){allowClose=true;win.destroy();app.quit();}
  }finally{closing=false;if(!allowClose)quitting=false;}
}
export async function startCloudClient(){
  await app.whenReady();await fs.mkdir(app.getPath('userData'),{recursive:true});
  try{if((await fs.stat(logFile)).size>1024*1024)await fs.rename(logFile,logFile+'.previous');}catch{}
  const profileArg=process.argv.find(a=>a.startsWith('--cloud-profile='));
  const profileFile=!app.isPackaged&&profileArg?path.resolve(profileArg.slice(16)):path.join(directory,'cloud-profile.json');
  const profile=JSON.parse(await fs.readFile(profileFile,'utf8'));
  // OpenSSH cannot read a host pin inside Electron's app.asar.
  const knownHosts=path.join(app.getPath('userData'),'known_hosts');await fs.copyFile(path.join(directory,'cloud-known_hosts'),knownHosts);
  connection=new CloudConnection(profile,{knownHosts,onLog:log,onDisconnect:()=>{online=false;title(false);}});
  const clientSession=session.fromPartition('persist:keeper-cloud');await clientSession.setProxy({mode:'direct'});
  const content=new LocalContent({ui:path.join(directory,'..','ui'),root:path.join(app.getPath('userData'),'local-files'),legacy:path.join(app.getPath('appData'),'KeeperPrepDesk'),origin:connection.origin,network:async request=>{if(!online)await connection.connect();const headers=new Headers(request.headers);if(request.method==='POST')headers.set('Origin',connection.origin);return clientSession.fetch(request.url,{method:request.method,headers,body:['GET','HEAD'].includes(request.method)?undefined:await request.arrayBuffer(),bypassCustomProtocolHandlers:true,credentials:'include',signal:request.signal});}});
  clientSession.protocol.handle('http',request=>content.serve(request));
  clientSession.setPermissionRequestHandler((_w,permission,callback,details)=>
    callback(permission==='clipboard-sanitized-write'&&details.isMainFrame&&isCloud(details.requestingUrl)));
  clientSession.setPermissionCheckHandler((_w,permission,origin,details)=>
    permission==='clipboard-sanitized-write'&&details.isMainFrame&&isCloud(origin));
  clientSession.webRequest.onBeforeRequest((details,cb)=>{let allowed=false;try{const u=new URL(details.url);allowed=isAllowed(details.url)||['blob:','data:','devtools:'].includes(u.protocol);}catch{}cb({cancel:!allowed});});
  win=new BrowserWindow({width:1320,height:900,minWidth:820,minHeight:620,show:false,title:'KP 备团台 · 云端',backgroundColor:'#f8f4ee',icon:path.join(directory,'icon.png'),autoHideMenuBar:true,webPreferences:{session:clientSession,contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
  win.webContents.setWindowOpenHandler(({url})=>{if(url===tutorialStart&&isCloud(win.webContents.getURL())){void showTutorial(win);return {action:'deny'};}try{const u=new URL(url);if(u.protocol==='https:'&&external.has(u.hostname))shell.openExternal(url);}catch{}return {action:'deny'};});
  win.webContents.on('will-navigate',(e,url)=>{if(!isAllowed(url))e.preventDefault();});win.webContents.on('will-redirect',(e,url)=>{if(!isAllowed(url))e.preventDefault();});
  win.webContents.on('will-attach-webview',e=>e.preventDefault());win.on('page-title-updated',e=>{e.preventDefault();title(online);});
  win.webContents.on('will-prevent-unload',e=>{if(allowClose)e.preventDefault();});
  clientSession.on('will-download',(_event,item)=>item.setSaveDialogOptions({title:'保存备团资料',defaultPath:path.join(app.getPath('downloads'),path.basename(item.getFilename()))}));
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:'连接',submenu:[{label:'重新连接云端',click:()=>check({interactive:true})},{label:'查看连接日志',click:()=>shell.openPath(logFile)},{type:'separator'},{label:'退出',role:'close'}]},
    {label:'编辑',submenu:[{role:'undo',label:'撤销'},{role:'redo',label:'重做'},{type:'separator'},{role:'cut',label:'剪切'},{role:'copy',label:'复制'},{role:'paste',label:'粘贴'},{role:'selectAll',label:'全选'}]},
    {label:'视图',submenu:[{role:'resetZoom',label:'实际大小'},{role:'zoomIn',label:'放大'},{role:'zoomOut',label:'缩小'},{role:'togglefullscreen',label:'全屏'}]}
  ]));
  win.on('close',closeWindow);win.once('ready-to-show',()=>win.show());await win.loadURL(connection.origin);ready=true;check();
  timer=setInterval(()=>check(),10000);timer.unref();return {window:win,connection};
}
const lock=app.requestSingleInstanceLock();
export const cloudClientReady=lock?startCloudClient():Promise.resolve(null);
if(!lock)app.quit();else{app.on('second-instance',()=>{if(win?.isMinimized())win.restore();win?.show();win?.focus();});cloudClientReady.catch(e=>{dialog.showErrorBox('KP 备团台启动失败',e.message);app.quit();});}
app.on('before-quit',()=>{quitting=true;});
app.on('window-all-closed',()=>{clearInterval(timer);connection?.close();app.quit();});
app.on('will-quit',()=>{clearInterval(timer);connection?.close();});
