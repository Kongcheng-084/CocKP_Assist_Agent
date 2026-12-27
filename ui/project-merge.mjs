// Merge logical units, then use the server's existing atomic revision-checked project write.
function equal(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&equal(a[key],b[key]));
}
const transient=new Set(['view','wall','filter','pendingOnly','characterFilter','activeExtractionId','step']);
const special=new Set(['facts','descriptions','imageMaterials','updatedAt','revision','_editTrail',...transient]);
function entries(state){
  const units=new Map();
  for(const [key,value] of Object.entries(state)){
    if(!special.has(key))units.set('field:'+key,value);
  }
  for(const desc of state.descriptions||[])units.set('description:'+desc.id,desc);
  for(const material of state.imageMaterials||[])units.set('material:'+material.id,material);
  const ids=new Set();
  for(const fact of state.facts){
    if(ids.has(fact.id)){units.set('collection:facts',state.facts);return units;}
    ids.add(fact.id);
  }
  for(const fact of state.facts){
    // Ignore retired flags in comparisons, including deletes vs. an old client's status edit.
    if(!Object.hasOwn(fact,'approved'))units.set('card:'+fact.id,fact);
    else {
      const {approved,...card}=fact;
      if(!approved&&card.playerApproved)card.playerApproved=false;
      units.set('card:'+card.id,card);
    }
  }
  return units;
}
function combineTrail(...states){
  const records=new Map();
  for(const state of states)for(const row of state?._editTrail||[]){
    const previous=records.get(row.id);
    records.set(row.id,previous?{...row,keys:[...new Set([...previous.keys,...row.keys])]}:row);
  }
  return [...records.values()];
}
const editableFields=['title','text','layer'];
const reviewFields=['playerApproved'];
const separateFields=new Set(['id',...editableFields,...reviewFields]);

function splitCard(card){
  return {
    title:card.title,
    text:card.text,
    layer:card.layer,
    details:Object.fromEntries(Object.entries(card).filter(([field])=>!separateFields.has(field))),
    review:Object.fromEntries(reviewFields.filter(field=>Object.hasOwn(card,field)).map(field=>[field,card[field]]))
  };
}

// Detect one contiguous edit on each side. Separate lines can merge without guessing.
function combineLines(before,mine,cloud){
  if([before,mine,cloud].some(text=>typeof text!=='string'))return;
  const original=before.split('\n');
  function changed(text){
    const lines=text.split('\n');
    let first=0,end=original.length,last=lines.length;
    while(first<Math.min(end,last)&&original[first]===lines[first])first++;
    while(end>first&&last>first&&original[end-1]===lines[last-1]){end--;last--;}
    return {first,end,lines:lines.slice(first,last)};
  }
  const [left,right]=[changed(mine),changed(cloud)].sort((a,b)=>a.first-b.first);
  if(left.end<=right.first&&left.first!==right.first){
    return [...original.slice(0,left.first),...left.lines,...original.slice(left.end,right.first),
      ...right.lines,...original.slice(right.end)].join('\n');
  }
}

function pick(key,before,mine,cloud,choices,conflicts,context={}){
  if(equal(mine,before)||equal(mine,cloud))return cloud;
  if(equal(cloud,before))return mine;
  const combined=context.editable?combineLines(before,mine,cloud):undefined;
  if(combined!==undefined&&(!context.maxLength||combined.length<=context.maxLength))return combined;
  const choice=choices.get(key);
  if(choice==='mine')return mine;
  if(choice==='cloud')return cloud;
  if(choice?.copy&&context.canCopy)return undefined;
  if(context.editable&&typeof choice?.value==='string')return choice.value;
  conflicts.push({key,before,mine,cloud,...context});
  return cloud;
}

