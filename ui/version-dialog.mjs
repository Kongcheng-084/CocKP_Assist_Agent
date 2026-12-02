import {modified} from './project-merge.mjs';
const labels={title:'项目名称',text:'正文',notes:'KP 手记',approved:'已确认',playerApproved:'允许玩家查看',category:'类别',sources:'来源',maps:'地图',descriptions:'描述',wallOrders:'卡片排列',players:'调查员',duration:'时长',blocks:'原文段落',packs:'玩家材料',pack:'当前玩家材料'};
function element(tag,text){
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  return node;
}
function display(value){
  if(value===undefined||value===null)return '此版本没有这项内容（可能已删除）';
  if(typeof value==='string')return value;
  if(typeof value!=='object')return String(value);
  if(Array.isArray(value))return JSON.stringify(value,null,2);
  return Object.entries(value).filter(([k])=>k!=='_editTrail').map(([k,v])=>(labels[k]||k)+'：'+(typeof v==='string'?v:JSON.stringify(v,null,2))).join('\n');
}
let active=false;
export function chooseVersions(conflicts,mine,cloud){
  if(active)return Promise.resolve(null);
  active=true;
  return new Promise(resolve=>{
    const dialog=element('dialog'),form=element('form'),choices=new Map();
    dialog.className='version-dialog';dialog.setAttribute('aria-label','选择要保留的修改');
    form.append(element('h2','选择要保留的修改'),element('p','两端改动了同一项。请逐项选择要保留的内容。'));
    for(const [index,item] of conflicts.entries()){
      const group=element('fieldset'),name=item.key.split(':').slice(1).join(':');
      group.append(element('legend',item.mine?.title||item.cloud?.title||labels[name]||name||'整个项目'));
      for(const [side,label,state] of [['mine','这台设备',mine],['cloud','服务器',cloud]]){
        const panel=element('label'),input=element('input'),stamp=modified(state,item.key)||item[side]?._modifiedAt;
        const fallback=state?.updatedAt;
        input.type='radio';input.name='version-'+index;input.required=true;
        input.addEventListener('change',()=>choices.set(item.key,side));
        const datetime=stamp||fallback;
        const time=datetime&&Number.isFinite(Date.parse(datetime))?new Date(datetime).toLocaleString('zh-CN',{hour12:false}):'未知';
        panel.append(input,element('strong',label),element('small',(stamp?'修改时间：':'旧资料 · 项目时间：')+time),element('pre',display(item[side])));
        group.append(panel);
      }
      form.append(group);
    }
    const footer=element('footer'),later=element('button','稍后处理'),apply=element('button','确认选择并保存');
    later.type='button';apply.type='submit';footer.append(later,apply);form.append(footer);
    const finish=value=>{dialog.close();dialog.remove();active=false;resolve(value);};
    later.onclick=()=>finish(null);
    dialog.addEventListener('cancel',ev=>{ev.preventDefault();finish(null);});
    dialog.addEventListener('keydown',ev=>ev.stopPropagation());
    form.onsubmit=ev=>{ev.preventDefault();if(choices.size===conflicts.length)finish(choices);};
    dialog.append(form);document.body.append(dialog);dialog.showModal();
  });
}
