const productionNote=/^(?:(?:本批|本次提取|在本批)(?:目标(?:块|原文)?|原文)?(?:仅给出姓名标题|未提供[^。！？；;，,：:]{1,58}(?:资料|细节|信息))|(?:此卡|本卡)仅作[^。！？；;，,]{0,30}身份备注(?:[，,]详细内容待后续批次)?)[。！？]?$/u;
const heading=/^(?:【[^】]{1,18}】|(?:身份(?:与.{1,8})?|外貌|性格(?:与扮演)?|行动|经历与互动|当前(?:处境|状态)|状态|关系|动机|所知|扮演要点)\s*[:：])\s*/u;
const normalize=value=>value.normalize('NFKC').replace(heading,'').replace(/\s+/gu,'').replace(/[。.!?]+$/u,'');

export function characterSegments(text){
  return Array.from(text.matchAll(/[^\r\n。！？]+[。！？]*|[。！？]+/gu))
    .filter(match=>match[0].trim())
    .map((match,index)=>({id:index+1,text:match[0].trim(),start:match.index,end:match.index+match[0].length}));
}

function removeSegments(text,segments,removed){
  if(!removed.size)return text;
  const pieces=[];
  let cursor=0;
  for(const part of segments){
    if(!removed.has(part.id))continue;
    pieces.push(text.slice(cursor,part.start));
    cursor=part.end;
  }
  pieces.push(text.slice(cursor));
  return pieces.join('').replace(/\n[ \t]+\n/g,'\n\n').replace(/\n{3,}/g,'\n\n').trim()||text;
}

export function cleanCharacterText(text){
  const segments=characterSegments(text),seen=new Set(),removed=new Set();
  for(const segment of segments){
    const content=segment.text.replace(heading,'');
    const key=normalize(segment.text);
    if(productionNote.test(content)||key.length>=8&&seen.has(key))removed.add(segment.id);
    if(key.length>=8)seen.add(key);
  }
  return removeSegments(text,segments,removed);
}

export function auditSegments(text,budget){
  const parts=characterSegments(text),chosen=new Map();
  let left=0,right=parts.length-1,used=0,front=true;
  const cost=part=>Math.ceil(new TextEncoder().encode(part.text).length/2)+18;
  function include(...items){
    const missing=items.filter(item=>!chosen.has(item.id));
    const needed=missing.reduce((sum,part)=>sum+cost(part),0);
    if(used+needed>budget)return;
    for(const part of missing)chosen.set(part.id,{id:part.id,text:part.text});
    used+=needed;
  }
  // Put likely repeated passages together when the card exceeds the context budget.
  if(parts.reduce((sum,part)=>sum+cost(part),0)>budget){
    const compared=parts.length>96?[...parts.slice(0,48),...parts.slice(-48)]:parts;
    for(let last=compared.length-1;last>0;last--){
      if(budget-used<40)break;
      const part=compared[last];
      for(let first=0;first<last;first++){
        const other=compared[first];
        if(safeDuplicate(part.text,[other.text])||safeDuplicate(other.text,[part.text]))include(part,other);
      }
    }
  }
  while(left<=right){
    const part=front?parts[left++]:parts[right--];
    front=!front;
    include(part);
  }
  return [...chosen.values()].sort((a,b)=>a.id-b.id);
}

const guardWords=/\d+(?:d\d+|\.\d+)?%?|[零〇一二三四五六七八九十百千万两]+(?=岁|点|回合|轮|小时|分钟|人|英里|米|枚|秒|次)|只有|除非|至少|至多|如果|若|否则|成功|失败|第二次|首次|之后|之前|真相|谎称|声称|怀疑|可能|未|不|无/gu;
function safeDuplicate(removed,retained){
  const a=normalize(removed),b=retained.map(normalize).join(' ');
  const terms=value=>Array.from(value.normalize('NFKC').toLowerCase().matchAll(guardWords),([term])=>term);
  const retainedTerms=new Set(retained.flatMap(terms));
  if(a.length<8||terms(removed).some(term=>!retainedTerms.has(term)))return false;
  if(b.includes(a))return true;
  // A semantic suggestion still needs textual overlap with what survives.
  let matching=0;
  for(let i=0;i<a.length-1;i++)if(b.includes(a.slice(i,i+2)))matching++;
  return matching/(a.length-1)>=.32;
}

export function validateCharacterAudit(proposals,audit){
  if(!Array.isArray(proposals)||!Array.isArray(audit))return [];
  const cards=new Map(audit.filter(card=>Number.isInteger(card?.card_index)&&Array.isArray(card.segments))
    .map(card=>[card.card_index,new Map(card.segments.filter(part=>Number.isInteger(part?.id)&&typeof part.text==='string').map(part=>[part.id,part.text]))]));
  return proposals.slice(0,24).filter(proposal=>{
    if(!proposal||!Number.isInteger(proposal.card_index)||!Number.isInteger(proposal.remove)||
       !Array.isArray(proposal.keep)||proposal.keep.length<1||proposal.keep.length>6||new Set(proposal.keep).size!==proposal.keep.length)return false;
    const parts=cards.get(proposal.card_index),removed=parts?.get(proposal.remove);
    return !!removed&&proposal.keep.every(id=>Number.isInteger(id)&&id!==proposal.remove&&parts.has(id))&&safeDuplicate(removed,proposal.keep.map(id=>parts.get(id)));
  }).map(({card_index,remove,keep})=>({card_index,remove,keep}));
}

export function applyCharacterAudit(text,proposals){
  const segments=characterSegments(text);
  const validated=validateCharacterAudit(proposals,[{card_index:proposals[0]?.card_index,segments}]);
  const retain=new Set(validated.flatMap(proposal=>proposal.keep));
  const removed=new Set(validated.map(proposal=>proposal.remove).filter(id=>!retain.has(id)));
  return removeSegments(text,segments,removed);
}
