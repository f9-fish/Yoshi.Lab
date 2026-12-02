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
 function validate(type,q){
  const count=blankCount(q.question);
  if(type==='wordForm'&&!count)return '語形変化には空欄 ( ) が必要です';
  if((type==='wordForm'||type==='cloze'||type==='composition')&&count){
   const candidates=q.answer.split(/\r?\n/);
   if(!candidates.every(line=>answers(line).length===count&&answers(line).every(Boolean)))
    return '空欄の数と解答を合わせ、複数の解答は「 / 」で区切ってください';
  }
  if(type==='reorder'&&!reorder(q.question))return '並べ替えには (paper, is, recycled, made of) のような語群が必要です';
  return '';
 }
 const api={types,blanks,blankCount,answers,reorder,normalize,validate};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.YoshiRonpyoFormat=api;
})(globalThis);