function mergeCard(key,before,mine,cloud,choices,conflicts){
  if(!before||!mine||!cloud||equal(mine,before)||equal(cloud,before)||equal(mine,cloud)){
    return pick(key,before,mine,cloud,choices,conflicts,{canCopy:!!before&&Boolean(mine)!==Boolean(cloud)});
  }
  const original=splitCard(before),local=splitCard(mine),remote=splitCard(cloud);
  const merged={};
  for(const field of [...editableFields,'details','review']){
    merged[field]=pick(key+':'+field,original[field],local[field],remote[field],choices,conflicts,{
      parentKey:key,cardTitle:mine.title||cloud.title,field,editable:field==='text',maxLength:field==='text'?15000:undefined
    });
  }
  const reviewed=['title','text','details'];
  const approvalApplies=[local,remote].some(side=>
    equal(side.review,merged.review)&&reviewed.every(field=>equal(side[field],merged[field])));
  if(!approvalApplies&&Object.keys(merged.review).length)merged.review={playerApproved:false};
  const result={id:cloud.id,...merged.details,...merged.review};
  for(const field of editableFields)if(merged[field]!==undefined)result[field]=merged[field];
  return result;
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
    const conflicts=equal(mine,cloud)||choices.has('project')?[]:[{key:'project',before:base,mine,cloud}];
    return {state:choices.get('project')==='cloud'?cloud:mine,conflicts};
  }
  const a=entries(base),b=entries(mine),c=entries(cloud),conflicts=[],copies=[];
  let state={...cloud,facts:[],_editTrail:combineTrail(cloud,mine)};
  if(mine.descriptions||cloud.descriptions||base.descriptions)state.descriptions=[];
  if(mine.imageMaterials||cloud.imageMaterials||base.imageMaterials)state.imageMaterials=[];
  for(const key of transient)if(Object.hasOwn(mine,key))state[key]=mine[key];
  // Keep the established display order. Locally added cards follow the existing cards.
  for(const key of new Set([...c.keys(),...b.keys(),...a.keys()])){
    const before=a.get(key),local=b.get(key),remote=c.get(key);
    const isCard=key.startsWith('card:')||key.startsWith('description:');
    const value=isCard
      ? mergeCard(key,before,local,remote,choices,conflicts)
      : pick(key,before,local,remote,choices,conflicts,key==='field:notes'?{editable:true}:undefined);
    const copy=choices.get(key)?.copy;
    if(copy&&before&&Boolean(local)!==Boolean(remote))copies.push([key,{...(local||remote),id:copy}]);
    if(key.startsWith('card:')){if(value!==undefined)state.facts.push(value);}
    else if(key.startsWith('description:')){if(value!==undefined)state.descriptions.push(value);}
    else if(key.startsWith('material:')){if(value!==undefined)state.imageMaterials.push(value);}
    else if(value===undefined)delete state[key.slice(6)];
    else Object.defineProperty(state,key.slice(6),{value,enumerable:true,configurable:true,writable:true});
  }
  for(const [key,copy] of copies){
    if(key.startsWith('card:'))state.facts.push({...copy,playerApproved:false});
    if(key.startsWith('description:'))state.descriptions.push(copy);
  }
  const known=new Set([...orphanedNodes(mine),...orphanedNodes(cloud)].map(node=>node.nodeKey));
  const newOrphans=orphanedNodes(state).filter(node=>!known.has(node.nodeKey));
  if(newOrphans.length){
    const key='related:map-cards';
    const units=['field:maps',...new Set(newOrphans.map(node=>node.cardKey))];
    const summarize=branch=>{
      const values=entries(branch);
      return Object.fromEntries(units.slice(1).map(unit=>[values.get(unit)?.title||unit,values.has(unit)?'保留这张卡片':'这张卡片不存在']).concat([
        ['场景地图',Object.values(branch.maps||{}).flatMap(group=>group.items.map(map=>map.name)).join('、')||'没有地图']
      ]));
    };
    const snapshots=Object.fromEntries([['mine',mine],['cloud',cloud],['before',base]].map(([side,branch])=>{
      const values=entries(branch);
      return [side,Object.fromEntries(units.map(unit=>[unit,values.get(unit)??null]))];
    }));
    for(let i=conflicts.length-1;i>=0;i--)if(units.includes(conflicts[i].parentKey||conflicts[i].key))conflicts.splice(i,1);
    if(!choices.has(key))conflicts.push({key,units,label:'地图标记与关联卡片',mine:summarize(mine),cloud:summarize(cloud),before:summarize(base),snapshots});
    state=overlay(state,choices.get(key)==='mine'?mine:cloud,units);
  }
  const stale=new Set(state.blocks?.filter(block=>block.sourceStale).map(block=>block.id));
  state.facts=state.facts.map(card=>card.playerApproved&&card.sources?.some(id=>stale.has(id))?
    {...card,playerApproved:false}:card);
  state.updatedAt=mine.updatedAt;
  state.revision=Math.max(mine.revision||0,cloud.revision||0);
  return {state,conflicts};
}
function orphanedNodes(state){
  const facts=new Map(state.facts.map(card=>[card.id,card.aiRunId||'manual']));
  const descriptions=new Set((state.descriptions||[]).map(card=>card.id));
  const result=[];
  for(const [groupId,group] of Object.entries(state.maps||{}))for(const map of group.items)for(const node of map.nodes){
    if(node.sourceType==='description'?descriptions.has(node.factId):facts.get(node.factId)===groupId)continue;
    result.push({nodeKey:JSON.stringify([groupId,map.id,node.id,node.factId]),cardKey:(node.sourceType==='description'?'description:':'card:')+node.factId});
  }
  return result;
}

