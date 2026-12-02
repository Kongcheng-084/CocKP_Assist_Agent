import * as Maps from './shared/map-core.mjs';
import {statsHtml} from './shared/character-ui.mjs';

const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const C = window.KeeperCore;
const labels = {truth:'真相',npc:'人物',scene:'场景',clue:'线索',timeline:'时间线',descriptions:'描述'};
const readJson = async file => {const r = await fetch('../data/' + file); if (!r.ok) throw Error('资料读取失败，请重新安装完整的 APK。'); return r.json();};
let state, pageRecords, snapshot, currentPage = 'walls', category = 'truth', query = '', characterType = 'all';
let groupId, mapId, mapView = {x:0,y:0,z:1}, pdfDocument, pdfPage = 1, pdfZoom = 1, pdfRender = null, pdfSequence = 0;
const mapViews = new Map();
const groupFacts = () => C.groupFacts(state, groupId);
const maps = () => state.maps?.[groupId]?.items || [];
const currentMap = () => maps().find(m => m.id === mapId);
const button = (action, label, extra='') => `<button data-do="${action}" ${extra}>${label}</button>`;
const choice = (value,label,active) => `<option value="${esc(value)}" ${value===active?'selected':''}>${esc(label)}</option>`;

function groupPicker() {
  return `<div class="group-picker"><label for="group">提取记录</label><select id="group">${C.extractionGroups(state).map(g => choice(g.id,g.label+' · '+g.total+' 条',groupId)).join('')}</select></div>`;
}

function openDetail(title, kind, body) {
  $('#detail-title').textContent = title;
  $('#detail-kind').textContent = kind;
  $('#detail-body').innerHTML = body;
  if (!$('#details').open) $('#details').showModal();
  $('#detail-body').scrollTop = 0;
}

function showFact(id, description=false) {
  const fact = description ? state.descriptions?.find(f => f.id === id) : groupFacts().find(f => f.id === id);
  if (!fact) return openDetail('关联资料缺失','地图标记','<p>这张地图卡片对应的资料已在电脑端移除。</p>');
  const stats = statsHtml(fact, esc);
  const sources = (fact.sources || []).map(source => button('source','查看出处',`data-id="${esc(source)}"`)).join('');
  const map = currentMap();
  const node = map?.nodes.find(n => n.factId === fact.id && (n.sourceType === 'description') === description);
  const edges = node ? map.edges.filter(e => e.from === node.id || e.to === node.id) : [];
  const neighbors = edges.map(edge => {
    const other = map.nodes.find(n => n.id === (edge.from === node.id ? edge.to : edge.from));
    const f = Maps.factFor(state, groupId, other);
    return other ? button('map-fact',esc(f?.title || '关联资料')+' · '+esc(edge.label || Maps.MAP_KINDS[edge.kind]),`data-id="${esc(other.id)}"`) : '';
  }).join('');
  openDetail(fact.title, description ? '描述' : labels[fact.category] + ' · ' + (fact.approved ? '已确认' : '待确认'),
    `<div class="detail-columns"><div class="prose">${esc(fact.text)}</div>${stats?'<div class="stats-panel"><h3>属性与数值</h3>'+stats+'</div>':''}</div>`+
    (sources?'<div class="sources">'+sources+'</div>':'')+(neighbors?'<div class="neighbors">'+neighbors+'</div>':''));
}

function showSource(id) {
  const block = state.blocks.find(b => b.id === id);
  if (!block) return openDetail('出处缺失','','<p>该条目没有保存在当前资料中。</p>');
  openDetail(block.title || '原文出处', block.page ? 'PDF 第 '+block.page+' 页' : '原文片段',
    '<div class="source-block"><div class="prose">'+esc(block.text)+'</div></div>'+
    (block.page && state.pdf ? button('pdf-source','打开 PDF 第 '+block.page+' 页',`data-page-number="${block.page}"`) : ''));
}

