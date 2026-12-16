(()=>{
 'use strict';
 const W=YoshiWordbookData,$=id=>document.getElementById(id),screens=['wbStages','wbUnits','wbModes','wbQuiz','wbResult'],labels={choice:'単語4択',spelling:'スペリング',reorder:'文章並び替え'};
 let rows=[],stage='',unit=[],mode='',set=[],index=0,records=[],answered=false,selected=[],parts=[],loading=false,session=null,saving=false,attached=false,rangePage=0,rangeView='map',methodsVisited=false;
 const M=YoshiWordbookMap,areas={STAGE0:'ふもとの街',STAGE1:'森の道',STAGE2:'雪山',STAGE3:'星空の山頂'};
 const stageLabel=s=>s.replace('STAGE','STAGE ');
 function renderProgress(id=screens.find(s=>!$(s).hidden)){
  const step=id==='wbStages'?1:id==='wbUnits'?2:3;
  document.querySelector('.quest-progress').hidden=id==='wbQuiz';
  for(const [i,name]of ['wbStageNav','wbUnitNav','wbMethodNav'].entries()){const b=$(name),done=i===0?!!stage:i===1?methodsVisited&&unit.length>0:!!mode;b.hidden=false;b.disabled=saving||(i===1?!stage:i===2?!methodsVisited||!unit.length:false);b.classList.toggle('current',step===i+1);b.classList.toggle('complete',done&&step!==i+1);b.querySelector('.step-number').textContent=done&&step!==i+1?'✓':String(i+1);if(step===i+1)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');}
 }
 function screen(id){screens.forEach(s=>$(s).hidden=s!==id);document.body.dataset.questScreen=id;document.body.dataset.questStage=stage||'overview';renderProgress(id);$(id).querySelector('h2')?.focus();}
 function button(label,detail,action,disabled=false){const b=document.createElement('button'),strong=document.createElement('strong'),small=document.createElement('small');b.type='button';b.disabled=disabled;strong.textContent=label;small.textContent=detail;b.append(strong,small);b.onclick=action;return b;}
 function unitLabel(value){return value.replace(/^(Part|Unit)\s*(\d+)/i,'$1 $2');}
 function summary(){const count=rows.filter(w=>w.stage===stage&&unit.includes(w.unit)).length;return stageLabel(stage)+' ／ '+unit.length+'範囲・'+count+'語';}
 function routeMap(holder,buttons,overview=false){
  holder.querySelector('.quest-route')?.remove();const mobile=matchMedia('(max-width:760px)').matches,desktopMap=!mobile&&!overview&&innerHeight>=700;holder.style.marginTop='0px';const width=holder.clientWidth||300,available=desktopMap?Math.max(180,$('wbRangeDock').getBoundingClientRect().top-holder.getBoundingClientRect().top-20):undefined,{height,points}=M.layout(buttons.length,width,mobile,overview,available);holder.style.setProperty('--map-height',height+'px');
  buttons.forEach((b,i)=>{b.style.left=points[i].left+'%';b.style.top=points[i].y+'px';});
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox',`0 0 ${width} ${height}`);svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('aria-hidden','true');svg.classList.add('quest-route');for(const cls of ['trail-rim','trail-bed','trail-inner','route-glow','route-line']){const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',M.path(points));path.setAttribute('class',cls);svg.append(path);}holder.prepend(svg);const guide=svg.querySelector('.route-line'),length=guide.getTotalLength();for(let distance=22;distance<length;distance+=70){const point=guide.getPointAtLength(distance),light=document.createElementNS(svg.namespaceURI,'circle');light.setAttribute('cx',point.x);light.setAttribute('cy',point.y);light.setAttribute('r','1.5');light.setAttribute('class','trail-light');svg.append(light);}
 }
 function node(label,detail,number,action,disabled=false){const b=button(label,detail,action,disabled),stone=document.createElement('span'),check=document.createElement('span');b.className='quest-node';b.setAttribute('aria-label',label+' · '+detail);const plate=document.createElement('span');plate.className='quest-plate';plate.append(...b.childNodes);stone.className='quest-stone';const numeral=document.createElement('span');numeral.className='quest-stone-number';numeral.textContent=number;stone.append(numeral);stone.setAttribute('aria-hidden','true');check.className='quest-check';check.textContent='✓';check.setAttribute('aria-hidden','true');b.append(stone,plate,check);return b;}
 function renderStages(){const holder=$('wbStageList');holder.replaceChildren();for(const value of Object.keys(areas)){const count=rows.filter(w=>w.stage===value).length,ranges=M.ranges(rows,value),b=node(stageLabel(value),areas[value]+' · '+count+'語 / '+ranges.length+'範囲',value.slice(-1),()=>chooseStage(value),!count);b.dataset.stage=value;b.setAttribute('aria-pressed',String(stage===value));holder.append(b);}routeMap(holder,[...holder.querySelectorAll('button')],true);}
 async function load(){if(loading)return;loading=true;$('wbStatus').setAttribute('aria-busy','true');$('wbStatus').textContent='単語帳を読み込んでいます…';$('wbStageList').replaceChildren();screen('wbStages');try{const response=await fetch('./wordbook.json',{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('HTTP');const data=await response.json();rows=W.parse(data);$('wbScope').textContent='単語を力に、次の頂へ。';$('wbStatus').textContent=rows.length?'公開中の単語：'+rows.length+'語':'公開中の単語がありません';renderStages();}catch(e){rows=[];$('wbStatus').textContent='単語帳を読み込めませんでした。通信を確認してページを更新してください。';}finally{loading=false;$('wbStatus').setAttribute('aria-busy','false');renderProgress();}}
 function updateSelection(){
  for(const b of $('wbUnitList').querySelectorAll('button[data-unit]'))b.setAttribute('aria-pressed',String(unit.includes(b.dataset.unit)));
  for(const input of $('wbUnitList').querySelectorAll('input'))input.checked=unit.includes(input.value);
  $('wbSelectedUnits').textContent=summary()+'を選択中';$('wbRangeHelp').textContent=unit.length?'ほかの区間の範囲も一緒に練習できます。':'範囲を1つ以上選んでください';$('wbRangeStart').disabled=!unit.length;$('wbViewSelection').disabled=!unit.length;
  const chunks=M.segments(M.ranges(rows,stage));for(const [i,b]of [...$('wbSegments').children].entries()){const n=chunks[i].items.filter(r=>unit.includes(r.id)).length;b.querySelector('small').textContent=n?'選択 '+n:'未選択';}
  renderProgress();if($('wbSelectionDialog').open)renderSelectedItems();
 }
 function toggleUnit(value){unit=unit.includes(value)?unit.filter(v=>v!==value):[...unit,value];updateSelection();}
 function renderUnits(){
  const chunks=M.segments(M.ranges(rows,stage));rangePage=Math.min(rangePage,Math.max(0,chunks.length-1));$('wbAreaLabel').textContent=stageLabel(stage)+' · '+areas[stage];$('wbSegments').replaceChildren();
  chunks.forEach((chunk,i)=>{const b=button(chunk.label,'',()=>{rangePage=i;renderUnits();$('wbSegments').children[i]?.focus();});b.setAttribute('aria-pressed',String(i===rangePage));$('wbSegments').append(b);});
  const holder=$('wbUnitList'),scene=$('wbRangeScene');holder.replaceChildren();scene.querySelector('.quest-route')?.remove();scene.dataset.area=stage;scene.classList.toggle('list-mode',rangeView==='list');$('wbMapView').setAttribute('aria-pressed',String(rangeView==='map'));$('wbListView').setAttribute('aria-pressed',String(rangeView==='list'));
  for(const r of chunks[rangePage]?.items||[]){if(rangeView==='map'){const b=node(r.label,r.count+'語',r.id.match(/\d+/)?.[0]||'·',()=>toggleUnit(r.id));b.dataset.unit=r.id;holder.append(b);}else{const label=document.createElement('label'),input=document.createElement('input'),text=document.createElement('span');label.className='quest-list-item';input.type='checkbox';input.value=r.id;input.onchange=()=>toggleUnit(r.id);text.textContent=r.label+' · '+r.count+'語';label.append(input,text);holder.append(label);}}
  updateSelection();if(rangeView==='map'){routeMap(scene,[...holder.querySelectorAll('button')]);requestAnimationFrame(()=>{if(!$('wbUnits').hidden&&rangeView==='map')routeMap(scene,[...holder.querySelectorAll('button')]);});}else scene.style.setProperty('--map-height','auto');
 }
 function chooseStage(value){if(stage!==value){unit=[];rangePage=0;rangeView='map';methodsVisited=false;mode='';}stage=value;screen('wbUnits');renderUnits();}
 function renderSelectedItems(){const holder=$('wbSelectionItems');holder.replaceChildren();for(const value of unit){const b=document.createElement('button');b.type='button';b.textContent=unitLabel(value)+' ×';b.setAttribute('aria-label',unitLabel(value)+'の選択を解除');b.onclick=()=>{toggleUnit(value);(holder.querySelector('button')||$('wbCloseSelection')).focus();};holder.append(b);}if(!unit.length)holder.textContent='範囲を1つ以上選んでください';}
 function chooseUnit(){if(!unit.length)return;methodsVisited=true;$('wbModeSummary').textContent=summary();$('wbModeList').replaceChildren();for(const [key,label]of Object.entries(labels)){const n=W.questions(rows,stage,unit,key).length,explanation={choice:'4つの選択肢から、意味に合う単語を見つけよう。',spelling:'覚えた単語を、自分の力で綴ってみよう。',reorder:'語句を並べて、正しい英文を組み立てよう。'},b=button(label,explanation[key]+'\n'+(n?'最大'+n+'問':'公開中の問題がありません'),()=>start(key),!n),xp=document.createElement('span'),mark=document.createElement('span'),cta=document.createElement('span');b.className='quest-method';mark.className='quest-method-icon';const paths={choice:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',spelling:'m3 21 4-11L17 2l5 5-9 10-10 4Zm0 0 11-11M16 4l4 4',reorder:'M5 3h14v18H5zM8 7h8M8 12h4M8 17h8m-1-7 3 2-3 2'};mark.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[key]+'"/></svg>';mark.setAttribute('aria-hidden','true');b.prepend(mark);xp.className='wb-mode-xp';xp.textContent='正解1問 +'+YoshiPracticeXP.wordbookRate(stage,key)+' XP';cta.className='quest-method-cta';cta.textContent=n?'この方法で開始 →':key==='choice'?'4択を作るための単語が不足しています':'対応する問題がありません';b.append(xp,cta);$('wbModeList').append(b);}screen('wbModes');}
 function start(value){if(saving||!stage||!unit.length)return;if(pending()){restorePending();return;}mode=value;set=W.questions(rows,stage,unit,mode).map(q=>structuredClone(q));if(!set.length)return;session={id:crypto.randomUUID(),uid:window.YoshiAccount?.user?.uid||null,stage,units:[...unit],mode,total:set.length,startedAt:Date.now()};index=0;records=[];screen('wbQuiz');render();}
 function render(){answered=false;selected=[];const q=set[index];
  window.YoshiFavorites?.show($('wbPrompt'),window.YoshiFavoriteQuestions.wordbook(mode,q));
  $('wbContext').textContent=stage+' / '+(unit.length>3?unit.length+'範囲':unit.map(unitLabel).join('・'))+' / '+labels[mode];$('wbCount').textContent=(index+1)+' / '+set.length+'問';$('wbProgress').max=set.length;$('wbProgress').value=index;$('wbPrompt').textContent=q.prompt;$('wbInstruction').textContent=mode==='choice'?'日本語に合う英単語を選ぼう':mode==='spelling'?'日本語に合う英語を入力しよう':'日本語に合う英文になるように並べよう';$('wbFeedback').hidden=true;$('wbChoices').replaceChildren();$('wbChoices').hidden=mode!=='choice';$('wbForm').hidden=mode==='choice';$('wbInput').hidden=mode!=='spelling';$('wbInput').previousElementSibling.hidden=mode!=='spelling';$('wbInput').value='';$('wbInput').disabled=false;$('wbReorder').hidden=mode!=='reorder';$('wbSubmit').disabled=true;$('wbSubmit').hidden=false;$('wbUndo').disabled=false;$('wbUndo').hidden=mode!=='reorder';
  if(mode==='choice')for(const option of q.options){const b=document.createElement('button'),word=document.createElement('span'),meaning=document.createElement('span');b.className='choice';
   // Keep the decorative letter and arrow out of the spoken answer.
   b.setAttribute('aria-label',option.word);word.textContent=option.word;meaning.className='choice-meaning';meaning.textContent=option.meaning;meaning.hidden=true;b.append(word,meaning);b.onclick=()=>submit(option.word);$('wbChoices').append(b);}
  window.YoshiBattle?.open('wbQuiz',{n:index+1,size:set.length,mode:labels[mode],
   context:'単語帳 / '+stageLabel(stage)+' / '+(unit.length>3?unit.length+'範囲':unit.map(unitLabel).join('・')),
   ...(!index?{xp:session.uid?0:'ゲスト'}:{})});
  if(mode==='reorder'){parts=W.shuffledTokens(q.tokens);renderTokens();}$('wbPrompt').focus();}
 function renderTokens(){for(const id of ['wbSelected','wbTokens'])$(id).replaceChildren();for(const id of selected){const token=parts.find(t=>t.id===id),b=document.createElement('button');b.type='button';b.textContent=token.text;b.disabled=answered;b.setAttribute('aria-label',token.text+'を戻す');b.onclick=()=>{selected=selected.filter(v=>v!==id);renderTokens();};$('wbSelected').append(b);}for(const token of parts){const b=document.createElement('button');b.type='button';b.textContent=token.text;b.disabled=answered||selected.includes(token.id);b.onclick=()=>{if(!selected.includes(token.id)){selected.push(token.id);renderTokens();}};$('wbTokens').append(b);}$('wbSubmit').disabled=answered||selected.length!==parts.length;}
 function submit(answer){if(answered||!W.normalize(answer))return;const q=set[index];answered=true;const correct=W.judge(q,answer,mode);records.push({questionId:q.id,answer,correct,prompt:q.prompt,expected:q.answer});
  window.YoshiBattle?.judge('wbQuiz',correct,session.uid
   ?records.filter(r=>r.correct).length*YoshiPracticeXP.wordbookRate(session.stage,session.mode):'ゲスト');
  $('wbProgress').value=index+1;$('wbSubmit').hidden=true;$('wbInput').disabled=true;$('wbUndo').disabled=true;for(const b of $('wbChoices').querySelectorAll('button')){b.disabled=true;b.removeAttribute('aria-label');const word=b.firstElementChild.textContent;b.classList.toggle('correct',W.normalize(word)===W.normalize(q.answer));b.classList.toggle('wrong',word===answer&&!correct);b.lastElementChild.hidden=false;}if(mode==='reorder')renderTokens();$('wbJudgment').textContent=correct?'正解！':'不正解';$('wbCorrect').textContent='正解：'+q.answer;$('wbExplanation').textContent=mode==='reorder'?q.word.word+'：'+q.word.meaning:q.word.meaning+(q.word.examples[0]?'\n例文：'+q.word.examples[0].english+'\n'+q.word.examples[0].japanese:'');$('wbNext').textContent=index+1===set.length?'結果を見る →':'次の問題へ →';$('wbFeedback').hidden=false;$('wbJudgment').focus();}
 function finish(autoSave=true){if(!session)return;if(!session.finished){session.finished=true;session.records=structuredClone(records);session.completedSet=records.length===set.length;session.durationSeconds=Math.max(0,(Date.now()-session.startedAt)/1000);keepPending();}screen('wbResult');$('wbSummary').textContent=records.length+'問解答 / 正解 '+records.filter(r=>r.correct).length+'問'+(records.length<set.length?'（途中終了）':'');$('wbReview').replaceChildren();for(const [i,row]of records.entries()){const article=document.createElement('article'),h=document.createElement('h3'),p=document.createElement('p');article.className='review-item';h.textContent=(i+1)+'. '+row.prompt+' / '+(row.correct?'正解':'不正解');p.textContent='あなたの解答：'+row.answer+'\n正解：'+row.expected;article.append(h,p);$('wbReview').append(article);}if(!records.length)$('wbReview').textContent='まだ解答していません。';if(autoSave!==false)void saveResult();}

 const pendingKey=uid=>'yoshiWordbookPendingV1:'+uid;
 function pending(){const uid=window.YoshiAccount?.user?.uid;if(!uid)return null;try{const p=JSON.parse(sessionStorage.getItem(pendingKey(uid))||'null');if(p?.uid!==uid||!p.finished||!YoshiPracticeXP.wordbookRate(p.stage,p.mode)||!Number.isInteger(p.total)||p.total<1||p.total>10||!Array.isArray(p.units)||!p.units.length||!Array.isArray(p.records)||p.records.length<1||p.records.length>p.total||p.records.some(r=>typeof r.correct!=='boolean'||typeof r.answer!=='string'||typeof r.prompt!=='string'||typeof r.expected!=='string'))return null;return p;}catch{return null;}}
 function keepPending(){if(!session?.uid||!session.records?.length)return;try{sessionStorage.setItem(pendingKey(session.uid),JSON.stringify(session));}catch{console.warn('単語帳の再試行用記録を端末に保持できませんでした');}}
 function authUI(){const a=window.YoshiAccount;$('wbAuthStatus').textContent=a?.user?'✓ ログイン中 · 正解分のXPと学習記録を保存します':a?.authReady?'ゲスト学習 · 記録・XPは保存されません':'ログイン状態を確認中…';$('wbLogin').hidden=!a?.authReady||!!a.user;$('wbRestorePending').hidden=!pending();}
 function attach(){if(attached||!window.YoshiAccount)return;attached=true;window.YoshiAccount.subscribe(authUI);}
 document.addEventListener('yoshi-auth-ready',attach);attach();authUI();
 function restorePending(){const p=pending();if(!p||saving)return;session=p;stage=p.stage;unit=[...p.units];mode=p.mode;records=structuredClone(p.records);set=Array(p.total);finish();}
 function timeout(work){return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('通信がタイムアウトしました。同じ結果を再試行できます。')),10000);Promise.resolve(work).then(v=>{clearTimeout(timer);resolve(v);},e=>{clearTimeout(timer);reject(e);});});}
 async function saveResult(){
  if(saving||!session?.finished)return;const current=session,a=window.YoshiAccount,right=records.filter(r=>r.correct).length,xp=right*YoshiPracticeXP.wordbookRate(current.stage,current.mode);
  $('wbRetrySave').hidden=true;$('wbSetupProfile').hidden=true;
  if(!current.uid||!records.length){$('wbEarnedXP').textContent=current.uid?'獲得XP：0 XP':'学習スコア '+xp+' XP相当（ゲスト）';$('wbSaveStatus').textContent=records.length?'ゲスト学習のため記録・XPは保存されません。':'未解答のため記録・XPは保存されません。';return;}
  $('wbEarnedXP').textContent='獲得予定 +'+xp+' XP';$('wbSaveStatus').textContent='記録・XPを保存しています…';saving=true;
  for(const id of ['wbRetry','wbChoose','wbStageNav','wbUnitNav','wbMethodNav','wbChangeStage','wbChangeUnits','wbRetrySave'])$(id).disabled=true;
  try{
   if(a?.user?.uid!==current.uid)throw Error('開始時のGoogleアカウントでログインしてください');
   const saved=await timeout(a.saveWordbookResult({sessionId:current.id,stage:current.stage,units:current.units,wordbookMode:current.mode,right,total:records.length,completedSet:current.completedSet,durationSeconds:current.durationSeconds}));
   if(a.user?.uid!==current.uid)throw Error('ログイン状態が変わりました');
   current.awardedXP=YoshiPracticeXP.recordXP(saved);const updated=await timeout(a.syncXP());
   if(a.user?.uid!==current.uid)throw Error('ログイン状態が変わりました');
   $('wbEarnedXP').textContent=(updated?'獲得 +':'記録済み・反映予定 +')+current.awardedXP+' XP';
   $('wbSaveStatus').textContent=updated?'記録・XPを保存しました。累計XP・ランキングに反映されます。':'記録は保存済みです。XP反映にはMY PAGEでプロフィールを登録してください。';$('wbSetupProfile').hidden=!!updated;
   if(updated&&current.awardedXP>0&&!current.celebrated){showXPResult(current.awardedXP,updated.totalXP);current.celebrated=true;}
   try{const p=JSON.parse(sessionStorage.getItem(pendingKey(current.uid))||'null');if(p?.id===current.id)sessionStorage.removeItem(pendingKey(current.uid));}catch{}
   current.confirmed=true;return true;
  }catch(error){keepPending();$('wbSaveStatus').textContent='保存・XP反映を確認できません。再試行してください。'+error.message;$('wbRetrySave').hidden=false;}
  finally{saving=false;for(const id of ['wbRetry','wbChoose','wbStageNav','wbUnitNav','wbMethodNav','wbChangeStage','wbChangeUnits','wbRetrySave'])$(id).disabled=false;renderProgress();authUI();}
 }
 let previousOverflow='';
 function showXPResult(earned,totalXP){
  let level=1,need=100,remaining=Math.max(0,Number(totalXP)||0);while(remaining>=need&&level<10000){remaining-=need;level++;need+=50;}
  $('xpCelebrationEarned').textContent='+'+earned+' XP';$('xpCelebrationLevel').textContent='LEVEL '+level;
  $('xpCelebrationMessage').textContent='今回の学習で獲得したXPです。累計XP・ランキングに反映されました。';
  previousOverflow=document.body.style.overflow;document.body.style.overflow='hidden';document.querySelector('main').inert=true;
  $('xpCelebrationOverlay').classList.add('open');$('xpCelebrationClose').focus();
 }
 function closeXPResult(){if(!$('xpCelebrationOverlay').classList.contains('open'))return;$('xpCelebrationOverlay').classList.remove('open');document.querySelector('main').inert=false;document.body.style.overflow=previousOverflow;$('wbRetry').focus();}
 $('xpCelebrationClose').onclick=closeXPResult;$('xpCelebrationOverlay').onclick=e=>{if(e.target===$('xpCelebrationOverlay'))closeXPResult();};
 document.addEventListener('keydown',e=>{if(!$('xpCelebrationOverlay').classList.contains('open'))return;if(e.key==='Escape')closeXPResult();if(e.key==='Tab'){e.preventDefault();$('xpCelebrationClose').focus();}});
 $('wbLogin').onclick=async()=>{try{await window.YoshiAccount.login();}catch(error){$('wbAuthStatus').textContent='ログインできません：'+error.message;}};
 $('wbRetrySave').onclick=()=>void saveResult();$('wbRestorePending').onclick=restorePending;
 $('wbRangeStart').onclick=()=>{if(unit.length)chooseUnit();};$('wbSelectAll').onclick=()=>{unit=[...new Set(rows.filter(w=>w.stage===stage).map(w=>w.unit))];updateSelection();};$('wbClearUnits').onclick=()=>{unit=[];updateSelection();};
 $('wbInput').oninput=()=>{$('wbSubmit').disabled=answered||!W.normalize($('wbInput').value);};$('wbForm').onsubmit=e=>{e.preventDefault();if(answered)return;if(mode==='spelling')submit($('wbInput').value);else if(mode==='reorder'&&selected.length===parts.length)submit(selected.map(id=>parts.find(t=>t.id===id).text).join(' '));};$('wbUndo').onclick=()=>{if(!answered){selected=[];renderTokens();}};$('wbNext').onclick=()=>{if(!answered)return;if(++index<set.length)render();else finish();};$('wbFinish').onclick=()=>{screen('wbModes');};$('wbRetry').onclick=()=>start(mode);$('wbChoose').onclick=()=>chooseUnit();$('wbStageNav').onclick=()=>{screen('wbStages');renderStages();};$('wbUnitNav').onclick=()=>{if(stage)chooseStage(stage);};$('wbMethodNav').onclick=()=>{if(methodsVisited&&unit.length)chooseUnit();};$('wbChangeStage').onclick=$('wbStageNav').onclick;$('wbChangeUnits').onclick=$('wbUnitNav').onclick;
 $('wbMapView').onclick=()=>{rangeView='map';renderUnits();};$('wbListView').onclick=()=>{rangeView='list';renderUnits();};$('wbViewSelection').onclick=()=>{renderSelectedItems();$('wbSelectionDialog').showModal();};$('wbCloseSelection').onclick=()=>$('wbSelectionDialog').close();let mapResizeFrame=0;window.addEventListener('resize',()=>{cancelAnimationFrame(mapResizeFrame);mapResizeFrame=requestAnimationFrame(()=>{if(!$('wbStages').hidden)routeMap($('wbStageList'),[...$('wbStageList').querySelectorAll('button')],true);if(!$('wbUnits').hidden&&rangeView==='map')routeMap($('wbRangeScene'),[...$('wbUnitList').querySelectorAll('button')]);});});matchMedia('(max-width:760px)').addEventListener('change',()=>{if(!$('wbStages').hidden)renderStages();if(!$('wbUnits').hidden)renderUnits();});document.fonts?.ready.then(()=>{if(!$('wbUnits').hidden&&rangeView==='map')routeMap($('wbRangeScene'),[...$('wbUnitList').querySelectorAll('button')]);});$('wbFinish').dataset.exitResult='';
 window.YoshiPracticeExit?.register({
  controls:'#wbFinish,#wbStageNav,#wbUnitNav,#wbMethodNav,#wbChangeStage,#wbChangeUnits,#wbRetry,#wbChoose',
  preserveAfterSave:true,
  snapshot:()=>{
   if(!session||($('wbQuiz').hidden&&(!session.finished||session.confirmed||!session.uid||!records.length)))return null;
   const total=records.length,right=records.filter(r=>r.correct).length;
   return {total,right,xp:session.uid?right*YoshiPracticeXP.wordbookRate(session.stage,session.mode):0,
    saving,canSave:!!session.uid&&total>0&&!saving,note:saving?'保存が完了するまでお待ちください。':!session.uid?'ゲスト学習のため、記録とXPは保存されません。':!total?'解答してから保存できます。':''};
  },
  save:async()=>{if(!session.finished)finish(false);if(!await saveResult())throw Error('保存を確認できません');},
  discard:()=>{
   if(session?.uid){
    try{
     const key=pendingKey(session.uid);
     if(JSON.parse(sessionStorage.getItem(key)||'null')?.id===session.id)sessionStorage.removeItem(key);
    }catch{}
   }
   session=null;
  }
 });
 void load();
})();
