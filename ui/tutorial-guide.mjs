const connectionLessons = [
  ['.sidebar [data-action="desktop-settings"]','添加 API 密钥','打开左下角「应用设置」，连接用来提取事实的 AI。这里以 DeepSeek 为例。'],
  ['#desktop-provider','选择 DeepSeek','打开「AI 服务商」下拉框，选择 DeepSeek。',null,{event:'change'}],
  ['[data-provider="deepseek"] [data-action="tutorial-fill-key"]','填入 DeepSeek 密钥','正式使用时，把从 DeepSeek 开放平台复制的 API 密钥粘贴到密码框。这里点击「填入示例密钥」练习。'],
  ['[data-provider="deepseek"] [data-action="desktop-save-key"]','安全保存密钥','保存后再测试连接。练习里的示例值只在这个窗口生效。',null,{ready:()=>!!document.getElementById('desktop-key')?.value}],
  ['[data-action="desktop-test"]','保存并测试','保存当前服务商和模型设置，再检查密钥能否连接。练习会显示模拟结果。',null,{ready:state=>state.saved}],
  ['#overlay .modal:has(#desktop-provider) .modal-actions [data-action="close"]','模拟连接成功','看到成功提示后关闭设置，再发出第一组事实提取。',null,{ready:state=>state.tested}]
];
const lessons = [
  ['[data-action="desktop-library"]','模组书库','在这里找已导入的模组，也可以导入新文件。点击打开书库。'],
  ['#overlay [data-action="desktop-new"]','导入模组','从书库添加 PDF、TXT 或 Markdown 文件。点击看看导入窗口。',
    ['#overlay .modal:has(#import-title) .modal-actions [data-action="close"]','返回练习模组','正式导入时可以选择文件或粘贴正文。练习已载入《雨夜车站》，点击「取消」继续。']],
  ['.topbar [data-action="settings"]','模组设置','右上角这个按钮管理当前模组。点开可以查看或修改模组名称、调查员人数和预计时长。',
    ['#overlay .modal:has(#project-title) .modal-head [data-action="close"]','查看模组设置','这些设置只属于当前模组。看完可以关闭，或在练习里改动后点「保存设置」。']],
  ...connectionLessons,
  ['.ai-tools [data-action="ai-open"]','提取事实','让 AI 根据当前模组的原文整理候选卡片。点击后先选择资料范围。'],
  ['[data-action="ai-preview"]','检查本次输入','看清会交给 AI 的原文和处理范围，再决定是否启动。演示使用模拟 AI。'],
  ['[data-action="ai-run"]','开始后台提取','由你点这里启动。任务交给后台后，可以继续浏览模组。'],
  ['[data-action="ai-tasks"]','提取任务','右下角悬浮球收着进度和结果。点击它查看这次任务。'],
  ['[data-action="ai-result"]','查看草稿','打开这次提取的候选卡片，先看内容和出处。'],
  ['[data-action="ai-import"]','加入选中草稿','把选中的草稿放到证据墙，状态为「待确认」。'],
  ['#tab-clue','线索墙','切到线索分类，查看这次提取的线索卡片。'],
  ['.wall-clue .evidence-title','展开线索','点击标题展开卡片，查看内容、出处和确认按钮。'],
  ['.wall-clue .is-open [data-action="source"]','打开出处','跳到这张卡所引用的原文，对照时间和触发条件。']
];
const connectionStart=lessons.indexOf(connectionLessons[0]);
const totalLessons=lessons.length-connectionLessons.length+1;
function stepLabel(index) {
  const nested=Math.min(connectionLessons.length-1,Math.max(0,index-connectionStart));
  return `第 ${index+1-nested} 步 / 共 ${totalLessons} 步`;
}
const bounds = (min, x, max) => Math.max(min, Math.min(x, max));

export function locate(target, card, viewport) {
  const gap=14, padding=13;
  const {width,height}=card;
  const {left,right,top,bottom}=target;
  const centerX=(left+right)/2, centerY=(top+bottom)/2;
  const candidates = [
    {side:'right',room:viewport.width-right,need:width,x:right+gap,y:centerY-height/2},
    {side:'left',room:left,need:width,x:left-width-gap,y:centerY-height/2},
    {side:'bottom',room:viewport.height-bottom,need:height,x:centerX-width/2,y:bottom+gap},
    {side:'top',room:top,need:height,x:centerX-width/2,y:top-gap-height}
  ];
  const place = candidates.find(item=>item.room>=item.need+gap+padding) ||
    candidates.reduce((best,item)=>item.room-item.need>best.room-best.need?item:best);
  const x=bounds(padding,place.x,viewport.width-width-padding);
  const y=bounds(padding,place.y,viewport.height-height-padding);
  const horizontal = place.side==='left'||place.side==='right';
  return {x,y,side:place.side,arrow:horizontal?bounds(15,centerY-y,height-15):bounds(15,centerX-x,width-15)};
}

function visible(selector) {
  return [...document.querySelectorAll(selector)].find(element => {
    if (element.disabled || element.closest('[hidden], [inert]')) return false;
    const rect=element.getBoundingClientRect();
    const visibility=getComputedStyle(element).visibility;
    return rect.width>0&&rect.height>0&&visibility==='visible';
  });
}

