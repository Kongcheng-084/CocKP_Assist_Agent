import {copyNewRecords} from './auto-wall.mjs';
import {replay,stamp} from './project-merge.mjs';
import {conflictRecords,downloadConflict} from './version-dialog.mjs';
import {PROVIDERS} from './providers.mjs';
const D=window.keeperDesktop;
const isWeb=D.mode==='server';
const localFirst=D.localFirst===true;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const manual=isWeb&&!localFirst;
let previous,manualBusy=false,deferredCount=0,pageConflictCount=0;
function hasDraft(){return !!(pendingSnapshot||failedSnapshot||D.hasPendingAssets?.());}
function adopt(sent,saved){
  if(!H||H.getState()._projectId!==sent._projectId||JSON.stringify(sent)===JSON.stringify(saved))return;
  const next=replay(sent,H.getState(),saved);
  if(pendingSnapshot){
    pendingSnapshot=replay(sent,pendingSnapshot,saved);
    if(manual)D.rememberDraft(pendingSnapshot).catch(error=>H.toast(error.message));
  }
  previous=structuredClone(next);
  H.replaceState(next);
}
window.addEventListener('keeper-merged',e=>adopt(e.detail.sent,e.detail.saved));
let H,timer,pendingSnapshot,failedSnapshot,queue=Promise.resolve(),lastError=null,saveStatus='saved',unsaved=0;
function paint(){const el=document.querySelector('.save-state');if(el&&manual){
    const button=el.querySelector('button')||document.createElement('button');
    if(!button.isConnected){button.type='button';button.dataset.action='manual-save';button.className='manual-save';el.replaceChildren(button);}
    button.textContent=manualBusy?'保存中…':deferredCount||pageConflictCount?'处理冲突':'保存';button.disabled=manualBusy||!hasDraft();
    let status=el.querySelector('small');if(!status){status=document.createElement('small');status.setAttribute('role','status');el.prepend(status);}
    status.textContent=deferredCount||pageConflictCount?(deferredCount+pageConflictCount)+' 项待处理':saveStatus==='error'?'保存未完成':hasDraft()?'未保存':'已保存';
  }else if(el){el.textContent=saveStatus==='saved'?(localFirst?'已保存本机':isWeb?'已同步':'已保存到本机'):saveStatus==='error'?'保存失败 · 请检查':'正在保存…';el.classList.toggle('save-error',saveStatus==='error');}if(isWeb&&!document.querySelector('.mobile-menu')){document.querySelector('.topbar')?.insertAdjacentHTML('afterbegin','<button class="icon-button mobile-menu" data-action="web-menu" aria-label="打开导航" aria-expanded="false">☰</button>');document.querySelector('.app-shell')?.insertAdjacentHTML('afterbegin','<button class="mobile-nav-veil" data-action="web-nav-close" aria-label="关闭导航"></button>');}if(localFirst)paintSync();}
