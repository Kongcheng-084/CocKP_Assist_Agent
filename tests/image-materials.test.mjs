import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import {Store,packProject,projectValid,unpackProject} from '../desktop/store.mjs';
import {merge,saveMerged} from '../ui/project-merge.mjs';

const C=createRequire(import.meta.url)('../ui/core.js');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nmX8AAAAASUVORK5CYII=','base64');
const record=(assetId,title)=>({id:randomUUID(),assetId,title,kind:'信件',createdAt:1,width:1,height:1});

test('图片材料从旧项目开始保存，备份恢复同时保留图片和原有玩家批准记录',async t=>{
  await fs.mkdir('.runtime',{recursive:true});
  const root=await fs.mkdtemp(path.resolve('.runtime/material-test-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const store=await new Store(root).init(C.sample());
  const state=await store.load((await store.list())[0].id);
  assert.ok(projectValid(state));
  const {id}=await store.mapAssetPut(state._projectId,png);
  state.facts[0].playerApproved=true;
  state.imageMaterials=[record(id,'第一封信'),record(id,'同一张图片的副本')];
  await store.save(state._projectId,state);
  const backup=await store.backup(state._projectId);
  assert.equal(unpackProject(backup).mapImages.length,1);
  const restored=await store.importBackup(backup);
  assert.deepEqual(restored.imageMaterials,state.imageMaterials);
  assert.equal(restored.facts[0].playerApproved,true);
  assert.deepEqual(Buffer.from(await store.mapAssetGet(restored._projectId,id)),png);
  assert.throws(()=>unpackProject(packProject({state,document:null,pages:[],mapImages:[]})),/缺少.*图片/);
  state.imageMaterials[0].kind='未知分类';
  assert.equal(projectValid(state),false);
});

test('跨设备新增不同图片可合并，同一张图片的更改可核对，附件待上传时保留本机草稿',async()=>{
  const a=record('a'.repeat(64),'船长的信'), b=record('b'.repeat(64),'航海图');
  const base=C.sample(),mine={...base,imageMaterials:[a]},cloud={...base,imageMaterials:[b]};
  const plan=merge(base,mine,cloud);
  assert.deepEqual(plan.conflicts,[]);
  assert.deepEqual(plan.state.imageMaterials,[b,a]);
  const renamed={...a,title:'未寄出的信'};
  const conflict=merge(mine,{...mine,imageMaterials:[]},{...mine,imageMaterials:[renamed]});
  assert.deepEqual(conflict.conflicts.map(item=>item.key),['material:'+a.id]);
  let writes=0;
  const result=await saveMerged({base,state:mine,revision:'initial',holdRelated:true,
    read:async()=>({state:base,revision:'initial'}),write:async()=>{writes++;}});
  assert.equal(writes,0);
  assert.equal(result.deferred,1);
  assert.deepEqual(result.state.imageMaterials,[a]);
});
