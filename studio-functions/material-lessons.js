/* Shared by Studio and the static site. These keys are for display lookup only. */
(function(root){
 'use strict';
 const number=/^(?:lesson\s+)?(\d+)(?:\s+(.+))?$/i;
 const extra=/^extra\s+(?:lesson\s+)?(\d+)(?:\s+(.+))?$/i;
 const text=id=>String(id??'').trim();
 function key(subject,id){
  const value=text(id),ex=extra.exec(value),n=number.exec(value);
  return JSON.stringify([subject,ex?'extra':n?'lesson':'other',ex||n?Number((ex||n)[1]):value]);
 }
 const legacyTitle=id=>(extra.exec(text(id))||number.exec(text(id)))?.[2]||'';
 const positive=n=>Number.isSafeInteger(n)&&n>0;
 const validTitle=s=>typeof s==='string'&&s.length<=80&&!/[<>\u0000-\u001f]/.test(s);
 const published=g=>g&&!g.materialOnly&&(!g.status||['公開','公開済','published'].includes(g.status))&&['英C','論表'].includes(g.subject)&&typeof g.publishedAt==='string'&&
  Number.isFinite(Date.parse(g.publishedAt))&&g.questions&&Object.values(g.questions).some(a=>Array.isArray(a)&&a.length);
 function catalog(settings,content=[]){
  if(!positive(settings.current)||!Array.isArray(settings.legacy)||!settings.legacy.length)throw Error('教材シーズン設定が不正です');
  const map=new Map();
  for(const row of settings.legacy){
   const k=key(row.subject,row.id);
   if(map.has(k)||!['英C','論表'].includes(row.subject)||!text(row.id)||!positive(row.season)||
      row.season>settings.current||!validTitle(row.unitTitle??'')||row.firstPart!==undefined&&!positive(row.firstPart))
    throw Error('既存教材のシーズン設定が不正です');
   map.set(k,{season:row.season,firstPart:row.firstPart,unitTitle:row.unitTitle||''});
  }
  for(const group of content){
   if(!published(group)&&group?.materialOnly!==true)continue;
   const k=key(group.subject,group.id);
   const info=map.get(k)||{season:null,unitTitle:''};
   if(group.materialSeason!==undefined){
    if(!positive(group.materialSeason)||info.season&&group.materialSeason!==info.season)info.conflict=true;
    else info.season=group.materialSeason;
   }
   if(group.unitTitle){
    if(!validTitle(group.unitTitle)||info.savedTitle&&info.unitTitle!==group.unitTitle)info.conflict=true;
    else {info.unitTitle=group.unitTitle;info.savedTitle=true;}
   }
   map.set(k,info);
  }
  return (subject,id)=>map.get(key(subject,id));
 }
 // A pre-existing unclassified Lesson stays unclassified until its provenance is known.
 function metadata(settings,content,slot,title){
  const id=slot.id??slot.lesson,info=catalog(settings,content)(slot.subject,id);
  if(info?.conflict)throw Error('同じLessonの教材シーズンまたは単元名が一致しません');
  if(title!==undefined&&!validTitle(title))throw Error('単元名は80文字以内の1行で入力してください');
  const existing=content.some(g=>key(g.subject,g.id)===key(slot.subject,id));
  const season=info||existing?info?.season:settings.current;
  const unitTitle=title?.trim()||info?.unitTitle||legacyTitle(id);
  return {...(season?{materialSeason:season}:{}),...(unitTitle?{unitTitle}:{})};
 }
 function publish(settings,content,entry,title,previous){
  const k=key(entry.subject,entry.id);
  const data=metadata(settings,content,entry,title);
  const rest=content.filter(group=>group!==previous&&!(group.materialOnly&&key(group.subject,group.id)===k))
   .map(g=>data.unitTitle&&published(g)&&key(g.subject,g.id)===k?{...g,unitTitle:data.unitTitle}:g);
  const {materialOnly,...active}=entry;
  return [...rest,{...active,...data}];
 }
 const api={key,legacyTitle,published,catalog,metadata,publish};
 if(typeof module==='object')module.exports=api;
 else root.YoshiMaterialLessons=api;
})(globalThis);
