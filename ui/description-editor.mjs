import {DESCRIPTION_TONES, newDescription, saveDescription} from './descriptions.mjs';
import {layerField, readLayer, wallStackRanks} from './card-layers.mjs';
import {characterFields} from './character-ui.mjs';

export function createDescriptions(H) {
 const {esc,btn,icon,C}=H;
 const $=selector=>document.querySelector(selector);
 const list=()=>H.getState().descriptions||[];
 const categories={...C.categories,description:'描述'};
 const pending=new Map();
 let current=null, running=null, query='';

 const sameProject=s=>!!s&&(s.project===H.getState()||s.project._projectId&&s.project._projectId===H.getState()._projectId);
 function resumeButtons() {
   return [...pending.values()].filter(s=>sameProject(s)).map(s=>
     btn('desc-resume',(running===s?'查看扩写进度':'查看扩写草稿')+' · '+esc(s.card.title||'未命名描述'),'secondary small',`data-id="${esc(s.card.id)}"`)
   ).join('');
 }
 function page(){const ranks=wallStackRanks(list());const shown=list().filter(d=>(d.title+' '+d.text).includes(query));return `${resumeButtons()}<div class="wall-toolbar"><div class="wall-progress">${list().length} 张描述<span class="description-scope">本模组共用</span></div><div class="wall-tools"><label class="search">${icon('search')}<input id="desc-search" aria-label="搜索描述" placeholder="搜索描述" value="${esc(query)}"></label></div></div><section class="mosaic-wall"><div class="mosaic-grid" data-count="${shown.length}">${shown.map((d,i)=>`<article class="evidence-card mosaic-tile tone-${i%4} shape-${i%7}" data-evidence-id="${d.id}" style="--wall-stack:${ranks.get(d.id)}"><div class="evidence-paper"><div class="evidence-scroll"><button class="evidence-title" data-action="peek" data-id="${d.id}" aria-expanded="false">${esc(d.title||'未命名描述')}</button><div class="evidence-details"><div class="detail-meta">${d.model?'AI 扩写 / KP 编辑':'手写描述'}</div><p class="evidence-text">${esc(d.text||'尚未填写正文')}</p></div></div><div class="evidence-card-footer"><div class="button-group"><button class="icon-button" data-action="desc-edit" data-id="${d.id}" aria-label="编辑 ${esc(d.title)}">${icon('edit')}</button><button class="icon-button" data-action="desc-delete" data-id="${d.id}" aria-label="删除 ${esc(d.title)}">${icon('close')}</button></div></div></div></article>`).join('')||'<div class="wall-empty">暂无描述</div>'}</div></section>`;}

 function session(card, isNew, category='description', characterType='unknown') {
   return {card,isNew,category,characterType,statsText:'',project:H.getState(),request:null};
 }
 function editorFor(s) {
   const form=$('[data-description-editor]');
   return s && form?.dataset.descriptionEditor===s.card.id && sameProject(s) ? form : null;
 }
 function option(value,label,selected) {
   return `<option value="${esc(value)}" ${selected===value?'selected':''}>${esc(label)}</option>`;
 }
 function descriptionTools(s,disabled) {
   const d=s.card;
   return `<section data-description-tools>
     ${d.generatedText?`<details open><summary>AI 扩写草稿 · ${esc(d.model)}</summary><p class="evidence-text">${esc(d.generatedText)}</p>${btn('desc-adopt','采用草稿','secondary',disabled)}${btn('desc-discard','丢弃草稿','ghost',disabled)}</details>`:''}
     <div class="form-row"><label for="desc-overview">场景概述</label><textarea id="desc-overview" rows="3" maxlength="12000" placeholder="写下调查员初见这个场景时能看到、听到或闻到的事物" ${disabled}>${esc(d.overview)}</textarea></div>
     <div class="form-pair">${[['tone','氛围',Object.keys(DESCRIPTION_TONES)],['length','篇幅',['简洁','细致','详尽']]].map(([key,label,choices])=>
       `<div class="form-row"><label for="desc-${key}">${label}</label><select id="desc-${key}" ${disabled}>${choices.map(v=>option(v,v,d[key])).join('')}</select></div>`).join('')}</div>
   </section>`;
 }
 function displayCategory() {
   const s=current, form=editorFor(s);
   if(!form)return;
   if(s.isNew)s.category=$('#custom-category').value;
   const description=s.category==='description';
   form.querySelector('[data-description-tools]').hidden=!description;
   $('[data-action=desc-generate]').hidden=!description;
   if(s.isNew){
     $('#custom-character-fields').hidden=s.category!=='npc';
     $('#custom-stats').closest('.form-row').hidden=description;
     $('#custom-scope').textContent=description?'保存到本模组共用的描述墙。':'保存到当前记录。';
   }
 }
 function showEditor(s) {
   if(!s || !sameProject(s))return;
   current=s;
   s.request=null;
   const d=s.card, prefix=s.isNew?'custom':'desc', disabled=running===s?'disabled':'';
   const selectCategory=s.isNew?`<div class="form-row"><label for="custom-category">分类</label><select id="custom-category" ${disabled}>${Object.entries(categories).map(([id,label])=>option(id,label,s.category)).join('')}</select></div>`:'';
   H.modal(s.isNew?'自定义事实':'编辑描述卡片',`<div data-description-editor="${esc(d.id)}">
     <div class="form-row"><label for="${prefix}-title">标题</label><input id="${prefix}-title" maxlength="120" value="${esc(d.title)}" ${disabled}></div>
     <div class="form-row"><label for="${prefix}-text">正文</label><textarea id="${prefix}-text" maxlength="15000" ${disabled}>${esc(d.text)}</textarea></div>
     ${selectCategory}${descriptionTools(s,disabled)}${layerField(prefix+'-layer',d,!!disabled)}
     ${s.isNew?characterFields({category:s.category,character_type:s.characterType},esc,'custom')+'<small id="custom-scope" class="muted"></small>':''}
   </div>`,btn('desc-cancel',disabled?'关闭':'取消')+btn('desc-generate',disabled?'扩写中…':'AI 扩写','secondary',disabled)+btn(s.isNew?'custom-save':'desc-save',s.isNew?'保存':'保存修改','',disabled),true);
   if(s.isNew)$('#custom-stats').value=s.statsText;
   if(s.savedId)lockCardType(s);
   displayCategory();
 }
 function capture(s) {
   const prefix=s.isNew?'custom':'desc';
   const layer=readLayer($('#'+prefix+'-layer'));
   Object.assign(s.card,{title:$('#'+prefix+'-title').value,text:$('#'+prefix+'-text').value,layer,
     overview:$('#desc-overview').value,tone:$('#desc-tone').value,length:$('#desc-length').value});
   if(s.isNew){s.category=$('#custom-category').value;s.characterType=$('#custom-character').value;s.statsText=$('#custom-stats').value;}
 }
 function create(category,characterType) {showEditor(session(newDescription(),true,category,characterType));}
 function edit(id) {
   const card=list().find(d=>d.id===id);
   if(card)showEditor(sameProject(pending.get(id))?pending.get(id):session(structuredClone(card),false));
 }
 // A first shortcut save binds the form to a real ID. A description and
 // a fact live in different collections, so do not switch between them later.
 function lockCardType(s){
   if(!s.isNew)return;
   const select=$('#custom-category');
   if(s.category==='description')select.disabled=true;
   else select.querySelector('[value="description"]').disabled=true;
 }
 function save(_id,keepOpen=false) {
   const s=current;
   if(!editorFor(s)||running===s)return;
   s.project=H.getState();
   capture(s);
   const description=s.category==='description';
   if(description) {
     saveDescription(s.project,s.card);
     s.savedId=s.card.id;
     if(s.isNew){s.project.wall='descriptions';query='';}
   } else {
     const fact=H.addFact({title:s.card.title,text:s.card.text,layer:s.card.layer,category:s.category,
       character_type:s.characterType,stats:C.characters.parseStats(s.statsText)},s.savedId);
     s.savedId=fact.id;
   }
   pending.delete(s.card.id);
   if(keepOpen)lockCardType(s);
   else current=null;
   return H.finishCardSave(keepOpen);
 }
 async function generate() {
   const s=current;
   if(!editorFor(s) || s.category!=='description')return;
   if(running)return H.toast('请等待当前扩写完成。');
   capture(s);
   if(!s.card.overview.trim()){$('#desc-overview').focus();return H.toast('请先填写场景概述。');}
   s.request=null;
   H.modal('确认扩写','<p id="desc-connection" role="status">正在读取 AI 设置…</p><p>将发送场景概述、氛围和篇幅。按服务商实际用量计费。</p>',
     btn('desc-resume','返回编辑')+btn('desc-run','开始扩写','','disabled'));
   const status=$('#desc-connection'), start=$('[data-action="desc-run"]');
   const stillOpen=()=>status.isConnected&&current===s&&sameProject(s);
   try {
     const config=await window.keeperDesktop.settings();
     if(!stillOpen())return;
     if(!config.configured){status.textContent='请先在应用设置中保存当前服务商密钥。';return;}
     const {overview,tone,length}=s.card;
     s.request={overview,tone,length};
     status.textContent=config.providerName+' · '+config.model;
     start.disabled=false;
   } catch(error) {
     if(stillOpen())status.textContent=error.message||'无法读取 AI 设置，请返回编辑后重试。';
   }
 }
 async function run() {
   const s=current;
   if(!s?.request || running || !sameProject(s))return;
   const spec=s.request;
   running=s;pending.set(s.card.id,s);showEditor(s);H.render();
   try {
     const result=await window.keeperDesktop.expandDescription(spec);
     Object.assign(s.card,{generatedText:result.text,model:result.model,provider:result.provider});
     if(sameProject(s))H.toast('扩写完成，可以查看并采用草稿。');
   } catch(e) {
     if(sameProject(s))H.toast(e.message||'扩写失败，可以重新尝试。');
   } finally {
     running=null;
     if(sameProject(s)){
       if(current===s&&editorFor(s))showEditor(s);
       H.render();
     }else pending.delete(s.card.id);
   }
 }
 function applySuggestion(adopt) {
   const s=current;
   if(!editorFor(s)||running===s||!s.card.generatedText)return;
   capture(s);
   if(adopt)s.card.text=s.card.generatedText;
   delete s.card.generatedText;
   showEditor(s);
 }
 function cancel() {
   if(current&&running!==current)pending.delete(current.card.id);
   current=null;H.close();H.render();
 }
 document.addEventListener('change',e=>{if(e.target.id==='custom-category')displayCategory();});
 document.addEventListener('input',e=>{
   if(e.target.id!=='desc-search')return;
   query=e.target.value;const pos=e.target.selectionStart;H.render();
   const input=$('#desc-search');input?.focus();input?.setSelectionRange(pos,pos);
 });
 return {page,create,edit,actions:{
   'custom-save':save,'desc-edit':edit,'desc-save':save,'desc-generate':generate,'desc-run':run,
   'desc-resume':id=>showEditor(id?pending.get(id):current),'desc-cancel':cancel,
   'desc-adopt':()=>applySuggestion(true),'desc-discard':()=>applySuggestion(false),
   'desc-delete':id=>{
     if(running?.card.id===id)return H.toast('请等待当前扩写完成。');
     H.modal('删除描述','<p>删除这张描述卡片？关联的地图标记会显示“描述已移除”。</p>',btn('close','取消')+btn('desc-confirm-delete','删除','',`data-id="${esc(id)}"`));
   },
   'desc-confirm-delete':id=>{
     if(running?.card.id===id)return;
     H.getState().descriptions=list().filter(d=>d.id!==id);pending.delete(id);
     if(current?.card.id===id)current=null;
     H.save();H.close();H.render();
   }
 }};
}
