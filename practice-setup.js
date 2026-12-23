/* Shared pre-practice UI. Native exercise, grading, and saving handlers remain authoritative. */
(function(){
 'use strict';
 const themes=['alpine','forest','city','sunset'];
 let active=null,themeChoice='forest',actualTheme='forest';
 const template=`<section id="practiceSetup" hidden aria-labelledby="practiceSetupTitle">
  <div class="cloze-setup-header">
    <div class="cloze-setup-brand"><svg viewBox="0 0 40 26" aria-hidden="true"><path fill="currentColor" d="M0 24 12 6l4 6L24 1l16 23H11l3-5-2-3-6 8Z"/></svg>Yoshi<span>.Lab</span></div>
    <button id="practiceSetupBack" type="button">← Part選択に戻る</button>
  </div>
  <div class="cloze-setup-main">
    <div class="cloze-setup-intro">
      <div class="cloze-setup-eyebrow"></div>
      <h1 id="practiceSetupTitle" lang="en"><span></span> <em></em></h1>
      <p id="practiceSetupLesson"></p>
    </div>
    <div class="cloze-setup-console">
      <div class="practice-setup-order-fields"><h2><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1"/></svg>出題順</h2>
      <div class="cloze-setup-order" role="group" aria-label="出題順">
        <button type="button" data-cloze-order="ordered" aria-pressed="true">順番通り</button>
        <button type="button" data-cloze-order="random" aria-pressed="false">ランダム</button>
      </div></div>
      <div class="practice-setup-status"></div>
      <h2><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m3 17 5-5 4 4 4-5 5 5"/></svg>背景テーマ</h2>
      <div class="cloze-setup-themes" role="group" aria-label="背景テーマ">
        <button type="button" data-cloze-theme-choice="alpine" aria-pressed="false"><span>ALPINE</span></button>
        <button type="button" data-cloze-theme-choice="forest" aria-pressed="true"><span>FOREST</span></button>
        <button type="button" data-cloze-theme-choice="city" aria-pressed="false"><span>NIGHT CITY</span></button>
        <button type="button" data-cloze-theme-choice="sunset" aria-pressed="false"><span>SUNSET</span></button>
        <button type="button" data-cloze-theme-choice="random" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h3c5 0 7 12 12 12h3m-4-4 4 4-4 4M3 18h3c2 0 4-4 6-7s4-5 6-5h3m-4-4 4 4-4 4"/></svg><span>ランダム</span></button>
      </div>
      <div class="practice-setup-start"></div>
      <button id="practiceSetupStart" type="button"><span aria-hidden="true">▶</span>トレーニング開始</button>
      <div class="practice-setup-extra"></div>
    </div>
  </div>
</section>`;
 function scrollTop(){window.scrollTo?.({top:0,behavior:'instant'});}
 function detach(){
  if(!active)return;
  for(const {node,parent,next} of active.adopted.slice().reverse()){
   parent.insertBefore(node,next?.parentNode===parent?next:null);
  }
  active.setup?.remove();
  delete active.root.dataset.practiceStage;
  delete active.root.dataset.practiceTheme;
 }
 function clear(root){
  if(!active||(root&&active.root!==root))return;
  detach();active=null;
 }
 function begin(root){
  if(!active||active.setup===null)return;
  const target=root||active.root;
  detach();
  active={root:target,setup:null,adopted:[]};
  target.dataset.practiceStage='session';target.dataset.practiceTheme=actualTheme;
  scrollTop();
 }
 function open(root,options){
  clear();
  const wrapper=document.createElement('div');wrapper.innerHTML=template;
  const setup=wrapper.firstElementChild;
  setup.hidden=false;
  const el=selector=>setup.querySelector(selector);
  active={root,setup,adopted:[]};
  let random=false;
  const adopt=(node,mount)=>{
   if(!node?.parentNode)return;
   active.adopted.push({node,parent:node.parentNode,next:node.nextSibling});
   mount.append(node);
  };
  el('.cloze-setup-eyebrow').textContent=options.eyebrow;
  el('#practiceSetupTitle span').textContent=options.title;
  el('#practiceSetupTitle em').textContent=options.accent;
  el('#practiceSetupLesson').textContent=options.subtitle;
  const back=el('#practiceSetupBack');back.textContent=options.backLabel;back.onclick=options.onBack;
  const orderButtons=setup.querySelectorAll('[data-cloze-order]');
  el('.practice-setup-order-fields').hidden=options.order===false;
  for(const button of orderButtons)button.onclick=()=>{
   random=button.dataset.clozeOrder==='random';
   for(const b of orderButtons)b.setAttribute('aria-pressed',String((b.dataset.clozeOrder==='random')===random));
  };
  const themeButtons=setup.querySelectorAll('[data-cloze-theme-choice]');
  function selectTheme(choice,chooseNew){
   themeChoice=choice;
   if(choice!=='random')actualTheme=choice;
   else if(chooseNew)actualTheme=themes[Math.floor(Math.random()*themes.length)];
   root.dataset.practiceTheme=actualTheme;
   for(const b of themeButtons)b.setAttribute('aria-pressed',String(b.dataset.clozeThemeChoice===choice));
  }
  for(const button of themeButtons)button.onclick=()=>selectTheme(button.dataset.clozeThemeChoice,true);
  selectTheme(themeChoice,false);
  const start=el('#practiceSetupStart');
  if(options.startElement){
   start.remove();adopt(options.startElement,el('.practice-setup-start'));
  }else start.onclick=()=>options.onStart(random);
  const status=el('.practice-setup-status'),extra=el('.practice-setup-extra');
  if(options.statusElement)adopt(options.statusElement,status);else status.hidden=true;
  for(const node of options.extraElements||[])adopt(node,extra);
  if(!options.extraElements?.length)extra.hidden=true;
  root.prepend(setup);root.dataset.practiceStage='setup';
  scrollTop();
 }
 window.YoshiPracticeSetup={open,begin,clear};
})();
