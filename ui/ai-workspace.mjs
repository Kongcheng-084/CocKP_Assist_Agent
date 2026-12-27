import {textBlocks} from './auto-wall.mjs';
import {factDetailsHtml} from './character-ui.mjs';
import {POLICY_VERSION} from './card-policy.mjs';
import {createCheckUi} from './extraction-check-ui.mjs';
import * as A from './ai-core.mjs';
import {normalizeBlocks,validateDocument,planExtraction} from './extraction-plan.mjs';
export function createAiWorkspace(H){
 const C=window.KeeperCore,D=window.keeperDesktop,esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const $=s=>document.querySelector(s);let pending=null,connection=null,range={start:1,end:5},tasks=[],panelOpen=false,starting=false,allPages=0;
 const Checks=createCheckUi(H,{D,esc,getRun:()=>pending,showResult});
 const statusNames={queued:'排队中',running:'提取中',paused:'已停止',failed:'未完成',completed:'已完成'};
 const label=b=>b?(b.pdf_page?'PDF 第 '+b.pdf_page+' 页':'段落 '+b.number):'出处缺失';
 async function getBlocks(split=true,selection){
  const state=H.getState();
  const blocks=state.pdf?(await H.pdf.extractionData(selection)).source_blocks.map(b=>({...b,number:b.pdf_page})):
   textBlocks(state).filter(b=>!selection||b.number>=selection.start&&b.number<=selection.end);
  return split?normalizeBlocks(blocks):blocks;
 }
 function open(){
  const state=H.getState();
  allPages=state.pdf?.pageCount??textBlocks(state).findLast(b=>b.text.trim())?.number??0;
  if(!allPages){H.toast('先在模组资料中提取文字、校对扫描页。');H.navigate('source');return;}
  range={start:1,end:allPages};connection=null;pending=null;
  showForm();
  return readSettings(state);
 }
 function connectionLabel(settings){
  return esc(settings.providerName)+' · '+esc(settings.model)+'<span>'+(settings.configured?'已配置':'尚未配置密钥')+'</span>';
 }
 async function readSettings(state){
  const status=$('#ai-connection'), next=$('[data-action="ai-preview"]');
  const stillOpen=()=>status.isConnected&&state===H.getState();
  try{
   const settings=await D.settings();
   if(!stillOpen())return;
   connection=settings;
   status.innerHTML=connectionLabel(settings);
   next.disabled=false;
  }catch(error){
   if(stillOpen())status.textContent=error.message||'无法读取 AI 设置，请重新打开提取窗口重试。';
  }
 }
 function pickedRange(){
  const full=$('#ai-scope').value==='full',start=full?1:Number($('#ai-start').value),end=full?allPages:Number($('#ai-end').value);
  if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||start>end||end>allPages)throw new Error('请输入有效的起止范围。');
  return {start,end};
 }
 function showForm(){
  const state=H.getState(),unit=state.pdf?'页':'段',full=range.start===1&&range.end===allPages;
  H.modal('提取事实',`<div class="ai-connection" id="ai-connection" role="status">${connection?connectionLabel(connection):'正在读取 AI 设置…'}</div>
   <div class="form-row"><label for="ai-scope">提取范围</label><select id="ai-scope"><option value="full">全文提取 · 共 ${allPages} ${unit}</option><option value="range" ${full?'':'selected'}>指定范围</option></select></div>
   <div class="form-pair" id="ai-range" ${full?'hidden':''}><div class="form-row"><label for="ai-start">起始${unit}</label><input id="ai-start" type="number" min="1" max="${allPages}" value="${range.start}"></div><div class="form-row"><label for="ai-end">结束${unit}</label><input id="ai-end" type="number" min="1" max="${allPages}" value="${range.end}"></div></div>
   <p class="ai-caption">全局梳理 → 详细提取 → 逐段查漏 → 跨章核对。软件自动分批，在后台运行，可继续阅读和编辑。</p>
   ${state.kind==='sample'&&!state.pdf?'<p class="ai-message">当前是示例摘要。全文提取请先关联原 PDF。</p>':''}
   <p class="ai-caption">${D.practice?'练习使用本地模拟结果。':'仅向所选服务商发送本次原文及由它生成的背景索引。包含多个模型请求，按实际用量计费。'}</p><p id="ai-input-status" role="status" hidden></p>`,
   H.btn('close','取消')+H.btn('ai-preview','检查本次输入','',connection?'':'disabled'),true);
 }
 async function preview(){
  if(!connection)return;
  const state=H.getState(), selection=pickedRange(), status=$('#ai-input-status'), next=$('[data-action="ai-preview"]');
  const controls=[$('#ai-scope'),$('#ai-start'),$('#ai-end'),next];
  for(const control of controls)control.disabled=true;
  status.textContent='正在准备所选范围的文字…';status.hidden=false;
  try{
   const blocks=await getBlocks(true,selection);
   if(!status.isConnected||state!==H.getState())return;
   if(!blocks.length)throw new Error('所选范围没有可读文字，请在模组资料中提取文字或校对扫描页。');
   const input={title:state.title,blocks};
   validateDocument(input);
   range=selection;
   confirmInput(input);
  }catch(error){
   if(status.isConnected&&state===H.getState())status.textContent=error.message||'无法准备原文，请重试。';
  }finally{
   if(status.isConnected)for(const control of controls)control.disabled=false;
  }
 }
 function confirmInput(input){const count=input.blocks.reduce((n,b)=>n+b.text.length,0),uncertain=[...new Set(input.blocks.filter(b=>!['corrected','text'].includes(b.parse_status)).map(label))],missingPages=[];
  if(H.getState().pdf)for(let p=range.start;p<=range.end;p++)if(!input.blocks.some(b=>b.pdf_page===p))missingPages.push(p);
  pending={projectId:H.getState()._projectId,input,documentId:H.getState().pdf?.id||null,sourceName:H.getState().sourceName,range:{...range},provider:connection.provider,model:connection.model,missingPages};
  const steps=planExtraction(input,connection.model,POLICY_VERSION),stageCounts=stage=>steps.filter(s=>s.stage===stage).length;
  H.modal('确认本次提取',`<div class="progress-row"><span>范围</span><strong>${range.start}–${range.end} · ${count.toLocaleString()} 字符</strong></div><div class="progress-row"><span>处理安排</span><strong>梳理 ${stageCounts('overview')} 批 / 提取 ${stageCounts('detail')} 批 / 查漏 ${stageCounts('audit')} 批 / 最终核对按卡片分组</strong></div>${missingPages.length?'<p class="ai-message">第 '+esc(missingPages.join('、'))+' 页没有可读文字，本次不会读取。请先扫描、校对，或继续处理其余页面。</p>':''}${uncertain.length?'<p class="ai-message">以下原文需核对：'+esc(uncertain.join('、'))+'。</p>':''}<details class="ai-input"><summary>查看发送的原文</summary>${input.blocks.map(b=>'<article><small>'+esc(label(b))+'</small><pre>'+esc(b.text)+'</pre></article>').join('')}</details><p class="ai-caption">确认后按以上安排执行全部批次；最终复核每批最多 6 张卡，实际批数随整理后的卡片数量变化；运行中可继续操作和切换模组。失败不会自动重试。提取完成后，合格卡片自动加入本次记录，不改动其他记录。</p>`,H.btn('ai-back','返回')+H.btn('ai-run','开始后台提取','',connection.configured?'':'disabled'),true);
 }
 async function run(){if(starting||!pending)return;starting=true;const button=$('[data-action="ai-run"]');if(button)button.disabled=true;
  try{await window.KeeperDesktopUI.flush();await D.startExtraction(pending);H.close();H.toast('已加入后台任务，可以继续操作。');await refresh();}finally{starting=false;if(button?.isConnected)button.disabled=false;}
 }
 function taskButton(action,label,id,style='secondary small'){return H.btn(action,label,style,'data-id="'+esc(id)+'"');}
 function paintTasks(){let root=$('#ai-background-tasks');if(!root){root=document.createElement('div');root.id='ai-background-tasks';document.body.append(root);}
  const active=tasks.filter(t=>['queued','running'].includes(t.status)),recent=active.find(t=>t.status==='running')||active[0]||tasks[0];
  const summary=recent?recent.title+' · '+(active.length?recent.stage:statusNames[recent.status])+' · '+recent.done+'/'+recent.total:'暂无提取任务';
  const bar=recent?`<div class="ai-taskbar"><button data-action="ai-tasks" class="ai-task-orb ${active.length?'is-running':''}" aria-label="提取任务：${esc(summary)}" title="${esc(summary)}" aria-expanded="${panelOpen}"><span aria-hidden="true">${active.length?'提取中':'任务'}</span><small aria-hidden="true">${active.length?recent.done+'/'+recent.total:tasks.length}</small></button></div>`:'';
  const panel=panelOpen?`<aside class="ai-task-panel" aria-label="后台提取任务"><div class="ai-task-panel-head"><h2>提取任务</h2>${H.btn('ai-tasks-close','收起','ghost small')}</div><div class="ai-task-list">${tasks.map(t=>`<article><strong>${esc(t.title)}</strong><small>${esc(new Date(t.at).toLocaleString('zh-CN'))} · ${esc(t.id.slice(0,8))}</small><p>${esc(statusNames[t.status])}${t.status==='running'?' · '+esc(t.stage):''} · ${t.done}/${t.total} 批</p><progress max="${t.total}" value="${t.done}" aria-label="已完成批次"></progress><small>${esc(t.providerName)} · ${esc(t.model)} · ${t.wall?t.wall.added+' 张已加入事实墙'+(t.wall.stale?' · '+t.wall.stale+' 张原文已变化':''):t.facts+' 条草稿'}</small>${t.error?'<p class="ai-message">'+esc(t.error)+'</p>':''}${t.failure?.usage?'<small>本次失败请求已报告用量：输入 '+esc(t.failure.usage.input_tokens)+' / 输出 '+esc(t.failure.usage.output_tokens)+' tokens'+(t.failure.finish_reason?' · 原因 '+esc(t.failure.finish_reason):'')+'</small>':''}<div class="button-group">${['running','queued'].includes(t.status)?taskButton('ai-stop','停止',t.id):['paused','failed'].includes(t.status)?taskButton('ai-resume','继续剩余批次',t.id):''}${t.projectId===H.getState()._projectId?(C.extractionGroups(H.getState()).some(g=>g.id===t.id)?taskButton('ai-group','打开事实墙',t.id):'')+taskButton('ai-result',t.wall?'查看结果':'查看草稿',t.id):taskButton('ai-task-project','前往模组',t.projectId)}</div></article>`).join('')||'<p class="ai-caption">暂无提取任务</p>'}</div><p class="ai-caption">${D.practice?'练习使用本地模拟结果。':D.mode==='server'?'关闭网页后继续提取。服务器重启后保留批次，手动继续；已发送的请求可能计费。':'最小化后继续。退出软件会保存进度，下次手动继续；已发出的请求可能计费。'}</p></aside>`:'';
  const focused=document.activeElement,action=focused?.dataset?.action,id=focused?.dataset?.id,inside=root.contains(focused);root.innerHTML=bar+panel;
  if(inside&&action){const same=[...root.querySelectorAll('[data-action]')].find(el=>el.dataset.action===action&&el.dataset.id===id);same?.focus({preventScroll:true});}
 }
 let receiving=Promise.resolve();
 function update(list){
   const old=new Map(tasks.map(t=>[t.id,t.status]));
   tasks=list;paintTasks();
   const project=H.getState()._projectId;
   receiving=receiving.then(async()=>{
     if(project!==H.getState()._projectId)return;
     const known=new Set(C.extractionGroups(H.getState()).map(g=>g.id));
     const ids=new Set(list.filter(t=>t.projectId===project&&t.status==='completed'&&t.wall&&!known.has(t.id)).map(t=>t.id));
     if(ids.size){
       await window.KeeperDesktopUI.receiveRecords(project,ids);
       paintTasks();
     }
     for(const t of list){
       if(!old.has(t.id)||old.get(t.id)===t.status)continue;
       if(t.status==='completed')H.toast('《'+t.title+'》提取完成。'+(t.wall?t.wall.added+' 张卡片已加入事实墙。'+(t.wall.stale?t.wall.stale+' 张原文已变化。':''):'')+(t.issues?t.issues+' 项需核对。':''));
       if(t.status==='failed')H.toast('《'+t.title+'》提取未完成，已保留成功批次。');
     }
   }).catch(()=>H.toast('读取新记录失败，重新打开提取任务可重试。'));
   return receiving;
 }
 async function refresh(){await update(await D.extractionJobs());}
 async function taskPanel(){H.close();panelOpen=!panelOpen;await refresh();}
 async function showResult(id){let run;try{run=await D.extractionJob(id);}catch{run=H.getState().aiRuns?.find(r=>r.id===id);}if(!run)return;
  if(run.projectId&&run.projectId!==H.getState()._projectId){H.toast('请先打开这项任务所属的模组。');return;}
  if(!run.result){H.toast('尚未完成详细提取，稍后可查看草稿。');return;}
  run.imported=A.importedIndices(H.getState(),run);pending=run;panelOpen=false;paintTasks();const r=run.result,c=r.coverage;const ready=!(run.policyVersion>=2)||run.status==='completed';
  const fresh=new Map((await getBlocks(!!run.projectId)).map(b=>[b.block_id,b])),snapshot=new Map(run.input.blocks.map(b=>[b.block_id,b]));
  const stale=f=>f.sources.some(s=>{const b=snapshot.get(s.block_id),now=fresh.get(s.block_id);return !b||!now||now.text!==b.text||now.revision!==b.revision;});
  // Older runs and repaired entries can still be recovered explicitly.
  const selectable=i=>ready&&!run.imported.includes(i)&&!stale(r.facts[i])&&(!run.wall||r.facts[i].reviewedByKeeper);
  const recoverable=r.facts.some((_,i)=>selectable(i));
  H.modal(run.wall?'提取结果':'提取草稿',`<div class="ai-caption">${esc(new Date(run.at).toLocaleString('zh-CN'))} · ${esc(run.id.slice(0,8))} · ${esc(run.providerName||'OpenAI')} · ${esc(run.model)} · ${r.facts.length} 条草稿 · 已详细处理 ${c.processed_block_ids.length}/${run.input.blocks.length} 块${run.usage?' · 输入 '+run.usage.input_tokens+' / 输出 '+run.usage.output_tokens+' tokens':''}</div><p class="ai-caption">${run.status==='completed'?'所有安排批次已完成。':'任务尚未全部完成，下方为已保存的部分结果。'}范围覆盖不代表事实绝无遗漏。</p>${run.missingPages?.length?'<p class="ai-message">以下页面没有可读文字，未提取：'+esc(run.missingPages.join('、'))+'。</p>':''}${c.unprocessed_block_ids.length?'<p class="ai-message">'+c.unprocessed_block_ids.length+' 个资料块未完成详细处理。可继续剩余批次；已完成但漏报的范围可重新指定提取。</p>':''}${c.unreadable_block_ids.length?'<p class="ai-message">'+c.unreadable_block_ids.length+' 个块无法辨认，请回原页校对。</p>':''}${r.omitted?.length?'<details class="ai-issues"><summary>筛除 '+r.omitted.length+' 项非必要条目</summary>'+r.omitted.map(f=>'<article><strong>'+esc(f.title)+'</strong><p>'+esc(f.reason)+'</p></article>').join('')+'</details>':''}${!ready?'<p class="ai-message">当前仅供预览。全部批次完成后，合格卡片自动加入事实墙。</p>':''}${Checks.html(run)}${r.issues.length?'<details class="ai-issues"><summary>待核对问题 · '+r.issues.length+'</summary>'+r.issues.map(i=>'<article><strong>'+esc({conflict:'原文冲突',missing:'信息缺失',unreadable:'无法辨认',needs_context:'需前后文'}[i.type])+'</strong><p>'+esc(i.description)+'</p><small>'+esc(i.source_block_ids.map(id=>label(snapshot.get(id))).join('、'))+'</small></article>').join('')+'</details>':''}<p class="ai-caption">本次结果单独保存为一组记录，不合并或替换其他次提取。</p><div class="ai-drafts">${r.facts.map((f,i)=>{const changed=stale(f),imported=run.imported.includes(i),manualChanged=imported&&f.reviewedByKeeper&&!H.getState().facts.some(x=>x.aiRunId===run.id&&x.category===f.category&&x.title===f.title&&x.text===f.text&&JSON.stringify(x.stats||[])===JSON.stringify(f.stats||[]));return `<article class="ai-draft"><label>${selectable(i)?`<input type="checkbox" data-ai-select="${i}" checked>`:''}<span><small>${A.categories[f.category]}${f.category==='npc'?' · '+C.characters.types[C.characters.type(f)]:''}${imported?(manualChanged?' · 已加入；新增校对内容请手动同步原卡':' · 已加入'):''}${f.reviewedByKeeper&&!imported?' · KP 校对':''}${changed?' · 来源已变化，请重新提取':''}</small><strong>${esc(f.title)}</strong></span></label>${factDetailsHtml(f,esc,`<p>${esc(f.text)}</p>`)}<details><summary>核对出处</summary>${f.sources.map(s=>'<blockquote>'+esc(s.quote)+'</blockquote>'+taskButton('ai-source',esc(label(snapshot.get(s.block_id))),s.block_id,'text-button')).join('')}</details></article>`;}).join('')||'<p>本次没有可加入的事实。</p>'}</div>`,H.btn('close','关闭')+(!ready?H.btn('ai-result','刷新草稿','secondary','data-id="'+esc(run.id)+'"'):'')+(recoverable?H.btn('ai-import','补入所选卡片',''):'')+(run.wall?taskButton('ai-group','打开事实墙',run.id):''),true);
 }
 async function importDraft(){const run=pending;if(!run?.result)return;if(run.policyVersion>=2&&run.status!=='completed')throw new Error('请先完成分类复核，再加入整理后的卡片。');const state=H.getState();if((run.projectId&&state._projectId!==run.projectId)||(state.pdf?.id||null)!==run.documentId||state.sourceName!==run.sourceName)throw new Error('项目已更换，请回到原项目查看。');
  const selected=[...document.querySelectorAll('[data-ai-select]:checked:not(:disabled)')].map(el=>Number(el.dataset.aiSelect));if(!selected.length){H.toast('请选择要加入的条目。');return;}
  const fresh=new Map((await getBlocks(!!run.projectId)).map(b=>[b.block_id,b]));for(const index of selected)for(const s of run.result.facts[index].sources){const b=run.input.blocks.find(x=>x.block_id===s.block_id),now=fresh.get(s.block_id);if(!b||!now||now.text!==b.text||now.revision!==b.revision)throw new Error('所选草稿的原文已变化，请重新提取相关范围。');}
  C.registerGroup(state,run);const result=A.addDraft(state,run,selected);run.imported=A.importedIndices(state,run);if(run.projectId)state.aiImports={...state.aiImports,[run.id]:run.imported};else state.aiRuns=[run,...(state.aiRuns||[]).filter(r=>r.id!==run.id)];C.selectGroup(state,run.id);H.save();H.close();H.navigate('facts');H.toast('已加入本次记录 '+result.added+' 张卡片'+(result.duplicates?'，本组已存在 '+result.duplicates+' 条':'')+'。');
 }
 async function history(){await refresh();const state=H.getState(),archived=await D.archivedExtractions?.(state._projectId)||[],records=[...tasks.filter(t=>t.projectId===state._projectId),...archived,...(state.aiRuns||[]).filter(r=>!tasks.some(t=>t.id===r.id))].sort((a,b)=>String(b.at).localeCompare(String(a.at))),groups=C.extractionGroups(state);H.modal('提取记录',records.map((r,i)=>{const g=groups.find(g=>g.id===r.id);return '<article class="ai-history"><div><strong>提取 '+(records.length-i)+' · '+esc(new Date(r.at).toLocaleString('zh-CN'))+'</strong><p>'+esc(r.providerName||'')+' · '+esc(r.model||'')+' · '+esc(statusNames[r.status]||'已保存')+' · '+(r.facts??r.result?.facts.length??0)+' 条草稿</p><small>'+esc(r.id.slice(0,8))+(g?' · 已加入 '+g.total+' 张卡片':' · 尚未加入证据墙')+'</small></div><div class="button-group">'+taskButton('ai-result',r.wall?'查看结果':'查看草稿',r.id)+(g?taskButton('ai-group','打开这组',r.id):'')+'</div></article>';}).join('')||'<p class="ai-caption">暂无提取记录</p>',H.btn('ai-tasks','后台任务')+H.btn('close','关闭'),true);}
 document.addEventListener('pointerdown',event=>{if(panelOpen&&!event.target.closest('.ai-task-panel,.ai-taskbar')){panelOpen=false;paintTasks();}});
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&panelOpen){panelOpen=false;paintTasks();}});
 document.addEventListener('change',event=>{if(event.target.id==='ai-scope')$('#ai-range').hidden=event.target.value==='full';});
 D.onExtractionChanged(update);refresh().catch(e=>H.toast('无法读取任务记录：'+e.message));
 return {paint:paintTasks,actions:{...Checks.actions,'ai-open':open,'ai-preview':preview,'ai-back':showForm,'ai-run':run,'ai-import':importDraft,'ai-history':history,'ai-group':async id=>{
    await refresh();
    const state=H.getState();
    C.selectGroup(state,id);
    state.characterFilter='all';
    state.wall=C.groupFacts(state)[0]?.category||'truth';
    state.sceneView='cards';panelOpen=false;
    H.close();H.navigate('facts');
  },'ai-result':showResult,'ai-tasks':taskPanel,'ai-tasks-close':()=>{panelOpen=false;paintTasks();},'ai-stop':async id=>{await D.stopExtraction(id);await refresh();},'ai-resume':async id=>{await D.resumeExtraction(id);await refresh();},'ai-task-project':id=>window.KeeperDesktopUI.switchTo(id),'ai-source':id=>{const b=pending.input.blocks.find(b=>b.block_id===id);if(H.getState().pdf&&b?.pdf_page)H.pdf.openSource(b.pdf_page);else H.modal('本次原文','<pre class="preview-text">'+esc(b?.text)+'</pre>',taskButton('ai-result','返回草稿',pending.id),true);}},isBusy:()=>false,beforeClose:()=>true,status:()=>connection?.configured?'AI 已配置':'AI'};
}
