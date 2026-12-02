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
  assert.deepEqual(conflict,{key:'card:a',mine:undefined,cloud:cloud.facts[0]});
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
    choose:async conflicts=>{seen.push(conflicts[0].cloud.text);return new Map([['card:a',seen.length===1?'mine':'cloud']]);}
  });
  assert.deepEqual(seen,['线上一','线上二']);assert.equal(out.state.facts[0].text,'线上二');
});
test('an old unsynced project without a common base requires explicit whole-project review',()=>{
  const mine=edit(s=>s.notes='旧草稿');
  assert.equal(merge(null,mine,base).conflicts[0].key,'project');
});