function renderWallList() {
  const all = category === 'descriptions' ? (state.descriptions || []) : C.orderedWallFacts(state,category,groupId);
  const needle = query.trim().toLocaleLowerCase();
  const list = all.filter(f => (category !== 'npc' || characterType === 'all' || C.characters.type(f) === characterType) &&
    (!needle || (f.title+' '+f.text+' '+C.characters.statsText(f)).toLocaleLowerCase().includes(needle)));
  $('#wall-list').innerHTML = list.map(f => `<button class="fact-card" data-do="${category==='descriptions'?'description':'fact'}" data-id="${esc(f.id)}"><small>${category==='npc'?esc(C.characters.types[C.characters.type(f)]):category==='descriptions'?'描述':f.approved?'已确认':'待确认'}</small><strong>${esc(f.title)}</strong><p>${esc(f.text)}</p></button>`).join('') || '<p class="empty">没有匹配的资料。</p>';
  $('#result-count').textContent = list.length+' 项';
}

function renderWalls() {
  $('#workspace').innerHTML = `<section class="section-tools">${groupPicker()}<div class="tabs" role="tablist" aria-label="事实墙">${Object.entries(labels).map(([id,label]) => button('wall',label+`<small>${id==='descriptions'?state.descriptions?.length||0:groupFacts().filter(f=>f.category===id).length}</small>`,`role="tab" aria-selected="${category===id}" aria-pressed="${category===id}" data-id="${id}"`)).join('')}</div><input id="search" type="search" placeholder="搜索${labels[category]}" aria-label="搜索${labels[category]}" value="${esc(query)}"></section>${category==='npc'?'<div class="subtabs">'+Object.entries({all:'全部',...C.characters.types}).map(([id,name])=>button('character',name,`data-id="${id}" aria-pressed="${id===characterType}"`)).join('')+'</div>':''}<p class="result-count" id="result-count"></p><section class="wall" id="wall-list" aria-label="${labels[category]}墙"></section>`;
  renderWallList();
}

function render() {
  document.querySelectorAll('[data-page]').forEach(b => b.setAttribute('aria-current',b.dataset.page===currentPage?'page':'false'));
  if (currentPage === 'walls') renderWalls();
  else if (currentPage === 'maps') renderMaps();
  else if (currentPage === 'pdf') renderPdf();
  else if (currentPage === 'player') {
    const list=groupFacts().filter(f=>f.approved&&f.playerApproved);
    $('#workspace').innerHTML=groupPicker()+'<h2 style="margin:14px 0">玩家材料</h2><section class="wall">'+(list.map(f=>`<button class="fact-card" data-do="fact" data-id="${esc(f.id)}"><strong>${esc(f.title)}</strong><p>${esc(f.text)}</p></button>`).join('')||'<p class="empty">这组记录尚未批准玩家材料。</p>')+'</section>';
  }
  else $('#workspace').innerHTML = '<h2 style="margin-bottom:14px">KP 手记</h2><div class="notes prose">'+esc(state.notes || '还没有手记。')+'</div>';
  localStorage.setItem('keeper-mobile-view',JSON.stringify({page:currentPage,category,groupId,mapId,pdfPage}));
}

