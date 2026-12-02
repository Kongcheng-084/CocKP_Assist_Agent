import {app,BrowserWindow,protocol,session} from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import * as Maps from '../../ui/map-core.mjs';
const root=path.resolve('mobile/.runtime/build/verified-apk/assets');
app.setPath('userData',path.resolve('mobile/.runtime/verify-'+crypto.randomUUID()));
protocol.registerSchemesAsPrivileged([{scheme:'https',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);
app.whenReady().then(async()=>{
  let win,step='startup';
  const timeout=setTimeout(()=>{console.error('MOBILE_TIMEOUT',step);app.exit(1);},60000);
  try{
    let externalRequests=0;
    const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.png':'image/png','.wasm':'application/wasm','.pdf':'application/pdf'};
    await session.defaultSession.protocol.handle('https',async request=>{
      const url=new URL(request.url);
      if(url.host!=='appassets.androidplatform.net'){externalRequests++;return new Response('',{status:403});}
      try{return new Response(await fs.readFile(path.join(root,decodeURIComponent(url.pathname))),{headers:{'Content-Type':mime[path.extname(url.pathname)]||'application/octet-stream'}});}catch{return new Response('',{status:404});}
    });
    win=new BrowserWindow({width:393,height:852,useContentSize:true,show:false,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true}});
    const errors=[];win.webContents.on('console-message',(_event,...args)=>{if(typeof args[0]==='object'){if(args[0].level==='error')errors.push(args[0].message);}else if(args[0]===3)errors.push(args[1]);});
    win.webContents.debugger.attach('1.3');
    const cdp=(method,params={})=>win.webContents.debugger.sendCommand(method,params);
    const js=code=>win.webContents.executeJavaScript(code);
    async function until(code){for(let i=0;i<150;i++){if(await js(code))return;await new Promise(r=>setTimeout(r,40));}throw Error('Timeout: '+step);}
    const click=selector=>js(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const screenshot=async name=>{
      await js('Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{})))');
      await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
      await fs.mkdir('../output/mobile',{recursive:true});
      await fs.writeFile('../output/mobile/'+name+'.png',(await win.webContents.capturePage()).toPNG());
    };
    await win.loadURL('https://appassets.androidplatform.net/ui/index.html');
    await cdp('Emulation.setDeviceMetricsOverride',{width:393,height:852,deviceScaleFactor:1,mobile:true});
    await cdp('Emulation.setTouchEmulationEnabled',{enabled:true});
    await until('document.querySelectorAll(".fact-card").length>0');
    step='walls';assert.equal(await js('document.querySelector("#project-title").textContent'),'无光的灯塔');
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth'));
    await screenshot('手机事实墙');
    await click('.fact-card');assert.equal(await js('document.querySelector("#details").open'),true);await click('[data-close]');
    await click('[data-do=wall][data-id=npc]');await click('.fact-card');
    assert.equal(await js('document.querySelector("#details").open'),true);await screenshot('手机人物详情');await click('[data-close]');
    await click('[data-do=wall][data-id=descriptions]');assert.equal(await js('document.querySelectorAll(".fact-card").length'),7);
    await click('.fact-card');assert.ok(await js('document.querySelector("#detail-body").textContent.length>50'));await click('[data-close]');
    step='maps';await click('[data-page=maps]');await until('document.querySelectorAll(".map-node").length>0');
    const state=JSON.parse(await fs.readFile(path.join(root,'data/project.json'),'utf8'));
    const groups=await js('[...document.querySelector("#group").options].map(o=>o.value)');
    let visited=0;
    for(const group of groups){
      await js(`document.querySelector('#group').value=${JSON.stringify(group)};document.querySelector('#group').dispatchEvent(new Event('change',{bubbles:true}));`);
      for(const map of state.maps?.[group]?.items||[]){
        await js(`document.querySelector('#map-select').value=${JSON.stringify(map.id)};document.querySelector('#map-select').dispatchEvent(new Event('change',{bubbles:true}));`);
        assert.equal(await js('document.querySelectorAll(".map-node").length'),map.nodes.length);
        assert.equal(await js('document.querySelectorAll(".map-background").length'),Maps.mapBackgrounds(map).length);
        await until('[...document.querySelectorAll(".map-background")].every(i=>i.complete&&i.naturalWidth>0)');
        visited++;
      }
    }
    assert.equal(visited,3);
    const firstMap=state.maps[groups.find(g=>state.maps[g]?.items.some(m=>m.nodes.length))].items.find(m=>m.nodes.length);
    await js(`document.querySelector('#map-select').value=${JSON.stringify(firstMap.id)};document.querySelector('#map-select').dispatchEvent(new Event('change',{bubbles:true}));`);
    await click('[data-do=fullscreen]');await click('[data-do=fit]');await screenshot('手机地图全屏');
    const firstNode=await js('(()=>{const r=document.querySelector(".map-node").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()');
    const tapView=await js('document.querySelector("#map-world").style.transform');
    await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...firstNode,id:1}]});
    await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await until('document.querySelector("#details").open');
    assert.equal(await js('document.querySelector("#map-world").style.transform'),tapView);
    await click('[data-close]');
    const rect=await js('(()=>{const r=document.querySelector("#map-viewport").getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})()');
    const at={x:rect.x+rect.w/2,y:rect.y+rect.h/2};
    const before=await js('document.querySelector("#map-world").style.transform');
    await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...at,id:1}]});
    await cdp('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:at.x+30,y:at.y+40,id:1}]});
    await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await until(`document.querySelector('#map-world').style.transform!==${JSON.stringify(before)}`);
    const zoomBefore=await js('document.querySelector("#map-zoom").textContent');
    await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:at.x-30,y:at.y,id:1},{x:at.x+30,y:at.y,id:2}]});
    await cdp('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:at.x-60,y:at.y,id:1},{x:at.x+60,y:at.y,id:2}]});
    await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await until(`document.querySelector('#map-zoom').textContent!==${JSON.stringify(zoomBefore)}`);
    assert.equal(await js('KeeperMobileBack()'),true);
    step='pdf';await click('[data-page=pdf]');await until('document.querySelector("#pdf-status")?.textContent.includes("/ 20")');
    assert.ok(await js('document.querySelector("#pdf-canvas").width>100'));await screenshot('手机原文阅读');
    await click('[data-do=pdf-next]');await until('document.querySelector("#pdf-status")?.textContent.includes("第 2 / 20")');
    await click('[data-do=pdf-next]');await until('document.querySelector("#pdf-status")?.textContent.includes("第 3 / 20")');
    await click('[data-do=pdf-text]');assert.ok(await js('document.querySelector("#detail-body").textContent.length>30'));await click('[data-close]');
    step='landscape';await cdp('Emulation.setDeviceMetricsOverride',{width:852,height:393,deviceScaleFactor:1,mobile:true});await click('[data-page=maps]');await click('[data-do=fullscreen]');await screenshot('手机地图横屏');assert.ok(await js('document.documentElement.scrollWidth<=innerWidth'));
    assert.equal(externalRequests,0);assert.deepEqual(errors,[]);
    console.log('MOBILE_PASSED walls descriptions all-three-maps images touch-pan pinch PDF portrait-landscape no-external-requests');
    win.destroy();clearTimeout(timeout);app.exit(0);
  }catch(error){console.error('MOBILE_FAILED',step,error);win?.destroy();clearTimeout(timeout);app.exit(1);}
});