export function startGuide({finished,connection}) {
  const root=document.createElement('div');
  root.id='kp-tutorial-guide';
  root.innerHTML=`<div class="walk-frame" aria-hidden="true" hidden></div>
    <aside class="walk-tip" aria-labelledby="walk-title">
      <div class="walk-head"><span id="walk-count"></span><button type="button" id="walk-close" aria-label="收起引导" title="收起引导">收起</button></div>
      <h2 id="walk-title"></h2><div id="walk-message" role="status"></div>
    </aside>
    <div class="walk-dock"><span>练习模组 · 模拟 AI</span><button type="button" id="walk-resume" hidden>继续引导</button><button type="button" id="walk-restart">从头重玩</button><button type="button" id="walk-exit">退出教程</button></div>`;
  document.body.append(root);
  const frame=root.querySelector('.walk-frame'),tip=root.querySelector('.walk-tip');
  const count=root.querySelector('#walk-count'),title=root.querySelector('#walk-title'),message=root.querySelector('#walk-message');
  const close=root.querySelector('#walk-close'),resume=root.querySelector('#walk-resume');
  let index=0, waiting='', review=false, active=true, scheduled=false, rendered='', keyboard=false, previousTarget;

  function queue() {
    if (scheduled) return;
    scheduled=true;
    requestAnimationFrame(update);
  }

  function targetAt(position, inside=false) {
    const lesson=lessons[position];
    const selector=inside?lesson?.[3]?.[0]:lesson?.[0];
    if(!selector||selector==='[data-action="ai-result"]'&&!finished())return;
    if(lesson[4]?.ready&&!lesson[4].ready(connection()))return;
    return visible(selector);
  }

  function content(key, heading, copy, label) {
    if (key===rendered) return;
    rendered=key;
    count.textContent=label;
    title.textContent=heading;
    message.textContent=copy;
  }

  function update() {
    scheduled=false;
    if(!active)return;
    if(waiting==='review'&&targetAt(index,true)) {
      waiting='';
      review=true;
    }
    if(waiting==='next'||review&&!targetAt(index,true)) {
      const next=index+1;
      if(next===lessons.length?visible('#overlay .source-layout'):targetAt(next)) {
        waiting='';
        review=false;
        index=next;
      }
    }
    if(index>connectionStart&&index<connectionStart+connectionLessons.length&&!document.getElementById('desktop-provider')) {
      index=connectionStart;
      waiting='';
    }
    const target=targetAt(index,review);
    if(index===lessons.length||!target||waiting) {
      frame.hidden=true;
      tip.dataset.side='none';
      tip.hidden=false;
      if(index===lessons.length) {
        content('done','已查看原文','你已走完一轮提取与核对。可以从头重玩，或退出教程回到自己的模组。','练习完成');
      } else {
        content('wait-'+index,waiting?'操作处理中':'找回当前步骤',waiting?'正在等待当前操作完成。':'请回到当前步骤所在的页面，或点击「从头重玩」。',stepLabel(index));
      }
      Object.assign(tip.style,{left:'16px',top:'auto',bottom:'67px'});
      previousTarget=undefined;
      return;
    }
    const [,heading,copy]=review?lessons[index][3]:lessons[index];
    content(`${index}/${review}`,heading,copy,stepLabel(index));
    if(previousTarget!==target) {
      previousTarget=target;
      const rect=target.getBoundingClientRect();
      if(rect.top<6||rect.bottom>innerHeight-6)target.scrollIntoView({block:'nearest'});
      if(keyboard){target.focus({preventScroll:true});keyboard=false;}
    }
    const rect=target.getBoundingClientRect(), position=locate(rect,tip.getBoundingClientRect(),{width:innerWidth,height:innerHeight});
    frame.hidden=false;
    tip.hidden=false;
    Object.assign(frame.style,{left:`${rect.left-4}px`,top:`${rect.top-4}px`,width:`${rect.width+8}px`,height:`${rect.height+8}px`});
    Object.assign(tip.style,{left:`${position.x}px`,top:`${position.y}px`,bottom:'auto'});
    tip.dataset.side=position.side;
    tip.style.setProperty('--walk-arrow',`${position.arrow}px`);
  }

  close.addEventListener('click',()=>{active=false;frame.hidden=true;tip.hidden=true;resume.hidden=false;resume.focus();});
  function showGuide() {
    active=true;tip.hidden=false;resume.hidden=true;keyboard=true;previousTarget=undefined;queue();
  }
  resume.addEventListener('click',showGuide);
  window.addEventListener('keeper-tutorial-resume',showGuide);
  root.querySelector('#walk-restart').addEventListener('click',()=>location.reload());
  root.querySelector('#walk-exit').addEventListener('click',()=>{
    if(window.parent!==window)window.parent.postMessage('keeper:tutorial-exit',location.origin);
    else window.open('keeper-tutorial://exit');
  });
  document.addEventListener('click',event=>{
    if(!active||index>=lessons.length)return;
    const target=targetAt(index,review);
    if(!lessons[index][4]?.event&&target?.contains(event.target)) {
      keyboard=event.detail===0;
      waiting=!review&&lessons[index][3]?'review':'next';
      queue();
      return;
    }
    if(!target&&index>0&&event.target.closest('[data-action="close"], [data-action="ai-tasks-close"]')) {
      waiting='';
      review=false;
      index=Math.max(0,index-1);
      queue();
    }
  },true);
  document.addEventListener('change',event=>{
    if(active&&lessons[index]?.[4]?.event==='change'&&event.target===targetAt(index)&&event.target.value==='deepseek') {
      waiting='next';
      queue();
    }
  },true);
  new MutationObserver(records=>{if(records.some(record=>!root.contains(record.target)))queue();})
    .observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['inert','class','aria-expanded','disabled']});
  window.addEventListener('resize',queue);
  window.addEventListener('scroll',queue,true);
  queue();
}
