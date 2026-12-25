import {cardLayer, layerField, readLayer, wallStackRanks} from './card-layers.mjs';
import {createDescriptions} from './description-editor.mjs';
import {factDetailsHtml,characterFields} from './character-ui.mjs';
import {createAiWorkspace} from './ai-workspace.mjs';
import {createWallArrangement} from './wall-arrangement.mjs';
import {createMapEditor} from './map-editor.mjs';
import {createImageMaterials} from './image-materials-ui.mjs';
'use strict';
const C=window.KeeperCore, W=window.KeeperPdfWorkspace, STORAGE_KEY='keeper-desk-demo-v1';
const D=window.keeperDesktop, desktop=D.mode!=='server'||D.localFirst;
let AI,Arrangement,MapEditor,Descriptions,Materials;
let state=C.sample(), searchTerm='', storageOkay=true, activeModal=null, previousFocus=null, toastTimer;
try{const saved=window.KeeperDesktopInitialState||JSON.parse(localStorage.getItem(STORAGE_KEY));if(C.validateSaved(saved)){if(saved.kind==='sample'&&saved.sampleId!=='lightless-beacon-v1'){localStorage.setItem('keeper-desk-previous-sample-v1',JSON.stringify(saved));state=C.sample();localStorage.setItem(STORAGE_KEY,JSON.stringify(state));}else state=saved;}}catch{storageOkay=false;}
const $=s=>document.querySelector(s);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={
 book:'M4 4h6c2 0 2 2 2 2s0-2 2-2h6v15h-6c-2 0-2 1-2 1s0-1-2-1H4z M12 6v14',
 grid:'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',
 file:'M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6',
 users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 4a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-3-4',
 clue:'M10 15a6 6 0 1 1 5-5 M14 14l7 7 M17 17l2-2 M9 6v4h3',
 map:'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2z M9 3v16 M15 5v16',
 clock:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M12 6v6l4 2',
 image:'M4 4h16v16H4z M4 16l5-5 4 4 3-3 4 4 M15 8h.01',
 copy:'M8 8h12v12H8z M16 4H4v12',
 check:'M5 12l4 4L19 6',
 arrow:'M4 12h16 M14 6l6 6-6 6',
 chevron:'M9 5l7 7-7 7',
 plus:'M12 5v14 M5 12h14',
 upload:'M12 16V3 M7 8l5-5 5 5 M4 16v5h16v-5',
 download:'M12 3v13 M7 11l5 5 5-5 M4 16v5h16v-5',
 lock:'M6 10h12v11H6z M8 10V6a4 4 0 0 1 8 0v4',
 eye:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12 M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
 spark:'M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z',
 help:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M9 8a3 3 0 1 1 4 3v3 M12 17h.01',
 edit:'M14 5l5 5 M3 21l5-1L21 7l-5-5L3 15z',
 close:'M6 6l12 12 M18 6L6 18',
 search:'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14 M15 15l6 6',
 alert:'M12 3L2 21h20z M12 9v5 M12 17h.01',
 settings:'M4 7h16 M4 17h16 M8 4v6 M16 14v6',
 refresh:'M20 7a9 9 0 0 0-15-1L2 9 M2 3v6h6 M4 17a9 9 0 0 0 15 1l3-3 M22 21v-6h-6',
 print:'M6 9V3h12v6 M6 17H3V9h18v8h-3 M6 14h12v7H6z',
 list:'M9 5h12 M9 12h12 M9 19h12 M3 5h.01 M3 12h.01 M3 19h.01'
};
const icon=(name,cls='')=>`<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]||paths.file}"/></svg>`;
const catIcon={truth:'eye',npc:'users',scene:'map',clue:'clue',timeline:'clock'};
const K=C.characters;
const facts=()=>C.groupFacts(state),approved=()=>facts().filter(f=>f.approved).length;
const wallTypes={truth:{name:'真相'},npc:{name:'人物'},scene:{name:'场景'},clue:{name:'线索'},timeline:{name:'时间线'},descriptions:{name:'描述'}};
function groupPicker(){const groups=C.extractionGroups(state),active=C.activeGroup(state);return `<div class="extraction-group-picker"><label for="extraction-group">当前记录</label><select id="extraction-group">${groups.map(g=>`<option value="${esc(g.id)}" ${g.id===active?'selected':''}>${esc(g.label)}${g.at?' · '+esc(new Date(g.at).toLocaleString('zh-CN')):''}${g.model?' · '+esc(g.model):''} · ${g.approved}/${g.total} 已确认</option>`).join('')}</select><span>${groups.length} 组</span></div>`;}

