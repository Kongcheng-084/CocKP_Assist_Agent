// Original walkthrough for the public Windows edition. Never read a user's library.
import { readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { checkedPng } from '../desktop/map-assets.mjs';
import { packProject, unpackProject } from '../desktop/store.mjs';
import { createMap, addNode, connect } from '../ui/map-core.mjs';
import { newDescription } from '../ui/descriptions.mjs';
import core from '../ui/core.js';

const entries = [
  ['scene','候船大厅','检票钟停在十一点四十。售票窗旁的值班牌写着「今夜停航」。北门通向七号码头，东门通往电报室。'],
  ['scene','七号码头','系缆柱上有一道新鲜的湿痕。走到栈桥尽头，雾里会传来三短一长的汽笛声。退潮后，栈桥下方露出一排向下的铁梯。'],
  ['scene','电报室','灯亮着，椅子是空的。桌上的收报机每隔十分钟吐出一条相同的纸带，落款时间却一次比一次早。'],
  ['scene','旧船坞','穿过候船大厅西侧的小门，沿铁轨可到船坞。封存的渡轮躺在干涸的坞底，水线附近传来有节奏的敲击声。'],
  ['scene','潮汐观测站','站内挂着一张手绘航道图。值班员说，七号码头在十年前就已经拆了。'],
  ['clue','停在十一点四十的钟','钟壳背后夹着一张旧报纸，当年渡轮失踪的时间恰好也是十一点四十。'],
  ['clue','没有寄件人的电报','纸带上只有一句话。「末班船靠岸时，请留一盏灯。」电报员认出这是十年前的求救信号。'],
  ['clue','生锈的检票钳','钳口缺了一角，能在纸上打出半枚月亮。售票员手里的新钳子打出来的是圆孔。'],
  ['clue','多出来的乘客','乘客名册里有十二个名字，最后一行却留着湿漉漉的第十三枚指印。'],
  ['clue','第十三张船票','船票从售票窗底下滑出来，票面印着今晚的日期。边缘有两道月牙形的缺口。\n\n把票举到灯下，背面就能看清一行铅笔字。「别上船。等潮水退去，走栈桥下面。」'],
  ['clue','倒走的潮汐表','表上的退潮时刻被蓝墨水改过。对照观测记录，海水会在午夜露出铁梯。'],
  ['clue','水线下的敲击声','三短一长，停顿，再重复。每次有人敲回去，船舱里就会安静几秒。'],
  ['clue','一串逆行的湿脚印','鞋尖朝向候船大厅，脚跟却压在新落下的煤灰上。脚印一直退到了海里。'],
  ['clue','褪色的航道图','七号码头和旧船坞之间有一条虚线。图例写着「检修通道，仅低潮时开放」。'],
  ['npc','林芷 · 售票员','说话时总把找零的钱排成直线。她昨晚明明锁好了票箱，今天却多出一张已经检过两次的船票。\n\n如果有人问起月牙形的缺口，她会从抽屉里拿出父亲留下的检票钳。'],
  ['npc','周慎 · 电报员','他的左耳听力很差，总把右耳凑向说话的人。他能辨认当年的求救信号，却拒绝解释为什么一直没有回电。'],
  ['npc','老许 · 守坞人','只要有人提起渡轮，老许就会点起一盏煤油灯。他知道通道的入口，但不敢独自下去。'],
  ['npc','雾中的检票人','穿着十年前的旧制服，不开口，只朝每个经过的人伸出手。它会追随最后一个交出票根的人。'],
  ['truth','谁在发报','被困在旧渡轮里的检票员正借退潮的十分钟向岸上求救。他是林芷失踪多年的父亲。'],
  ['truth','重现的栈桥','雾中的渡轮是失踪之夜的倒影。沿铁梯走进检修通道，才能抵达船坞里的真船。'],
  ['truth','回家的路','用煤油灯照亮通道，按三短一长回应敲击声，检票员就能沿着灯光找回出口。'],
  ['timeline','23:40 · 检票钟停摆','第十三张船票出现。电报室响起第一声铃。'],
  ['timeline','00:00 · 铁梯露出水面','通往船坞的检修通道开放，雾中的检票人开始沿栈桥巡视。'],
  ['timeline','00:10 · 潮水回涨','海水淹没铁梯。没能及时离开的人会在次日的名册上看到自己的名字。']
];
const state = core.fromText(entries.map(([,name,text])=>'# '+name+'\n'+text.replaceAll('\n\n','\n')).join('\n\n'),'雾港末班船.md');
Object.assign(state,{title:'雾港末班船',setting:'海港小镇 · 原创演示',players:'2–4 人',duration:'约 30 分钟',wall:'clue',
  notes:'开场：请每位调查员说说，自己为什么必须赶上今晚的末班船。\n\n如果调查停滞，让收报机再响一次，或让老许带着煤油灯来敲门。'});
const cards=new Map();
for (const [i,[category,title,text]] of entries.entries()){
  const f=state.facts[i];
  Object.assign(f,{category,title,text,approved:category!=='clue'});
  if(category==='npc'){
    const enemy=title==='雾中的检票人';
    f.character_type=enemy?'enemy':'npc';
    const values=[[40,65,70,85,60],[45,60,80,75,45],[70,55,55,60,70],[80,40,50,65,85]][i-14];
    f.stats=['STR','DEX','INT','侦查','聆听'].map((label,j)=>({section:j<3?'属性':'技能',label,value:values[j]+(j<3?'':'%')}));
    state.blocks[i].text+='\n'+f.stats.map(s=>s.label+' '+s.value).join(' · ');
  }
  cards.set(title,f.id);
}
state.descriptions=[
  {...newDescription(),title:'推开候船厅的门',overview:'雨夜，停航的候船厅里空无一人。',text:'雨水顺着门框滴进来。大厅深处，一盏绿罩台灯在售票窗里亮着。你们刚要开口，玻璃底下便缓缓滑出一张船票。纸面摸起来是热的。'},
  {...newDescription(),title:'雾中响起汽笛',overview:'雾里传来三短一长的汽笛声。',text:'第一声汽笛很远，第二声几乎就在耳边。第三声过后，栈桥下的水面开始颤动。最后那声长鸣迟迟没有停。'}
];
core.ensureGroups(state);
const map=createMap(state,'manual','雾港 · 码头与旧船坞');
map.view={x:28,y:40,z:0.78};
map.fontSize=15;
const nodes={};
function card(key,title,x,y,wide=false){
  const description=state.descriptions.find(d=>d.title===title);
  const n=addNode(state,'manual',map,description?.id||cards.get(title),{x,y},description?'description':'fact');
  Object.assign(n,{w:166,h:wide?82:64});
  nodes[key]=n.id;
}
card('keeper','老许 · 守坞人',0,0);
card('horn','雾中响起汽笛',270,0);
card('chart','褪色的航道图',540,0);
card('dock','旧船坞',0,145,true);
card('pier','七号码头',270,145,true);
card('station','潮汐观测站',540,145,true);
card('ticket','第十三张船票',0,310);
card('hall','候船大厅',270,301,true);
card('radio','电报室',540,301,true);
card('seller','林芷 · 售票员',0,464);
card('entry','推开候船厅的门',270,464);
card('message','没有寄件人的电报',540,464);
for(const [a,b,label,kind='other'] of [
  ['keeper','dock','值守'],['horn','pier','初见'],['chart','station','墙上'],
  ['dock','pier','退潮后','secret'],['pier','station','沿岸','route'],
  ['pier','hall','北门','door'],['ticket','hall','售票窗'],['hall','radio','东门','door'],
  ['ticket','seller','检票'],['hall','entry','开场'],['radio','message','纸带']
])Object.assign(connect(map,nodes[a],nodes[b]),{label,kind});

state.imageMaterials=[];
const mapImages=[];
for(const [file,title,kind] of [['ticket','第十三张船票','其他'],['telegram','夜间急电','信件'],['harbor','雾港航道图','地图']]){
  const bytes=await readFile(new URL('../docs/demo/'+file+'.png',import.meta.url));
  const {id,width,height}=checkedPng(bytes);
  mapImages.push({id,base64:bytes.toString('base64')});
  state.imageMaterials.push({id:randomUUID(),assetId:id,title,kind,width,height,createdAt:3-state.imageMaterials.length});
}
const backup=packProject({state,pages:[],document:null,mapImages});
unpackProject(backup,{keepTitle:true});
await writeFile('starter.kpproj',backup,{flag:'wx'});
