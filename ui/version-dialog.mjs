import {modified} from './project-merge.mjs';
const labels={details:'分类、来源和其他属性',review:'审核与玩家可见性',layer:'叠放高度',title:'标题',text:'正文',notes:'KP 手记',approved:'已确认',playerApproved:'允许玩家查看',category:'类别',kind:'分类',assetId:'图片编号',width:'图片宽度',height:'图片高度',createdAt:'添加时间',sources:'来源',maps:'地图',descriptions:'描述',wallOrders:'卡片排列',players:'调查员',duration:'时长',blocks:'原文段落',packs:'玩家材料',pack:'当前玩家材料'};
function element(tag,text){
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  return node;
}
function display(value,deleted=false){
  if(deleted&&value===undefined)return '已删除';
  if(value===undefined||value===null)return '此版本没有这项内容';
  if(typeof value==='string')return value;
  if(typeof value!=='object')return String(value);
  if(Array.isArray(value))return JSON.stringify(value,null,2);
  return Object.entries(value).filter(([k])=>k!=='_editTrail').map(([k,v])=>(labels[k]||k)+'：'+(typeof v==='string'?v:JSON.stringify(v,null,2))).join('\n');
}
let archive;
function openArchive(){
  return archive??=new Promise((resolve,reject)=>{
    const request=indexedDB.open('keeper-conflict-history',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('records',{keyPath:'id'}).createIndex('project','project');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>{archive=null;reject(request.error);};
  });
}

async function storeRecord(record,clearDraft){
  const db=await openArchive();
  return new Promise((resolve,reject)=>{
    const transaction=db.transaction('records','readwrite');
    const records=transaction.objectStore('records');
    records.put(record);
    if(clearDraft)records.delete(clearDraft);
    transaction.oncomplete=()=>resolve();
    transaction.onabort=()=>reject(transaction.error);
  });
}

export async function conflictRecords(project){
  const db=await openArchive();
  return new Promise((resolve,reject)=>{
    const request=db.transaction('records').objectStore('records').index('project').getAll(project);
    request.onsuccess=()=>resolve(request.result.filter(record=>!record.pending).sort((a,b)=>b.at.localeCompare(a.at)));
    request.onerror=()=>reject(request.error);
  });
}

export function downloadConflict(record){
  const url=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
  const link=element('a');
  link.href=url;link.download='KP-冲突记录-'+record.id+'.json';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}

const titleOf=item=>{
  if(item.label)return item.label;
  const name=item.key.split(':').slice(1).join(':');
  if(item.cardTitle)return item.cardTitle+' · '+labels[item.field];
  if(item.key.startsWith('page:'))return 'PDF 第 '+name+' 页';
  return item.mine?.title||item.cloud?.title||(name==='title'?'项目名称':labels[name])||name||'整个项目';
};

function sideTime(item,side,state){
  return modified(state,item.parentKey||item.key)||item[side]?._modifiedAt;
}

function excerpt(value,before,deleted){
  const pre=element('pre');
  const text=display(value,deleted);
  if(typeof value!=='string'||typeof before!=='string'){
    pre.textContent=text;return pre;
  }
  const lines=text.split('\n'),original=before.split('\n');
  let start=0,end=lines.length,oldEnd=original.length;
  while(start<Math.min(end,oldEnd)&&lines[start]===original[start])start++;
  while(end>start&&oldEnd>start&&lines[end-1]===original[oldEnd-1]){end--;oldEnd--;}
  for(const [index,line] of lines.entries()){
    const text=line+(index===lines.length-1?'':'\n');
    if(index>=start&&index<end)pre.append(element('mark',text));
    else pre.append(document.createTextNode(text));
  }
  return pre;
}

let active=false;
async function draftId(project,items){
  const bytes=new TextEncoder().encode(JSON.stringify(items.map(item=>[item.key,item.mine,item.cloud,item.before])));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  const hex=Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
  return project+':draft:'+hex;
}

async function readDraft(id){
  const db=await openArchive();
  return new Promise((resolve,reject)=>{
    const request=db.transaction('records').objectStore('records').get(id);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}

export async function chooseVersions(conflicts,mine,cloud,project=mine?._projectId){
  if(active)return Promise.resolve(null);
  active=true;
  const id=await draftId(project,conflicts);
  const draft=await readDraft(id).catch(()=>undefined);
  return new Promise(resolve=>{
    const dialog=element('dialog'),form=element('form'),choices=new Map();
    dialog.className='modal version-dialog';dialog.setAttribute('aria-label','选择要保留的修改');
    const header=element('header');
    header.className='modal-head';
    header.append(element('h2','处理冲突'));
    const body=element('div');body.className='modal-body version-body';
    body.append(element('p','有 '+conflicts.length+' 项修改需要核对。'));
    form.append(header,body);
    const record={id,at:new Date().toISOString(),project,items:[]};
    const editors=new Map();
    for(const [index,item] of conflicts.entries()){
      const group=element('fieldset'),title=titleOf(item),previous=draft?.pending&&draft.choices?.[item.key];
      if(previous)choices.set(item.key,previous);
      record.items.push({...item,title,mineAt:sideTime(item,'mine',mine)||mine?.updatedAt,cloudAt:sideTime(item,'cloud',cloud)||cloud?.updatedAt});
      group.append(element('legend',title));
      for(const [side,label,state] of [['mine','这台设备',mine],['cloud','服务器',cloud]]){
        const panel=element('label'),input=element('input'),stamp=sideTime(item,side,state);
        const fallback=state?.updatedAt;
        input.type='radio';input.name='version-'+index;input.required=true;input.checked=previous===side;
        input.addEventListener('change',()=>{
          choices.set(item.key,side);
          const editor=editors.get(item.key);if(editor){editor.required=false;editor.disabled=true;}
        });
        const datetime=stamp||fallback;
        const time=datetime&&Number.isFinite(Date.parse(datetime))?new Date(datetime).toLocaleString('zh-CN',{hour12:false}):'未知';
        panel.append(input,element('strong',label),element('small',(stamp?'修改时间：':fallback?'项目时间：':'修改时间：')+time),excerpt(item.editText?item[side]?.text:item[side],item.editText?item.before?.text:item.before,item.canCopy));
        group.append(panel);
      }
      if(item.editable){
        const panel=element('label'),radio=element('input'),editor=element('textarea');
        panel.className='version-editor';
        radio.type='radio';radio.name='version-'+index;radio.required=true;
        radio.checked=typeof previous?.value==='string';
        editor.rows=5;editor.disabled=!radio.checked;
        editor.value=(radio.checked?previous.value:item.editText?item.mine?.text:item.mine)??'';
        editor.setAttribute('aria-label',title+' 的合并内容');
        if(item.maxLength)editor.maxLength=item.maxLength;
        editors.set(item.key,editor);
        const update=()=>{
          choices.set(item.key,{value:editor.value});
          editor.setCustomValidity(item.field==='text'&&(!editor.value.trim()||!!item.maxLength&&editor.value.length>item.maxLength)?'请填写正文。':'');
        };
        radio.onchange=()=>{editor.disabled=false;editor.required=item.field==='text';update();editor.focus();};
        editor.oninput=update;
        if(radio.checked){editor.required=item.field==='text';update();}
        panel.append(radio,element('strong','手动合并'));panel.append(editor);group.append(panel);
      }
      if(item.canCopy){
        const option=element('label'),radio=element('input');
        option.className='version-copy';
        radio.type='radio';radio.name='version-'+index;radio.required=true;
        radio.checked=!!previous?.copy;
        const copy=previous?.copy||crypto.randomUUID();
        radio.onchange=()=>choices.set(item.key,{copy});
        option.append(radio,element('strong','保留删除，把编辑版另存为新卡'));group.append(option);
      }
      if(item.before!==undefined&&item.before!==null){
        const base=element('details');base.className='version-base';
        base.append(element('summary','查看两端修改前的共同版本'),element('pre',display(item.editText?item.before?.text:item.before)));group.append(base);
      }
      body.append(group);
    }
    const footer=element('footer'),exportButton=element('button','下载两版'),later=element('button','稍后处理'),apply=element('button','确认选择并保存');
    const message=element('p');message.className='version-message';message.setAttribute('role','status');
    exportButton.type='button';exportButton.onclick=()=>downloadConflict({...record,choices:Object.fromEntries(choices)});
    later.type='button';later.dataset.versionLater='';apply.type='submit';
    exportButton.className='button ghost';later.className='button secondary';apply.className='button';
    footer.className='modal-actions';footer.append(exportButton,later,apply);body.append(message);form.append(footer);
    const finish=value=>{dialog.close();dialog.remove();active=false;resolve(value);};
    async function postpone(){
      if(apply.disabled)return;
      if(!choices.size){finish(null);return;}
      apply.disabled=true;later.disabled=true;
      try{
        await storeRecord({...record,pending:true,choices:Object.fromEntries(choices)});
        finish(null);
      }catch{
        message.textContent='暂时无法留存当前选择。请下载两版或重试。';
        apply.disabled=false;later.disabled=false;
      }
    }
    later.onclick=postpone;
    dialog.addEventListener('cancel',ev=>{ev.preventDefault();postpone();});
    dialog.addEventListener('keydown',ev=>ev.stopPropagation());
    form.onsubmit=async ev=>{
      ev.preventDefault();
      if(apply.disabled||choices.size!==conflicts.length)return;
      apply.disabled=true;later.disabled=true;
      const selection=new Map(choices);
      try{
        await storeRecord({...record,id:crypto.randomUUID(),choices:Object.fromEntries(selection)},id);
        finish(selection);
      }catch{
        message.textContent='无法保存冲突记录。可以先下载两版，再重试。';
        apply.disabled=false;later.disabled=false;
      }
    };
    dialog.append(form);document.body.append(dialog);dialog.showModal();
  });
}