function currentWall(){return Object.hasOwn(wallTypes,state.wall)?state.wall:'truth';}
function save(){state.updatedAt=new Date().toISOString();window.KeeperDesktopUI.saveSnapshot(state);}
function storageStatus(){return '已保存到本机';}
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3500);}
function btn(action,label,style='secondary',extra=''){return `<button class="button ${style}" data-action="${action}" ${extra}>${label}</button>`;}
function nav(view,label,name,count){return `<button class="nav-button ${state.view===view?'active':''}" data-view="${view}" title="${label}">${icon(name)}<span>${label}</span>${count!==undefined?`<span class="count">${count}</span>`:''}</button>`;}
function render(){
  if(state.view==='pack')state.view='facts';
  if(state.view==='descriptions'){state.view='facts';state.wall='descriptions';}
  MapEditor?.beforeRender();
  C.ensureGroups(state);
  $('#app').innerHTML=`<div class="app-shell"><aside class="sidebar"><div class="brand"><div class="brand-mark">${icon('book')}</div><div class="brand-title">KP 备团台</div></div>${btn('desktop-library',icon('book')+' 模组书库','ghost desktop-library-button')}${nav('overview','概览','grid')}${nav('source','模组资料','book')}${nav('facts','事实核对','list',facts().length)}<div class="nav-divider"></div>${nav('player','图片材料','image')}${nav('notes','KP 手记','edit')}<div class="sidebar-bottom">${btn('desktop-settings',icon('settings')+' 应用设置','ghost')}${btn('tutorial-start',icon('help')+' 新手教程','ghost','title="新手教程"')}</div></aside><main class="main"><header class="topbar"><div class="breadcrumbs"><strong>${esc(state.title)}</strong></div><div class="top-actions"><span class="save-state">${storageStatus()}</span>${!['facts','source'].includes(state.view)?btn('ai-open','AI 提取','ghost small'):''}<button class="icon-button" data-action="settings" title="模组设置" aria-label="模组设置">${icon('settings')}</button></div></header><div class="content">${pageContent()}</div></main></div>`;
  window.KeeperDesktopUI?.paint();AI?.paint();Arrangement?.paint();MapEditor?.paint();Materials?.paint();
  if(state.view==='source'&&state.pdf)W.mount();
}
function heading(title,sub,button=''){return `<div class="page-heading"><h1>${title}</h1>${button}</div>`;}
function overview(){const total=facts().length;return `${heading(esc(state.title),'',btn('import',icon('plus')+' 导入模组'))}<section class="project-summary"><div class="project-meta"><span>${esc(state.players)}</span><span>${esc(state.duration)}</span>${state.setting?'<span>'+esc(state.setting)+'</span>':''}</div><div class="button-group">${btn('facts',icon('grid')+' 事实核对','')}</div></section><div class="stats">${stat('真相','eye',facts().filter(f=>f.category==='truth').length,'条')}${stat('人物','users',facts().filter(f=>f.category==='npc').length,'位')}${stat('场景','map',facts().filter(f=>f.category==='scene').length,'处')}${stat('线索','clue',facts().filter(f=>f.category==='clue').length,'条')}</div><section class="panel"><div class="panel-header"><h2>${esc(state.sourceName)}</h2>${btn('sources',icon('book')+' 查看出处','ghost')}</div><div class="panel-body"><div class="progress-row"><span>已确认 ${approved()} / ${total}</span><span>${Math.round(approved()/Math.max(total,1)*100)}%</span></div><div class="progress-track"><div class="progress-fill" style="width:${approved()/Math.max(total,1)*100}%"></div></div>${state.author?`<p class="source-credit">作者：${esc(state.author)}${state.translation?' · '+esc(state.translation):''}</p>`:''}</div></section>`;}
function stat(label,name,value,suffix){return `<div class="stat"><div class="stat-head"><span>${label}</span>${icon(name)}</div><div class="stat-value">${value}<small>${suffix}</small></div></div>`;}
function tabs(selected,action,includePending=false){return `<div class="tabs"><button class="tab ${selected==='all'?'active':''}" data-action="${action}" data-id="all">全部</button>${Object.entries(C.categories).map(([k,v])=>`<button class="tab ${selected===k?'active':''}" data-action="${action}" data-id="${k}">${v}</button>`).join('')}${includePending?`<button class="tab ${selected==='pending'?'active':''}" data-action="${action}" data-id="pending">未确认</button>`:''}</div>`;}
function wallContext(){return `<div class="wall-context">${groupPicker()}${aiTools()}</div>`;}
function wallNavigation(){const wall=currentWall();return `<div class="wall-navigation" role="tablist" aria-label="选择证据墙">${Object.entries(wallTypes).map(([key,w])=>`<button class="wall-tab ${wall===key?'active':''}" role="tab" aria-selected="${wall===key}" aria-controls="evidence-panel" id="tab-${key}" data-action="wall" data-id="${key}"><span>${w.name}</span><span class="wall-tab-count">${key==='descriptions'?(state.descriptions||[]).length:facts().filter(f=>f.category===key&&f.approved).length+'/'+facts().filter(f=>f.category===key).length}</span></button>`).join('')}</div>`;}
function wallHeading(){return heading('事实核对','',btn('custom-fact',icon('plus')+' 自定义事实'));}
function factsPage(){if(currentWall()==='descriptions')return `<div class="wall-page">${wallHeading()}${wallContext()}${wallNavigation()}<div id="evidence-panel" role="tabpanel" aria-labelledby="tab-descriptions">${Descriptions.page()}</div></div>`;const cards=factsCardsPage();if(currentWall()!=='scene')return cards;const marker='<div class="wall-toolbar">';return state.sceneView==='map'?cards.slice(0,cards.indexOf(marker))+MapEditor.switcher()+MapEditor.html()+'</div>':cards.replace(marker,MapEditor.switcher()+marker);}
function factsCardsPage(){const wall=currentWall();return `<div class="wall-page">${wallHeading()}${wallContext()}${wallNavigation()}${wall==='npc'?characterTabs():''}<div class="wall-toolbar"><div class="wall-progress">已确认 <strong>${approved()}</strong> / ${facts().length}<span class="toolbar-separator"></span>${btn('approve-wall','确认当前墙','secondary small')}${facts().some(f=>!f.approved)?btn('pending-review','查看待确认 · '+(facts().length-approved()),'secondary small'):''}</div><div class="wall-tools">${btn('arrange-wall','调整位置','secondary small','aria-pressed="false"')}<label class="pending-toggle"><input type="checkbox" id="pending-only" ${state.pendingOnly?'checked':''}>待确认</label><label class="search">${icon('search')}<input id="fact-search" placeholder="搜索" aria-label="搜索事实" value="${esc(searchTerm)}"></label></div></div><p id="wall-arrange-hint" class="wall-arrange-hint" role="status" hidden></p><div id="evidence-panel" role="tabpanel" aria-labelledby="tab-${wall}">${evidencePanel()}</div></div>`;}
function characterTabs(){return '<div class="character-tabs" aria-label="人物分组">'+Object.entries({all:'全部',...K.types}).map(([id,label])=>btn('character-filter',label+' · '+facts().filter(f=>f.category==='npc'&&(id==='all'||K.type(f)===id)).length,'ghost small '+((state.characterFilter||'all')===id?'active':''),'data-id="'+id+'"')).join('')+'</div>';}
function wallFacts(){return C.orderedWallFacts(state,currentWall()).filter(f=>(currentWall()!=='npc'||!state.characterFilter||state.characterFilter==='all'||K.type(f)===state.characterFilter)&&(!state.pendingOnly||!f.approved)&&(!searchTerm||(f.title+' '+f.text).toLowerCase().includes(searchTerm.toLowerCase())));}
function evidencePanel(){const wall=currentWall(),list=wallFacts(),ranks=wallStackRanks(facts().filter(f=>f.category===wall));return `<section class="mosaic-wall wall-${wall}" aria-label="${wallTypes[wall].name}证据墙"><div class="mosaic-grid" id="fact-list" data-count="${list.length}">${list.length?list.map((f,i)=>evidenceCard(f,i,ranks.get(f.id))).join(''):'<div class="wall-empty">无匹配条目</div>'}</div></section>`;}
function evidenceCard(f,i,rank){const seed=[...f.id].reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,7);const source=C.sourceLabel(state,f);return `<article class="evidence-card mosaic-tile tone-${seed%4} shape-${i%7} ${f.approved?'is-confirmed':''}" data-evidence-id="${f.id}" style="--wall-stack:${rank}"><div class="evidence-paper"><div class="evidence-scroll"><button class="evidence-title" data-action="peek" data-id="${f.id}" aria-expanded="false" aria-controls="detail-${f.id}">${esc(f.title)}</button><div class="evidence-details" id="detail-${f.id}"><div class="detail-meta"><span>${C.natureLabel(f.nature)}${f.category==='npc'?' · '+K.types[K.type(f)]:''}</span><span>${f.approved?'已确认':'待确认'}</span></div>${factDetailsHtml(f,esc,`<p class="evidence-text">${esc(f.text)}</p>`)}</div></div><div class="evidence-card-footer"><button class="source-button" data-action="source" data-id="${f.id}">${icon('book')}<span title="${esc(source)}">${esc(source)}</span></button><div class="button-group"><button class="icon-button" data-action="edit" data-id="${f.id}" aria-label="编辑 ${esc(f.title)}">${icon('edit')}</button><button class="icon-button" data-action="delete-fact" data-id="${f.id}" aria-label="删除 ${esc(f.title)}" title="删除卡片">${icon('close')}</button><button class="approve-button" data-action="approve" data-id="${f.id}" aria-pressed="${f.approved}">${icon(f.approved?'check':'plus')}${f.approved?'已确认':'确认'}</button></div></div></div></article>`;}
function refreshEvidencePanel(){const panel=$('#evidence-panel');if(panel){panel.innerHTML=evidencePanel();Arrangement?.paint();}}
function sourcesPage(){if(state.pdf)return heading('模组资料','',btn('import',icon('upload')+' 导入文件'))+'<div class="pdf-status-note"><span>'+esc(state.sourceName)+' · '+state.pdf.pageCount+' 页</span></div><div id="pdf-workspace"></div>'; return `${heading('模组资料','',btn('import',icon('upload')+' 导入文件'))}<div class="source-summary"><span>${esc(state.sourceName)}</span>${state.author?'<span>'+esc(state.author)+'</span>':''}<span>${state.blocks.length} 条出处</span></div><div class="source-link-actions">${state.sourceName.toLowerCase().endsWith('.pdf')?btn('pdf-attach','关联原 PDF','secondary small'):''}</div><section class="panel">${state.blocks.map(b=>`<div class="source-list-row"><div><strong>${b.page?'PDF 第 '+b.page+' 页':'§'+String(b.number).padStart(2,'0')}　${esc(b.title)}</strong><p>${esc(b.text.slice(0,90))}${b.text.length>90?'…':''}</p></div>${btn('block',icon('book')+' 查看','ghost',`data-id="${b.id}"`)}</div>`).join('')}</section>`;}
const manualWeb=window.keeperDesktop.mode==='server'&&!window.keeperDesktop.localFirst;
function notesPage(){return `${heading('KP 手记',manualWeb?'记下你的改编、节奏和待查事项。':'记下你的改编、节奏和待查事项。手记自动保存在本机。')}<div class="two-col"><section class="panel"><div class="panel-header"><h2>手记</h2>${manualWeb?btn('manual-save','保存','secondary small'):'<span class="badge gray">自动保存</span>'}</div><div class="panel-body"><textarea class="notes" id="kp-notes" placeholder="待查规则：…\n改编记录：…\n节奏安排：…" aria-label="KP 手记">${esc(state.notes)}</textarea></div></section><section class="panel"><div class="panel-header"><h2>检查清单</h2></div><div class="panel-body">${checklistHtml()}</div></section></div>`;}
function checklistHtml(){return `<ul class="check-list">${['关键线索是否都有获得方式？','时间与触发条件是否明确？','哪些规则还需要查阅？','玩家是否了解题材与暂停信号？','是否有未确认的事实或改编？'].map(t=>`<li>${icon('check')}${t}</li>`).join('')}</ul>`;}
function aiTools(){return '<div class="ai-tools">'+btn('ai-open',icon('spark')+' 提取事实')+btn('ai-history','提取记录','ghost')+'</div>';}
function pageContent(){return (state.view==='overview'?groupPicker():'')+(state.view==='source'?aiTools():'')+({overview,facts:factsPage,source:sourcesPage,player:Materials.page,notes:notesPage}[state.view]||overview)();}
function navigate(view){if(W.isBusy()){toast('PDF 正在处理，请先完成或取消。');return;}state.view=view;if(view==='facts')state.step=Math.max(1,state.step);save();render();window.scrollTo(0,0);}
function modal(title,body,actions='',wide=false){MapEditor?.cancelGesture();Arrangement?.stop();previousFocus=document.activeElement;activeModal=title;$('#overlay').innerHTML=`<div class="overlay-backdrop"><section class="modal ${wide?'wide':''}" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-head"><div><h2 id="modal-title">${title}</h2></div><button class="icon-button" data-action="close" aria-label="关闭">${icon('close')}</button></div><div class="modal-body">${body}</div>${actions?'<div class="modal-actions">'+actions+'</div>':''}</section></div>`;layoutCardEditor();document.body.style.overflow='hidden';$('#app').inert=true;setTimeout(()=>$('#overlay button, #overlay input, #overlay textarea')?.focus(),0);}
const editorSaveSelector='.modal-actions :is([data-action="save-edit"],[data-action="custom-save"],[data-action="desc-save"])';
function layoutCardEditor(){
 const m=$('#overlay .modal'),text=m?.querySelector('#edit-text,#custom-text,#desc-text');if(!text)return;
 m.classList.add('card-editor');const body=m.querySelector('.modal-body'),container=body.querySelector('[data-description-editor]')||body,parts=[...container.children],title=container.querySelector('#edit-title,#custom-title,#desc-title')?.closest('.form-row'),row=text.closest('.form-row');
 const layout=document.createElement('div'),main=document.createElement('div'),side=document.createElement('aside');layout.className='editor-layout';main.className='editor-main';side.className='editor-sidebar';row.classList.add('editor-content');if(title)main.append(title);main.append(row);for(const el of parts)if(el!==title&&el!==row)side.append(el);layout.append(main,side);container.append(layout);
 const head=m.querySelector('.modal-head'),close=head.querySelector('[data-action=close]'),tools=document.createElement('div');tools.className='editor-header-tools';tools.innerHTML=btn('editor-size','展开编辑','ghost small','aria-pressed="false"');tools.append(close);head.append(tools);
 enableEditorDrag(m,head);
 const submit=m.querySelector(editorSaveSelector);
 submit.setAttribute('aria-keyshortcuts','Control+S Meta+S');
 submit.title='保存修改 (Ctrl+S)';
 close.setAttribute('aria-keyshortcuts','Escape');
 close.title='关闭 (Esc)';
 const count=document.createElement('span');count.className='editor-length';const update=()=>count.textContent=text.value.length.toLocaleString()+' 字';update();text.addEventListener('input',update);row.querySelector('label')?.append(count);
}
function enableEditorDrag(editor,head){
 let drag=null;
 const onControl=target=>target.closest('button,a,input,select,textarea,[contenteditable="true"]');
 head.addEventListener('pointerdown',event=>{
   if(!event.isPrimary||event.button!==0||onControl(event.target)||matchMedia('(max-width: 640px)').matches)return;
   const box=editor.getBoundingClientRect();
   drag={id:event.pointerId,x:event.clientX,y:event.clientY,box,
     handle:head.querySelector('.editor-header-tools').offsetWidth+108,bar:head.offsetHeight};
   head.setPointerCapture(event.pointerId);
   head.classList.add('is-dragging');
   event.preventDefault();
 });
 head.addEventListener('pointermove',event=>{
   if(event.pointerId!==drag?.id)return;
   const {box,x,y,handle,bar}=drag;
   // Let the editor slide aside on smaller screens, keeping a draggable part of the header in reach.
   const left=Math.max(handle-box.width,Math.min(innerWidth-120,box.left+event.clientX-x));
   const top=Math.max(0,Math.min(innerHeight-bar,box.top+event.clientY-y));
   editor.style.translate=(left-editor.offsetLeft)+'px '+(top-editor.offsetTop)+'px';
 });
 head.addEventListener('lostpointercapture',event=>{
   if(event.pointerId!==drag?.id)return;
   drag=null;
   head.classList.remove('is-dragging');
 });
 head.addEventListener('dblclick',event=>{if(!onControl(event.target))centerCardEditor();});
}
function centerCardEditor(){
 const editor=$('#overlay .card-editor');
 if(editor)editor.style.removeProperty('translate');
}
window.addEventListener('resize',centerCardEditor);
function closeModal(){MapEditor?.cancelDialog();if(!W.beforeClose())return;activeModal=null;$('#overlay').innerHTML='';document.body.style.overflow='';$('#app').inert=false;if(previousFocus?.isConnected)previousFocus.focus();}
function sourceDrawer(ids){Arrangement?.stop();const linked=state.blocks.filter(b=>ids.includes(b.id));if(state.pdf&&linked[0]?.page){W.openSource(linked[0].page,linked[0].id);return;}previousFocus=document.activeElement;activeModal='source';const blocks=state.blocks.filter(b=>ids.includes(b.id));$('#overlay').innerHTML=`<div class="overlay-backdrop"><section class="source-layout" role="dialog" aria-modal="true" aria-labelledby="source-title"><div class="modal-head"><h2 id="source-title">${esc(state.sourceName)}</h2><button class="icon-button" data-action="close" aria-label="关闭原文">${icon('close')}</button></div><div class="modal-body">${state.sourceName.toLowerCase().endsWith('.pdf')?'<div class="source-link-actions">'+btn('pdf-attach','关联原 PDF','secondary small')+'</div>':''}${blocks.map(b=>`<article class="source-block"><h3>${b.page?'PDF 第 '+b.page+' 页':'§'+String(b.number).padStart(2,'0')} · ${esc(b.title)}</h3><small>${b.sourceKind==='excerpt-summary'?'出处摘要':'原文片段'}</small><p>${esc(b.text)}</p></article>`).join('')||'<p>来源缺失</p>'}</div></section></div>`;document.body.style.overflow='hidden';$('#app').inert=true;$('#overlay button').focus();}
function importDialog(){W.resetFileMode();modal('导入模组',`<div class="notice subtle">${icon('lock')}PDF 扫描与存储在本机完成；只有点击 AI 提取才发送选中文字。导入会新建项目，已有模组保留在书库中。</div><div class="dropzone" id="dropzone">${icon('upload')}<p>选择或拖入模组文件</p><small>PDF ≤ 50 MB / 200 页 · TXT / Markdown ≤ 12 万字</small>${btn('pick-file','选择文件','')}</div><div class="or-divider">也可以直接粘贴</div><div class="form-row"><label for="import-title">模组名称</label><input id="import-title" placeholder="我的新模组" maxlength="80"></div><div class="form-row"><label for="import-text">模组正文（用空行分段，支持 Markdown 标题）</label><textarea id="import-text" placeholder="# 模组背景&#10;在这里粘贴你的模组正文…" maxlength="120000"></textarea></div><div class="button-group">${C.hasSample?btn('sample-reset',icon('book')+' 使用模组示例','ghost'):''}<span class="muted" style="font-size:10px">导入后可选择范围，点击“提取事实”</span></div>`,btn('close','取消')+btn('paste-import','导入并整理 '+icon('arrow'),''),true);}
async function replaceProject(next){next=await window.KeeperDesktopUI.newProject(next);if(!next)return;state=next;searchTerm='';save();closeModal();render();window.scrollTo(0,0);toast(next.pdf?'PDF 已导入，可提取文字或识别扫描页。':'资料已在本地整理，请逐条核对。');}
async function readFile(file){if(!file)return;if(/\.pdf$/i.test(file.name)){try{await W.openFile(file);}catch(error){toast(error.message);}return;}if(!/\.(txt|md)$/i.test(file.name)){toast('支持 PDF、TXT 和 Markdown。');return;}if(file.size>800000){toast('文字文件最多 12 万字，请拆分后导入。');return;}try{replaceProject(C.fromText(await file.text(),file.name));}catch(err){toast(err.message);}}
function editValues() {
  const fields=['title','text','category','nature','character','stats'];
  return fields.map(name=>$('#edit-'+name).value);
}
function editDialog(id){const f=state.facts.find(x=>x.id===id);if(!f)return;modal('编辑事实条目',`<div class="notice subtle">${icon('edit')}修改内容会重置确认与玩家公开批准。单独调整叠放高度会保留批准状态。</div><div class="form-row"><label for="edit-title">标题</label><input id="edit-title" value="${esc(f.title)}" maxlength="120"></div><div class="form-pair"><div class="form-row"><label for="edit-category">类别</label><select id="edit-category">${Object.entries(C.categories).map(([k,v])=>`<option value="${k}" ${f.category===k?'selected':''}>${v}</option>`).join('')}</select></div><div class="form-row"><label for="edit-nature">修改性质</label><select id="edit-nature"><option value="edited">KP 修改</option><option value="suggestion" ${f.nature==='suggestion'?'selected':''}>改编建议</option><option value="unknown" ${f.nature==='unknown'?'selected':''}>待确定</option></select></div></div><div class="form-row"><label for="edit-text">内容</label><textarea id="edit-text" maxlength="15000">${esc(f.text)}</textarea></div>${layerField('edit-layer',f)}${characterFields(f,esc)}<small class="muted">原文参考：${esc(state.sourceName)} ${C.sourceLabel(state,f)}。修改后的内容需由你重新判断依据。</small>`,btn('close','取消')+btn('save-edit',icon('check')+' 保存修改','',`data-id="${id}"`),true);$('#edit-title').dataset.originalFields=JSON.stringify(editValues());}
function customFactDialog() {
  const category=currentWall()==='descriptions'?'description':currentWall();
  const characterType=category==='npc'&&Object.hasOwn(K.types,state.characterFilter)?state.characterFilter:'unknown';
  Descriptions.create(category,characterType);
}
function addCustomFact(fields) {
  const f=C.createFact(state,fields);
  state.wall=f.category;
  state.characterFilter=f.category==='npc'?K.type(f):'all';
  if(f.category==='scene')state.sceneView='cards';
  state.pendingOnly=false;
  searchTerm='';
}
function helpDialog(){modal('使用说明','<ol><li>导入 PDF，提取文字并校对扫描页。</li><li>点击“提取事实”，选择原文范围，由 AI 整理草稿。</li><li>核对引用，选择加入证据墙；悬停卡片查看详情。</li><li>切换提取记录，分别核对真相、人物、场景、线索和时间线。</li><li>在场景地图与描述墙中整理带团资料。</li></ol>',btn('close','关闭'));}

