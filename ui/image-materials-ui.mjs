import {materialKinds,materialLimit} from './image-materials.mjs';

const formats=['image/png','image/jpeg','image/webp'];
const maxSize=6*1024*1024;
const $=selector=>document.querySelector(selector);

async function toPng(file){
  if(!formats.includes(file.type)||file.size>25*1024*1024)throw Error('请选择 25 MB 以内的 PNG、JPEG 或 WebP 图片。');
  const bitmap=await createImageBitmap(file).catch(()=>{throw Error('图片无法读取，请重新截图或选取文件。');});
  const canvas=document.createElement('canvas');
  try{
    let scale=Math.min(1,4096/bitmap.width,4096/bitmap.height,Math.sqrt(8000000/(bitmap.width*bitmap.height)));
    for(let attempt=0;attempt<4;attempt++){
      canvas.width=Math.max(1,Math.floor(bitmap.width*scale));
      canvas.height=Math.max(1,Math.floor(bitmap.height*scale));
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if(blob?.size&&blob.size<=maxSize)return blob;
      scale*=blob?.size?Math.min(.85,Math.sqrt(maxSize/blob.size)*.92):.7;
    }
    throw Error('图片转换后仍过大，请裁切后再导入。');
  }finally{bitmap.close();}
}

export function createImageMaterials(H,D){
  const {btn,icon,esc}=H, cache=new Map();
  let project,category='全部',query='',adding=false,observer;
  const list=()=>H.getState().imageMaterials||[];
  const find=id=>list().find(material=>material.id===id);
  const key=id=>'data-id="'+esc(id)+'"';
  const active=()=>H.getState().view==='player';

  function entries(){
    const term=query.trim().toLowerCase();
    return list().filter(m=>(category==='全部'||m.kind===category)&&m.title.toLowerCase().includes(term))
      .sort((a,b)=>b.createdAt-a.createdAt);
  }
  function card(m){
    const title=esc(m.title),id=key(m.id);
    return `<article class="material-card">
      <button class="material-image" data-action="material-open" ${id} aria-label="预览 ${title}">
        <span class="material-img-status" aria-hidden="true">${icon('image')}</span><img alt="" data-material-img="${m.id}" hidden>
      </button><div class="material-info"><span class="material-kind">${esc(m.kind)}</span><h2 title="${title}">${title}</h2>
      ${btn('material-copy',icon('copy')+' 复制图片','primary small',id+' aria-label="复制图片 · '+title+'"')}</div>
    </article>`;
  }
  function cards(){
    return entries().map(card).join('')||
      '<p class="material-empty">'+(list().length?'没有符合条件的图片。':'暂无图片。截图后直接粘贴到这里。')+'</p>';
  }
  function filters(){
    return ['全部',...materialKinds].map(kind=>btn('material-filter',esc(kind),'ghost small'+(kind===category?' active':''),
      'data-id="'+esc(kind)+'" aria-pressed="'+(kind===category)+'"')).join('');
  }
  function page(){
    const id=H.getState()._projectId;
    if(project!==id){
      for(const value of cache.values())if(value.url)URL.revokeObjectURL(value.url);
      cache.clear();project=id;category='全部';query='';
    }
    const canReadClipboard=D.mode==='server'&&!D.localFirst&&navigator.clipboard?.read;
    return `<section class="materials-page">
      <div class="page-heading"><h1>图片材料</h1><div class="material-actions">
        ${canReadClipboard?btn('material-paste','从剪贴板粘贴','secondary'):''}${btn('material-add',icon('upload')+' 添加图片','')}
      </div></div>
      <input id="materials-files" type="file" accept="${formats.join(',')}" multiple hidden>
      <div class="material-drop" id="material-drop" tabindex="0" contenteditable="true" role="textbox" aria-label="图片粘贴区域" aria-describedby="material-drop-help" aria-multiline="false">
        <span contenteditable="false">${icon('image')} <strong>粘贴或拖入图片</strong><span id="material-drop-help">Ctrl / ⌘ + V · PNG / JPG / WebP</span></span>
      </div>
      <p id="material-status" class="material-status" role="status" hidden></p>
      <div class="materials-toolbar"><div id="material-filters" class="material-filters" aria-label="图片分类">${filters()}</div>
        <label class="search">${icon('search')}<input id="material-search" aria-label="搜索图片" placeholder="搜索图片名称" value="${esc(query)}"></label>
      </div>
      <div class="material-grid" id="material-grid">${cards()}</div>
    </section>`;
  }
  async function image(m){
    const owner=project, asset=m.assetId;
    let entry=cache.get(asset);
    if(!entry){
      entry={};
      entry.ready=D.mapAssetGet(owner,asset).then(bytes=>{
        const blob=new Blob([bytes],{type:'image/png'});
        if(owner===project&&cache.get(asset)===entry)entry.url=URL.createObjectURL(blob);
        return {blob,url:entry.url};
      }).catch(error=>{if(cache.get(asset)===entry)cache.delete(asset);throw error;});
      cache.set(asset,entry);
    }
    return entry.ready;
  }
  async function setImage(element){
    const m=find(element.dataset.materialImg);
    if(!m)return;
    try{
      const {url}=await image(m);
      if(element.isConnected&&url){element.src=url;element.hidden=false;element.previousElementSibling.hidden=true;}
    }catch{
      if(element.isConnected)element.previousElementSibling.textContent='图片暂无法读取';
    }
  }
  function paint(){
    observer?.disconnect();
    const keep=new Set(active()?list().map(m=>m.assetId):[]);
    for(const [asset,entry] of cache){
      if(keep.has(asset))continue;
      if(entry.url)URL.revokeObjectURL(entry.url);
      cache.delete(asset);
    }
    const elements=document.querySelectorAll('#material-grid [data-material-img]');
    if(!elements.length)return;
    observer=new IntersectionObserver(items=>{
      for(const item of items){
        if(!item.isIntersecting)continue;
        observer.unobserve(item.target);void setImage(item.target.querySelector('img'));
      }
    },{rootMargin:'180px'});
    for(const element of elements)observer.observe(element.parentElement);
  }
  function refresh(){
    const grid=$('#material-grid');
    if(grid){grid.innerHTML=cards();paint();}
  }
  function status(message){
    const node=$('#material-status');
    if(node){node.textContent=message;node.hidden=!message;}
  }
  async function add(files,fromClipboard=false){
    if(!active()||!files.length)return;
    if(adding)return H.toast('正在导入图片，请稍候。');
    const owner=project, stillOpen=()=>H.getState()._projectId===owner;
    if(!owner||!D.mapAssetPut)throw Error('此版本暂不支持保存图片。');
    if(files.length>materialLimit-list().length)throw Error('每个模组最多保存 '+materialLimit+' 张图片。');
    const kind=category==='全部'?'其他':category;
    let count=0,error='';
    adding=true;
    try{
      for(const [index,file] of files.entries()){
        if(!stillOpen())break;
        status('正在导入第 '+(index+1)+' / '+files.length+' 张图片…');
        try{
          const blob=await toPng(file);
          if(!stillOpen())break;
          const {id,width,height}=await D.mapAssetPut(owner,new Uint8Array(await blob.arrayBuffer()));
          if(!stillOpen())break;
          const name=fromClipboard?'粘贴图片':file.name.replace(/\.[^.]+$/,'').trim();
          const m={id:crypto.randomUUID(),assetId:id,title:(name||'未命名图片').slice(0,120),kind,createdAt:Date.now(),width,height};
          (H.getState().imageMaterials??=[]).unshift(m);
          H.save();count++;
        }catch(e){error||=e.message||'图片导入失败。';}
      }
    }finally{
      adding=false;
      if(stillOpen()){
        status('');
        if(count&&active()){query='';H.render();}
        if(count||error)H.toast((count?'已添加 '+count+' 张图片。':'')+(error?(count?' 部分图片未导入。':'')+error:''));
      }
    }
  }
  function importImages(files,fromClipboard){void add(files,fromClipboard).catch(error=>H.toast(error.message));}
  async function paste(){
    const drop=$('#material-drop');
    if(!drop)return;
    drop.focus();
    if(D.mode==='server'&&!D.localFirst&&navigator.clipboard?.read){
      try{
        const items=await navigator.clipboard.read(),files=[];
        for(const item of items){
          const type=formats.find(format=>item.types.includes(format));
          if(type)files.push(await item.getType(type));
        }
        if(drop.isConnected&&files.length){importImages(files,true);return;}
      }catch{ /* Keyboard paste is available even when the browser denies direct clipboard access. */ }
    }
    if(drop.isConnected)H.toast('请按 Ctrl / ⌘ + V，手机上可长按粘贴区域。');
  }
  function open(id){
    const m=find(id);
    if(!m)return;
    H.modal('图片预览',`<div class="material-preview-meta"><strong>${esc(m.title)}</strong><span>${esc(m.kind)} · ${m.width} × ${m.height}</span>
      ${btn('material-zoom','查看原图尺寸','secondary small','aria-pressed="false"')}</div>
      <div class="material-preview" id="material-preview"><span class="material-img-status">正在读取图片…</span><img alt="${esc(m.title)}" data-material-img="${m.id}" hidden></div>`,
      btn('material-edit','编辑', 'ghost',key(id))+btn('material-download','下载 PNG','secondary',key(id))+
      btn('material-copy',icon('copy')+' 复制图片','primary',key(id)),true);
    void setImage($('#material-preview img'));
  }
  async function copy(id){
    const m=find(id);
    if(!m)return;
    if(!navigator.clipboard?.write||!window.ClipboardItem)return H.toast('当前浏览器无法复制图片，请在预览中下载 PNG。');
    try{
      // Start the clipboard write during the click. The bytes can arrive from the cache or server afterwards.
      await navigator.clipboard.write([new ClipboardItem({'image/png':image(m).then(value=>value.blob)})]);
      H.toast('已复制图片，可直接粘贴。');
    }catch{H.toast('复制图片失败，请在预览中下载 PNG。');}
  }
  async function download(id){
    const m=find(id);
    if(!m)return;
    const {url}=await image(m);
    if(!url)return;
    const link=document.createElement('a');
    link.href=url;link.download=m.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_')+'.png';
    link.click();
  }
  function edit(id){
    const m=find(id);
    if(!m)return;
    H.modal('编辑图片材料',`<div class="form-row"><label for="material-title">名称</label><input id="material-title" maxlength="120" value="${esc(m.title)}"></div>
      <div class="form-row"><label for="material-kind">分类</label><select id="material-kind">${materialKinds.map(kind=>
        '<option '+(kind===m.kind?'selected':'')+'>'+esc(kind)+'</option>').join('')}</select></div>`,
      btn('material-delete','删除图片','ghost',key(id))+btn('material-open','取消','secondary',key(id))+btn('material-save','保存','primary',key(id)));
  }
  function save(id){
    const m=find(id), title=$('#material-title')?.value.trim(), kind=$('#material-kind')?.value;
    if(!m||!materialKinds.includes(kind))return;
    if(!title){$('#material-title').focus();return H.toast('请填写图片名称。');}
    Object.assign(m,{title,kind});H.save();H.render();open(id);
  }
  document.addEventListener('input',event=>{
    if(event.target.id==='material-search'){query=event.target.value;refresh();}
  });
  document.addEventListener('change',event=>{
    if(event.target.id==='materials-files'){importImages([...event.target.files]);event.target.value='';}
  });
  document.addEventListener('beforeinput',event=>{
    if(event.target.id==='material-drop')event.preventDefault();
  });
  document.addEventListener('paste',event=>{
    if(!active()||H.modalOpen()||event.target.closest('input,textarea,[contenteditable=true]:not(#material-drop)'))return;
    const transfer=event.clipboardData;
    const files=transfer?.files.length?[...transfer.files]:[...(transfer?.items||[])].filter(item=>item.kind==='file').map(item=>item.getAsFile());
    const images=files.filter(file=>file?.type.startsWith('image/'));
    if(!images.length)return;
    event.preventDefault();importImages(images,true);
  });
  document.addEventListener('dragover',event=>{
    const drop=event.target.closest('#material-drop');
    if(drop&&event.dataTransfer.types.includes('Files')){event.preventDefault();drop.classList.add('is-dragging');}
  });
  document.addEventListener('dragleave',event=>{
    const drop=event.target.closest('#material-drop');
    if(drop&&!(event.relatedTarget instanceof Node&&drop.contains(event.relatedTarget)))drop.classList.remove('is-dragging');
  });
  document.addEventListener('drop',event=>{
    const drop=event.target.closest('#material-drop');
    if(!drop)return;
    event.preventDefault();drop.classList.remove('is-dragging');importImages([...event.dataTransfer.files]);
  });
  return {page,paint,actions:{
    'material-add':()=>$('#materials-files')?.click(),
    'material-paste':paste,
    'material-filter':kind=>{
      if(!['全部',...materialKinds].includes(kind))return;
      category=kind;$('#material-filters').innerHTML=filters();
      [...$('#material-filters').children].find(button=>button.dataset.id===kind)?.focus();refresh();
    },
    'material-open':open,'material-copy':copy,'material-edit':edit,'material-save':save,'material-download':download,
    'material-zoom':()=>{
      const on=$('#material-preview')?.classList.toggle('is-original'), control=$('[data-action=material-zoom]');
      control.setAttribute('aria-pressed',String(on));control.textContent=on?'适应窗口':'查看原图尺寸';
    },
    'material-delete':id=>{
      const m=find(id);
      if(m)H.modal('删除图片材料','<p>删除「'+esc(m.title)+'」？</p>',btn('material-open','取消','secondary',key(id))+btn('material-delete-confirm','删除','primary',key(id)));
    },
    'material-delete-confirm':id=>{
      if(!find(id))return;
      H.getState().imageMaterials=list().filter(m=>m.id!==id);H.save();H.close();H.render();H.toast('已删除图片材料。');
    }
  }};
}
