/* Textbook introduction seasons. This catalog is independent of ranking seasons. */
globalThis.YoshiLessonSeasons=(()=>{
 const node=typeof module==='object';
 const materials=node?require('./studio-functions/material-lessons.js'):globalThis.YoshiMaterialLessons;
 let lookup=()=>undefined,settings,content=[];
 function configure(config){
  lookup=materials.catalog(config,content);
  settings=config;
 }
 function register(data){
  if(!materials)return;
  content=Array.isArray(data)?data.filter(materials.published):[];
  if(settings)configure(settings);
 }
 // If configuration is unavailable, retain all practice IDs and never mix seasons in Daily.
 const ready=node?Promise.resolve(configure(require('./material-seasons.json'))):
  fetch('./material-seasons.json',{cache:'no-store',signal:globalThis.AbortSignal?.timeout?.(4000)})
   .then(r=>r.ok?r.json():Promise.reject()).then(configure).catch(()=>{});
 const compare=(a,b)=>a.localeCompare(b,'ja',{numeric:true,sensitivity:'base'});
 function info(subject,id){
  const item=lookup(subject,id);
  return item?.conflict?undefined:item;
 }
 function label(id){
  if(/^extra\s+\d/i.test(id))return id.replace(/^extra\s+/i,'Extra Lesson ');
  return /^(?:extra|lesson)\b/i.test(id)?id:'Lesson '+id;
 }
 function groups(subject,ids){
  const available=[...new Set(ids.filter(id=>typeof id==='string'&&id.trim()))].sort(compare);
  const bySeason=new Map();
  for(const id of available){
   const season=info(subject,id)?.season??null;
   if(!bySeason.has(season))bySeason.set(season,[]);
   bySeason.get(season).push(id);
  }
  return [...bySeason].sort(([a],[b])=>(a??Infinity)-(b??Infinity)).map(([season,ids])=>({season,ids}));
 }
 function partsInSeason(subject,season,id,part){
  const rule=info(subject,id);
  if(!season||rule?.season!==season)return false;
  if(!rule.firstPart)return true;
  const partNumber=String(part??'').trim().match(/^(?:part\s*)?(\d+)$/i);
  return Boolean(partNumber&&Number(partNumber[1])>=rule.firstPart);
 }
 function render(root,subject,ids,makeButton){
  root.classList.add('lesson-season-list');
  root.replaceChildren();
  for(const {season,ids:items} of groups(subject,ids)){
   const section=document.createElement('section');
   section.className='lesson-season-group';
   if(season!==null)section.dataset.season=String(season);
   const heading=document.createElement('h3');
   heading.className='lesson-season-heading';
   if(season===null){
    heading.textContent='未分類';
   }else{
    const seasonLabel=document.createElement('span');
    seasonLabel.textContent='SEASON ';
    heading.append(seasonLabel);
    const number=document.createElement('strong');
    number.textContent=String(season).padStart(2,'0');
    heading.append(number);
   }
   const buttons=document.createElement('div');
   buttons.className='lesson-season-buttons';
   for(const id of items){
    const title=info(subject,id)?.unitTitle;
    const raw=label(id.trim());
    const number=raw.match(/^(?:Extra Lesson|Lesson) \d+(?=\s|$)/i)?.[0]||raw;
    makeButton(buttons,id,title?number+' '+title:raw,title);
   }
   section.append(heading,buttons);
   root.append(section);
  }
 }
 function card(numberText,detailText){
  const button=document.createElement('button');
  button.type='button';
  button.className='lesson-season-card';
  const number=document.createElement('span');
  number.className='lesson-season-card-number';
  const numberLabel=document.createElement('strong');
  numberLabel.textContent=numberText;
  number.append(numberLabel);
  button.append(number);
  if(detailText){
   const detail=document.createElement('span');
   detail.className='lesson-season-card-detail';
   detail.textContent=detailText;
   button.append(' ',detail);
  }
  button.append(Object.assign(document.createElement('span'),{className:'lesson-season-arrow'}));
  button.lastElementChild.setAttribute('aria-hidden','true');
  return button;
 }
 function renderCards(root,subject,ids,select,isDisabled=()=>false){
  root.classList.add('lesson-season-reference');
  render(root,subject,ids,(mount,id,title,official)=>{
   const extra=title.match(/^Extra(?: Lesson)? (\d+)(?:\s+(.+))?$/i);
   const lesson=title.match(/^(Lesson \d+)(?:\s+(.+))?$/i);
   const numberText=extra?'Extra '+extra[1]:lesson?.[1]||label(id.trim());
   const detailText=official||extra?.[2]||lesson?.[2]||'';
   const button=card(numberText,detailText);
   button.classList.toggle('lesson-season-extra',Boolean(extra));
   button.disabled=isDisabled(id);
   button.onclick=()=>select(id);
   mount.append(button);
  });
 }
 return Object.freeze({groups,label,partsInSeason,render,renderCards,card,ready,register,get dailySeason(){return settings?.current}});
})();
if(typeof module==='object')module.exports=globalThis.YoshiLessonSeasons;
