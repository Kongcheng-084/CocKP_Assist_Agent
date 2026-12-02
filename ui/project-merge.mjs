// Merge logical units, then use the server's existing atomic revision-checked project write.
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const transient=new Set(['view','wall','filter','pendingOnly','characterFilter','activeExtractionId','step']);
const special=new Set(['facts','descriptions','updatedAt','revision','_editTrail',...transient]);
function entries(state){
  const units=new Map();
  for(const [key,value] of Object.entries(state)){
    if(!special.has(key))units.set('field:'+key,value);
  }
  for(const desc of state.descriptions||[])units.set('description:'+desc.id,desc);
  const ids=new Set();
  for(const fact of state.facts){
    if(ids.has(fact.id)){units.set('collection:facts',state.facts);return units;}
    ids.add(fact.id);
  }
  for(const fact of state.facts)units.set('card:'+fact.id,fact);
  return units;
}
function combineTrail(...states){
  const records=new Map();
  for(const state of states)for(const row of state?._editTrail||[])records.set(row.id,row);
  return [...records.values()];
}
export function stamp(previous,state,source,at=new Date().toISOString()){
  if(!previous||previous._projectId!==state._projectId)return;
  const before=entries(previous),after=entries(state);
  const keys=[...new Set([...before.keys(),...after.keys()])].filter(k=>!equal(before.get(k),after.get(k)));
  if(keys.length)state._editTrail=[...(state._editTrail||[]),{id:crypto.randomUUID(),at,source,keys}];
  return keys.length;
}
export function modified(state,key){
  return (state?._editTrail||[]).findLast(row=>row.keys.includes(key))?.at;
}
export function merge(base,mine,cloud,choices=new Map()){
  if(!base||[base,mine,cloud].some(s=>entries(s).has('collection:facts'))){
    const conflicts=equal(mine,cloud)||choices.has('project')?[]:[{key:'project',mine,cloud}];
    return {state:choices.get('project')==='cloud'?cloud:mine,conflicts};
  }
  const a=entries(base),b=entries(mine),c=entries(cloud),conflicts=[];
  const state={...cloud,facts:[],_editTrail:combineTrail(cloud,mine)};
  if(mine.descriptions||cloud.descriptions||base.descriptions)state.descriptions=[];
  for(const key of transient)if(Object.hasOwn(mine,key))state[key]=mine[key];
  // Keep the established display order. Locally added cards follow the existing cards.
  for(const key of new Set([...c.keys(),...b.keys(),...a.keys()])){
    const before=a.get(key),local=b.get(key),remote=c.get(key);
    let value=remote;
    if(!equal(local,before)&&!equal(local,remote)){
      if(equal(remote,before)||choices.get(key)==='mine')value=local;
      else if(!choices.has(key))conflicts.push({key,mine:local,cloud:remote});
    }
    if(key.startsWith('card:')){if(value!==undefined)state.facts.push(value);}
    else if(key.startsWith('description:')){if(value!==undefined)state.descriptions.push(value);}
    else if(value===undefined)delete state[key.slice(6)];
    else Object.defineProperty(state,key.slice(6),{value,enumerable:true,configurable:true,writable:true});
  }
  state.updatedAt=mine.updatedAt;
  state.revision=Math.max(mine.revision||0,cloud.revision||0);
  return {state,conflicts};
}
// Also replay edits made while an earlier save was in flight.
export function replay(sent,working,saved){
  if(equal(working,sent))return structuredClone(saved);
  const plan=merge(sent,working,saved);
  return merge(sent,working,saved,new Map(plan.conflicts.map(c=>[c.key,'mine']))).state;
}
export async function saveMerged({base,state,revision,read,write,choose}){
  let candidate=state;
  for(let attempt=0;attempt<8;attempt++){
    try{return {...await write(candidate,revision),state:candidate};}
    catch(error){if(error.code!=='CONFLICT')throw error;}
    const fresh=await read();
    if(equal(fresh.state,candidate))return fresh;
    const plan=merge(base,candidate,fresh.state);
    if(plan.conflicts.length){
      const choices=await choose(plan.conflicts,candidate,fresh.state);
      if(!choices||plan.conflicts.some(c=>!choices.has(c.key)))throw Object.assign(Error('修改仍在本机，等待选择冲突版本。'),{code:'MERGE_PENDING'});
      const resolved=merge(base,candidate,fresh.state,choices).state;
      candidate={...resolved,_editTrail:[...combineTrail(fresh.state,candidate),{id:crypto.randomUUID(),at:new Date().toISOString(),source:'resolve',keys:[...choices.keys()]}]};
    }else candidate=plan.state;
    base=fresh.state;revision=fresh.revision;
  }
  throw Error('其他设备正在连续保存，请稍后重试。');
}
