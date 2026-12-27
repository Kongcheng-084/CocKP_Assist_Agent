import {addDraft,importedIndices} from './ai-core.mjs';
import {normalizeBlocks} from './extraction-plan.mjs';

export function textBlocks(state){
  return state.blocks.filter(b=>b.sourceKind!=='ai-quote'&&!b.sourceStale).map((b,i)=>({
    block_id:b.id,text:b.text,section_title:b.title,pdf_page:b.page||null,number:i+1,
    parse_status:b.sourceKind==='excerpt-summary'?'summary':'text',revision:0
  }));
}

// Only the final, audited output can enter the wall. Source changes invalidate
// the affected cards, not the entire run. Never replay historical jobs on boot.
export function addCompletedRun(state,run,blocks){
  if(run.status!=='completed'||!run.result||run.projectId!==state._projectId||
    (run.documentId||null)!==(state.pdf?.id||null)||state.sourceName!==run.sourceName)
    throw Error('原文或项目已变化，无法自动加入事实墙。');
  const previous=state.aiGroups?.find(g=>g.id===run.id);
  if(previous)return previous.wall||{added:0,stale:0};
  const present=new Map(normalizeBlocks(blocks).map(b=>[b.block_id,b]));
  const input=new Map(run.input.blocks.map(b=>[b.block_id,b]));
  const selected=[];
  for(const [i,f] of run.result.facts.entries()){
    if(f.sources.length&&f.sources.every(ref=>{
      const a=input.get(ref.block_id),b=present.get(ref.block_id);
      return a&&b&&a.text===b.text&&(a.revision??0)===(b.revision??0);
    }))selected.push(i);
  }
  const {added}=addDraft(state,run,selected);
  const wall={added,stale:run.result.facts.length-selected.length};
  (state.aiGroups??=[]).push({id:run.id,at:run.at,model:run.model,providerName:run.providerName,wall});
  (state.aiImports??={})[run.id]=importedIndices(state,run);
  state.updatedAt=new Date().toISOString();
  return wall;
}

// Transfer a newly created record only once. Do not resurrect cards that a KP
// edited or deleted, change their current view, or replace unrelated drafts.
export function copyNewRecords(state,source,ids){
  if(!source||state._projectId!==source._projectId||state.sourceName!==source.sourceName||
    state.pdf?.id!==source.pdf?.id)return false;
  const known=new Set([...(state.aiGroups||[]).map(g=>g.id),...state.facts.map(f=>f.aiRunId)]);
  const groups=(source.aiGroups||[]).filter(g=>g.wall&&!known.has(g.id)&&ids.has(g.id));
  if(!groups.length)return false;
  const wanted=new Set(groups.map(g=>g.id)),facts=source.facts.filter(f=>wanted.has(f.aiRunId));
  const refs=new Set(facts.flatMap(f=>f.sources)),existing=new Set(state.blocks.map(b=>b.id));
  for(const block of source.blocks)if(refs.has(block.id)&&!existing.has(block.id))state.blocks.push(structuredClone(block));
  state.facts.push(...structuredClone(facts));
  (state.aiGroups??=[]).push(...structuredClone(groups));
  for(const group of groups)(state.aiImports??={})[group.id]=structuredClone(source.aiImports?.[group.id]||[]);
  state.revision=Math.max(state.revision||0,source.revision||0);
  return true;
}