function renderMaps() {
  const available = maps();
  if (!available.some(m => m.id === mapId)) mapId = available[0]?.id;
  const map = currentMap();
  $('#workspace').innerHTML = groupPicker() + (map ? `<section class="map-panel" id="map-panel"><div class="map-header"><select id="map-select" aria-label="当前地图">${available.map(m=>choice(m.id,m.name,mapId)).join('')}</select>${button('fullscreen','全屏')}</div><input class="map-search" id="map-search" type="search" placeholder="搜索地图卡片" aria-label="搜索地图卡片"><div class="map-results" id="map-results"></div><div class="map-toolbar">${button('zoom-out','−','aria-label="缩小地图"')}<output id="map-zoom"></output>${button('zoom-in','＋','aria-label="放大地图"')}${button('fit','查看全图','class="fit"')}</div><div class="map-viewport" id="map-viewport" tabindex="0" aria-label="地图，单指拖动，双指缩放，点击卡片查看"><div class="map-world" id="map-world"></div></div><p class="map-hint">单指拖动 · 双指缩放 · 点击卡片查看</p></section>` : '<p class="empty">这组记录没有地图，可切换上方的提取记录。</p>');
  if (!map) return;
  const edges = map.edges.map(edge => {
    const points = Maps.edgePath(map,edge);
    if (!points.length) return '';
    const label = edge.label || Maps.MAP_KINDS[edge.kind];
    const center = points[Math.floor(points.length/2)];
    const d='M'+points.map(p=>p.x+','+p.y).join(' L');
    return `<g><path d="${d}"/><path class="edge-hit" data-edge="${esc(edge.id)}" d="${d}"/>${label?`<text x="${center.x+5}" y="${center.y-7}">${esc(label)}</text>`:''}</g>`;
  }).join('');
  $('#map-world').innerHTML = Maps.mapBackgrounds(map).map(b=>`<img class="map-background" alt="地图底图" src="../data/projects/${state._projectId}/map-assets/${b.assetId}.png" draggable="false" style="left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;opacity:${b.opacity};transform:rotate(${b.rotation}deg)">`).join('')+
    '<svg class="map-links" aria-label="卡片连接">'+edges+'</svg>'+map.nodes.map(n=>{
      const f = Maps.factFor(state,groupId,n);
      return `<button class="map-node" data-do="map-fact" data-id="${esc(n.id)}" style="left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px;background:${Maps.MAP_COLORS[n.color]};--node-font:${Maps.nodeFontSize(map,n)}px"><small>${labels[f?.category]||'描述'}</small><span>${esc(f?.title||'关联缺失')}</span></button>`;
    }).join('');
  mapView = mapViews.get(mapId) || fittedView(map);
  paintMap(); setupMapGesture();
}

function fittedView(map) {
  const bounds = Maps.bounds(map), rect = $('#map-viewport').getBoundingClientRect();
  const z = Math.max(.03,Math.min(1,(rect.width-36)/Math.max(bounds.w,1),(rect.height-36)/Math.max(bounds.h,1)));
  return {x:(rect.width-bounds.w*z)/2-bounds.x*z,y:(rect.height-bounds.h*z)/2-bounds.y*z,z};
}

function paintMap() {
  const world = $('#map-world');
  if (!world) return;
  world.style.transform = `translate(${mapView.x}px,${mapView.y}px) scale(${mapView.z})`;
  $('#map-zoom').textContent = Math.round(mapView.z*100)+'%';
  mapViews.set(mapId,{...mapView});
  localStorage.setItem('keeper-mobile-map-views',JSON.stringify([...mapViews]));
}

function zoomMap(factor, point) {
  const rect = $('#map-viewport').getBoundingClientRect();
  const p = point || {x:rect.width/2,y:rect.height/2};
  const z = Math.min(4,Math.max(.03,mapView.z*factor));
  mapView = {x:p.x-(p.x-mapView.x)*z/mapView.z,y:p.y-(p.y-mapView.y)*z/mapView.z,z};
  paintMap();
}

