import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {atomicWrite,packProject,unpackProject} from './store.mjs';
const MIME={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.mjs':'text/javascript;charset=utf-8','.css':'text/css;charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.wasm':'application/wasm','.bcmap':'application/octet-stream','.gz':'application/octet-stream','.ttf':'font/ttf','.woff2':'font/woff2'};
const csp="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'";
export async function serveUi(ui, relative, transform) {
  const file=path.resolve(ui,'.'+relative);
  if(!file.startsWith(ui+path.sep))return new Response('Forbidden',{status:403});
  const bytes=await fs.readFile(file);
  return new Response(transform?transform(bytes.toString()):bytes,{headers:{'Content-Type':MIME[path.extname(file)]||'application/octet-stream','Content-Security-Policy':csp,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}});
}
export class LocalContent{
  constructor({ui,root,legacy,origin,network}){Object.assign(this,{ui,root,legacy,origin,network});this.pending=new Map();}
  async immutable(url,localOnly=false){
    const image=url.match(/^\/api\/map\/([a-f0-9-]{36})\/([a-f0-9]{64})$/),pdf=url.match(/^\/api\/pdf\/([a-f0-9]{64})$/);
    if(!image&&!pdf)return null;
    const relative=image?path.join('projects',image[1],'map-assets',image[2]+'.png'):path.join('documents',pdf[1],'original.pdf'),hash=image?image[2]:pdf[1];
    const read=async()=>{
      for(const folder of [this.root,this.legacy]){
        if(!folder)continue;
        try{const bytes=await fs.readFile(path.join(folder,relative));if(crypto.createHash('sha256').update(bytes).digest('hex')!==hash)continue;if(folder!==this.root)await atomicWrite(path.join(this.root,relative),bytes);return bytes;}catch(e){if(e.code!=='ENOENT')throw e;}
      }
      if(localOnly)return new Response('资料尚未下载到本机。',{status:404});
      const response=await this.network(new Request(this.origin+url));
      if(!response.ok)return response;
      const bytes=Buffer.from(await response.arrayBuffer());
      if(crypto.createHash('sha256').update(bytes).digest('hex')!==hash)throw Error('下载文件的校验值不符，请重新连接后重试。');
      await atomicWrite(path.join(this.root,relative),bytes);return bytes;
    };
    const key=localOnly?'local:'+url:url;
    if(!this.pending.has(key))this.pending.set(key,read().finally(()=>this.pending.delete(key)));
    const bytes=await this.pending.get(key);
    if(bytes instanceof Response)return bytes;
    return new Response(bytes,{headers:{'Content-Type':image?'image/png':'application/pdf','X-Keeper-Source':'local','Cache-Control':'no-store'}});
  }
  async serve(request){
    try{
      const url=new URL(request.url);if(url.origin!==this.origin)return new Response('Forbidden',{status:403});
      const name=decodeURIComponent(url.pathname);
      if(name.startsWith('/_keeper-local/')){
        if(request.headers.get('sec-fetch-site')==='cross-site')return new Response('Forbidden',{status:403});
        if(request.method==='GET'&&name.startsWith('/_keeper-local/cache/')){
          return await this.immutable(name.slice('/_keeper-local/cache'.length),true)||new Response('Not found',{status:404});
        }
        const origin=request.headers.get('origin');
        if(request.method!=='POST'||request.headers.get('x-keeper-local')!=='archive'||origin&&origin!==this.origin)return new Response('Forbidden',{status:403});
        const mode=name.slice('/_keeper-local/'.length);
        if(!['pack','unpack'].includes(mode))return new Response('Not found',{status:404});
        try{
          const reader=request.body?.getReader(),parts=[];
          let size=0;
          if(!reader)throw Error('备份内容为空。');
          const limit=(mode==='pack'?160:100)*1024*1024;
          for(;;){
            const {value,done}=await reader.read();
            if(done)break;
            size+=value.byteLength;
            if(size>limit){await reader.cancel();throw Error('备份超过大小上限。');}
            parts.push(value);
          }
          const bytes=Buffer.concat(parts,size);
          if(mode==='unpack')return Response.json(unpackProject(bytes),{headers:{'Cache-Control':'no-store'}});
          return new Response(packProject(JSON.parse(bytes.toString('utf8'))),{headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store'}});
        }catch(error){return Response.json({error:error.message},{status:400});}
      }
      if(request.method==='GET'){
        const cached=await this.immutable(name);if(cached)return cached;
        if(!name.startsWith('/api/')&&name!=='/healthz'){
          const relative=name==='/login'?'/web-login.html':name==='/'||name==='/index.html'?'/index.html':name;
          if(relative==='/index.html')return await serveUi(this.ui,relative,html=>html.replace('src="desktop-bootstrap.mjs"','src="local-first-bootstrap.mjs"').replace('</head>','<link rel="stylesheet" href="web.css"></head>'));
          if(relative==='/web-login.html')return await serveUi(this.ui,relative,html=>html.replace('</form></main>','</form><button type="button" id="restore-local">恢复本机备份</button><input type="file" id="restore-local-file" accept=".kpproj" hidden></main>'));
          return await serveUi(this.ui,relative);
        }
      }
      return await this.network(request);
    }catch(e){return Response.json({error:e.message||'连接中断，资料已保存在本机。'},{status:503});}
  }
}
