/* All-part decks are assembled in Part order before any optional shuffle. */
(function(root){
 const ALL='__ALL_PARTS__';
 const part=value=>String(value??'').trim().replace(/^part\s*/i,'').trim();
 const compare=(a,b)=>String(a).localeCompare(String(b),'ja',{numeric:true,sensitivity:'base'});
 const key=value=>String(value??'').normalize('NFKC').trim().replace(/[‘’]/g,"'").replace(/\s+/g,' ').toLowerCase();
 function collect(groups,items,identity){
  const seen=new Set();
  return [...groups].sort((a,b)=>compare(part(a.name),part(b.name))).flatMap(group=>items(group).flatMap(item=>{
   const id=identity(item);
   if(seen.has(id))return [];
   seen.add(id);
   return [{part:part(group.name),item}];
  }));
 }
 function order(items,randomized,random=Math.random){
  const copy=[...items];
  if(randomized)for(let i=copy.length-1;i>0;i--){
   const j=Math.floor(random()*(i+1));
   [copy[i],copy[j]]=[copy[j],copy[i]];
  }
  return copy;
 }
 function appendLessonOptions(select,groups,value){
  const lessons=new Map();
  for(const group of groups){
   const slot=JSON.stringify([group.subject,group.id]);
   if(!lessons.has(slot))lessons.set(slot,[]);
   lessons.get(slot).push(group);
  }
  for(const members of lessons.values()){
   const {subject,id}=members[0];
   const options=document.createElement('optgroup');
   options.label=subject+' '+(/^Lesson\b/i.test(id)?id:'Lesson '+id);
   for(const group of members.slice().sort((a,b)=>compare(part(a.name),part(b.name)))){
    options.append(new Option(/^Part\b/i.test(group.name)?group.name:'Part '+group.name,value(group)));
   }
   options.append(new Option('✦ 全パート',JSON.stringify([ALL,subject,id])));
   select.append(options);
  }
 }
 function lessonSelection(value,groups,byValue){
  if(value.startsWith('[')){
   const [kind,subject,id]=JSON.parse(value);
   if(kind===ALL)return {all:true,groups:groups.filter(g=>g.subject===subject&&g.id===id)};
  }
  return {all:false,groups:groups.filter(g=>byValue(g)===value)};
 }
 function tracker(parts,newId=()=>crypto.randomUUID(),requiredParts=parts){
  const states=new Map(),answered=new Set();
  for(const name of requiredParts){
   const state=states.get(name)||{id:newId(),required:0,total:0,right:0,streak:0,bestStreak:0};
   state.required++;
   states.set(name,state);
  }
  return {
   answer(index,correct){
    const state=states.get(parts[index]);
    if(!state||answered.has(index))return;
    answered.add(index);
    state.total++;
    if(correct){state.right++;state.bestStreak=Math.max(state.bestStreak,++state.streak);}
    else state.streak=0;
   },
   records(entry){
    const answeredParts=[...states.entries()].filter(([,state])=>state.total);
    const total=answeredParts.reduce((sum,[,state])=>sum+state.total,0);
    let used=0,seconds=0;
    return answeredParts.map(([partName,state])=>{
     used+=state.total;
     const elapsed=Math.round(entry.durationSeconds*used/total);
     const durationSeconds=elapsed-seconds;
     seconds=elapsed;
     return {id:state.id,entry:{...entry,part:partName,total:state.total,right:state.right,
      bestStreak:state.bestStreak,durationSeconds,completedSet:state.total===state.required}};
    });
   },
  };
 }
 const api={ALL,part,compare,key,collect,order,appendLessonOptions,lessonSelection,tracker};
 root.YoshiPracticeParts=api;
 if(typeof module==='object')module.exports=api;
})(globalThis);