let suppressMapClick = false;
function setupMapGesture() {
  const viewport = $('#map-viewport'), touches = new Map();
  let gesture;
  const local = e => {const r=viewport.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};};
  function start() {
    const points=[...touches.values()];
    gesture={points,view:{...mapView}};
    if(points.length===2){gesture.distance=Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y);gesture.center={x:(points[0].x+points[1].x)/2,y:(points[0].y+points[1].y)/2};}
  }
  viewport.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    touches.set(e.pointerId,local(e));
    if (touches.size===1) suppressMapClick=false;
    if (touches.size===2) suppressMapClick=true;
    start(); viewport.setPointerCapture(e.pointerId);
  });
  viewport.addEventListener('pointermove',e=>{
    if(!touches.has(e.pointerId)||!gesture)return;
    touches.set(e.pointerId,local(e));
    const points=[...touches.values()], v=gesture.view;
    if(points.length===1){
      const dx=points[0].x-gesture.points[0].x,dy=points[0].y-gesture.points[0].y;
      if(Math.hypot(dx,dy)>6)suppressMapClick=true;
      mapView={x:v.x+dx,y:v.y+dy,z:v.z};
    }else if(points.length===2 && gesture.distance>0){
      const z=Math.max(.03,Math.min(4,v.z*Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y)/gesture.distance));
      const center={x:(points[0].x+points[1].x)/2,y:(points[0].y+points[1].y)/2};
      mapView={x:center.x-(gesture.center.x-v.x)*z/v.z,y:center.y-(gesture.center.y-v.y)*z/v.z,z};
    }
    paintMap();
  });
  const finish=e=>{touches.delete(e.pointerId);if(touches.size)start();else gesture=null;};
  viewport.addEventListener('pointerup',e=>{
    if(!suppressMapClick && touches.size===1){
      const node=document.elementFromPoint(e.clientX,e.clientY)?.closest('.map-node');
      if(node)openMapFact(node.dataset.id);
      const edge=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-edge]');
      if(edge)showEdge(edge.dataset.edge);
    }
    finish(e);
  });
  viewport.addEventListener('pointercancel',e=>{suppressMapClick=true;finish(e);});
  viewport.addEventListener('wheel',e=>{e.preventDefault();zoomMap(e.deltaY>0?.9:1.1,local(e));},{passive:false});
}

function openMapFact(id) {
  const node=currentMap()?.nodes.find(n=>n.id===id);
  if(node)showFact(node.factId,node.sourceType==='description');
}

function showEdge(id) {
  const map=currentMap(), edge=map?.edges.find(e=>e.id===id);
  if(!edge)return;
  const links=[edge.from,edge.to].map(nodeId=>{
    const node=map.nodes.find(n=>n.id===nodeId);
    return button('map-fact',esc(Maps.factFor(state,groupId,node)?.title||'关联缺失'),`data-id="${esc(nodeId)}"`);
  }).join('');
  const evidence=(edge.evidence||[]).map(ref=>'<div class="source-block"><div class="prose">'+esc(ref.quote)+'</div>'+button('source','查看出处',`data-id="${esc(ref.blockId)}"`)+'</div>').join('');
  openDetail(edge.label||Maps.MAP_KINDS[edge.kind],'地图连接','<p class="prose">'+esc(edge.notes||'未填写说明')+'</p><div class="neighbors">'+links+'</div>'+evidence);
}

function toggleFullscreen() {
  const full=$('#map-panel').classList.toggle('fullscreen');
  document.body.classList.toggle('fullscreen-open',full);
  $('[data-do=fullscreen]').textContent=full?'收起':'全屏';
}

async function renderPdf() {
  if(!state.pdf){$('#workspace').innerHTML='<p class="empty">这份模组没有关联 PDF。</p>';return;}
  $('#workspace').innerHTML=`<div class="pdf-controls">${button('pdf-prev','上一页')}<label>第 <input id="pdf-page" type="number" inputmode="numeric" min="1" max="${state.pdf.pageCount}" value="${pdfPage}" aria-label="PDF 页码"> 页</label>${button('pdf-next','下一页')}<span class="pdf-pages">共 ${state.pdf.pageCount} 页</span></div><div class="pdf-controls">${button('pdf-minus','缩小')}${button('pdf-plus','放大')}${button('pdf-fit','适应屏宽')}${button('pdf-text','本页文字')}</div><div class="pdf-frame" id="pdf-frame"><canvas id="pdf-canvas" aria-label="模组 PDF 当前页"></canvas></div><p class="pdf-status" id="pdf-status" role="status">正在打开第 ${pdfPage} 页…</p>`;
  await paintPdf();
}

