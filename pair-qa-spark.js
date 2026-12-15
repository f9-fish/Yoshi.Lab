/* Spark adapter. All authorization must also be enforced by the proposed RTDB Rules. */
(function(root){
 'use strict';
 const base='pairQaSpark',sdk='https://www.gstatic.com/firebasejs/13.1.0/';
 const fail=(code,message)=>{const e=Error(message);e.code=code;throw e;};
 function encodeQuestionHint(question,hint=''){
  if(typeof question!=='string'||!question.trim()||typeof hint!=='string')throw Error('質問ヒントの形式を確認してください');
  const value=JSON.stringify({kind:'pair-qa-question-v1',question,hint});
  if(value.length>4000)throw Error('質問とヒントが長すぎます');return value;
 }
 function decodeHint(value){
  try{const p=JSON.parse(value);if(p?.kind==='pair-qa-question-v1'&&typeof p.question==='string'&&typeof p.hint==='string')return {question:p.question,hint:p.hint};}catch{}
  return {question:'',hint:typeof value==='string'?value:''};
 }
 function inflate(raw){return {...raw,guestUid:raw.guestUid||'',rotation:raw.rotation||'',reveal:raw.reveal||null,questions:Array.from({length:raw.count},(_,i)=>({question:'',modelAnswer:'',acceptedAnswers:[],explanation:'',hints:[raw.hintMasks[i]&1?'hint':'',raw.hintMasks[i]&2?'hint':'']}))};}
 function pack(room,action){const {questions,...raw}=room;return {...raw,lastAction:action};}
 function questionOrder(rows,order='ordered',random=Math.random){
  if(order==='ordered')return rows;
  if(order!=='random')fail('invalid-argument','出題順を確認してください');
  const shuffled=[...rows];
  for(let i=shuffled.length-1;i>0;i--){
   const j=Math.floor(random()*(i+1));
   [shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];
  }
  return shuffled;
 }
 const ALL_PARTS='__ALL_PARTS__';
 async function loadAllParts(data,loadPart,studio){
  const sources=data.sources;
  const slot=studio.decodeLesson(data.lesson);
  const valid=source=>{
   const next=studio.decodeLesson(source.lesson);
   return next.subject===slot.subject&&next.lesson===slot.lesson&&typeof source.part==='string'&&
    source.part.length>0&&source.part!==ALL_PARTS&&!source.sources;
  };
  if(!Array.isArray(sources)||!sources.length||sources.length>200||!sources.every(valid)||
     new Set(sources.map(source=>source.part)).size!==sources.length||await studio.version(sources)!==data.version)
   fail('invalid-argument','全パートの教材を確認してください');
  const parts=await Promise.all(sources.map(source=>loadPart({...source,duration:data.duration})));
  const rows=studio.combine(parts.flatMap((questions,index)=>questions.map(q=>({...q,part:sources[index].part}))),[]);
  if(!rows.length||rows.length>200)fail('invalid-argument','全パートの問題数は200問までです。Partごとに選んでください');
  return rows;
 }
 function snapshotId(q){
  if(!q.part)return q.id;
  const id=JSON.stringify([q.id,q.part]);
  if(id.length>200)fail('invalid-argument','問題IDとPartの長さを確認してください');
  return id;
 }
 function snapshotIdentity(id){
  if(typeof id==='string'&&id.startsWith('[')){
   try{
    const value=JSON.parse(id);
    if(Array.isArray(value)&&value.length===2&&value.every(part=>typeof part==='string'))
     return {id:value[0],part:value[1]};
   }catch{}
  }
  return {id};
 }
 function factory({db,uid,api,core,loadQuestions,now=Date.now,random=()=>crypto.getRandomValues(new Uint32Array(1))[0]%100000}){
  const path=(area,code,suffix='')=>api.ref(db,`${base}/${area}/${code}${suffix}`);
  const member=r=>r.hostUid===uid||r.guestUid===uid;
  async function read(code){const r=(await api.get(path('rooms',code))).val();if(!r)fail('not-found','部屋がありません');if(!member(r))fail('permission-denied','参加者ではありません');return r;}
  async function display(raw){
   const room=inflate(raw),value=core.view(room,uid,now()),i=room.state.index;
   if(root.YoshiPairStudioQA)Object.assign(value,root.YoshiPairStudioQA.decodeLesson(raw.lesson));
   if(value.ended)return value;
   // Only the current asker, or both participants after grading, may read this snapshot row.
   if(room.state.started&&i<room.count&&(value.side===value.asker||room.reveal)){
    const q=(await api.get(path('questions',room.code,'/'+i))).val();
    if(!q)fail('failed-precondition','問題スナップショットがありません');
    value.question=q.question;
    value.modelAnswer=q.modelAnswer;value.acceptedAnswers=q.acceptedAnswers||[];
    const identity=snapshotIdentity(q.id);
    if(raw.part===ALL_PARTS&&identity.part)value.questionPart=identity.part;
    if(identity.id?.startsWith('studio-open-')&&value.acceptedAnswers.length)value.shortAnswer=value.acceptedAnswers[0];
    if(!value.shortAnswer&&value.modelAnswer.startsWith('簡単 ver.：')){
     const variants=/^簡単 ver\.：([^\r\n]+)\r?\n難しい ver\.：([\s\S]+)$/.exec(value.modelAnswer);
     if(variants){value.shortAnswer=variants[1];value.modelAnswer=variants[2];}
    }
    if(room.reveal)value.explanation=q.explanation;
   }
   value.hints=[];
   // Old rooms may have no first-stage payload; preserve their available hint controls.
   value.hasNextHint=!!room.questions[i]?.hints.some((h,j)=>h&&j+1>room.hintStage);
   for(let stage=1;stage<=room.hintStage;stage++){
    const text=(await api.get(path('hints',room.code,`/${i}/${stage}`))).val(),hint=decodeHint(text);
    if(hint.question)value.question=hint.question;
    if(hint.hint)value.hints.push({stage,text:hint.hint});
   }
   return value;
  }
  async function safeDisplay(raw){
   try{return await display(raw);}catch(error){
    if(!String(error.code).toLowerCase().includes('permission'))throw error;
    const current=await read(raw.code);if(current.revision===raw.revision)throw error;return display(current);
   }
  }
  async function call(data){
   if(!uid)fail('unauthenticated','匿名ログインが必要です');
   if(data.action==='create'){
    const rows=questionOrder(await loadQuestions(data),data.questionOrder),firstHints=rows.map(q=>encodeQuestionHint(q.question)),ids=rows.map(q=>data.part===ALL_PARTS?snapshotId(q):q.id),time=now();
    for(let attempt=0;attempt<8;attempt++){
     const code=String(random()).padStart(6,'0'),count=rows.length;
     const raw={code,hostUid:uid,guestUid:'',lesson:data.lesson,part:data.part,mode:'textQA',duration:data.duration,count,version:data.version,hintMasks:'1'.repeat(count),createdAt:time,expiresAt:time+10800000,revision:0,rotation:'',hintStage:0,hintRequested:false,answerOpen:false,ready:false,lastAction:'create',state:{started:false,index:0,right:0,total:0,startedAt:0,streakA:0,streakB:0}};
     try{await api.set(path('rooms',code),raw);}catch(e){if(String(e.code).toLowerCase().includes('permission'))continue;throw e;}
     const privateRows={},hints={};rows.forEach((q,i)=>{privateRows[i]={index:i,id:ids[i],number:q.number,question:q.question,modelAnswer:q.shortAnswer?'簡単 ver.：'+q.shortAnswer+'\n難しい ver.：'+q.modelAnswer:q.modelAnswer,acceptedAnswers:q.acceptedAnswers,explanation:q.explanation};hints[`${i}/1`]=firstHints[i];});
     await api.set(path('questions',code),privateRows);if(Object.keys(hints).length)await api.update(path('hints',code),hints);
     await api.update(path('rooms',code),{ready:true});return safeDisplay(await read(code));
    }fail('resource-exhausted','ルームを作れません。Rulesの設定と通信を確認してください。');
   }
   if(!/^0\d{5}$/.test(data.code||''))fail('invalid-argument','参加コードを確認してください');
   if(data.action==='join'){
    // Blind, write-once claim: a non-member cannot read the room to discover its occupants.
    await api.set(path('rooms',data.code,'/guestUid'),uid);return safeDisplay(await read(data.code));
   }
   let raw=await read(data.code);
   if(raw.endedAt&&(data.action==='get'||data.action==='end'))return safeDisplay(raw);
   if(data.action!=='get'||raw.state.started&&raw.duration&&!raw.reveal&&raw.state.index<raw.count&&now()>=raw.state.startedAt+raw.duration*1000){
    const expected=raw.revision;
    const result=await api.runTransaction(path('rooms',data.code),old=>{
     if(!old||data.action!=='end'&&old.revision!==expected)return;
     const r=inflate(old),time=now(),timedOut=r.state.started&&r.duration&&!r.reveal&&r.state.index<r.count&&time>=r.state.startedAt+r.duration*1000;
     const action=timedOut&&data.action!=='end'?'get':data.action,changed=core.act(r,uid,action,data,time);
     if(changed.revision===r.revision)return;
     const next=pack(changed,action);if(action==='start'||action==='next')next.state.startedAt=api.serverTimestamp();if(action==='end')next.endedAt=api.serverTimestamp();return next;
    },{applyLocally:false});
    if(!result.committed){
     if(data.action==='end'){const current=await read(data.code);if(current.endedAt||current.state.index>=current.count)return safeDisplay(current);}
     fail('failed-precondition','状態が更新されました。最新の画面で操作してください');
    }raw=result.snapshot.val();
   }
   return safeDisplay(raw);
  }
  function watch(code,accept,error){
   let stopped=false,serial=Promise.resolve(),timer,latest,ticking=false;
   const stop=api.onValue(path('rooms',code),snap=>{
    const raw=snap.val();latest=raw;serial=serial.catch(()=>{}).then(async()=>{if(stopped)return;if(!raw)fail('not-found','部屋がありません');const value=await safeDisplay(raw);if(!stopped&&latest===raw){accept(value);if(value.ended){stopped=true;stop();clearInterval(timer);}}}).catch(e=>{if(!stopped&&latest===raw)error(e,{stopped:false});});
   },e=>{if(!stopped){stopped=true;clearInterval(timer);error(e,{stopped:true});}});
   // A get applies an expired question's server-checked timeout, even without button presses.
   timer=setInterval(()=>{
    if(stopped||!latest||latest.endedAt||ticking)return;
    if(now()>=latest.expiresAt||!latest.guestUid&&now()>=latest.createdAt+300000){stopped=true;stop();clearInterval(timer);error(Object.assign(Error('部屋の有効期限が切れました'),{code:'not-found'}),{stopped:true});return;}
    if(latest.state.started&&latest.duration&&!latest.reveal&&latest.state.index<latest.count&&now()>=latest.state.startedAt+latest.duration*1000){ticking=true;void call({action:'get',code}).then(v=>{if(!stopped)accept(v);}).catch(e=>{if(!stopped&&!String(e.code).endsWith('failed-precondition'))error(e,{stopped:false});}).finally(()=>{ticking=false;});}
   },1000);
   return ()=>{stopped=true;stop();clearInterval(timer);};
  }
  return {call,watch};
 }
 let connection;
 async function connect(app){
  if(!connection)connection=Promise.all([import(sdk+'firebase-database.js'),import(sdk+'firebase-auth.js')]).then(([api,a])=>{
   const auth=a.getAuth(app),uid=auth.currentUser?.uid;if(!uid||!auth.currentUser.isAnonymous)fail('unauthenticated','匿名ログインが必要です');
   const db=api.getDatabase(app);let offset=0;api.onValue(api.ref(db,'.info/serverTimeOffset'),s=>{offset=Number(s.val())||0;});
   return factory({db,uid,api,core:root.YoshiPairQASparkCore,now:()=>Date.now()+offset,loadQuestions:async function loadQuestions(data){
    const studio=root.YoshiPairStudioQA;
    if(![0,10,30,60].includes(data.duration))throw Error('制限時間を確認してください');
    if(data.part===ALL_PARTS)return loadAllParts(data,loadQuestions,studio);
    async function legacyRows(lesson,version){
     const response=await fetch('./pair_text_qa.json',{cache:'no-store',signal:AbortSignal.timeout(10000)});
     if(!response.ok)throw Error('本文Q&Aを読み込めません');
     const all=await response.json();
     if(!Array.isArray(all))throw Error('教材形式が不正です');
     const rows=all.filter(q=>q.status==='公開'&&q.subject==='英C'&&q.lesson===lesson&&q.part===data.part).sort((a,b)=>a.number-b.number||a.id.localeCompare(b.id));
     if(!rows.length||rows.length>200)throw Error('問題数を確認してください');
     if(await studio.version(rows)!==version)fail('failed-precondition','教材が更新されました。再読み込みしてください');
     return rows;
    }
    const source=studio?.decodeLesson(data.lesson);
    if(!source?.studio){
     const rows=await legacyRows(data.lesson,data.version);
     return studio.simplify(rows,await studio.loadSimple(),{source:'legacy',lesson:data.lesson,part:data.part});
    }
    if(!Object.hasOwn(studio.modes,data.studioMode))throw Error('出題形式を確認してください');
    const published=await studio.load();
    const find=mode=>studio.entries(published,mode).find(g=>g.wireLesson===data.lesson&&g.name===data.part);
    const entry=find(data.studioMode);
    if(!entry||await studio.version(entry.rows)!==data.version)fail('failed-precondition','教材が更新されました。ページを再読み込みして選び直してください');
    if(!data.legacyVersion&&(source.subject!=='英C'||data.studioMode==='closed'))return entry.rows;
    const variants=await studio.loadSimple();
    const slot={lesson:source.lesson,part:data.part};
    const closedQuestions=new Set(data.studioMode==='both'?find('closed')?.rows.map(q=>q.question):[]);
    const simplify=(rows,kind)=>studio.simplify(rows,variants,{...slot,source:kind,closedQuestions:kind==='studio'?closedQuestions:undefined});
    if(!data.legacyVersion)return simplify(entry.rows,'studio');
    if(source.subject!=='英C'||data.studioMode==='closed')throw Error('出題形式を確認してください');
    const legacy=await legacyRows(source.lesson,data.legacyVersion);
    const combined=studio.combine(legacy,entry.rows);
    if(combined.length>200)throw Error('このPartは問題数が多いため、別の出題形式を選んでください');
    const originals=new Set(legacy);
    return combined.map(row=>simplify([row],originals.has(row)?'legacy':'studio')[0]);
   }});
  }).catch(e=>{connection=null;throw e;});return connection;
 }
 const api={questionOrder,loadAllParts,snapshotId,snapshotIdentity,factory,inflate,pack,encodeQuestionHint,decodeHint,call:async(app,data)=>(await connect(app)).call(data),watch(app,code,accept,error){let cancelled=false,stop;void connect(app).then(c=>{if(!cancelled)stop=c.watch(code,accept,error);}).catch(e=>{if(!cancelled)error(e,{stopped:true});});return ()=>{cancelled=true;stop?.();};}};
 if(typeof module==='object')module.exports=api;else root.YoshiPairQASpark=api;
})(typeof window==='object'?window:globalThis);