async function paintSync(){
  const s=await D.localSyncStatus();
  let el=document.querySelector('.cloud-sync-state');
  if(!el){
    const saved=document.querySelector('.save-state');
    if(!saved)return;
    saved.insertAdjacentHTML('afterend','<button class="cloud-sync-state ghost small" data-action="local-sync" type="button"></button>');
    el=document.querySelector('.cloud-sync-state');
  }
  el.textContent=s.loginRequired?'云端需登录':s.projectConflicts?(s.deferred||s.projectConflicts)+' 项待处理':s.running?'云端同步中…':
    s.online===false?'离线 · 使用本机资料':s.remoteNew?'当前模组有云端更新':s.projectPending?'待同步 '+s.projectPending+' 项':
    s.checkedAt?'当前模组已同步':'正在检查云端';
  el.title=s.error||'查看云端同步状态';
}
if(localFirst)D.onSyncChanged(()=>paintSync().catch(()=>{}));
function webNotice(message,buttons){if(!isWeb)return;let el=document.getElementById('web-notice');if(!el){el=document.createElement('aside');el.id='web-notice';el.setAttribute('role','status');document.body.append(el);}el.innerHTML='<p>'+esc(message)+'</p><div>'+buttons+'</div>';}
function clearNotice(){document.getElementById('web-notice')?.remove();}
function enqueue(snapshot=pendingSnapshot,options){clearTimeout(timer);if(!snapshot)return queue;if(pendingSnapshot===snapshot)pendingSnapshot=null;unsaved++;queue=queue.catch(()=>{}).then(async()=>{try{const result=await D.saveProject(snapshot._projectId,snapshot,options);if(result?.state)adopt(snapshot,result.state);lastError=null;
      if(result?.deferred){
        deferredCount=result.deferred;failedSnapshot=result.state;saveStatus='pending';
        webNotice(result.partial?'可合并的修改已同步，剩余内容保存在这台设备。':'剩余修改保存在这台设备。',H.btn('web-retry','继续处理')+H.btn('web-export-draft','下载草稿'));
      }else{
        deferredCount=0;failedSnapshot=null;saveStatus=pendingSnapshot||unsaved>1?'saving':'saved';if(isWeb)clearNotice();
      }}catch(e){lastError=e;failedSnapshot=snapshot;saveStatus='error';if(isWeb)webNotice(e.message,(e.code==='CONFLICT'?H.btn('web-recover','恢复为副本'):H.btn('web-retry','重试同步'))+H.btn('web-export-draft','下载未同步修改')+H.btn('web-reload','重新载入'));}finally{unsaved--;paint();}});return queue;}
async function flush(){
  if(manual&&(manualBusy||pendingSnapshot||failedSnapshot||D.hasPendingAssets?.()&&!D.inPdfDraft?.()))throw Error('当前有未保存的修改，请先点右上角「保存」。');
  await enqueue();await queue;if(lastError)throw lastError;}
function saveSnapshot(state){
  const count=stamp(previous,state,manual?'web':'desktop');
  previous=structuredClone(state);
  if(manual&&count===0)return;
  pendingSnapshot=structuredClone(state);if(isWeb)D.rememberDraft(pendingSnapshot).catch(e=>webNotice(e.message,H.btn('web-export-draft','下载当前修改')));saveStatus='saving';paint();clearTimeout(timer);if(!manual)timer=setTimeout(enqueue,450);}
