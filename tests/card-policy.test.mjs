import test from 'node:test';import assert from 'node:assert/strict';
import {curateCards} from '../ui/card-policy.mjs';import {validateResult,addDraft} from '../ui/ai-core.mjs';import {buildStepInput,mergeResults} from '../ui/extraction-plan.mjs';import {fixture} from './card-fixture.mjs';
const fact=(category,title,text,id,entity_name='')=>({category,title,text,nature:'source',entity_name,selection_reason:'支撑主事件的因果或可活动空间',sources:[{block_id:id,quote:fixture.blocks.find(b=>b.block_id===id).text}]});
const raw=facts=>({facts,issues:[],decisions:[],coverage:{processed_block_ids:fixture.blocks.map(b=>b.block_id),unreadable_block_ids:[]}});
test('跨批人物实体名误带小节时仍合卡，后续批次获得纯人名并保留身份区分',()=>{
 const appearance=fact('npc','迪莉亚的形象与特质','褐色外套。','person-a','迪莉亚的形象与特质');
 const portrayal=fact('npc','迪莉亚（扮演要点）','出示工牌后指路。','person-b','迪莉亚（扮演要点）');
 const other=fact('npc','迪莉亚（同名的另一人）','另一个人物。','person-a','迪莉亚（同名的另一人）');
 const job={policyVersion:3,model:'deepseek-flash',input:fixture,steps:[
  {stage:'detail',target_ids:['person-a'],result:validateResult(raw([appearance,other]),fixture)},
  {stage:'detail',target_ids:['person-b']},
 ]};
 const context=buildStepInput(job,1).context;
 assert.deepEqual(context.existing_facts[0],{title:'迪莉亚',category:'npc',entity_name:'迪莉亚'});
 job.steps[1].result=validateResult(raw([portrayal]),fixture);
 const {facts}=mergeResults(job);
 assert.deepEqual(facts.map(f=>f.title),['迪莉亚','迪莉亚（同名的另一人）']);
 assert.equal(facts[0].text,'褐色外套。\n\n出示工牌后指路。');
 assert.deepEqual(facts[0].sources.map(s=>s.block_id),['person-a','person-b']);
 assert.equal(job.steps[0].result.facts[0].entity_name,'迪莉亚的形象与特质');
});
test('同一人物跨批只留一张卡，外形与扮演内容、多页出处全部保留',()=>{const a=fact('npc','迪莉亚的形象与特质','身份与外形：褐色外套。','person-a','迪莉亚'),b=fact('npc','迪莉亚的扮演要点','扮演与透露条件：语速慢；出示工牌后指路。','person-b','迪莉亚');const {facts}=curateCards([a,b]);assert.equal(facts.length,1);assert.equal(facts[0].title,'迪莉亚');assert.ok(facts[0].text.includes('褐色外套'));assert.ok(facts[0].text.includes('出示工牌'));assert.deepEqual(facts[0].sources.map(s=>s.block_id),['person-a','person-b']);});
test('同名地点合卡，不把名字相近的不同人或不同地点误合并',()=>{const list=[fact('scene','列车构成','车厢相连。','train','列车'),fact('scene','列车可调查内容','可搜索行李车厢。','body','列车'),fact('scene','废弃工厂','车间通往机房。','factory','废弃工厂'),fact('npc','迪莉亚','戴手套。','person-a','迪莉亚'),fact('npc','迪莉娅','另一位人物。','person-a','迪莉娅')];const result=curateCards(list);assert.equal(result.facts.length,4);assert.equal(result.facts.filter(f=>f.category==='scene').length,2);});
test('复核筛除非核心真相、尸体从场景转线索，原始分批草稿不被删除',()=>{const a=fact('truth','窗帘颜色','窗帘是浅绿色的。','decoration'),b=fact('scene','死去的富兰克林与物品麻袋','尸体旁有麻袋，内有工牌。','body','富兰克林与麻袋'),c=fact('truth','回响来源','回响来自共鸣机器。','secret');const candidates=[a,b,c],copy=JSON.stringify(candidates);const out=curateCards(candidates,[{category:'truth',title:a.title,action:'omit',new_category:'truth',entity_name:'',reason:'气氛描写不影响主事件。'},{category:'scene',title:b.title,action:'reclassify',new_category:'clue',entity_name:'',reason:'尸体与麻袋是行李车厢内的调查对象，不是活动空间。'}]);assert.equal(out.facts.filter(f=>f.category==='truth').length,1);assert.equal(out.facts.filter(f=>f.category==='scene').length,0);assert.equal(out.facts.filter(f=>f.category==='clue').length,1);assert.equal(out.omitted.length,1);assert.equal(JSON.stringify(candidates),copy);});
test('新提取缺少人物实体名、场景必要性说明时拦截，旧草稿仍可读',()=>{const f=fact('npc','迪莉亚的形象','外套。','person-a');assert.equal(validateResult(raw([f]),{...fixture,context:{stage:'detail',policy_version:2}}).facts.length,0);assert.equal(validateResult(raw([f]),fixture).facts.length,1);const scene=fact('scene','列车','相连车厢。','train','列车');scene.selection_reason='';assert.equal(validateResult(raw([scene]),{...fixture,context:{stage:'detail',policy_version:2}}).facts.length,0);});
test('分类复核只能操作实际提供的已有草稿，不能凭空删改',()=>{const data=raw([]);data.decisions=[{category:'truth',title:'不存在的事实',action:'omit',new_category:'truth',entity_name:'',reason:'不关键'}];const checked=validateResult(data,{...fixture,context:{stage:'review',existing_facts:[]}});assert.equal(checked.decisions.length,0);assert.equal(checked.advisories.length,1);});
test('新任务汇总遵循一人一卡，重复正文仍合并不同页引用；旧任务顺序不变',()=>{const a=fact('npc','迪莉亚','谨慎。','person-a','迪莉亚'),b=fact('npc','迪莉亚','谨慎。','person-b','迪莉亚');const steps=[{stage:'detail',target_ids:['person-a'],result:validateResult(raw([a]),fixture)},{stage:'detail',target_ids:['person-b'],result:validateResult(raw([b]),fixture)}];const result=mergeResults({policyVersion:2,input:fixture,steps});assert.equal(result.facts.length,1);assert.equal(result.facts[0].sources.length,2);assert.equal(mergeResults({input:fixture,steps}).facts.length,1);});
test('新提取不删除其他组的未确认、已确认、已编辑或手动卡片',()=>{const s={_projectId:'project',blocks:[{id:'source',number:1,text:'原文'}],revision:0,facts:[{id:'old',aiRunId:'old-run',category:'npc',title:'旧卡',text:'旧资料',sources:[],approved:false,edited:false},{id:'edited',aiRunId:'old-run',category:'npc',title:'已编辑卡',text:'已编辑',sources:[],edited:true},{id:'approved',aiRunId:'old-run',category:'npc',title:'已确认卡',text:'已确认',sources:[],approved:true},{id:'manual',category:'clue',title:'手动卡',text:'手动',sources:[]}]},before=JSON.stringify(s.facts),run={id:'new-run',input:{blocks:[{block_id:'source',text:'原文'}]},result:{facts:[{category:'npc',title:'迪莉亚',text:'新的整理',sources:[{block_id:'source',quote:'原文'}]}]}};const out=addDraft(s,run,[0],{replaceOld:true});assert.equal(out.replaced,0);assert.equal(JSON.stringify(s.facts.slice(0,4)),before);assert.equal(s.facts.at(-1).aiRunId,'new-run');});
