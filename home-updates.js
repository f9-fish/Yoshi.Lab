(() => {
 const button=document.getElementById('homeUpdatesButton');
 const panel=document.getElementById('homeUpdatesPanel');
 const badge=document.getElementById('homeUpdatesNew');
 const message=document.getElementById('homeUpdatesStatus');
 const list=document.getElementById('homeUpdatesList');
 const storageKey='yoshilab-home-updates-read-version';
 let version='',readVersion='';
 try{readVersion=localStorage.getItem(storageKey)||'';}catch{}

 function renderBadge(){badge.hidden=!version||version===readVersion;}
 function markRead(){
  if(!version)return;
  readVersion=version;
  try{localStorage.setItem(storageKey,version);}catch{}
  renderBadge();
 }
 function placePanel(){
  const rect=button.getBoundingClientRect();
  if(!rect.width){panel.hidePopover();return;}
  const width=Math.min(340,document.documentElement.clientWidth-24);
  panel.style.left=Math.max(12,Math.min(rect.left,document.documentElement.clientWidth-width-12))+'px';
  panel.style.top=Math.max(12,rect.bottom+8)+'px';
 }
 button.addEventListener('click',placePanel);
 panel.addEventListener('toggle',event=>{
  const open=event.newState==='open';
  button.setAttribute('aria-expanded',String(open));
  if(open){placePanel();markRead();}
 });
 const reposition=()=>{if(panel.matches(':popover-open'))placePanel();};
 window.addEventListener('resize',reposition);
 window.addEventListener('scroll',reposition,{passive:true});
 window.addEventListener('storage',event=>{
  if(event.key!==storageKey&&event.key!==null)return;
  readVersion=event.newValue||'';
  renderBadge();
 });

 const lessonKinds={
  vocabulary:'単語',idiom:'熟語',cloze:'穴埋め',qa:'本文Q&A（クローズド）',
  discussion:'本文Q&A（オープン）',trueFalse:'正誤問題',wordForm:'語形変化',
  reorder:'並べ替え',composition:'英作文',
 };
 const japanDate=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'});
 function publishedEntries(groups){
  return groups.flatMap(group=>{
   if(!['英C','論表'].includes(group?.subject)||typeof group.publishedAt!=='string'||
      typeof group.id!=='string'||!group.id.trim()||typeof group.name!=='string'||!group.name.trim())return [];
   const time=Date.parse(group.publishedAt);
   if(!Number.isFinite(time))return [];
   const counts=Object.entries(lessonKinds).flatMap(([type,label])=>{
    const rows=group.questions?.[type];
    const count=Array.isArray(rows)?rows.filter(q=>typeof q?.question==='string'&&q.question.trim()&&typeof q.answer==='string'&&q.answer.trim()).length:0;
    return count?[label+' '+count+'問']:[];
   });
   if(!counts.length)return [];
   const lesson=/^Lesson\b/i.test(group.id)?group.id:'Lesson '+group.id;
   const part=/^Part\b/i.test(group.name)?group.name:'Part '+group.name;
   return [{
    date:japanDate.format(time).replaceAll('/','-'),time,
    title:group.subject+' '+lesson+' '+part+'の問題を公開しました',
    description:'練習できる問題：'+counts.join('、'),
   }];
  });
 }
 async function manualFeed(){
  const response=await fetch('./home-updates.json',{cache:'no-cache',signal:AbortSignal.timeout(3000)});
  if(!response.ok)throw Error('Updates unavailable');
  const data=await response.json();
  if(typeof data.version!=='string'||!data.version.trim()||!Array.isArray(data.entries))throw Error('Invalid updates');
  return data;
 }
 async function load(){
  try{
   const [manual,published]=await Promise.allSettled([manualFeed(),studioFeed]);
   if(manual.status==='rejected'&&published.status==='rejected')throw Error('Updates unavailable');
   const data=manual.value;
   const entries=(data?.entries||[]).filter(entry=>entry&&/^\d{4}-\d{2}-\d{2}$/.test(entry.date)&&
    typeof entry.title==='string'&&entry.title.trim()&&typeof entry.description==='string'&&entry.description.trim());
   const notices=publishedEntries(published.value||[]);
   entries.push(...notices);
   entries.sort((a,b)=>b.date.localeCompare(a.date)||(b.time||0)-(a.time||0)||a.title.localeCompare(b.title,'ja'));
   for(const entry of entries.slice(0,5)){
    const row=document.createElement('li'),date=document.createElement('time');
    const title=document.createElement('h3'),description=document.createElement('p');
    const [year,month,day]=entry.date.split('-').map(Number);
    date.dateTime=entry.date;date.textContent=year+'年'+month+'月'+day+'日';
    title.textContent=entry.title;description.textContent=entry.description;
    row.append(date,title,description);list.append(row);
   }
   message.hidden=entries.length>0;
   message.textContent='更新情報はありません。';
   if(entries.length){
    const visible=entries.slice(0,5).filter(entry=>entry.time);
    version=visible.length?JSON.stringify([data?.version||'',...visible.map(entry=>[entry.time,entry.title])]):data?.version||'';
   }
   if(panel.matches(':popover-open'))markRead();
   renderBadge();
  }catch{message.textContent='更新情報を読み込めませんでした。';}
 }
 void load();
})();
