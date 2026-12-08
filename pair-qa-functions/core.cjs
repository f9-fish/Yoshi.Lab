'use strict';
const {createHash}=require('node:crypto');
class QAError extends Error{constructor(code,message){super(message);this.code=code;}}
const fail=(code,message)=>{throw new QAError(code,message);};
const text=v=>String(v??'').trim();
const part=v=>text(v).replace(/^part\s*/i,'').trim();
function parseQuestions(data){
 if(!Array.isArray(data))throw Error('Q&Aは配列で登録してください');
 const ids=new Set();
 return data.filter(q=>q?.status==='公開').map(q=>{
  const row={id:text(q.id),subject:text(q.subject),lesson:text(q.lesson).replace(/^lesson\s*/i,'').trim(),part:part(q.part),number:Number(q.number),question:text(q.question),modelAnswer:text(q.modelAnswer),acceptedAnswers:(Array.isArray(q.acceptedAnswers)?q.acceptedAnswers:[]).map(text).filter(Boolean),hints:(Array.isArray(q.hints)?q.hints:['','']).map(text),explanation:text(q.explanation),status:'公開'};
  if(text(q.shortAnswer))row.shortAnswer=text(q.shortAnswer);
  if(!row.id||row.subject!=='英C'||!row.lesson||!row.part||!Number.isInteger(row.number)||row.number<1||!row.question||!row.modelAnswer||!row.explanation||ids.has(row.id)||row.hints.length>2||row.acceptedAnswers.length>10||Buffer.byteLength(JSON.stringify(row))>16000)throw Error('公開Q&Aの必須項目・科目・ID重複・長さを確認してください');
  ids.add(row.id);return row;
 }).sort((a,b)=>a.lesson.localeCompare(b.lesson,'ja',{numeric:true})||a.part.localeCompare(b.part,'ja',{numeric:true})||a.number-b.number||a.id.localeCompare(b.id));
}
const version=rows=>createHash('sha256').update(JSON.stringify(rows)).digest('hex');
function catalog(rows){const sets=new Map();for(const q of rows){const key=JSON.stringify([q.lesson,q.part]);if(!sets.has(key))sets.set(key,[]);sets.get(key).push(q);}return [...sets.values()].map(list=>({subject:'英C',lesson:list[0].lesson,part:list[0].part,count:list.length,version:version(list)}));}
function asker(room,index=room.state.index){const size=room.rotation==='one'?1:room.rotation==='two'?2:Math.max(1,Math.ceil(room.questions.length/2));return Math.floor(index/size)%2===0?'A':'B';}
function member(room,uid){if(room.hostUid===uid)return 'A';if(room.guestUid===uid)return 'B';fail('permission-denied','この部屋の参加者ではありません');}
function expire(room,now){if(room.expiresAt<=now||!room.guestUid&&now>=room.createdAt+5*60000)fail('not-found','ペアの有効期限が切れました');}
function timeout(room,now){if(room.state.started&&room.duration&&room.state.index<room.questions.length&&!room.reveal&&now>=room.state.startedAt+room.duration*1000){room.reveal={index:room.state.index,ok:false,timeout:true};room.revision++;}return room;}
function view(room,uid,now){
 expire(room,now);const side=member(room,uid),i=room.state.index,current=room.questions[i],isAsker=side===asker(room),revealed=!!room.reveal;
 const visibleHints=current?(current.hints||[]).map((value,index)=>({stage:index+1,text:value})).filter(h=>h.text&&h.stage<=room.hintStage):[];
 const result={code:room.code,subject:'英C',lesson:room.lesson,part:room.part,mode:'textQA',side,guestJoined:!!room.guestUid,count:room.questions.length,rotation:room.rotation||'',duration:room.duration,state:{...room.state},revision:room.revision,reveal:room.reveal?{...room.reveal}:null,hints:visibleHints,hintRequested:!!room.hintRequested,answerOpen:isAsker&&!!room.answerOpen,serverNow:now,asker:asker(room)};
 if(room.endedAt){const graded=room.reveal?.index===i;return {...result,ended:true,endedBy:room.endedBy===room.hostUid?'A':'B',summary:{right:room.state.right+(graded&&room.reveal.ok?1:0),total:room.state.total+(graded?1:0)},hints:[],hasNextHint:false,answerOpen:false,reveal:null};}
 // No full snapshot, identities, future questions or model answer on the answerer before grading.
 if(current&&(isAsker||revealed||room.hintStage>0))result.question=current.question;
 if(current&&(revealed||isAsker&&room.answerOpen)){result.modelAnswer=current.modelAnswer;result.acceptedAnswers=[...current.acceptedAnswers];if(current.shortAnswer)result.shortAnswer=current.shortAnswer;}
 if(current&&revealed)result.explanation=current.explanation;
 if(current)result.hasNextHint=room.hintStage===0||current.hints.some((h,index)=>h&&index+1>room.hintStage);
 return result;
}
function createRoom({code,uid,lesson,part:partValue,duration,expectedVersion},rows,now){
 if(!/^0\d{5}$/.test(code)||!uid||![0,10,30,60].includes(duration))fail('invalid-argument','部屋の設定を確認してください');
 const questions=rows.filter(q=>q.subject==='英C'&&q.lesson===text(lesson)&&q.part===part(partValue));
 if(!questions.length)fail('not-found','このPartには公開問題がありません');
 if(version(questions)!==expectedVersion)fail('failed-precondition','教材が更新されています。ページを再読み込みしてください');
 if(questions.length>200||Buffer.byteLength(JSON.stringify(questions))>500000)fail('resource-exhausted','このPartの問題数・サイズが上限を超えています');
 return {code,hostUid:uid,guestUid:'',lesson:text(lesson),part:part(partValue),mode:'textQA',duration,questions:structuredClone(questions),createdAt:now,expiresAt:now+3*3600000,revision:0,rotation:'',hintStage:0,hintRequested:false,answerOpen:false,reveal:null,state:{started:false,index:0,right:0,total:0,startedAt:0,streakA:0,streakB:0}};
}
function act(source,uid,action,data,now){
 const room=structuredClone(source);expire(room,now);
 if(room.endedAt){member(room,uid);if(action==='get'||action==='end')return room;fail('failed-precondition','このペアワークは終了しました');}
 if(action==='join'){
  if(uid===room.hostUid)return room;
  if(room.guestUid&&room.guestUid!==uid)fail('permission-denied','この部屋は2人が参加済みです');
  room.guestUid=uid;room.revision++;return room;
 }
 const side=member(room,uid);
 if(action==='end'){
  if(!room.state.started)fail('failed-precondition','開始後に終了できます');
  if(room.state.index>=room.questions.length)return room;
  room.endedAt=now;room.endedBy=uid;room.revision++;return room;
 }
 timeout(room,now);
 if(action==='get')return room;
 if(action==='rotation'){
  if(side!=='A'||!room.guestUid||room.rotation||room.state.started)fail('permission-denied','交代設定は生徒Aが開始前に行います');
  if(!['half','one','two'].includes(data.rotation))fail('invalid-argument','交代設定を確認してください');room.rotation=data.rotation;
 }else if(action==='start'){
  if(side!=='A'||!room.guestUid||!room.rotation||room.state.started)fail('permission-denied','生徒Aが役割確認後に開始します');room.state.started=true;room.state.startedAt=now;
 }else{
  if(!room.state.started||room.state.index>=room.questions.length||data.index!==room.state.index)fail('failed-precondition','問題が変わりました。最新の画面を確認してください');
  const isAsker=side===asker(room),q=room.questions[room.state.index];
  if(action==='hint-request'){if(isAsker||room.reveal||room.hintStage>0&&!q.hints.some((h,i)=>h&&i+1>room.hintStage))fail('permission-denied','回答中のみヒントをお願いできます');room.hintRequested=true;}
  else{
   if(!isAsker)fail('permission-denied','出題者だけが操作できます');
   if(action==='answer-open'){if(room.reveal)fail('failed-precondition','判定済みです');room.answerOpen=true;}
   else if(action==='hint-next'){
    if(room.reveal)fail('failed-precondition','判定済みです');
    let next=q.hints.findIndex((h,i)=>h&&i+1>room.hintStage);if(next<0&&room.hintStage===0)next=0;if(next<0)fail('failed-precondition','これ以上のヒントはありません');room.hintStage=next+1;room.hintRequested=false;
   }else if(action==='grade'){
    if(room.reveal||!room.answerOpen||typeof data.ok!=='boolean')fail('failed-precondition','解答を確認してから判定してください');room.reveal={index:room.state.index,ok:data.ok,timeout:false};
   }else if(action==='next'){
    if(!room.reveal)fail('failed-precondition','判定後に次へ進めます');
    const s=room.state,key='streak'+(asker(room)==='A'?'B':'A'),ok=room.reveal.ok;
    s[key]=ok?(s[key]||0)+1:0;s.index++;s.right+=ok?1:0;s.total++;s.startedAt=now;
    room.reveal=null;room.answerOpen=false;room.hintStage=0;room.hintRequested=false;
   }else fail('invalid-argument','操作を確認してください');
  }
 }
 room.revision++;return room;
}
module.exports={QAError,parseQuestions,catalog,version,asker,createRoom,act,view};