async function paintPdf() {
  const seq=++pdfSequence;
  if(pdfRender){pdfRender.cancel();pdfRender=null;}
  try {
    if(!pdfDocument){
      const lib=await import('./shared/vendor/pdfjs/pdf.mjs');
      lib.GlobalWorkerOptions.workerSrc=new URL('./shared/vendor/pdfjs/pdf.worker.mjs',import.meta.url).href;
      pdfDocument=await lib.getDocument({url:new URL('../data/documents/'+state.pdf.id+'/original.pdf',import.meta.url).href,cMapUrl:new URL('./shared/vendor/pdfjs/cmaps/',import.meta.url).href,cMapPacked:true,standardFontDataUrl:new URL('./shared/vendor/pdfjs/standard_fonts/',import.meta.url).href,wasmUrl:new URL('./shared/vendor/pdfjs/wasm/',import.meta.url).href,isEvalSupported:false}).promise;
    }
    const page=await pdfDocument.getPage(pdfPage);
    if(seq!==pdfSequence||currentPage!=='pdf')return;
    const canvas=$('#pdf-canvas'),frame=$('#pdf-frame'),base=page.getViewport({scale:1});
    const scale=Math.min(2,window.devicePixelRatio||1),width=Math.max(200,frame.clientWidth-12)*pdfZoom;
    const viewport=page.getViewport({scale:width/base.width});
    canvas.width=Math.floor(viewport.width*scale);canvas.height=Math.floor(viewport.height*scale);
    canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';
    pdfRender=page.render({canvasContext:canvas.getContext('2d'),viewport,transform:[scale,0,0,scale,0,0]});
    await pdfRender.promise;
    if(seq===pdfSequence&&$('#pdf-status'))$('#pdf-status').textContent='第 '+pdfPage+' / '+state.pdf.pageCount+' 页';
  }catch(error){if(error.name!=='RenderingCancelledException'&&seq===pdfSequence&&$('#pdf-status'))$('#pdf-status').textContent='PDF 显示失败，可点击「本页文字」阅读。';}
}

function moduleInfo() {
  openDetail(state.title,'离线查阅版',`<dl class="module-meta"><div><dt>调查员人数</dt><dd>${esc(state.players||'未设置')}</dd></div><div><dt>预计时长</dt><dd>${esc(state.duration||'未设置')}</dd></div><div><dt>事实卡片</dt><dd>${state.facts.length} 条</dd></div><div><dt>地图 / 描述</dt><dd>${snapshot.maps} 张 / ${snapshot.descriptions} 张</dd></div></dl><p>电脑资料更新时间<br>${esc(new Date(snapshot.updatedAt).toLocaleString('zh-CN'))}</p><p class="info-note">此安装包内置本次资料快照，打开后可直接离线查阅。地图视角、查阅记录和 PDF 页码保存在本机。</p>`);
}

