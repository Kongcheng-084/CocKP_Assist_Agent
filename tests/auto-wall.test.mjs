import test from 'node:test';
import assert from 'node:assert/strict';
import C from '../ui/core.js';
import {addCompletedRun,copyNewRecords,textBlocks} from '../ui/auto-wall.mjs';
import {merge} from '../ui/project-merge.mjs';

function example(){
  const state=C.fromText('# 一\n门后有脚印。\n\n# 二\n口袋里有把钥匙。','测试.txt');
  state._projectId=crypto.randomUUID();
  state.activeExtractionId='manual';
  const blocks=textBlocks(state);
  const facts=blocks.map((b,i)=>({category:'clue',title:'线索 '+i,text:b.text,sources:[{block_id:b.block_id,quote:b.text}]}));
  const run={id:crypto.randomUUID(),projectId:state._projectId,sourceName:state.sourceName,status:'completed',input:{blocks},result:{facts}};
  return {state,run};
}

test('只在所有批次完成后加入仍匹配原文的条目，重复通知不会复活已删除的卡片',()=>{
  const {state,run}=example();
  assert.throws(()=>addCompletedRun(state,{...run,status:'paused'},textBlocks(state)));
  assert.throws(()=>addCompletedRun(state,{...run,projectId:crypto.randomUUID()},textBlocks(state)));
  state.blocks[0].text+='已改动';
  assert.deepEqual(addCompletedRun(state,run,textBlocks(state)),{added:1,stale:1});
  assert.equal(C.activeGroup(state),'manual');
  C.selectGroup(state,run.id);
  const [card]=C.groupFacts(state);
  assert.equal(card.aiDraftIndex,1);
  assert.equal(card.playerApproved,false);
  assert.equal(C.deleteFact(state,card.id),true);
  addCompletedRun(state,run,textBlocks(state));
  assert.equal(C.groupFacts(state).length,0);
});

test('新记录追加到当前客户端时保留本机的编辑与当前分组，同一模组可重复提取',()=>{
  const {state,run}=example(),client=structuredClone(state);
  client.notes='正在编辑';
  const next={...run,id:crypto.randomUUID()};
  for(const task of [run,next])addCompletedRun(state,task,textBlocks(state));
  const ids=new Set([run.id,next.id]);
  assert.equal(copyNewRecords(client,state,ids),true);
  assert.equal(client.aiGroups.length,2);
  assert.equal(client.notes,'正在编辑');
  assert.equal(client.activeExtractionId,'manual');
  assert.equal(client.facts.length,6);
  assert.ok(client.facts.every(f=>f.sources.every(id=>client.blocks.some(b=>b.id===id))));
  client.facts.at(-1).text='我的编辑';
  assert.equal(copyNewRecords(client,state,ids),false);
  assert.equal(client.facts.at(-1).text,'我的编辑');
});

test('旧客户端仅改确认字段时，不会与新版删除卡片冲突',()=>{
  const {state}=example(),mine=structuredClone(state),cloud=structuredClone(state);
  mine.facts.shift();cloud.facts[0].approved=true;
  const result=merge(state,mine,cloud);
  assert.deepEqual(result.conflicts,[]);
  assert.equal(result.state.facts.length,1);
});
