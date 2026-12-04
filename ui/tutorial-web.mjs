let frame,previousFocus,previousOverflow,previousInert;
const app=()=>document.getElementById('app');

function hide() {
  if(!frame||frame.hidden)return;
  frame.hidden=true;
  app().inert=previousInert;
  document.body.style.overflow=previousOverflow;
  const button=previousFocus?.isConnected?previousFocus:document.querySelector('[data-action="tutorial-start"]');
  button?.focus({preventScroll:true});
}

export function openWebTutorial(toast) {
  if(frame&&!frame.hidden)return;
  previousFocus=document.activeElement;
  previousInert=app().inert;
  previousOverflow=document.body.style.overflow;
  app().inert=true;
  document.body.style.overflow='hidden';
  if(frame){frame.hidden=false;frame.focus();return;}

  frame=document.createElement('iframe');
  frame.className='web-tutorial-frame';
  frame.title='新手教程';
  frame.setAttribute('sandbox','allow-scripts allow-same-origin');
  frame.addEventListener('load',()=>{
    if(frame.contentDocument?.documentElement.hasAttribute('data-keeper-tutorial')){frame.focus();return;}
    hide();frame.remove();frame=null;
    toast('无法打开教程。请刷新网页并检查登录状态。');
  });
  frame.src='/tutorial';
  document.body.append(frame);
}

window.addEventListener('message',event=>{
  if(frame&&event.origin===location.origin&&event.source===frame.contentWindow&&event.data==='keeper:tutorial-exit')hide();
});
