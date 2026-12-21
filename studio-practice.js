/* Adapters for published Studio groups. The regular practice decks and XP remain separate. */
(function(root){
 'use strict';
 const text=value=>typeof value==='string'?value.trim():'';
 const lesson=value=>text(value).replace(/^lesson\s+(\d+)$/i,'$1');
 const part=value=>text(value).replace(/^part\s*(\d+)$/i,'$1');
 const key=value=>text(value).normalize('NFKC').toLowerCase().replace(/[‘’]/g,"'").replace(/\s+/g,' ');
 // Daily and pair cloze use answers inside parentheses. Never expose an empty
 // worksheet blank or a Japanese direction as an English answer.
 function logicCard(type,q){
  const format=root.YoshiRonpyoFormat||(typeof module==='object'&&require('./studio-functions/ronpyo-format.js'));
  if(!format||format.validate(type,q))return null;
  const body=format.practiceText(type,q).split(/\r?\n/).map(line=>format.stripNumber(line.trim()))
   .filter(line=>line&&!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(line)).join(' ');
  const template=body.replace(/（\s*）/g,'( )');
  const count=format.blankCount(template);
  if(!count||/[()]/.test(template.replace(format.blanks,'')))return null;
  const rows=[];
  for(const variant of q.answer.split(/\r?\n/)){
   const answers=format.answers(variant);
   if(answers.length!==count||answers.some(a=>!a||/[()]/.test(a)))return null;
   let i=0;
   rows.push(template.replace(format.blanks,()=>'('+answers[i++]+')'));
  }
  return [rows.join('\n'),q.translation.split(/\r?\n/)[0]];
 }
 function collect(data){
  const groups=new Map();
  for(const entry of Array.isArray(data)?data:[]){
   if(!entry||typeof entry.publishedAt!=='string'||!Number.isFinite(Date.parse(entry.publishedAt))||
      !['英C','論表'].includes(entry.subject)||!entry.questions)continue;
   const id=lesson(entry.id),name=part(entry.name);
   if(!id||!name)continue;
   const slot=JSON.stringify([entry.subject,id,name]);
   const group=groups.get(slot)||{subject:entry.subject,id,name,words:[],cards:[],qa:[],seen:new Set()};
   groups.set(slot,group);
   for(const type of ['vocabulary','idiom','cloze','wordForm','qa','discussion','composition']){
    const questions=entry.questions[type];
    for(const item of Array.isArray(questions)?questions:[]){
     const question=text(item?.question),answer=text(item?.answer),explanation=text(item?.translation);
     const identity=(type==='idiom'?'vocabulary':type)+':'+key(question);
     if(!question||!answer||!explanation||group.seen.has(identity))continue;
     if(entry.subject==='論表'&&(type==='wordForm'||type==='cloze'&&(item.sourceOrder||/[（(]\s*[）)]/.test(question)))){
      const card=logicCard(type,item);
      if(card){group.cards.push(card);group.seen.add(identity);}
      continue;
     }
     if(type==='composition'&&entry.subject==='英C'&&item.conditions?.wordCount){
      (group.writing??=[]).push({
       id:item.studioQuestionId||'studio:'+JSON.stringify([entry.subject,id,name,type,key(question)]),
       subject:entry.subject,unitId:id,unitName:name,number:group.qa.length+group.writing.length+1,
       japanese:question,modelAnswer:answer,explanation,conditions:item.conditions,status:'公開',
      });
     }
     if(type==='cloze'&&!/\([^()]{1,150}\)/.test(question))continue;
     group.seen.add(identity);
     if(type==='vocabulary'||type==='idiom')group.words.push({word:question,meaning:answer,hint:explanation});
     if(type==='cloze')group.cards.push([question,answer+'\n'+explanation]);
     if(type==='qa'||type==='discussion')group.qa.push({
      id:'studio:'+JSON.stringify([entry.subject,id,name,type,key(question)]),
      subject:entry.subject,unitId:id,unitName:name,number:group.qa.length+1,
      japanese:question,modelAnswer:answer,...(entry.subject==='英C'&&type==='discussion'&&text(item.shortAnswer)?{shortAnswer:text(item.shortAnswer)}:{}),explanation,status:'公開',studioQa:type==='qa'?'closed':'open',
     });
    }
   }
  }
  return Array.from(groups.values(),({seen,...group})=>group);
 }
 async function fetchPublished(){
  const r=await root.fetch('./studio-content.json',{cache:'no-store',signal:AbortSignal.timeout(3000)});
  if(!r.ok)throw Error('公開教材の取得に失敗しました');
  const data=await r.json();
  if(!Array.isArray(data))throw Error('公開教材の形式が不正です');
  const visible=root.YoshiMaterialLessons?data.filter(root.YoshiMaterialLessons.published):data;
  root.YoshiLessonSeasons?.register?.(visible);
  return visible;
 }
 async function load(){
  try{return collect(await fetchPublished());}catch{return [];}
 }
 const api={collect,fetchPublished,load};
 if(typeof module==='object'&&module.exports)module.exports=api;
 root.YoshiStudioPractice=api;
})(typeof globalThis==='object'?globalThis:this);
