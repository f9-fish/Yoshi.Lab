/* Published Studio Q&A uses the existing Spark room and question snapshot format. */
(function(root){
 'use strict';
 const studio=typeof module==='object'?require('./studio-practice.js'):root.YoshiStudioPractice;
 const modes={open:'オープンクエスチョン',closed:'クローズドクエスチョン',both:'両方'};
 const questionKey=question=>question.normalize('NFKC').trim().toLowerCase().replace(/[‘’]/g,"'").replace(/\s+/g,' ');
 function combine(legacy,studioRows){
  const seen=new Set();
  return [...legacy,...studioRows].filter(({question})=>{
   const key=questionKey(question);
   if(seen.has(key))return false;
   seen.add(key);
   return true;
  });
 }
 const encodeLesson=(subject,id)=>'studio:'+subject+':'+id;
 function decodeLesson(value){
  const match=/^studio:(英C|論表):(.+)$/.exec(value);
  return match?{subject:match[1],lesson:match[2],studio:true}:{subject:'英C',lesson:value};
 }
 function entries(data,mode){
  return studio.collect(data).flatMap(group=>{
   const wireLesson=encodeLesson(group.subject,group.id);
   if(wireLesson.length>80||group.name.length>80)return [];
   const seen=new Set(),rows=[];
   for(const item of group.qa){
    if(mode!=='both'&&mode!==item.studioQa)continue;
    const question=item.japanese,modelAnswer=item.modelAnswer,explanation=item.explanation;
    const key=questionKey(question);
    if(seen.has(key)||modelAnswer.length>4000||explanation.length>4000||
       JSON.stringify({kind:'pair-qa-question-v1',question,hint:''}).length>4000)continue;
    seen.add(key);
    const number=rows.length+1;
    rows.push({id:'studio-'+number,number,question,modelAnswer,acceptedAnswers:[],explanation,
     ...(item.shortAnswer?{shortAnswer:item.shortAnswer}:{})});
   }
   return rows.length&&rows.length<=200?[{subject:group.subject,id:group.id,name:group.name,wireLesson,count:rows.length,rows}]:[];
  });
 }
 async function load(){
  try{
   const response=await root.fetch('./studio-content.json',{cache:'no-store',signal:AbortSignal.timeout(5000)});
   if(response.ok){
    const data=await response.json();
    if(Array.isArray(data))return data;
   }
  }catch{}
  throw Error('本文Q&Aを読み込めませんでした。通信を確認して再試行してください。');
 }
 const validSimple=row=>row&&['legacy','studio'].includes(row.source)&&
  (row.source!=='legacy'||typeof row.id==='string')&&
  ['lesson','part','originalQuestion','originalAnswer','question','answer'].every(field=>
   typeof row[field]==='string'&&row[field].trim()&&row[field].length<=1000)&&
  /^[^?\r\n]+\?$/.test(row.question)&&!/[\r\n]/.test(row.answer);
 function simplify(rows,variants,{source,lesson,part,closedQuestions=new Set()}){
  return rows.map(row=>{
   if(closedQuestions.has(row.question))return row;
   const match=variants.filter(item=>validSimple(item)&&item.source===source&&
    item.lesson===lesson&&item.part===part&&(source!=='legacy'||item.id===row.id)&&
    item.originalQuestion===row.question&&item.originalAnswer===row.modelAnswer);
   if(match.length!==1)return row;
   const [{question,answer}]=match;
   // Spark stores both answers in its existing protected model-answer cell.
   const encoded='簡単 ver.：'+answer+'\n難しい ver.：'+row.modelAnswer;
   return encoded.length<=4000?{...row,question,shortAnswer:answer}:row;
  });
 }
 async function loadSimple(){
  try{
   const response=await root.fetch('./pair-qa-simple.json',{cache:'no-store',signal:AbortSignal.timeout(2500)});
   if(response.ok){
    const rows=await response.json();
    if(Array.isArray(rows))return rows;
   }
  }catch{}
  return [];
 }
 async function version(rows){
  const digest=await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(rows)));
  return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
 }
 const api={modes,combine,entries,decodeLesson,load,version,simplify,loadSimple};
 if(typeof module==='object')module.exports=api;else root.YoshiPairStudioQA=api;
})(typeof window==='object'?window:globalThis);
