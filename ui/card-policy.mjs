import './character-data.js';
import {cleanCharacterText} from './character-audit.mjs';
const Characters=globalThis.KeeperCharacters;
export const POLICY_VERSION=4;
export const cardInstructions=`
【选取标准】这是给 KP 运行整部模组的完整可用资料。先保证人物、幕后事实、威胁机制、关键线索、空间和结局条件不遗漏，再按同一实体与同一主题合卡去重；精简的是重复和装饰，不是可玩内容。没有卡片数量目标或上限，不为少卡而漏项。角色、怪物和数值附录与正文同样重要；正文中只有一小段、只在失败分支出现或可选出场，也不能直接省略。
【truth 核心真相】完整提取 KP 需要掌握的幕后事实：事件成因与前史、真实身份与身体/意识关系、阵营计划与动机、关键人物遭遇、威胁来源与运作/传播/解除机制、关键误解、计划失败后的变化、不同解法及结局条件。每个独立因果或裁定主题均可成卡，不限定真相条数，不把几项独立机制压成一句概述。外形、普通道具、扮演建议和装饰不另列真相；但某道具或遭遇若决定威胁机制、现实变化、身份揭露或结局，其因果不能因属于道具/局部事件而被删去。具体获得方式归线索或场景。selection_reason 用一句话说明其对主事件或结局的必要性，不以“原文提到”作为理由。
【npc 人物】以身份为单位整理，同一次提取中，同一人物最终只生成一张人物卡。每批先把本批属于同一人的资料汇集起来，再输出一个 npc 条目。title 和 entity_name 都只填同一个规范人物名，两者逐字一致。身份与外貌、性格特质、动机与关系、扮演要点、所知与隐瞒、透露条件和关键互动作为 text 内的小节，属性、技能与战斗数据写入同卡 stats。只填写原文明示且有备团价值的部分，不要求凑齐小节。比如“迪莉亚的形象与特质”和“迪莉亚的扮演要点”要放进 title=迪莉亚、entity_name=迪莉亚 的同一张卡，两处出处都保留。
【人物跨批归并】在 context.global_facts 和 context.existing_facts 中寻找原文明示为同一人的记录。后续批次有新增资料时，只补本批有原文依据的段落、数值和引文，title 和 entity_name 继续使用已有的规范名，供汇总进同一卡。姓名、原文确认的别名或称号、不同出场阶段与立场变化都归同一身份；别名和变化条件写入正文。无法确认同一身份时分别保留。群体、不具名的不同个体、独立怪物或敌人数值模板以及共用身体的不同意识仍分别整理。
【人物正文去重自查】提交人物卡之前，对照正文、stats 和已有卡资料逐项检查。身份、职业、外貌、性格、关系、经历和触发条件若表达的是同一件事，只在最适合的小节写一次；同一经历来自不同页时合并出处。数值表已有的属性、技能和伤害骰留在 stats，正文提到它们时须有独立的场景规则或触发条件。比较同义改写，保留最完整且有出处的表达，保留时间、状态、否定、视角、成功失败、不同分支及所有独有信息。不要把“本批未提供”“此卡仅作备注”“待后续批次”等提取工作过程写进卡片。背景索引或前批节选只提供局部信息，不能因只有同名标题就跳过本批原文明示的有效内容。
【人物覆盖】尸体的发现归 clue；若死者身份、与其他人的关系或遇害经过关系到剧情，仍为死者保留简档。检查所有承担交谈、救援、交易、调查、战斗、证言或条件分支作用的角色，包括主角、配角、路人职能角色、受害者、敌人、怪物和可选角色。独立怪物/敌人模板各自一张，如标准教团成员和转化者；相同物种的普通个体可共用原文的通用数值模板。
【人物分组与数值】npc 类仍统一存人物卡，character_type 填 enemy（原文明示敌对、攻击、阻挠或敌方怪物/模板）、npc（明确普通或友善互动者）、unknown（立场不足或会变化待判断），不得按邪恶外貌猜测阵营。保留条件下的立场变化。stats 按属性、派生、技能、战斗、能力、其他列表收录原文数值；label 是字段/攻击/技能名，value 直接复制对应数值或连续描述，保留百分比、伤害骰、困难/极难值、攻击次数、装甲、理智损失、法术代价及限定条件，不自行计算。source_block_ids 指向同卡 sources 中能支撑该值的引文；表格跨块分别引用，不能把多个角色相邻栏位的数字拼成一个角色。没有数值填空数组，不编造默认属性。
【scene 场景】必须是调查员能够进入、停留、移动、搜索或互动的空间，以具体场所为单位，一处可活动场所一张卡。title 和 entity_name 用地点名。正文按需要写空间构成、入口/出口/连接、可活动区域、调查对象和触发变化。列车车厢构成、废弃工厂及内部区域是场景；尸体、麻袋、信件、外形描写、单次事件、某人的状态都不是场景。“死去的富兰克林与物品麻袋”是调查对象，应归 clue 并写所在地点，不能因为能被调查就归 scene。不要把一个场所的每件物品拆成场景，也不要把明显独立可探索的地点笼统合并。selection_reason 明确此地点允许调查员进行哪些空间活动；不得虚构可进入性。
【clue 线索】按有调查指向的证据或发现组织，包含必要的位置、发现条件/检定、结果和指向。没有调查意义的普通道具和装饰不单独成卡。尸体与随身物品可按同一次发现合为一张线索卡；若独立证据有不同获得条件和指向，保留区别。
【timeline 时间线】仅保留影响运行的既往关键事件、时间约束、未来触发与先后条件，不把描述性细节都转为时间线。
【统一命名】entity_name 只在 npc、scene 填规范实体名，其余类别填空字符串。selection_reason 在 truth、scene 必须填写，其余可为空。先确定类别和整理单位，再写内容；跨批遇到同一人物/场所时复用 context 中的规范名。每个事实的所有有效信息都要有必要的逐字原文证据，不因合卡丢掉其他页的出处。
【逐段查漏】audit 阶段逐一重读 target_block_ids，结合已有卡片与 validation_gaps，核对每个有作用的人物/敌人/数值模板、每项幕后因果和结局分支是否已覆盖。只补缺失卡片和已有同名卡缺失的段落/数值；不要因为 overview 中提过、已有卡只有名字、前批因引文失败而被拦截，就当作已完整提取。原文查不到的内容列 issues，不从上一版结果编造证据。
【最终核对】仅 review 阶段可填写 decisions；其他阶段填空数组。对 context.existing_facts 中确实不是核心真相、或被误当场景的条目，可按精确的 category + title 提出 omit 或 reclassify 决定，说明理由。普通但必要的人物/场所资料应改到正确类别并填写规范 entity_name；只有确实重复或纯装饰的条目才 omit。不得因为卡片多、角色戏份少、真相超出预期条数而筛除。不要删去关键线索、人物或时间条件。无法确定时保留并列入 issues，不假装已经解决。`;
const normalized=v=>String(v||'').normalize('NFKC').replace(/\s+/g,' ').trim();
const characterSection = '(?:(?:人物|角色)?(?:简介|档案|介绍|设定|背景故事|背景|形象|特质|属性|数值表|数值)|身份|外形|外貌|特征|性格|动机|关系|扮演要点|扮演建议|扮演指南|扮演提示|扮演|对话要点|透露条件|互动要点|技能|战斗数据|战斗能力|战斗)';
const characterSectionList = `${characterSection}(?:\\s*[与和及、/／]\\s*${characterSection})*`;
const characterHeading = new RegExp(`(?:\\s*(?:的|[:：—–-])\\s*${characterSectionList}|\\s*[(（]\\s*${characterSectionList}\\s*[)）])+$`, 'u');

