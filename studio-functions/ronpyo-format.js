(function(root){
 'use strict';
 const types=['wordForm','cloze','reorder','composition'];
 const blanks=/\(\s*\)|（\s*）/g;
 const blankCount=value=>[...value.matchAll(blanks)].length;
 const answers=value=>value.split(/\s+\/\s+/).map(x=>x.trim());
 const reorder=value=>{
  const match=/[（(]([^（）()]+[,，][^（）()]+)[）)]/.exec(value);
  if(!match)return null;
  const chunks=match[1].split(/[,，]/).map(x=>x.trim());
  if(chunks.some(x=>!x)||chunks.length<2||chunks.length>20)return null;
  return {before:value.slice(0,match.index),after:value.slice(match.index+match[0].length),chunks};
 };
 const normalize=value=>value.normalize('NFKC').trim().replace(/[’‘]/g,"'").replace(/\s+/g,' ').toLowerCase();
 const number=/^(?:[（(]\s*[0-9０-９]+\s*[）)]|[①-⑳]|(?:問\s*)?[0-9０-９]+[.．、)）](?![0-9０-９])|問\s*[0-9０-９]+)/;
 const heading=/^(?:大問|第\s*[0-9０-９一二三四五六七八九十]+\s*問|【[^】]+】|[Ⅰ-Ⅹ]|[IVX]+[.．]\s|次の|以下の|各文を|空欄に|日本語の意味に|.*(?:しなさい|せよ|なさい|してください)[。．]?$)/;
 const stripNumber=text=>text.replace(number,'').trim();
 // Match complete directions, not exercise sentences starting with "Put" or "Fill".
 function sectionTask(text){
  const value=stripNumber(text).replace(/\s+/g,' ');
  if(/^(?:put|arrange|rearrange) (?:the |these )?words (?:in|into) (?:the )?(?:correct|right) order[.:。]?$/i.test(value))return 'reorder';
  if(/^fill in (?:the |these )?blanks[.:。]?$/i.test(value))return 'cloze';
  const translation=/^(?:put|translate) (?:the |these |the following )?(?:English |Japanese )?sentences? (?:into|in|to) (Japanese|English)(?:[.:。](?:\s+Use .+)?)?$/i.exec(value);
  if(translation)return translation[1].toLowerCase()==='japanese'?'toJapanese':'composition';
  return '';
 }
 const isInstruction=text=>{
  const value=stripNumber(text);
  return !!sectionTask(text)||heading.test(value)&&(!/[a-z]{2,}/i.test(value.replace(/^[IVX]+\./,''))||/なさい[。．]?$/.test(value));
 };
 // Derive an input template without rewriting the saved or displayed worksheet.
 function practiceText(type,q){
  if(!q.sourceOrder)return q.question;
  const body=q.question.split(/\r?\n/).filter(line=>!isInstruction(line)).join('\n');
  if(type==='reorder'){
   const group=/[（(［\[]([^（(［\[\]］)）]*?[,，/／][^（(［\[\]］)）]*?)[）)］\]]/.exec(body);
   if(!group)return '';
   const prefix=body.slice(0,group.index).split(/[。！？\n]/).pop();
   const before=prefix.trimStart().replace(number,'').trimStart();
   const after=body.slice(group.index+group[0].length).split('\n')[0];
   return before+'('+group[1].replace(/[／/]/g,',')+')'+after;
  }
  const text=body.replace(/[（(]\s*[）)]|[_＿]{2,}|\[\s*\]|［\s*］/g,'( )');
  // A full-line answer space after a Japanese sentence needs a textarea.
  if(type==='composition'&&blankCount(text)===1&&/[。！？]\s*\( \)$/.test(text))return text.slice(0,-3);
  return type==='wordForm'&&!blankCount(text)?text.replace(/[（(]\s*[a-zA-Z'-]+\s*[）)]/g,'( )'):text;
 }
 function validate(type,q){
  const text=practiceText(type,q);
  const count=blankCount(text);
  if(q.sourceOrder&&type==='cloze'&&!count)return '原文の穴埋めの空欄を確認してください';
  if(type==='wordForm'&&!count)return '語形変化には空欄 ( ) が必要です';
  if((type==='wordForm'||type==='cloze'||type==='composition')&&count){
   const candidates=q.answer.split(/\r?\n/);
   if(!candidates.every(line=>answers(line).length===count&&answers(line).every(Boolean)))
    return '空欄の数と解答を合わせ、複数の解答は「 / 」で区切ってください';
  }
  if(type==='reorder'&&!reorder(text))return '並べ替えには (paper, is, recycled, made of) のような語群が必要です';
  return '';
 }
 // Keep the existing free-response storage type, including after a Sheets round trip.
 const isTranslation=(type,q)=>type==='composition'&&!!q.sourceOrder&&/[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}]/u.test(q.answer);
 const api={isTranslation,sectionTask,isInstruction,stripNumber,practiceText,types,blanks,blankCount,answers,reorder,normalize,validate};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.YoshiRonpyoFormat=api;
})(globalThis);
