/* Textbook introduction seasons. This catalog is independent of ranking seasons. */
globalThis.YoshiLessonSeasons=(()=>{
 const dailySeason=2;
 const catalog={
  '英C':[
   // Lesson 8 is shown in Season 2; its Part 1 was introduced earlier.
   {season:1,lessons:['7']},
   {season:2,lessons:['8'],firstParts:{'8':2}},
  ],
  '論表':[
   {season:1,lessons:['12','13','14','15','16','extra:1']},
   {season:2,lessons:['17']},
  ],
 };
 const compare=(a,b)=>a.localeCompare(b,'ja',{numeric:true,sensitivity:'base'});
 function key(id){
  const extra=id.match(/^extra\s+(?:lesson\s+)?(\d+)(?=\s|$)/i);
  if(extra)return 'extra:'+Number(extra[1]);
  const lesson=id.match(/^(?:lesson\s+)?(\d+)(?=\s|$)/i);
  return lesson?String(Number(lesson[1])):id;
 }
 function label(id){
  if(/^extra\s+\d/i.test(id))return id.replace(/^extra\s+/i,'Extra Lesson ');
  return /^(?:extra|lesson)\b/i.test(id)?id:'Lesson '+id;
 }
 function groups(subject,ids){
  const available=[...new Set(ids.filter(id=>typeof id==='string'&&id.trim()))].sort(compare);
  const result=[];
  const used=new Set();
  for(const {season,lessons} of Object.hasOwn(catalog,subject)?catalog[subject]:[]){
   const matched=lessons.flatMap(lesson=>available.filter(id=>key(id.trim())===lesson&&!used.has(id)));
   matched.forEach(id=>used.add(id));
   if(matched.length)result.push({season,ids:matched});
  }
  const unknown=available.filter(id=>!used.has(id));
  if(unknown.length)result.push({season:null,ids:unknown});
  return result;
 }
 function partsInSeason(subject,season,id,part){
  const lesson=key(String(id??'').trim());
  const rule=Object.hasOwn(catalog,subject)&&catalog[subject].find(entry=>entry.season===season);
  if(!rule?.lessons.includes(lesson))return false;
  const first=rule.firstParts?.[lesson];
  if(first===undefined)return true;
  const partNumber=String(part??'').trim().match(/^(?:part\s*)?(\d+)$/i);
  return Boolean(partNumber&&Number(partNumber[1])>=first);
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
   for(const id of items)makeButton(buttons,id,label(id.trim()));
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
  render(root,subject,ids,(mount,id,title)=>{
   const extra=title.match(/^Extra(?: Lesson)? (\d+)(?:\s+(.+))?$/i);
   const lesson=title.match(/^(Lesson \d+)(?:\s+(.+))?$/i);
   const numberText=extra?'Extra '+extra[1]:lesson?.[1]||title;
   const detailText=extra?.[2]||lesson?.[2]||'';
   const button=card(numberText,detailText);
   button.classList.toggle('lesson-season-extra',Boolean(extra));
   button.disabled=isDisabled(id);
   button.onclick=()=>select(id);
   mount.append(button);
  });
 }
 return Object.freeze({groups,label,partsInSeason,render,renderCards,card,dailySeason});
})();
if(typeof module==='object')module.exports=globalThis.YoshiLessonSeasons;
