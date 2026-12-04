import test from 'node:test';
import assert from 'node:assert/strict';
import {merge,replay,saveMerged,stamp,modified} from '../ui/project-merge.mjs';
const base={_projectId:'p',title:'场景',notes:'',facts:[{id:'a',text:'原稿'},{id:'b',text:'原稿'}],descriptions:[{id:'d',text:'描述'}],revision:1};
function edit(fn,source='web'){
  const state=structuredClone(base);fn(state);stamp(base,state,source);return state;
}
test('independent fact and description edits merge, deletions and their timestamps survive',()=>{
  const mine=edit(s=>{s.facts.shift();s.descriptions[0].text='新版描述';});
  const cloud=edit(s=>{s.facts[1].text='桌面';s.descriptions.push({id:'e',text:'新卡'});},'desktop');
  const result=merge(base,mine,cloud);
  assert.equal(result.conflicts.length,0);assert.deepEqual(result.state.facts,[{id:'b',text:'桌面'}]);
  assert.deepEqual(result.state.descriptions,[{id:'d',text:'新版描述'},{id:'e',text:'新卡'}]);
  assert.ok(modified(result.state,'card:a'));assert.equal(result.state._editTrail.length,2);
});
test('delete versus edit requires a choice; later typing survives an in-flight save',()=>{
  const mine=edit(s=>s.facts.shift()),cloud=edit(s=>s.facts[0].text='新版');
  const conflict=merge(base,mine,cloud).conflicts[0];
  assert.deepEqual(conflict,{key:'card:a',before:base.facts[0],mine:undefined,cloud:cloud.facts[0],canCopy:true});
  const chosen=merge(base,mine,cloud,new Map([['card:a','cloud']])).state;
  const working={...mine,notes:'保存过程中又输入了一行'};
  assert.equal(replay(mine,working,chosen).notes,working.notes);
  assert.equal(replay(mine,working,chosen).facts[0].text,'新版');
});
test('a third concurrent write forces a fresh comparison before applying a choice',async()=>{
  const mine=edit(s=>s.facts[0].text='我的');
  const versions=['线上一','线上二'].map(label=>edit(s=>s.facts[0].text=label));
  let round=0;const seen=[];
  const out=await saveMerged({base,state:mine,revision:'0',
    read:async()=>({state:versions[round-1],revision:String(round)}),
    write:async(s,rev)=>{assert.equal(rev,String(round));if(++round<3)throw Object.assign(Error(),{code:'CONFLICT'});return {revision:'3'};},
    choose:async conflicts=>{seen.push(conflicts[0].cloud);return new Map([['card:a:text',seen.length===1?'mine':'cloud']]);}
  });
  assert.deepEqual(seen,['线上一','线上二']);assert.equal(out.state.facts[0].text,'线上二');
});
test('an old unsynced project without a common base requires explicit whole-project review',()=>{
  const mine=edit(s=>s.notes='旧草稿');
  assert.equal(merge(null,mine,base).conflicts[0].key,'project');
});

test('different fields of a card merge without carrying approval across edits',()=>{
  const reviewed=structuredClone(base);
  Object.assign(reviewed.facts[0],{title:'原名',approved:true,playerApproved:true});
  const mine=structuredClone(reviewed),cloud=structuredClone(reviewed);
  mine.facts[0].title='新名';
  cloud.facts[0].text='新正文';
  const result=merge(reviewed,mine,cloud);
  assert.equal(result.conflicts.length,0);
  assert.deepEqual(result.state.facts[0],{id:'a',title:'新名',text:'新正文',approved:false,playerApproved:false});
});

test('manual content keeps independent edits and retains the shared original for comparison',()=>{
  const mine=edit(s=>{s.facts[0].text='本地';s.facts[0].title='新名';});
  const cloud=edit(s=>{s.facts[0].text='远端';s.facts[0].layer=2;});
  const [conflict]=merge(base,mine,cloud).conflicts;
  assert.equal(conflict.before,'原稿');
  assert.equal(conflict.key,'card:a:text');
  const result=merge(base,mine,cloud,new Map([[conflict.key,{value:'本地和远端'}]]));
  assert.deepEqual(result.state.facts[0],{id:'a',title:'新名',text:'本地和远端',layer:2});
});

test('partial save holds a conflicting card and rebases only the pending work',async()=>{
  const mine=edit(s=>{s.facts[0].text='我的';s.notes='独立修改';});
  let online={state:edit(s=>s.facts[0].text='云端'),revision:'1'};
  const read=async()=>online;
  const write=async(state,revision)=>{
    if(revision!==online.revision)throw Object.assign(Error(),{code:'CONFLICT'});
    online={state,revision:String(Number(revision)+1)};
    return {revision:online.revision};
  };
  const first=await saveMerged({base,state:mine,revision:'0',read,write,choose:async()=>null});
  assert.equal(first.deferred,1);
  assert.equal(online.state.notes,'独立修改');
  assert.equal(online.state.facts[0].text,'云端');
  assert.equal(first.state.facts[0].text,'我的');
  online={state:{...online.state,notes:'后来又修改了手记'},revision:'3'};
  const second=await saveMerged({base:first.base,state:first.state,revision:first.revision,compareFirst:true,read,write,
    choose:async conflicts=>new Map([[conflicts[0].key,'mine']])});
  assert.equal(second.state.notes,'后来又修改了手记');
  assert.equal(second.state.facts[0].text,'我的');
});

test('delete and edit can keep deletion and create a private copy of the edit',()=>{
  const mine=edit(s=>s.facts.shift()),cloud=edit(s=>Object.assign(s.facts[0],{text:'改后',approved:true,playerApproved:true}));
  const {state}=merge(base,mine,cloud,new Map([['card:a',{copy:'new-id'}]]));
  assert.ok(!state.facts.some(card=>card.id==='a'));
  assert.deepEqual(state.facts.at(-1),{id:'new-id',text:'改后',approved:false,playerApproved:false});
});

test('a new map marker and deletion of its card require a joint choice',()=>{
  const mine=edit(s=>s.facts.shift());
  const cloud=edit(s=>s.maps={manual:{items:[{id:'map',name:'顶楼',nodes:[{id:'node',factId:'a'}]}]}});
  const plan=merge(base,mine,cloud);
  assert.equal(plan.conflicts[0].key,'related:map-cards');
  const approved=merge(base,mine,cloud,new Map([['related:map-cards','mine']]));
  assert.equal(approved.state.maps,undefined);
  assert.ok(!approved.state.facts.some(card=>card.id==='a'));
});

test('independent lines merge while keeping both manual edits',()=>{
  const original={...base,notes:'第一行\n第二行\n第三行'};
  const mine={...original,notes:'新第一行\n第二行\n第三行'};
  const cloud={...original,notes:'第一行\n第二行\n新第三行'};
  const result=merge(original,mine,cloud);
  assert.equal(result.conflicts.length,0);
  assert.equal(result.state.notes,'新第一行\n第二行\n新第三行');
});