const actions={
 'close':closeModal,
 'editor-size':()=>{const m=$('#overlay .card-editor');if(!m)return;centerCardEditor();const on=m.classList.toggle('is-expanded');const b=m.querySelector('[data-action=editor-size]');b.textContent=on?'收起编辑':'展开编辑';b.setAttribute('aria-pressed',String(on));},
 'facts':()=>navigate('facts'),
 'arrange-wall':()=>Arrangement.toggle(),
 'peek':id=>{if(Arrangement.active()){Arrangement.choose(id);return;}const tile=[...document.querySelectorAll('[data-evidence-id]')].find(el=>el.dataset.evidenceId===id);if(!tile)return;document.querySelectorAll('.is-open').forEach(el=>{if(el!==tile)el.classList.remove('is-open');});preparePeek(tile);tile.classList.toggle('is-open');tile.querySelector('.evidence-title').setAttribute('aria-expanded',tile.classList.contains('is-open')||tile.classList.contains('is-peeking'));},
 'import':importDialog,
 'pick-file':()=>W.requestFile('import'),
 'paste-import':()=>{try{const title=$('#import-title').value.trim()||'我的新模组';replaceProject(C.fromText($('#import-text').value,title+'.md'));}catch(err){toast(err.message);}},
 'sample-reset':()=>modal('载入模组示例',`<p class="muted">示例会作为新项目载入，现有项目保留在书库中。</p>`,btn('close','取消')+btn('confirm-sample','载入《无光的灯塔》','')),
 'confirm-sample':()=>replaceProject(C.sample()),
 'start':()=>navigate('facts'),
 'sources':()=>navigate('source'),
 'source':id=>{const f=state.facts.find(f=>f.id===id);if(f)f.sources.length?sourceDrawer(f.sources):toast('这张卡是自定义资料，尚未关联原文。');},
 'block':id=>sourceDrawer([id]),
 'approve':id=>{const f=state.facts.find(f=>f.id===id);if(!f)return;C.approve(state,id,!f.approved);save();render();},
 'wall':id=>{if(!Object.hasOwn(wallTypes,id))return;state.wall=id;searchTerm='';save();render();},
 'approve-wall':()=>{const wall=currentWall(),pending=facts().filter(f=>f.category===wall&&!f.approved&&(wall!=='npc'||!state.characterFilter||state.characterFilter==='all'||K.type(f)===state.characterFilter));if(!pending.length){toast('这面墙上的资料都已确认。');return;}modal('确认这面证据墙',`<p class="muted">将确认${wallTypes[wall].name}墙当前分组中全部 ${pending.length} 条待确认资料，包括暂时被搜索筛选隐藏的条目。</p><p class="muted" style="margin-top:12px;font-size:12px">请先核对内容与原文。“待确定”条目仍需你在开团前决定。</p>`,btn('close','返回核对')+btn('confirm-wall','确认这 '+pending.length+' 条','',`data-id="${wall}"`));},
 'confirm-wall':id=>{const result=C.confirmGroup(state,{category:id,characterType:id==='npc'?state.characterFilter:undefined});save();closeModal();render();toast('已确认 '+result.confirmed+' 条'+(result.blocked?'，另有 '+result.blocked+' 条来源已变化，需重新核对':'。'));},
 'timeline':()=>{state.wall='timeline';navigate('facts');},
 'pending-review':()=>{const next=facts().find(f=>!f.approved);if(!next){toast('当前记录全部已确认。');return;}state.wall=next.category;state.characterFilter='all';state.pendingOnly=true;searchTerm='';save();render();},
 'approve-all':()=>{const pending=facts().filter(f=>!f.approved);if(!pending.length){toast('全部事实都已确认。');return;}modal('批量确认资料',`<p class="muted">将确认当前记录中全部 ${pending.length} 条未确认资料。请确保你已经检查了原文与内容。</p><p class="muted" style="margin-top:12px;font-size:12px">“待确定”条目只表示你认可它仍待决定，不会自动补全。</p>`,btn('close','返回检查')+btn('confirm-all','我已检查，确认这些资料',''));},
 'confirm-all':()=>{const result=C.confirmGroup(state);save();closeModal();render();toast('已确认 '+result.confirmed+' 条'+(result.blocked?'，另有 '+result.blocked+' 条来源已变化，需重新核对':'。'));},
 'character-filter':id=>{if(!['all','npc','enemy','unknown'].includes(id))return;state.characterFilter=id;searchTerm='';save();render();},
 'custom-fact':customFactDialog,
 'delete-fact':id=>{const f=facts().find(f=>f.id===id);if(!f)return;modal('删除卡片','<p>删除「'+esc(f.title)+'」？</p><p class="muted">只删除当前记录中的这张卡片。原文与提取草稿保留；关联地图标记会提示事实已移除。</p>',btn('close','取消')+btn('confirm-delete-fact','删除卡片','','data-id="'+esc(id)+'"'));},
 'confirm-delete-fact':id=>{if(C.deleteFact(state,id)){save();closeModal();render();toast('卡片已删除。');}},
 'edit':editDialog,
 'save-edit':id=>{const title=$('#edit-title').value.trim(),text=$('#edit-text').value.trim();if(!title||!text){toast('标题和内容都需要填写。');return;}const layer=readLayer($('#edit-layer')),f=state.facts.find(f=>f.id===id);if(!f)return;const changed=JSON.stringify(editValues())!==$('#edit-title').dataset.originalFields;if(changed)C.edit(state,id,{title,text,category:$('#edit-category').value,nature:$('#edit-nature').value,character_type:$('#edit-character').value,stats:K.parseStats($('#edit-stats').value)});if(cardLayer(f)!==layer)f.layer=layer;save();closeModal();render();toast(changed?'修改已保存，请重新确认这条资料。':'卡片设置已保存。');},
 'filter':id=>{state.filter=id;save();render();},
 'checklist':()=>{const unknown=facts().filter(f=>f.nature==='unknown');modal('开团前检查',checklistHtml()+(unknown.length?'<div style="margin-top:20px"><h3>模组中仍待确定</h3>'+unknown.map(f=>'<p class="muted" style="font-size:12px;margin-top:8px">'+esc(f.text)+'</p>').join('')+'</div>':''),btn('close','知道了',''));},
 'settings':()=>modal('模组设置',`<div class="form-row"><label for="project-title">模组名称</label><input id="project-title" value="${esc(state.title)}" maxlength="80"></div><div class="form-pair"><div class="form-row"><label for="project-players">调查员人数</label><input id="project-players" value="${esc(state.players)}" maxlength="30"></div><div class="form-row"><label for="project-duration">预计时长</label><input id="project-duration" value="${esc(state.duration)}" maxlength="30"></div></div><p class="muted" style="font-size:11px">${manualWeb?'修改后请点击页面右上角「保存」。':'模组自动保存到本机。'}可在模组书库备份、恢复和查看历史版本。</p>`,(C.hasSample?btn('sample-reset','重置为示例'):'')+btn('save-settings','保存设置','')),
 'save-settings':()=>{const title=$('#project-title').value.trim();if(!title){toast('请填写模组名称。');return;}state.title=title;state.players=$('#project-players').value.trim()||'未设置';state.duration=$('#project-duration').value.trim()||'未设置';save();closeModal();render();toast(manualWeb?'模组设置已修改，点击右上角保存。':'模组设置已保存。');},
 'tutorial-start':async()=>{
   if(D.practice){window.dispatchEvent(new Event('keeper-tutorial-resume'));return;}
   if(desktop){window.open('keeper-tutorial://start');return;}
   const {openWebTutorial}=await import('./tutorial-web.mjs');openWebTutorial(toast);
 },
 'help':helpDialog
};
W.configure({getState:()=>state,saveState:save,setProject:replaceProject,modal,closeModal,navigate,toast,icon,btn});
Object.assign(actions,W.actions);
AI=createAiWorkspace({getState:()=>state,pdf:W,modal,close:closeModal,navigate,toast,btn,save});
Object.assign(actions,AI.actions);
Descriptions=createDescriptions({C,addFact:addCustomFact,getState:()=>state,esc,btn,icon,save,render,modal,close:closeModal,toast});Object.assign(actions,Descriptions.actions);
Materials=createImageMaterials({getState:()=>state,modalOpen:()=>!!activeModal,esc,btn,icon,save,render,modal,close:closeModal,toast},D);
Object.assign(actions,Materials.actions);
MapEditor=createMapEditor({getState:()=>state,C,esc,save,render,modal,close:closeModal,toast,source:sourceDrawer,edit:editDialog,editDescription:Descriptions.edit});
Arrangement=createWallArrangement({
 getContext:()=>state.view==='facts'&&currentWall()!=='descriptions'&&!activeModal?JSON.stringify([state._projectId,C.activeGroup(state),currentWall()]):null,
 swap:(first,second)=>C.swapWallFacts(state,currentWall(),first,second),save,refresh:refreshEvidencePanel,toast
});
document.addEventListener('click',async event=>{
  const navEl=event.target.closest('[data-view]');if(navEl){navigate(navEl.dataset.view);return;}
  const el=event.target.closest('[data-action]');if(el&&!el.disabled){if(W.isBusy()&&!el.dataset.action.startsWith('pdf-')&&el.dataset.action!=='close'){toast('PDF 正在处理，请先完成或取消。');return;}try{await actions[el.dataset.action]?.(el.dataset.id);}catch(err){console.error(err);toast(err.message||'操作未完成，请检查资料后重试。');}return;}
  if(event.target.classList.contains('overlay-backdrop')&&!event.target.querySelector('.card-editor'))closeModal();
});
// Handle the editor first so Escape does not also dismiss the card or map behind it.
document.addEventListener('keydown',event=>{
  if(!activeModal)return;
  const saveKey=(event.ctrlKey||event.metaKey)&&!event.shiftKey&&!event.altKey&&event.key.toLowerCase()==='s';
  if(!saveKey&&event.key!=='Escape')return;
  const editor=$('#overlay .card-editor');
  if(!editor)return;
  event.stopImmediatePropagation();
  if(event.isComposing||event.keyCode===229)return;
  event.preventDefault();
  if(event.repeat)return;
  if(saveKey)editor.querySelector(editorSaveSelector)?.click();
  else closeModal();
},true);
document.addEventListener('input',event=>{if(event.target.id==='fact-search'){searchTerm=event.target.value;refreshEvidencePanel();}if(event.target.id==='kp-notes'){state.notes=event.target.value;save();}});
document.addEventListener('change',event=>{if(event.target.id==='edit-category'){const prefix=event.target.id.split('-')[0];$('#'+prefix+'-character-fields').hidden=event.target.value!=='npc';}if(event.target.id==='pending-only'){state.pendingOnly=event.target.checked;save();refreshEvidencePanel();}if(event.target.id==='extraction-group'){C.selectGroup(state,event.target.value);searchTerm='';state.pendingOnly=false;save();render();}});
$('#file-input').addEventListener('change',async event=>{await readFile(event.target.files[0]);event.target.value='';});
document.addEventListener('dragover',event=>{if(event.target.closest('#dropzone')){event.preventDefault();}});
document.addEventListener('drop',event=>{if(event.target.closest('#dropzone')){event.preventDefault();readFile(event.dataTransfer.files[0]);}});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&activeModal)closeModal();if(event.key==='Tab'&&activeModal){const focusable=[...$('#overlay').querySelectorAll('button:not(:disabled),input,textarea,select,[tabindex="0"]')];if(!focusable.length)return;const first=focusable[0],last=focusable[focusable.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}});
function preparePeek(tile) {
 const bounds = tile.getBoundingClientRect(), margin = 24;
 const rows = tile.querySelectorAll('.character-stats tr').length;
 const width = Math.min(rows ? 590 : 390, window.innerWidth - margin * 2);
 const desired = rows ? Math.min(window.innerHeight - margin * 2, 400 + rows * 30) : 230;
 const x = Math.max(margin, Math.min(bounds.left + (bounds.width - width) / 2, window.innerWidth - width - margin));
 const y = Math.max(margin, Math.min(bounds.top - 12, window.innerHeight - desired));
 tile.style.setProperty('--peek-x', (x - bounds.left) + 'px');
 tile.style.setProperty('--peek-y', (y - bounds.top) + 'px');
 tile.style.setProperty('--peek-width', width + 'px');
 tile.style.setProperty('--peek-height', (window.innerHeight - y - margin) + 'px');
}
document.addEventListener('pointerover',event=>{if(event.pointerType==='touch'||Arrangement.active())return;const tile=event.target.closest('.mosaic-tile');if(tile&&(!event.relatedTarget||!tile.contains(event.relatedTarget))){preparePeek(tile);tile.classList.add('is-peeking');tile.querySelector('.evidence-title').setAttribute('aria-expanded','true');}});
document.addEventListener('pointerout',event=>{const tile=event.target.closest('.mosaic-tile');if(tile&&(!event.relatedTarget||!tile.contains(event.relatedTarget))){tile.classList.remove('is-peeking');if(!tile.classList.contains('is-open'))tile.querySelector('.evidence-title').setAttribute('aria-expanded','false');}});
document.addEventListener('focusin',event=>{if(Arrangement.active())return;const tile=event.target.closest('.mosaic-tile');if(tile){preparePeek(tile);tile.querySelector('.evidence-title').setAttribute('aria-expanded','true');}});
document.addEventListener('click',event=>{if(!event.target.closest('.mosaic-tile'))document.querySelectorAll('.mosaic-tile.is-open').forEach(tile=>{tile.classList.remove('is-open');tile.querySelector('.evidence-title').setAttribute('aria-expanded','false');});});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!activeModal){document.querySelectorAll('.mosaic-tile.is-open,.mosaic-tile.is-peeking').forEach(tile=>{tile.classList.remove('is-open','is-peeking');tile.querySelector('.evidence-title').setAttribute('aria-expanded','false');});document.activeElement?.blur();}});

window.KeeperDesktopUI.connect({getState:()=>state,replaceState:next=>{state=next;render();},actions,modal,closeModal,navigate,toast,btn,save,render,C,W});
render();

window.addEventListener('resize',()=>document.querySelectorAll('.mosaic-tile.is-open,.mosaic-tile.is-peeking,.mosaic-tile:focus-within').forEach(preparePeek));
