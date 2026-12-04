import { WebContentsView, dialog, session } from 'electron';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { serveUi } from './local-content.mjs';

const ui = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../ui');
const origin = 'http://keeper-practice.localhost';
export const tutorialStart = 'keeper-tutorial://start';
const tutorials = new WeakMap();
let practiceSession;

function tutorialPage(html) {
  return html.replace(/^\s*<script defer src="lightless-data\.js"><\/script>/m, '')
    .replace('src="desktop-bootstrap.mjs"','src="tutorial-bootstrap.mjs"')
    .replace('</head>','<link rel="stylesheet" href="tutorial-guide.css"></head>');
}

function isolatedSession() {
  if (practiceSession) return practiceSession;
  // Give the practice renderer its own session, with no cloud transport or preload.
  const isolated=session.fromPartition('keeper-tutorial');
  isolated.setPermissionCheckHandler(() => false);
  isolated.setPermissionRequestHandler((_contents,_permission,reply) => reply(false));
  isolated.on('will-download',event => event.preventDefault());
  isolated.webRequest.onBeforeRequest(({url}, reply) => {
    const request=new URL(url);
    reply({cancel:request.origin!==origin&&!['blob:','data:'].includes(request.protocol)});
  });
  isolated.protocol.handle('http', async request => {
    try {
      const url=new URL(request.url);
      if(request.method!=='GET'||url.origin!==origin) return new Response('Forbidden',{status:403});
      const name=url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname);
      return await serveUi(ui,name,name==='/index.html'?tutorialPage:undefined);
    } catch {
      return new Response('Not found',{status:404});
    }
  });
  practiceSession=isolated;
  return isolated;
}

function makeTutorial(parent) {
  const view=new WebContentsView({webPreferences:{session:isolatedSession(),contextIsolation:true,sandbox:true,nodeIntegration:false}});
  view.setBackgroundColor('#f8f4ee');
  const contents=view.webContents;
  const resize=()=>{const [width,height]=parent.getContentSize();view.setBounds({x:0,y:0,width,height});};
  function hide() {
    if(parent.isDestroyed())return;
    parent.contentView.removeChildView(view);
    parent.removeListener('resize',resize);
    parent.webContents.focus();
  }
  contents.setWindowOpenHandler(({url})=>{
    if(url==='keeper-tutorial://exit')hide();
    return {action:'deny'};
  });
  contents.on('will-navigate',(event,url)=>{if(url!==origin+'/')event.preventDefault();});
  contents.on('will-redirect',event=>event.preventDefault());
  contents.on('will-attach-webview',event=>event.preventDefault());
  parent.once('closed',()=>{if(!contents.isDestroyed())contents.close();});
  contents.once('destroyed',()=>{if(!parent.isDestroyed())parent.removeListener('resize',resize);tutorials.delete(parent);});
  return {view,resize,hide,loaded:contents.loadURL(origin+'/')};
}

export async function showTutorial(parent) {
  let tutorial=tutorials.get(parent);
  try {
    if(!tutorial){tutorial=makeTutorial(parent);tutorials.set(parent,tutorial);}
    await tutorial.loaded;
    if(parent.isDestroyed()||tutorial.view.webContents.isDestroyed())return;
    parent.contentView.addChildView(tutorial.view);
    tutorial.resize();
    parent.removeListener('resize',tutorial.resize);
    parent.on('resize',tutorial.resize);
    tutorial.view.webContents.focus();
  } catch {
    if(tutorial&&!tutorial.view.webContents.isDestroyed())tutorial.view.webContents.close();
    if(!parent.isDestroyed())void dialog.showMessageBox(parent,{type:'warning',message:'无法打开新手教程',detail:'请重新打开备团台，再试一次。'});
  }
}
