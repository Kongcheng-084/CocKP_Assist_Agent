import * as M from '../ui/map-core.mjs';
import {DESCRIPTION_TONES, saveDescription} from '../ui/descriptions.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {expandDescription} from '../lib/description-api.mjs';import {Store,projectValid} from '../desktop/store.mjs';import {createRequire} from 'node:module';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
const C=createRequire(import.meta.url)('../ui/core.js'),spec={overview:'空旷的旧候车室，雨声。',tone:'克制写实',length:'细致'};

test('新增氛围能保存，且两家服务商收到对应的描写提示', async () => {
  const project = C.sample();
  const tones = ['温暖日常', '荒凉孤寂', '庄严肃穆', '诡异梦幻'];
  assert.deepEqual(Object.keys(DESCRIPTION_TONES), ['克制写实', '悬疑不安', '阴森压迫', ...tones]);
  for (const [index, tone] of tones.entries()) {
    const request = {...spec, tone};
    saveDescription(project, {id:`new-tone-${index}`, title:tone, text:'描述正文', ...request});
    for (const provider of ['deepseek', 'openai']) {
      await expandDescription(request, {provider, model:'test-model'}, 'mock', async (_, {body}) => {
        const payload = JSON.parse(body);
        const input = JSON.parse(provider === 'deepseek' ? payload.messages[1].content : payload.input);
        assert.equal(input.overview, spec.overview);
        assert.equal(input.tone, tone);
        assert.equal(input.toneGuidance, DESCRIPTION_TONES[tone]);
        assert.ok(input.toneGuidance.length > 0);
        return Response.json(provider === 'deepseek'
          ? {choices:[{finish_reason:'stop', message:{content:'雨水敲着窗沿。'}}]}
          : {status:'completed', output:[{content:[{type:'output_text', text:'雨水敲着窗沿。'}]}]});
      });
    }
  }
  assert.deepEqual(project.descriptions.map(card => card.tone), tones);
  assert.ok(projectValid(project));
  await assert.rejects(() => expandDescription({...spec, tone:'constructor'}, {provider:'openai'}, 'mock'), /氛围/);
});
test('两家服务商沿用配置，仅发送概述，失败不重试',async()=>{for(const provider of ['deepseek','openai']){let count=0;const result=await expandDescription(spec,{provider,model:'test-model'},'mock',async(url,o)=>{count++;const p=JSON.parse(o.body);assert.equal(p.model,'test-model');assert.ok(!o.body.includes('source_blocks'));return Response.json(provider==='deepseek'?{choices:[{finish_reason:'stop',message:{content:'雨水敲着窗沿。'}}]}:{status:'completed',output:[{content:[{type:'output_text',text:'雨水敲着窗沿。'}]}]});});assert.equal(result.text,'雨水敲着窗沿。');assert.equal(count,1);}let count=0;await assert.rejects(()=>expandDescription(spec,{provider:'deepseek',model:'test'},'mock',async()=>{count++;return Response.json({choices:[{finish_reason:'length'}]});}),/未完整/);assert.equal(count,1);await assert.rejects(()=>expandDescription({...spec,overview:''},{provider:'openai'},'mock'),/概述/);});
test('描述保存、重启、备份恢复，不改变事实和备团包',async t=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'keeper-description-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const store=await new Store(dir).init(C.sample()),s=await store.load((await store.list())[0].id);C.confirmGroup(s);C.generate(s);const facts=structuredClone(s.facts);s.descriptions=[{id:'description-1',title:'候车室',text:'手写正文',...spec,generatedText:'扩写草稿',model:'test'}];await store.save(s._projectId,s);assert.deepEqual((await store.load(s._projectId)).descriptions,s.descriptions);const restored=await store.importBackup(await store.backup(s._projectId));assert.deepEqual(restored.descriptions,s.descriptions);assert.deepEqual(restored.facts,facts);assert.equal(C.stale(restored),false);s.descriptions[0].text='a'.repeat(15001);assert.equal(projectValid(s),false);});
test('删除手动事实不会写入非法提取组',()=>{const s=C.sample();C.ensureGroups(s);C.deleteFact(s,s.facts[0].id);assert.ok(projectValid(s));});

test('描述地图关联按类型区分，保存和备份后保留，删除显示缺失',async t=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'keeper-description-map-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const store=await new Store(dir).init(C.sample()),s=await store.load((await store.list())[0].id),fact=s.facts.find(f=>f.category==='scene');s.descriptions=[{id:fact.id,title:'开场描述',text:'完整描述正文',...spec}];const m=M.createMap(s,'manual'),f=M.addNode(s,'manual',m,fact.id),d=M.addNode(s,'manual',m,fact.id,{x:200,y:0},'description');assert.equal(M.factFor(s,'manual',f).category,'scene');assert.equal(M.factFor(s,'manual',d).category,'description');s.descriptions[0].text='修改后的描述';assert.equal(M.factFor(s,'manual',d).text,'修改后的描述');assert.equal(M.factFor(s,'another-group',d).title,'开场描述');assert.ok(M.validMap(m));d.sourceType='invalid';assert.equal(M.validMap(m),false);d.sourceType='description';await store.save(s._projectId,s);const restored=await store.importBackup(await store.backup(s._projectId));assert.equal(M.factFor(restored,'manual',restored.maps.manual.items[0].nodes[1]).text,'修改后的描述');s.descriptions=[];assert.equal(M.factFor(s,'manual',d),undefined);assert.ok(M.factFor(s,'manual',f));});