// Also replay edits made while an earlier save was in flight.
export function replay(sent,working,saved){
  if(equal(working,sent))return structuredClone(saved);
  const plan=merge(sent,working,saved);
  return merge(sent,working,saved,new Map(plan.conflicts.map(c=>[c.key,'mine']))).state;
}
const relatedFields=new Set(['maps','wallOrders','pdf','blocks','aiGroups','aiRuns','packs','pack','legacyPack','_pdfScope']);
const collectionUnit=key=>key.startsWith('card:')||key.startsWith('description:')||key.startsWith('material:');
const linkedUnit=key=>collectionUnit(key)||relatedFields.has(key.slice(6));

function overlay(target,source,units){
  const result={...target};
  const values=entries(source);
  for(const key of units){
    if(collectionUnit(key))continue;
    const field=key.slice(6);
    if(values.has(key))Object.defineProperty(result,field,{value:values.get(key),enumerable:true,configurable:true,writable:true});
    else delete result[field];
  }
  for(const [field,prefix] of [['facts','card:'],['descriptions','description:'],['imageMaterials','material:']]){
    const affected=units.filter(key=>key.startsWith(prefix));
    if(!affected.length)continue;
    const cards=new Map((target[field]||[]).map(card=>[prefix+card.id,card]));
    for(const key of affected){
      if(values.has(key))cards.set(key,values.get(key));
      else cards.delete(key);
    }
    result[field]=[...cards.values()];
  }
  return result;
}

function deferredPlan(base,mine,remote,plan,holdRelated){
  if(!base||plan.conflicts.some(item=>item.key==='project'))return;
  const original=entries(base),local=entries(mine),cloud=entries(remote),merged=entries(plan.state);
  const changed=[...new Set([...original.keys(),...local.keys()])].filter(key=>!equal(original.get(key),local.get(key)));
  const held=new Set(plan.conflicts.flatMap(item=>item.units||[item.parentKey||item.key]));
  const structural=[...relatedFields].some(field=>{
    const key='field:'+field;
    return !equal(original.get(key),local.get(key))||!equal(original.get(key),cloud.get(key));
  });
  if(holdRelated||structural&&[...held].some(linkedUnit)){
    for(const key of changed.filter(linkedUnit))held.add(key);
  }
  const safe=changed.filter(key=>!held.has(key)&&!equal(merged.get(key),cloud.get(key)));
  return {held:[...held],safe};
}

