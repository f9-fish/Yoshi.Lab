'use strict';
const {isDeepStrictEqual}=require('node:util');
const SHEET_ID=20261223;
const TITLE='一言英会話';
const HEADER=['ID','カテゴリー','英語','日本語','解説','類似表現','音声言語'];
const FILE='quick-english/phrases.json';
const CATEGORIES=new Set(['reaction','daily','feelings','school','friends','questions','requests','conversation']);
const fail=(status,message)=>Object.assign(new Error(message),{status});
const enKey=en=>en.toLowerCase().replace(/[^a-z ]/g,'');
function parseRows(rows){
 if(!Array.isArray(rows)||!isDeepStrictEqual(rows[0],HEADER))throw fail(400,'一言英会話のA1:G1の見出しを確認してください');
 const result=[],ids=new Set(),english=new Set();
 for(let i=1;i<rows.length;i++){
  const row=rows[i];
  if(!Array.isArray(row)||row.length>7)throw fail(400,'行'+(i+1)+'：列の形式が不正です');
  if(row.every(v=>v==null||v===''))continue;
  const bad=message=>{throw fail(400,'行'+(i+1)+'：'+message)};
  if(row.some(v=>v!=null&&(typeof v!=='string'||v.startsWith('='))))bad('数式ではなく文字を入力してください');
  const [id,category,en,ja,note,similar,lang]=Array.from({length:7},(_,j)=>(row[j]??'').trim());
  if(!/^qe-[a-z]+-\d+$/.test(id))bad('IDを入力してください（例：qe-daily-038）');
  if(!CATEGORIES.has(category))bad('カテゴリーは既存の8種類から選んでください');
  if(!en||!ja||!note)bad('英語・日本語・解説は必須です');
  if([en,ja,note,similar].some(s=>s.length>1000))bad('文字数が多すぎます（各1000文字以内）');
  if(lang&&lang!=='en-US')bad('音声言語はen-USまたは空欄にしてください');
  if(ids.has(id))bad('IDが重複しています');
  const key=enKey(en);
  if(!key.trim()||english.has(key))bad('英語表現が空欄または重複しています');
  ids.add(id);english.add(key);
  result.push({id,category,en,ja,note,audio:{lang:'en-US'},...(similar?{similar}:{})});
 }
 if(!result.length)throw fail(400,'一言英会話の教材がありません');
 return result;
}
async function publish({readRows,gh,quota,branch='main'}){
 const candidate=parseRows(await readRows());
 const path='/contents/'+FILE;
 const current=await gh('GET',undefined,path+'?ref='+encodeURIComponent(branch));
 let previous;
 try{
  if(current?.type!=='file'||current.encoding!=='base64'||!/^[a-f0-9]{40}$/.test(current.sha))throw Error();
  previous=JSON.parse(Buffer.from(current.content,'base64').toString('utf8'));
  if(!Array.isArray(previous)||!previous.length||previous.some(p=>!p||typeof p.id!=='string')||new Set(previous.map(p=>p.id)).size!==previous.length)throw Error();
 }catch{throw fail(502,'公開済みの一言英会話データを確認できません')}
 const nextIds=new Set(candidate.map(p=>p.id));
 if(previous.some(p=>!nextIds.has(p.id)))throw fail(409,'公開済みIDがシートにありません。誤削除防止のため公開を停止しました');
 if(isDeepStrictEqual(candidate,previous))return {published:0,unchanged:true};
 // The sheet must still match the snapshot; GitHub's blob SHA prevents stale writes.
 if(!isDeepStrictEqual(parseRows(await readRows()),candidate))throw fail(409,'入力内容が変更されました。再度公開してください');
 await quota();
 const result=await gh('PUT',{branch,sha:current.sha,message:'Update Quick English from question master',content:Buffer.from(JSON.stringify(candidate,null,2)+'\n','utf8').toString('base64')},path);
 return {published:candidate.length,commit:result.commit?.sha};
}
module.exports={SHEET_ID,TITLE,HEADER,parseRows,publish};