async function manualSave(){
  if(manualBusy)return;
  const snapshot=pendingSnapshot||failedSnapshot;
  if(snapshot===pendingSnapshot)pendingSnapshot=null;
  manualBusy=true;paint();
  try{
    pageConflictCount=await D.saveAssets();
    if(snapshot)await enqueue(snapshot,{holdRelated:pageConflictCount>0});await queue;if(lastError)throw lastError;
    saveStatus=deferredCount||pageConflictCount?'pending':'saved';
  }catch(error){if(!pendingSnapshot&&snapshot)failedSnapshot=snapshot;saveStatus='error';H.toast(error.message);}
  finally{manualBusy=false;paint();}
}
async function saveCardNow(){
  if(!manual){await flush();return '卡片已保存。';}
  if(manualBusy)return '正在保存，当前修改已暂存，请稍后再保存。';
  await manualSave();
  if(saveStatus==='error')return;
  return deferredCount||pageConflictCount?'修改已暂存，请处理同步冲突。':'卡片已保存。';
}
function retrySave(){if(manual)return manualSave();if(!pendingSnapshot&&failedSnapshot)pendingSnapshot=failedSnapshot;return flush();}
async function showRecovery(){if(!isWeb)return;try{const drafts=await D.recovery();if(drafts.length)webNotice('此设备有未同步修改。可以继续处理，也可以恢复为独立副本。',H.btn('web-resume','继续处理')+H.btn('web-recover','恢复为副本')+H.btn('web-discard','丢弃本机草稿'));}catch(e){webNotice(e.message,H.btn('web-export-draft','下载当前修改'));}}
async function switchTo(id){await flush();await D.openProject(id);location.reload();}
function libraryCard(p,current,showArchived){
  const attrs=`data-id="${esc(p.id)}"`;
  const actions=(p.damaged?'':H.btn('desktop-open','打开','secondary small',attrs))+
    (current?'':H.btn(showArchived?'desktop-unarchive':'desktop-archive',showArchived?'移回书库':'归档','ghost small',attrs));
  const updated=new Date(p.updatedAt);
  const hasDate=!!p.updatedAt&&Number.isFinite(updated.getTime());
  if(isWeb&&!localFirst)return `<article><div><h3>${esc(p.title)}</h3><p>${p.damaged?'资料损坏，请从备份恢复':esc(p.sourceName)+' · '+p.facts+' 张事实卡'}</p><small>${hasDate?esc(updated.toLocaleString('zh-CN')):''}${current?' · 当前项目':''}</small></div><div>${actions}</div></article>`;
  const field=value=>value===undefined?'待下载':typeof value==='string'&&value.trim()||'未设置';
  const details=p.damaged?'<p>资料损坏，请从备份恢复</p>':`<dl class="library-project-meta">
    <div><dt>调查员人数</dt><dd>${esc(field(p.players))}</dd></div>
    <div><dt>预计时长</dt><dd>${esc(field(p.duration))}</dd></div>
    <div><dt>事实卡片</dt><dd>${esc(p.facts)} 张</dd></div>
  </dl>`;
  return `<article class="library-project${current?' is-current':''}">
    <div class="library-project-main">
      <div class="library-project-heading"><h3>${esc(p.title)}</h3>${current?'<span class="library-project-current">当前项目</span>':''}</div>
      ${details}
      ${hasDate?`<time datetime="${updated.toISOString()}" title="${esc(updated.toLocaleString('zh-CN'))}">更新于 ${esc(updated.toLocaleDateString('zh-CN'))}</time>`:''}
    </div>
    <div class="library-project-actions">${actions}</div>
  </article>`;
}
async function library(showArchived=false){
  await flush();
  const projects=await D.projects(),active=H.getState()._projectId;
  const cards=projects.filter(p=>!!p.archived===showArchived).map(p=>libraryCard(p,p.id===active,showArchived));
  H.modal('模组书库',`<div class="desktop-library-tools">${H.btn('desktop-new','导入模组','')}${H.btn(localFirst?'local-restore-options':'desktop-restore','恢复备份')}${H.btn('desktop-settings','应用设置','ghost')}</div>
    <div class="desktop-library">${cards.join('')||'<p class="muted">这里暂时没有项目。</p>'}</div>
    <div class="desktop-library-tools">${H.btn(showArchived?'desktop-library':'desktop-archived',showArchived?'返回书库':'查看归档','ghost')}${H.btn('edit-history','修改记录','ghost')}${isWeb?H.btn('conflict-history','冲突记录','ghost'):''}${H.btn('desktop-history',localFirst?'云端历史':'当前项目历史','ghost')}${localFirst?H.btn('local-history','本机历史','ghost')+H.btn('local-backup','本机备份','ghost')+H.btn('desktop-backup','云端备份','ghost'):H.btn('desktop-backup','备份当前项目','ghost')}</div>`,H.btn('close','返回项目'),true);
}
let settingsProvider='openai',modelDrafts={},proxyDraft=null;
function selection(){return {provider:document.getElementById('desktop-provider').value,model:document.getElementById('desktop-model').value.trim(),proxy:document.getElementById('desktop-proxy')?.value.trim()||''};}
async function appSettings(selectedProvider){const s=await D.settings(selectedProvider);settingsProvider=s.provider;const model=modelDrafts[s.provider]??s.model,proxy=proxyDraft??s.proxy;
 H.modal('应用设置',`<div class="desktop-settings-status"><span>KP 备团台 ${esc(s.version)}</span><span>${esc(s.providerName)} · ${s.configured?(isWeb?'已保存服务器密钥':'已保存本机密钥'):'尚未配置密钥'}</span></div>
 <div class="form-row"><label for="desktop-provider">AI 服务商</label><select id="desktop-provider">${Object.values(PROVIDERS).map(p=>'<option value="'+p.id+'" '+(p.id===s.provider?'selected':'')+'>'+p.name+'</option>').join('')}</select></div>
 <p class="desktop-help">当前使用：${esc(PROVIDERS[s.activeProvider]?.name||s.activeProvider)}。保存连接设置后切换；各服务商的密钥与模型独立保留。</p>
 <div class="form-row"><label for="desktop-key">${esc(s.providerName)} API 密钥</label><input id="desktop-key" type="password" autocomplete="off" placeholder="${D.practice?'请使用教程提供的示例密钥':'只在需要新增或替换时填写'}" spellcheck="false" ${D.practice?'readonly':''}></div>
 <div class="button-group" data-provider="${esc(s.provider)}">${D.practice?H.btn('tutorial-fill-key','填入示例密钥','ghost'):''}${H.btn('desktop-save-key','安全保存 '+esc(s.providerName)+' 密钥')}${isWeb||D.practice?'':H.btn('desktop-import-key','从本机配置文件导入','ghost')}</div>
 <div class="form-row"><label for="desktop-model">模型</label><input id="desktop-model" value="${esc(model)}" maxlength="100" list="desktop-model-options"><datalist id="desktop-model-options">${s.provider==='deepseek'?'<option value="deepseek-flash"></option><option value="deepseek-v4-pro"></option>':'<option value="gpt-4.1-mini"></option>'}</datalist></div>
 ${isWeb?'':'<div class="form-row"><label for="desktop-proxy">本机 HTTP 代理（可选）</label><input id="desktop-proxy" value="'+esc(proxy)+'" placeholder="留空使用系统代理，或 http://127.0.0.1:端口"></div>'}
 <div class="button-group">${H.btn('desktop-save-settings','保存连接设置')}${H.btn('desktop-test','保存并测试','ghost')}</div><p id="desktop-test-result" class="desktop-help" role="status"></p>
 <p class="desktop-help">${localFirst?'资料优先保存在本机，变化在后台同步到服务器。已读取的地图和 PDF 可离线使用。AI 任务与密钥保留在服务器。':isWeb?'资料保存在你的服务器。PDF 文字识别在当前设备执行，完成后上传校对结果。密钥加密保存在服务器，不进入项目备份。':'PDF、OCR 和资料整理可离线使用。密钥加密保存在当前 Windows 用户下，不会进入项目备份。'} 点击 AI 提取或扩写后向所选服务商发送相应内容，费用由服务商收取。</p>
 ${isWeb?'<div class="button-group">'+(s.passwordChange?H.btn('web-change-password','修改登录密码'):'')+H.btn('web-logout','退出登录','ghost')+'</div>':'<div class="desktop-settings-status"><span>资料目录</span>'+H.btn('desktop-data','打开目录','ghost small')+'</div><code class="desktop-data-path">'+esc(s.dataDirectory)+'</code>'}`,H.btn('close','关闭'),true);
}
document.addEventListener('change',async event=>{if(event.target.id!=='desktop-provider')return;const selected=event.target.value;if(document.getElementById('desktop-key').value.trim()){event.target.value=settingsProvider;H.toast('请先保存已填写的密钥，再切换服务商。');return;}modelDrafts[settingsProvider]=document.getElementById('desktop-model').value;proxyDraft=document.getElementById('desktop-proxy')?.value||'';try{await appSettings(selected);}catch(e){H.toast(e.message);}});
async function newProject(state){await flush();try{const next=await D.createProject(state);previous=structuredClone(next);return next;}catch(e){H.toast(e.message);return null;}}
function passwordDialog(){
  H.modal('修改登录密码',`<form id="keeper-password-form">
    <div class="form-row"><label for="current-password">当前密码</label><input id="current-password" name="currentPassword" type="password" autocomplete="current-password" maxlength="256" required></div>
    <div class="form-row"><label for="new-password">新密码</label><input id="new-password" name="newPassword" type="password" autocomplete="new-password" minlength="6" maxlength="256" required></div>
    <div class="form-row"><label for="confirm-password">再次输入新密码</label><input id="confirm-password" name="confirmPassword" type="password" autocomplete="new-password" minlength="6" maxlength="256" required></div>
    <p class="desktop-help">新密码需要 6–256 个字符。修改后，其他设备需用新密码登录。</p>
    <p role="status" class="desktop-help" id="password-result"></p>
  </form>`,H.btn('desktop-settings','返回应用设置')+'<button type="submit" class="button" form="keeper-password-form">保存新密码</button>');
  const form=document.getElementById('keeper-password-form');
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const button=event.submitter,status=form.querySelector('#password-result');
    if(form.dataset.saving)return;
    const data=Object.fromEntries(new FormData(form));
    if(data.newPassword!==data.confirmPassword){status.textContent='两次输入的新密码不一致。';return;}
    form.dataset.saving='true';
    if(button)button.disabled=true;
    status.textContent='正在保存新密码…';
    try{
      await flush();
      await D.changePassword(data);
      form.reset();
      H.toast('登录密码已更新。');
      if(form.isConnected)H.closeModal();
      if(localFirst)await D.syncNow();
    }catch(error){
      status.textContent=error.message;
      if(error.code==='BAD_PASSWORD'){form.elements.currentPassword.value='';form.elements.currentPassword.focus();}
    }finally{delete form.dataset.saving;if(button)button.disabled=false;}
  });
}
const actions={
 'conflict-history':async()=>{
   const records=await conflictRecords(H.getState()._projectId);
   const rows=records.map(row=>'<article class="desktop-history"><div><p>'+esc(new Date(row.at).toLocaleString('zh-CN'))+
     '</p><p>'+esc(row.items.map(item=>item.title).join('、'))+'</p></div>'+
     '<div class="button-group">'+H.btn('view-conflict','查看两版','secondary small','data-id="'+esc(row.id)+'"')+
     H.btn('download-conflict','下载','ghost small','data-id="'+esc(row.id)+'"')+'</div></article>');
   H.modal('冲突记录','<p>这里保留了这台设备处理过的冲突和当时的两份内容。</p>'+
     (rows.join('')||'<p>这个项目还没有冲突记录。</p>'),H.btn('close','关闭'),true);
 },
 'view-conflict':async id=>{
   const record=(await conflictRecords(H.getState()._projectId)).find(row=>row.id===id);
   if(!record)return;
   const preview=value=>esc(value===undefined?'已删除':typeof value==='string'?value:JSON.stringify(value,null,2));
   const content=record.items.map(item=>'<section class="conflict-history-item"><h3>'+esc(item.title)+'</h3>'+
     '<div><strong>这台设备</strong><pre>'+preview(item.mine)+'</pre></div>'+
     '<div><strong>服务器</strong><pre>'+preview(item.cloud)+'</pre></div></section>').join('');
   H.modal('冲突原稿',content,H.btn('conflict-history','返回记录','ghost')+
     H.btn('download-conflict','下载两版','secondary','data-id="'+esc(id)+'"'),true);
 },
 'download-conflict':async id=>{
   const record=(await conflictRecords(H.getState()._projectId)).find(row=>row.id===id);
   if(record)downloadConflict(record);
 },
 'edit-history':()=>{
   const s=H.getState(),names=new Map([...(s.facts||[]),...(s.descriptions||[])].map(c=>[c.id,c.title]));
   const labels={notes:'KP 手记',title:'项目名称',maps:'地图',blocks:'原文',players:'调查员人数',duration:'时长',wallOrders:'卡片排列',pack:'玩家材料',packs:'各组玩家材料'};
   const rows=(s._editTrail||[]).slice().reverse().map(row=>{
     const keys=row.keys.map(key=>{const name=key.slice(key.indexOf(':')+1);return names.get(name)||labels[name]||name;});
     return '<article class="desktop-history"><span>'+esc(new Date(row.at).toLocaleString('zh-CN'))+' · '+esc(({desktop:'桌面版',web:'网页版',resolve:'冲突处理'})[row.source]||'修改')+'</span><span>'+esc(keys.join('、'))+'</span></article>';
   });
   H.modal('修改记录',rows.join('')||'<p>从本次更新后的首次编辑开始记录。</p>',H.btn('close','关闭'),true);
 },
 'manual-save':manualSave,
 'local-sync':async()=>{
   const s=await D.localSyncStatus();
   const summary=s.checkedAt?'上次核对于 '+new Date(s.checkedAt).toLocaleTimeString('zh-CN')+'。':'尚未核对当前模组。';
   H.modal('云端同步',`<p>当前模组有 ${s.projectPending} 项待同步、${s.projectConflicts} 项冲突。${summary}</p>
     ${s.error?'<p class="desktop-help">'+esc(s.error)+'</p>':''}
     ${s.remoteNew?'<p>云端有新版本。本机改动同步后，点「立即同步」可拉取新版，并保留本机历史副本。</p>':''}
     <div class="button-group">${H.btn('local-sync-now','立即同步')}${H.btn('local-history','本机历史','ghost')}${H.btn('web-export-draft','下载本机草稿','ghost')}${H.btn('local-cloud-version','采用云端版本','ghost',s.online?'':'disabled')}${H.btn('local-login','重新登录云端','ghost')}</div>`,H.btn('close','关闭'),true);
 },
 'local-sync-now':async()=>{await flush();await D.reviewConflicts?.();const result=await D.syncNow({pullCloud:true});if(!result.pulled)await actions['local-sync']();},
 'local-cloud-version':async()=>{await flush();if(!confirm('采用服务器保存的版本？本机当前版本会留存一份历史副本。'))return;await D.refreshCloud();},
 'local-login':async()=>{await flush();location.assign('/login');},
 'web-menu':()=>{const open=document.body.classList.toggle('mobile-nav-open');document.querySelector('[data-action="web-menu"]')?.setAttribute('aria-expanded',String(open));},
 'web-nav-close':()=>document.body.classList.remove('mobile-nav-open'),
 'web-logout':async()=>{await flush();await D.logout();},
 'web-change-password':passwordDialog,
 'web-retry':retrySave,'web-export-draft':()=>D.exportDraft(),
 'web-reload':()=>{if((pendingSnapshot||failedSnapshot||unsaved)&&!confirm('当前修改尚未同步。请先下载未同步修改；仍要重新载入吗？'))return;location.reload();},
 'web-resume':async()=>{
   const draft=await D.resumeRecovery();
   pendingSnapshot=structuredClone(draft.state);previous=structuredClone(draft.state);
   deferredCount=draft.deferred||0;
   H.replaceState(structuredClone(draft.state));await manualSave();
 },
 'web-recover':async()=>{if(!manual)await enqueue();await D.openRecovery();},
 'web-discard':async()=>{if(!confirm('丢弃此设备上未同步的草稿？服务器资料不会变化。'))return;await D.discardRecovery();clearNotice();},
 'desktop-library':()=>library(),'desktop-archived':()=>library(true),'desktop-open':switchTo,
 'desktop-new':()=>H.actions.import(),
 'desktop-archive':async id=>{await D.archiveProject(id,true);await library();},'desktop-unarchive':async id=>{await D.archiveProject(id,false);await library(true);},
 'desktop-settings':appSettings,
 'tutorial-fill-key':()=>{if(D.practice)document.getElementById('desktop-key').value=D.exampleKey;},
 'desktop-save-key':async()=>{const field=document.getElementById('desktop-key');await D.setKey(settingsProvider,field.value);field.value='';H.toast('密钥已安全保存。');await appSettings(settingsProvider);},
 'desktop-import-key':async()=>{const result=await D.importKey(settingsProvider);if(!result.canceled){H.toast('密钥已从本机文件导入并加密保存。');await appSettings(settingsProvider);}},
 'desktop-save-settings':async()=>{const saved=await D.saveSettings(selection());H.toast(saved.providerName+' 连接设置已保存。');await appSettings(saved.provider);},
 'desktop-test':async()=>{const button=document.querySelector('[data-action="desktop-test"]'),result=document.getElementById('desktop-test-result');button.disabled=true;result.textContent='正在检查网络与模型访问…';try{await D.saveSettings(selection());const r=await D.testConnection();result.textContent=r.message;}catch(e){result.textContent=e.message;}finally{if(button.isConnected)button.disabled=false;}},
 'desktop-data':()=>D.revealData(),
 'desktop-backup':async()=>{await flush();const r=await D.backup(H.getState()._projectId);if(!r.canceled)H.toast('完整项目备份已保存。');},
 'local-backup':async()=>{await flush();await D.backupLocal(H.getState()._projectId);H.toast('本机备份已生成。');},
 'local-restore-options':()=>H.modal('恢复备份','<p>本机恢复可离线打开 .kpproj。恢复到云端也支持旧版草稿和继续处理未完成的提取任务。</p>',
   H.btn('desktop-library','返回书库','ghost')+H.btn('desktop-restore','恢复到云端','secondary')+H.btn('local-restore','本机恢复','')),
 'local-restore':async()=>{await flush();if(await D.restoreLocal())location.reload();},
 'local-history':async()=>{
   await flush();
   const records=await D.localHistory(H.getState()._projectId);
   const cards=records.map(r=>`<article class="desktop-history"><span>${esc(new Date(r.at).toLocaleString('zh-CN'))}</span>
     ${H.btn(r.restorable?'local-history-copy':'local-history-draft',r.restorable?'恢复为副本':'下载旧版草稿','secondary small','data-id="'+esc(r.key)+'"')}</article>`).join('');
   H.modal('本机历史',cards||'<p class="desktop-help">还没有保存的本机历史版本。</p>',H.btn('close','关闭'),true);
 },
 'local-history-copy':async key=>{await flush();await D.restoreLocalHistory(H.getState()._projectId,key);location.reload();},
 'local-history-draft':key=>D.exportLocalHistory(H.getState()._projectId,key),
 'desktop-restore':async()=>{await flush();const result=await D.restore();if(result)location.reload();},
 'desktop-history':async()=>{await flush();const records=await D.history(H.getState()._projectId);H.modal('项目历史',`<p class="desktop-help">保留最近 10 个保存版本。恢复前会保存当前状态；原 PDF 校对记录以现存文件为准。</p>`+records.map(r=>'<article class="desktop-history"><span>'+esc(new Date(r.at).toLocaleString('zh-CN'))+'</span>'+H.btn('desktop-restore-history','恢复此版本','secondary small',`data-id="${r.name}"`)+'</article>').join(''),H.btn('close','关闭'),true);},
 'desktop-restore-history':async name=>{await flush();await D.restoreHistory(H.getState()._projectId,name);location.reload();}
};
document.addEventListener('click',e=>{if(isWeb&&e.target.closest('.sidebar button'))document.body.classList.remove('mobile-nav-open');});
async function receiveRecords(id,ids){
  const source=await D.wallProject(id,ids);
  if(H.getState()._projectId!==id)return;
  for(const snapshot of [pendingSnapshot,failedSnapshot,previous]){
    if(snapshot)copyNewRecords(snapshot,source,ids);
  }
  if(copyNewRecords(H.getState(),source,ids))H.refreshRecords();
}
window.KeeperDesktopUI={receiveRecords,saveSnapshot,saveCardNow,newProject,paint,flush,switchTo,retrySave,showRecovery,allowReload:()=>{clearTimeout(timer);pendingSnapshot=null;failedSnapshot=null;lastError=null;},currentState:()=>structuredClone(H.getState()),hasUnsaved:()=>hasDraft()||!!unsaved||manualBusy,connect:hooks=>{H=hooks;H.C.ensureGroups(H.getState());previous=structuredClone(H.getState());Object.assign(H.actions,actions);D.onClose(()=>{window.dispatchEvent(new Event('keeper-before-close'));return flush();});paint();}};
try{const boot=await D.bootstrap();window.KeeperDesktopInitialState=boot.state;await import('./app.mjs');if(boot.taskWarnings)H.toast(boot.taskWarnings+' 项提取记录无法读取，原文件已保留，其他项目可正常使用。');}catch(error){document.getElementById('app').innerHTML='<main class="desktop-start-error"><h1>'+(isWeb?'无法打开云端资料':'无法打开本地资料')+'</h1><p>'+esc(error.message)+'</p><p>'+(isWeb?'请检查连接后重新打开。服务器资料不会因连接中断而删除。':'请保留资料目录，重新打开应用或从备份恢复。')+'</p></main>';}