export async function saveMerged({base,state,revision,read,write,choose,compareFirst=false,holdRelated=false}){
  let candidate=state,compare=compareFirst||holdRelated,postponed=false;
  for(let attempt=0;attempt<8;attempt++){
    if(!compare){
      try{return {...await write(candidate,revision),state:candidate};}
      catch(error){if(error.code!=='CONFLICT')throw error;}
    }
    compare=false;
    const fresh=await read();
    if(equal(fresh.state,candidate))return fresh;
    const plan=merge(base,candidate,fresh.state);
    if(plan.conflicts.length||holdRelated){
      const choices=!postponed&&!holdRelated&&await choose(plan.conflicts,candidate,fresh.state);
      if(!choices||plan.conflicts.some(c=>!choices.has(c.key))){
        const deferred=deferredPlan(base,candidate,fresh.state,plan,holdRelated);
        if(deferred&&!deferred.held.length&&!deferred.safe.length)return fresh;
        const count=plan.conflicts.length||deferred?.held.length||1;
        if(!deferred?.safe.length){
          return {state:candidate,base,revision,deferred:count,partial:false};
        }
        const saved=overlay(fresh.state,plan.state,deferred.safe);
        saved.updatedAt=new Date().toISOString();
        saved.revision=Math.max(fresh.state.revision||0,candidate.revision||0);
        saved._editTrail=combineTrail(fresh.state,{
          _editTrail:(candidate._editTrail||[]).map(row=>({...row,keys:row.keys.filter(key=>deferred.safe.includes(key))})).filter(row=>row.keys.length)
        });
        let result;
        try{result=await write(saved,fresh.revision);}
        catch(error){
          if(error.code!=='CONFLICT')throw error;
          postponed=true;compare=true;continue;
        }
        if(!deferred.held.length)return {...result,state:saved};
        const pending=overlay(saved,candidate,deferred.held);
        pending._editTrail=combineTrail(saved,candidate);
        return {...result,state:pending,base:overlay(saved,base,deferred.held),deferred:count,partial:true};
      }
      const resolved=merge(base,candidate,fresh.state,choices).state;
      candidate={...resolved,_editTrail:[...combineTrail(fresh.state,candidate),{id:crypto.randomUUID(),at:new Date().toISOString(),source:'resolve',keys:[...new Set(plan.conflicts.flatMap(item=>item.units||[item.parentKey||item.key]))]}]};
    }else candidate=plan.state;
    base=fresh.state;revision=fresh.revision;
  }
  throw Error('其他设备正在连续保存，请稍后重试。');
}

export async function saveMergedPage({value,base,revision,read,write,choose}){
  for(let attempt=0;attempt<8;attempt++){
    const fresh=await read();
    if(equal(fresh.value,value))return fresh;
    let next=value;
    if(fresh.revision!==revision&&fresh.value){
      const key='page:'+value.page;
      const automatic=base&&combineLines(base.text,value.text,fresh.value.text);
      if(typeof automatic==='string'&&automatic.length<=500000&&value.status!=='ignored'&&fresh.value.status!=='ignored'&&automatic.trim()){
        next={...value,text:automatic};
      }else{
        const options=await choose([{key,before:base,mine:value,cloud:fresh.value,editable:true,editText:true,field:'text',maxLength:500000}]);
        const picked=options?.get(key);
        if(!picked)return {deferred:1};
        if(picked==='cloud')return fresh;
        if(picked!=='mine')next={...value,text:picked.value};
      }
      next={...next,revision:Math.max(value.revision||0,fresh.value.revision||0)+1,_modifiedAt:new Date().toISOString()};
      if(next.text!==value.text)Object.assign(next,{status:'corrected',method:'manual',error:null});
    }
    try{return {...await write(next,fresh.revision),value:next};}
    catch(error){if(error.code!=='PAGE_CONFLICT')throw error;}
  }
  throw Object.assign(Error('此页正在被其他设备编辑，请稍后重试保存。'),{code:'PAGE_CONFLICT'});
}