const actions = {
  wall: el=>{category=el.dataset.id;query='';render();},
  character: el=>{characterType=el.dataset.id;renderWallList();document.querySelectorAll('[data-do=character]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.id===characterType)));},
  fact:el=>showFact(el.dataset.id),description:el=>showFact(el.dataset.id,true),source:el=>showSource(el.dataset.id),
  'map-fact':el=>{if(!el.classList.contains('map-node'))openMapFact(el.dataset.id);},
  fullscreen:toggleFullscreen,fit:()=>{mapView=fittedView(currentMap());paintMap();},
  'zoom-in':()=>zoomMap(1.25),'zoom-out':()=>zoomMap(.8),
  'pdf-source':el=>{$('#details').close();pdfPage=Number(el.dataset.pageNumber);currentPage='pdf';render();},
  'pdf-prev':()=>{pdfPage=Math.max(1,pdfPage-1);render();},
  'pdf-next':()=>{pdfPage=Math.min(state.pdf.pageCount,pdfPage+1);render();},
  'pdf-plus':()=>{pdfZoom=Math.min(3,pdfZoom+.25);paintPdf();},
  'pdf-minus':()=>{pdfZoom=Math.max(.5,pdfZoom-.25);paintPdf();},
  'pdf-fit':()=>{pdfZoom=1;paintPdf();},
  'pdf-text':()=>{
    const text=pageRecords.find(p=>p.page===pdfPage);
    const fallback=state.blocks.filter(b=>b.page===pdfPage).map(b=>b.text).join('\n\n');
    openDetail('第 '+pdfPage+' 页文字','原文','<div class="prose">'+esc(text?.correctedText||text?.text||text?.extractedText||fallback||'该页没有可读文字，请查看 PDF。')+'</div>');
  }
};

document.addEventListener('click',e=>{
  if(e.target.closest('[data-close]')){$('#details').close();return;}
  const nav=e.target.closest('[data-page]');
  if(nav){currentPage=nav.dataset.page;render();window.scrollTo(0,0);return;}
  const action=e.target.closest('[data-do]');
  if(action)actions[action.dataset.do]?.(action);
});
document.addEventListener('input',e=>{
  if(e.target.id==='search'){query=e.target.value;renderWallList();}
  if(e.target.id==='map-search'){
    const needle=e.target.value.trim().toLocaleLowerCase();
    $('#map-results').innerHTML=needle?currentMap().nodes.filter(n=>{const f=Maps.factFor(state,groupId,n);return f&&(f.title+' '+f.text).toLocaleLowerCase().includes(needle);}).slice(0,20).map(n=>button('map-fact',esc(Maps.factFor(state,groupId,n).title),`data-id="${esc(n.id)}"`)).join(''):'';
  }
});
document.addEventListener('change',e=>{
  if(e.target.id==='group'){groupId=e.target.value;query='';mapId=null;render();}
  if(e.target.id==='map-select'){mapId=e.target.value;render();}
  if(e.target.id==='pdf-page'){pdfPage=Math.min(state.pdf.pageCount,Math.max(1,Math.trunc(Number(e.target.value))||1));render();}
});
$('#module-info').addEventListener('click',moduleInfo);
$('#details').addEventListener('click',e=>{if(e.target===$('#details')){const r=$('#details').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('#details').close();}});
window.KeeperMobileBack=()=>{
  if($('#details').open){$('#details').close();return true;}
  if($('#map-panel')?.classList.contains('fullscreen')){toggleFullscreen();return true;}
  if(currentPage!=='walls'){currentPage='walls';render();return true;}
  return false;
};
let resizeTimer;
window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(currentPage==='pdf')paintPdf();},200);});

try {
  [state,pageRecords,snapshot]=await Promise.all([readJson('project.json'),readJson('pages.json'),readJson('snapshot-info.json')]);
  groupId=C.activeGroup(state);
  for(const [id,v] of JSON.parse(localStorage.getItem('keeper-mobile-map-views')||'[]')){
    if(v&&Number.isFinite(v.x)&&Number.isFinite(v.y)&&v.z>=.03&&v.z<=4)mapViews.set(id,v);
  }
  const saved=JSON.parse(localStorage.getItem('keeper-mobile-view')||'null');
  if(saved){
    if(C.extractionGroups(state).some(g=>g.id===saved.groupId))groupId=saved.groupId;
    if(Object.hasOwn(labels,saved.category))category=saved.category;
    if(['walls','maps','pdf','player','notes'].includes(saved.page))currentPage=saved.page;
    mapId=saved.mapId;pdfPage=Math.max(1,Math.min(state.pdf?.pageCount||1,saved.pdfPage||1));
  }
  $('#project-title').textContent=state.title;
  render();
}catch(error){$('#workspace').innerHTML='<div class="error">'+esc(error.message)+'</div>';}
