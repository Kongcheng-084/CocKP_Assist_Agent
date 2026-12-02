import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import crypto from 'node:crypto';
import {installReviewPlan,validReviewStep} from '../ui/review-plan.mjs';import {buildStepInput,estimateTokens,mergeResults} from '../ui/extraction-plan.mjs';import {splitFailedStep} from '../ui/extraction-recovery.mjs';import {validateInput,validateResult,schema} from '../ui/ai-core.mjs';import {extractRequest} from '../lib/keeper-api.mjs';import {ExtractionJobs} from '../desktop/extraction-jobs.mjs';import {Store,atomicWrite} from '../desktop/store.mjs';
import {POLICY_VERSION} from '../ui/card-policy.mjs';
const empty=()=>({facts:[],issues:[],decisions:[],coverage:{processed_block_ids:[],unreadable_block_ids:[]}});
function legacy(){const input={title:'复核恢复',blocks:Array.from({length:19},(_,i)=>({block_id:'b'+i,text:'可核对的原文 '+i+'。'+('原文内容与调查线索。'.repeat(80)),number:i+1}))},facts=Array.from({length:119},(_,i)=>({category:'clue',title:'条目 '+i,text:'这条事实正文必须完整保留。'.repeat(55),nature:'source',sources:[{block_id:'b'+i%19,quote:input.blocks[i%19].text.slice(0,120)}]})),steps=Array.from({length:22},(_,i)=>({stage:i<11?'detail':'audit',status:'done',target_ids:input.blocks.map(b=>b.block_id),result:{...empty(),facts:facts.filter((_,n)=>n%11===i%11),coverage:{processed_block_ids:input.blocks.map(b=>b.block_id),unreadable_block_ids:[]}}}));steps.push({stage:'review',target_ids:input.blocks.slice(0,10).map(b=>b.block_id),status:'failed',failure:{code:'output_truncated'},error:'length'},{stage:'review',target_ids:input.blocks.slice(10).map(b=>b.block_id),status:'pending'});const j={version:1,policyVersion:3,id:crypto.randomUUID(),projectId:crypto.randomUUID(),input,sourceName:'test.txt',documentId:null,provider:'deepseek',model:'deepseek-flash',at:new Date().toISOString(),status:'failed',steps,usage:{input_tokens:0,output_tokens:0},failureHistory:[{finish_reason:'length'}]};j.result=mergeResults(j);return j;}
test('22 个成功批次原样保留，119 张完整卡去重后逐一复核而非重写卡片',()=>{const j=legacy(),done=JSON.stringify(j.steps.filter(s=>s.status==='done')),facts=JSON.stringify(j.result.facts);assert.equal(installReviewPlan(j),true);assert.equal(JSON.stringify(j.steps.filter(s=>s.status==='done')),done);assert.equal(j.reviewSnapshot.length,119);const reviews=j.steps.filter(s=>s.review_indexes);assert.deepEqual(reviews.flatMap(s=>s.review_indexes),Array.from({length:119},(_,i)=>i));for(const s of reviews){assert.ok(s.review_indexes.length<=6);s.result=empty();s.status='done';}assert.equal(JSON.stringify(mergeResults(j).facts),facts);});
test('复核输入有独立预算且带节选标记，摘要不会写回原始事实',()=>{const j=legacy(),original=JSON.stringify(j.input);installReviewPlan(j);for(const [i,s] of j.steps.entries()){if(!s.review_indexes)continue;const request=buildStepInput(j,i);assert.equal(request.context.review_only,true);assert.ok(request.context.existing_facts.length<=6);assert.ok(estimateTokens(request)<10000);assert.doesNotThrow(()=>validateInput(request));assert.ok(request.context.existing_facts.some(f=>f.abridged));assert.equal(validReviewStep(s,j),true);}assert.equal(JSON.stringify(j.input),original);assert.equal(validReviewStep({stage:'review',review_indexes:[99999]},j),false);});
test('详细提取或查漏未完成时不提前冻结复核名单，完成后只安装一次',()=>{const j=legacy();j.steps[0].status='pending';assert.equal(installReviewPlan(j),false);assert.equal(j.reviewSnapshot,undefined);j.steps[0].status='done';assert.equal(installReviewPlan(j),true);const plan=JSON.stringify(j.steps);assert.equal(installReviewPlan(j),false);assert.equal(JSON.stringify(j.steps),plan);});
test('小组复核再截断时缩小卡片组，不退回对十页原文重提',()=>{const j=legacy();installReviewPlan(j);const s=j.steps.find(s=>s.review_indexes?.length>1);s.status='failed';s.failure={code:'output_truncated'};const children=splitFailedStep(s,j.input);assert.equal(children.length,2);assert.deepEqual(children.flatMap(s=>s.review_indexes),s.review_indexes);assert.ok(children.every(s=>s.target_ids.length===0));});
test('最终复核不得增删或改写事实，合法问题清单可保留',()=>{const j=legacy();installReviewPlan(j);const request=buildStepInput(j,j.steps.findIndex(s=>s.review_indexes));const raw=empty();raw.facts=[j.result.facts[0]];assert.throws(()=>validateResult(raw,request),/问题清单/);raw.facts=[];raw.decisions=[{}];assert.throws(()=>validateResult(raw,request),/问题清单/);raw.decisions=[];raw.issues=[{type:'needs_context',description:'请核对这一条的条件。',source_block_ids:[request.blocks[0].block_id],affected_titles:[request.context.existing_facts[0].title]}];assert.equal(validateResult(raw,request).issues.length,1);});
test('接口为最终复核使用只读输出 Schema，其他阶段 Schema 不受污染',async()=>{const j=legacy();installReviewPlan(j);const input=buildStepInput(j,j.steps.findIndex(s=>s.review_indexes));const req=new Request('https://keeper.desktop/api/extract',{method:'POST',headers:{origin:'https://keeper.desktop','oai-authenticated-user-id':'review-schema','content-type':'application/json'},body:JSON.stringify(input)});let payload;const r=await extractRequest(req,{AI_PROVIDER:'openai',AI_MODEL:'test',AI_API_KEY:'fake-local'},(_url,options)=>{payload=JSON.parse(options.body);return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(empty())}]}]});});assert.equal(r.status,200);assert.equal(payload.text.format.schema.properties.facts.maxItems,0);assert.equal(payload.text.format.schema.properties.decisions.maxItems,0);assert.ok(payload.text.format.schema.properties.issues.maxItems<=6);assert.equal(schema.properties.facts.maxItems,undefined);});
test('旧失败任务一次手动继续后执行全部小组，成功事实与备份恢复均保持完整',async t=>{const root=await fs.mkdtemp(path.join(os.tmpdir(),'keeper-review-'));let calls=0;const store=await new Store(root).init({version:1,title:'复核恢复',notes:'',blocks:[],facts:[],revision:0,sourceName:'test.txt'}),j=legacy();j.projectId=(await store.list())[0].id;await atomicWrite(path.join(root,'extraction-jobs',j.id+'.json'),JSON.stringify(j));const before=JSON.stringify(j.result.facts),jobs=await new ExtractionJobs({root,prepare:async()=>async input=>{calls++;assert.equal(input.context.review_only,true);assert.ok(input.context.existing_facts.length<=6);return {result:empty()};}}).init();t.after(async()=>{await jobs.shutdown();await fs.rm(root,{recursive:true,force:true});});assert.equal(calls,0);await jobs.resume(j.id);for(let i=0;i<1000&&jobs.get(j.id).status!=='completed';i++)await new Promise(r=>setTimeout(r,5));assert.equal(jobs.get(j.id).status,'completed');assert.equal(JSON.stringify(jobs.get(j.id).result.facts),before);assert.equal(calls,jobs.get(j.id).steps.filter(s=>s.review_indexes).length);const restored=await store.importBackup(await store.backup(j.projectId)),copy=await new ExtractionJobs({root,prepare:()=>{throw Error('不可自动续跑');}}).init(),restoredJob=copy.list().find(s=>s.projectId===restored._projectId);assert.ok(restoredJob);assert.equal(copy.get(restoredJob.id).reviewSnapshot.length,119);assert.ok(copy.get(restoredJob.id).steps.filter(s=>s.review_indexes).every(s=>validReviewStep(s,copy.get(restoredJob.id))));await copy.shutdown();});
test('人物审计删除同义复述，保留不同触发条件、属性、各处引文与原始批次',async()=>{
 const old=legacy(),[first,second]=old.input.blocks;
 const firstBody='身份：他是四十二岁的养猪农。身份：他是四十二岁的养猪农。调查员不信任他时，他会带路。';
 const secondBody='职业：他今年四十二岁，是一名养猪农。调查员信任他时，他会带路。若第二次看到光，他会偷车。此卡仅作目标相关身份备注，详细内容待后续批次。';
 const person=(text,block,stats=[])=>({category:'npc',title:'农夫',entity_name:'农夫',text,stats,nature:'source',sources:[{block_id:block.block_id,quote:block.text.slice(0,20)}]});
 const stat={section:'属性',label:'年龄',value:'42',source_block_ids:[second.block_id]};
 const rawFacts=[person(firstBody,first),person(secondBody,second,[stat])];
 const job={...old,policyVersion:POLICY_VERSION,steps:[
   {stage:'detail',status:'done',target_ids:[first.block_id],result:{...empty(),facts:[rawFacts[0]]}},
   {stage:'audit',status:'done',target_ids:[second.block_id],result:{...empty(),facts:[rawFacts[1]]}},
   {stage:'review',status:'pending',target_ids:[]}
 ]};
 assert.equal(installReviewPlan(job),true);
 const index=job.steps.findIndex(step=>step.review_indexes);
 const input=buildStepInput(job,index),[audit]=input.context.character_audit;
 assert.equal(input.context.review_only,true);
 assert.ok(!job.reviewSnapshot[0].character_text.includes('后续批次'));
 const find=value=>audit.segments.find(part=>part.text.includes(value)).id;
 const remove=find('他是四十二岁'),keep=find('他今年四十二岁');
 const result={...empty(),duplicate_segments:[
   {card_index:audit.card_index,remove,keep:[keep]},
   {card_index:audit.card_index,remove:find('不信任'),keep:[find('调查员信任')]},
   {card_index:audit.card_index,remove:find('第二次'),keep:[keep]},
   {card_index:999,remove,keep:[keep]}
 ]};
 let sent;
 const request=new Request('https://keeper.desktop/api/extract',{method:'POST',headers:{origin:'https://keeper.desktop','oai-authenticated-user-id':'character-audit','content-type':'application/json'},body:JSON.stringify(input)});
 const response=await extractRequest(request,{AI_PROVIDER:'deepseek',AI_MODEL:'test',AI_API_KEY:'fake-local'},async(_url,options)=>{
   sent=JSON.parse(options.body);
   return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}]});
 });
 assert.equal(response.status,200);
 assert.match(sent.messages[0].content,/人物卡重复审计/);
 const validated=validateResult((await response.json()).result,input);
 assert.deepEqual(validated.duplicate_segments,[{card_index:audit.card_index,remove,keep:[keep]}]);
 job.steps[index].result=validated;job.steps[index].status='done';
 const [card]=mergeResults(job).facts;
 assert.equal(card.title,'农夫');
 assert.equal((card.text.match(/养猪农/g)||[]).length,1);
 assert.match(card.text,/不信任/);assert.match(card.text,/第二次/);
 assert.deepEqual(card.stats,[stat]);assert.equal(card.sources.length,2);
 assert.deepEqual(rawFacts.map(f=>f.text),[firstBody,secondBody]);
 assert.match(mergeResults({...job,policyVersion:3}).facts[0].text,/后续批次/);
 assert.equal(schema.properties.duplicate_segments,undefined);
});