export function characterName(fact) {
 const name = (fact.entity_name || '').trim();
 if (name) return name.replace(characterHeading, '').trim() || name;

 // A named section heading can identify its subject even if the model omitted entity_name.
 const title = (fact.title || '').trim();
 const subject = title.replace(characterHeading, '').trim();
 return subject !== title ? subject : '';
}

export function entityKey(fact) {
 const name = fact.category === 'npc' ? characterName(fact) : fact.category === 'scene' ? fact.entity_name : '';
 return name ? `${fact.category}:${normalized(name)}` : null;
}
export function curateCards(candidates,decisions=[],{characterAudit=false}={}){
 const omitted=[],rejectedDecisions=[],staged=[];
 for(const original of candidates){let f={...original,sources:[...original.sources],stats:[...(original.stats||[])]};const decision=decisions.find(d=>d.category===f.category&&d.title===f.title);
  if(decision&&['truth','scene'].includes(f.category)){
   if(decision.action==='omit'){omitted.push({...f,reason:decision.reason});continue;}
   if(decision.action==='reclassify'&&['npc','scene','clue','timeline'].includes(decision.new_category)&&(!['npc','scene'].includes(decision.new_category)||decision.entity_name))f={...f,category:decision.new_category,entity_name:decision.entity_name||'',selection_reason:decision.reason};
   else rejectedDecisions.push(decision);
  }
  if(f.category==='npc')f.entity_name=characterName(f);
  if(entityKey(f))f.title=f.entity_name.trim();staged.push(f);
 }
 const facts=[],indices=new Map(),seen=new Map(),issues=[];
 for(const f of staged){const key=entityKey(f)||(f.category==='truth'?'truth:'+normalized(f.title):null),exact=JSON.stringify([f.category,f.title,f.text]);if(!key&&seen.has(exact)){const target=facts[seen.get(exact)];target.sources=[...new Map([...target.sources,...f.sources].map(s=>[JSON.stringify([s.block_id,s.quote]),s])).values()];target.stats=Characters.mergeStats(target.stats,f.stats);if(f.reviewedByKeeper)target.reviewedByKeeper=true;continue;}
  if(key&&indices.has(key)){const target=facts[indices.get(key)];const paragraphs=new Set(target.text.split(/\n\s*\n/).map(p=>p.trim()).filter(Boolean));for(const p of f.text.split(/\n\s*\n/).map(p=>p.trim()).filter(Boolean))paragraphs.add(p);
   target.text=[...paragraphs].join('\n\n');if(f.character_type&&f.character_type!=='unknown'){if(!target.character_type||target.character_type==='unknown')target.character_type=f.character_type;else if(target.character_type!==f.character_type){target.character_type='unknown';issues.push({type:'conflict',description:'“'+f.title+'”的人物分组存在不同记载，请核对立场及条件。',source_block_ids:[...new Set([...target.sources,...f.sources].map(s=>s.block_id))],affected_titles:[f.title]});}} target.sources=[...new Map([...target.sources,...f.sources].map(s=>[JSON.stringify([s.block_id,s.quote]),s])).values()];target.stats=Characters.mergeStats(target.stats,f.stats);if(f.nature==='unknown')target.nature='unknown';if(f.reviewedByKeeper)target.reviewedByKeeper=true;
  }else{if(key)indices.set(key,facts.length);seen.set(exact,facts.length);facts.push({...f});}
 }
 for(const f of facts){if(characterAudit&&f.category==='npc'&&!f.reviewedByKeeper)f.text=cleanCharacterText(f.text);const values=new Map();for(const row of f.stats||[]){const key=row.section+':'+row.label;if(values.has(key)&&values.get(key)!==row.value)issues.push({type:'conflict',description:'“'+f.title+'”的“'+row.label+'”有多个数值，保留各值，请核对条件及原文。',source_block_ids:[...new Set(f.sources.map(s=>s.block_id))],affected_titles:[f.title]});values.set(key,row.value);}}
 for(const f of facts)if(f.text.length>14000){f.text=f.text.slice(0,13800)+'\n\n（资料较长，其余细节请核对所附原文。）';issues.push({type:'needs_context',description:'“'+f.title+'”合并后的资料较长，请核对完整原文并精简卡片。原始分批草稿仍保存在任务记录中。',source_block_ids:[...new Set(f.sources.map(s=>s.block_id))],affected_titles:[f.title]});}
 return {facts,omitted,issues,rejectedDecisions};
}
