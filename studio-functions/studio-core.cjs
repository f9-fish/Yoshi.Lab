'use strict';
const LEGACY_TYPES=['vocabulary','cloze','qa','trueFalse','discussion'];
const PRACTICE_TYPES=['vocabulary','idiom','cloze','qa','discussion'];
const ronpyo=require('./ronpyo-format.js');
const LOGIC_ONLY=['wordForm','reorder','composition'];
const TYPES=[...LEGACY_TYPES,'idiom',...LOGIC_ONLY];
const SHEET_TYPE_LABELS=Object.freeze({
 vocabulary:'単語',idiom:'熟語',cloze:'穴あき問題',qa:'クローズドQ&A',discussion:'オープンQ&A',
 trueFalse:'T/F問題',wordForm:'語形変化',reorder:'並べ替え',composition:'英作文',source:'教材本文',
});
const SHEET_TYPES_BY_LABEL=new Map(Object.entries(SHEET_TYPE_LABELS).map(([type,label])=>[label,type]));
function canonicalSheetType(value){
 if(typeof value!=='string')return '';
 const type=value.normalize('NFKC').trim();
 return Object.hasOwn(SHEET_TYPE_LABELS,type)?type:SHEET_TYPES_BY_LABEL.get(type)||'';
}
const compactQuestions=map=>Object.fromEntries(Object.entries(map).filter(([type,items])=>!LOGIC_ONLY.includes(type)||items.length));
const CLOSED_QA_PROMPT="qa: question=an English Yes/No comprehension question grounded in the passage (no WH or either/or questions), answer=begin with Yes or No and give a grammatically matching short answer, e.g. Yes, he did. / No, he didn't. Optionally add brief supporting evidence. translation=Japanese translation of the question.";
const OPEN_QA_PROMPT='discussion: question=an English non-Yes/No reading comprehension question starting with What, Who, Whom, Whose, When, Where, Why, How, or Which. Ask for information stated in the passage or a reasonable inference supported by it. Do not ask for personal opinions, experiences, hypotheticals, or discussion. answer=a specific English model answer based on the passage. translation=Japanese translation of the question.';
const OPEN_QA_DUAL_PROMPT='For English Communication discussion only, write one easy-to-read question of about 5–10 words using basic vocabulary and grammar for first-year Japanese high-school students. Ask one thing; avoid nested clauses and unnecessary modifiers. Keep answer as a natural complete English model sentence. Add shortAnswer, a natural short answer of about 3–7 words; a clear phrase is fine. Both answers must match the same question and passage evidence. Keep essential context and prefer accuracy and natural English over word counts. Do not truncate.';
const openQuestion=/^(?:what|who|whom|whose|when|where|why|how|which)\s+[^?]+\?$/i;
const personalQuestion=/\b(?:in your opinion|what (?:do you think|is your opinion)|how do you feel|(?:would|could|should) you|if you|your (?:own )?(?:experience|opinion))\b/i;
function validGeneratedOpenQa(items){
 return items.every(({question,answer,translation})=>openQuestion.test(question)&&!personalQuestion.test(question)&&
  /[a-z]/i.test(answer)&&!/^(?:yes|no)(?:$|[,.!?;:])/i.test(answer)&&/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(translation));
}
const closedQuestion=/^(?:am|is|are|was|were|do|does|did|have|has|had|can|could|may|might|must|shall|should|will|would|(?:is|are|was|were|do|does|did|have|has|had|could|might|must|should|would)n['’]t|won['’]t|can['’]t)\s+[^?]+\?$/i;
const closedAnswer=/^(?:Yes|No)(?=$|[\s,.!?;:])/;
function validGeneratedClosedQa(items){
 return items.every(({question,answer})=>closedQuestion.test(question)&&closedAnswer.test(answer));
}
// Keep both answers in the existing Sheets answer cell; legacy single answers stay plain.
const marker='\n【解答条件】';
function sheetAnswer(item){
 if(item.conditions)return item.answer+marker+JSON.stringify(item.conditions);
 return item.shortAnswer?'簡単 ver.：'+item.shortAnswer+'\n難しい ver.：'+item.answer:item.answer;
}
function readSheetQuestion(type,question,answer,translation,id){
 if(type==='discussion'&&typeof answer==='string'&&/^簡単 ver\.[：:]/.test(answer)){
  const pair=/^簡単 ver\.[：:]([^\r\n]*)\r?\n難しい ver\.[：:]([\s\S]+)$/.exec(answer);
  if(!pair)throw bad('解答セルの「簡単 ver.」と「難しい ver.」を確認してください');
  return {question,shortAnswer:pair[1].trim(),answer:pair[2].trim(),translation};
 }
 let conditions;
 if(type==='composition'&&answer.includes(marker)){
  const pos=answer.indexOf(marker);
  try{conditions=JSON.parse(answer.slice(pos+marker.length));}catch{throw bad('解答条件の形式を確認してください');}
  answer=answer.slice(0,pos);
 }
 const order=/:original:(\d+)$/.exec(id);
 return {question,answer,translation,...(conditions!==undefined?{conditions}:{}),...(order?{sourceOrder:Number(order[1])}:{})};
}
function trimmed(value){return typeof value==='string'?value.trim():''}
function checkInput(obj){
 if(!obj||typeof obj!=='object'||Array.isArray(obj))throw bad('教材入力がありません');
 const subject=trimmed(obj.subject),lesson=trimmed(obj.lesson),part=trimmed(obj.part),source=trimmed(obj.source),count=Number(obj.count);
 if(!['英C','論表'].includes(subject))throw bad('科目が不正です');
 if(!lesson||lesson.length>80||/[<>]/.test(lesson))throw bad('Lessonを確認してください');
 if(!part||part.length>30||/[<>]/.test(part))throw bad('Partを確認してください');
 if(!source||source.length>20000)throw bad('本文を2万文字以内で入力してください');
 if(!Number.isInteger(count)||count<1||count>15)throw bad('問題数は1〜15にしてください');
 return {subject,lesson,part,source,count,...([2,3].includes(obj.practiceFormat)?{practiceFormat:obj.practiceFormat}:{})};
}
function generationCounts(input){
 if(input.counts===undefined)return null;
 const {counts}=input;
 const types=input.practiceFormat===3&&input.subject==='論表'?ronpyo.types:input.subject==='英C'&&counts&&Object.hasOwn(counts,'composition')?[...PRACTICE_TYPES,'composition']:PRACTICE_TYPES;
 if(!counts||typeof counts!=='object'||Array.isArray(counts)||
    Object.keys(counts).length!==types.length||
    !types.every(type=>Object.hasOwn(counts,type)&&Number.isInteger(counts[type])&&counts[type]>=0&&counts[type]<=20))
  throw bad('各分類の問題数は0〜20の整数で指定してください');
 if(!types.some(type=>counts[type]>0))throw bad('いずれかの分類を1問以上指定してください');
 if(input.practiceFormat!==2&&(input.practiceFormat!==3||input.subject!=='論表'))throw bad('新しい教材形式で分類別の問題数を指定してください');
 return Object.fromEntries(types.map(type=>[type,counts[type]]));
}
function bad(message){const e=new Error(message);e.status=400;return e}
function checkQuestions(raw,{allowEmpty=false,requireAllTypes=true,generationTypes=null,maxPerType,maxTotal=100,subject}={}){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw bad('問題一覧が不正です');
 const result={},seen=new Set();
 for(const type of TYPES){
  if(!Array.isArray(raw[type])){
   if(requireAllTypes&&(generationTypes||LEGACY_TYPES).includes(type))throw bad(type+'の問題配列がありません');
   result[type]=[];continue;
  }
  const original=subject==='論表'&&ronpyo.types.includes(type)&&raw[type].every(item=>item?.sourceOrder);
  if(raw[type].length>(maxPerType??(original?maxTotal:25)))throw bad(type+'の問題数が多すぎます');
  result[type]=raw[type].map((item,i)=>{
   if(!item||typeof item!=='object'||Array.isArray(item))throw bad(type+'の問'+(i+1)+'が不正です');
   const data={question:trimmed(item.question),answer:trimmed(item.answer),translation:trimmed(item.translation)};
   if(Object.values(data).some(x=>!x||x.length>3000))throw bad(type+'の問'+(i+1)+'の問題・解答・訳を確認してください');
   if(item.sourceOrder!==undefined){
    if(subject!=='論表'||!ronpyo.types.includes(type)||!Number.isInteger(item.sourceOrder)||item.sourceOrder<1||item.sourceOrder>100)
     throw bad('原文の出題順が不正です');
    data.sourceOrder=item.sourceOrder;
   }
   if(type==='cloze'&&!ronpyo.blankCount(ronpyo.practiceText(type,data))&&!(/\([^()]{1,150}\)/.test(data.question)))throw bad('穴埋めには正解を ( ) で囲んだ英文が必要です');
   if(type==='composition'&&data.answer.includes(marker))throw bad('模範解答に解答条件の区切りを含めないでください');
   if(type==='composition'&&item.conditions!==undefined){
    try{data.conditions=ronpyo.writingConditions({...data,conditions:item.conditions});}
    catch(e){throw bad('英作文・和訳の問'+(i+1)+'：'+e.message);}
    if(sheetAnswer(data).length>3000)throw bad('解答と条件を合わせて3000文字以内にしてください');
   }
   if(subject==='英C'&&type==='composition'&&(!data.conditions?.wordCount||ronpyo.blankCount(data.question)))throw bad('英Cの英作文には条件付きの全文英作文を指定してください');
   if(subject==='英C'&&(['wordForm','reorder'].includes(type)||type==='cloze'&&ronpyo.blankCount(data.question)))throw bad('論表専用の問題形式です');
   if(type==='discussion'&&subject!=='論表'&&item.shortAnswer!==undefined){
    const short=trimmed(item.shortAnswer);
    if(!short||short.length>3000||/[\r\n]/.test(short))throw bad('簡単 ver. の解答を1行で入力してください');
    data.shortAnswer=short;
   }
   const formatError=ronpyo.validate(type,data);
   if(formatError)throw bad(formatError);
   if(type==='trueFalse'&&!['True','False'].includes(data.answer))throw bad('True / Falseの正解はTrueまたはFalseとしてください');
   const key=type+':'+data.question.toLocaleLowerCase('en').replace(/\s+/g,' ');
   if(seen.has(key))throw bad(type+'に重複した問題があります');
   seen.add(key);return data;
  });
 }
 if(!allowEmpty&&!(generationTypes||(result.idiom.length?PRACTICE_TYPES:LEGACY_TYPES)).every(t=>result[t].length))throw bad('5種類すべての問題を生成できませんでした。再生成してください');
 if(Object.values(result).reduce((n,arr)=>n+arr.length,0)>maxTotal)throw bad('教材の問題数が上限を超えています');
 return result;
}
function normalizedKey(x){
 const lesson=String(x.id??x.lesson??'').trim().replace(/^lesson\s+(\d+)$/i,'$1');
 const part=String(x.name??x.part??'').trim().replace(/^part\s*(\d+)$/i,'$1');
 return String(x.subject||'').trim()+'\0'+lesson+'\0'+part;
}
function describeSlot(x){return x.subject+' / Lesson '+(x.id??x.lesson)+' / Part '+(x.name??x.part)}
function normalizeContent(groups){
 if(!Array.isArray(groups)||groups.length>2500)throw bad('教材データが多すぎます');
 const ids=new Set();
 for(const group of groups){
  if(!group||typeof group!=='object'||!group.questions)throw bad('教材グループの形式が不正です');
  if(!['英C','論表'].includes(group.subject)||!trimmed(group.id)||!trimmed(group.name))throw bad('教材グループのIDが不正です');
  const id=normalizedKey(group);if(ids.has(id))throw bad('単元IDが重複しています');ids.add(id);
  checkQuestions(group.questions,{allowEmpty:true,maxPerType:500,maxTotal:1000,subject:group.subject});
 }
 return groups.sort((a,b)=>a.subject.localeCompare(b.subject,'ja')||
  a.id.localeCompare(b.id,'ja',{numeric:true})||a.name.localeCompare(b.name,'ja',{numeric:true}));
}
const questionKey=value=>trimmed(value).normalize('NFKC').toLowerCase().replace(/[‘’]/g,"'").replace(/\s+/g,' ');
function additions(existing,proposed){
 const seen=new Set();
 const identity=(kind,item)=>(kind==='idiom'?'vocabulary':kind)+':'+questionKey(item.question);
 for(const type of TYPES)for(const item of existing?.questions[type]||[])seen.add(identity(type,item));
 return Object.fromEntries(TYPES.map(type=>[type,(proposed[type]||[]).filter(item=>{
  const key=identity(type,item);if(seen.has(key))return false;
  seen.add(key);return true;
 })]));
}
function mergeQuestions(existing,added){
 return Object.fromEntries(TYPES.map(type=>[type,[...(existing?.questions[type]||[]),...(added[type]||[])]]));
}
function containsQuestions(group,questions){
 return TYPES.every(type=>(questions[type]||[]).every(item=>(group?.questions[type]||[]).some(candidate=>
  candidate.question===item.question&&sheetAnswer(candidate)===sheetAnswer(item)&&candidate.translation===item.translation&&candidate.shortAnswer===item.shortAnswer)));
}
function prepareComposition(item,generated){
 if(!item||typeof item.question!=='string'||typeof item.answer!=='string')throw bad('問題と模範解答が必要です');
 if(!generated&&ronpyo.isTranslation('composition',item)){
  item.conditions=ronpyo.writingConditions(item);
  return;
 }
 if(generated){
  if(!/[ぁ-んァ-ヶ一-龠]/u.test(item.question)||ronpyo.isTranslation('composition',item))throw bad('英作文には日本語の問題文が必要です');
  if(!item.conditions?.requiredExpressions?.length&&!item.conditions?.opening?.trim()&&!item.conditions?.grammar?.trim())
   throw bad('英作文に指定語句、書き出し、文法のいずれかが必要です');
 }
 if(!item.conditions&&item.answer!=='要確認'&&!item.answer.includes('\n'))item.conditions={};
 if(item.conditions)item.conditions=ronpyo.writingConditions(item);
}
module.exports={prepareComposition,SHEET_TYPE_LABELS,canonicalSheetType,sheetAnswer,readSheetQuestion,compactQuestions,RONPYO_TYPES:ronpyo.types,OPEN_QA_PROMPT,OPEN_QA_DUAL_PROMPT,validGeneratedOpenQa,CLOSED_QA_PROMPT,validGeneratedClosedQa,TYPES,LEGACY_TYPES,PRACTICE_TYPES,checkInput,checkQuestions,normalizeContent,describeSlot,normalizedKey,generationCounts,additions,mergeQuestions,containsQuestions,questionKey};
