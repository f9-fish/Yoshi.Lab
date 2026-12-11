(function(root){
 'use strict';
 function segments(question,data){
  const annotation=Object.hasOwn(data,question)?data[question]:null;
  // Exact matching prevents a hint for an earlier edit leaking into a changed question.
  const rows=Array.isArray(annotation)&&annotation.length&&
   annotation.every(row=>Array.isArray(row)&&typeof row[0]==='string'&&row[0]&&typeof row[1]==='string')&&
   annotation.map(row=>row[0]).join(' ')===question?annotation:[[question,'']];
  let start=0;
  return rows.map(([text,kana])=>{
   const result={text,kana,start,end:start+text.length};
   start=result.end+1;
   return result;
  });
 }
 function forAsker(view){
  if(!view?.guestJoined||!view.state?.started||view.ended||view.reveal||view.state.index>=view.count||
   !['A','B'].includes(view.asker)||view.side!==view.asker||!view.question)return null;
  return {key:[view.code,view.state.index,view.asker],question:view.question};
 }
 function create({questionNode,controls,voice=root.speechSynthesis,Utterance=root.SpeechSynthesisUtterance,data=root.YoshiPairReadingData||{}}){
  const doc=questionNode.ownerDocument;
  const button=controls.querySelector('[data-model-audio]');
  const label=button.querySelector('[data-audio-label]'),status=controls.querySelector('[role=status]');
  const available=typeof Utterance==='function'&&typeof voice?.speak==='function'&&typeof voice?.cancel==='function';
  let key=null,question='',rows=[],marks=[],utterance=null,active=-1;
  function highlight(index){
   marks[active]?.classList.remove('is-speaking');
   active=index;
   marks[index]?.classList.add('is-speaking');
  }
  function updateButton(){
   button.dataset.playing=String(!!utterance);
   label.textContent=utterance?'再生を停止':'お手本を聞く';
  }
  function stop(){
   const playing=utterance;
   utterance=null;
   if(playing)voice.cancel();
   highlight(-1);
   updateButton();
  }
  function play(){
   if(!available||!key)return;
   if(utterance){stop();return;}
   status.textContent='';
   try{
    const speech=new Utterance(question);
    const voices=voice.getVoices?.()||[];
    const english=voices.filter(item=>/^en(?:[-_]|$)/i.test(item.lang));
    const selected=english.find(item=>item.localService)||english[0];
    speech.lang=selected?.lang||'en-US';
    if(selected)speech.voice=selected;
    speech.rate=.75;
    speech.onboundary=event=>{
     if(utterance!==speech||event.name!=='word'||!Number.isInteger(event.charIndex))return;
     const index=rows.findIndex(row=>event.charIndex>=row.start&&event.charIndex<row.end);
     if(index>=0)highlight(index);
    };
    speech.onend=()=>{if(utterance===speech){utterance=null;highlight(-1);updateButton();}};
    speech.onerror=()=>{if(utterance===speech){stop();status.textContent='音声を再生できません。このまま音読できます。';}};
    utterance=speech;updateButton();voice.speak(speech);
   }catch{
    stop();status.textContent='音声を再生できません。このまま音読できます。';
   }
  }
  button.hidden=!available;
  button.addEventListener('click',play);
  function draw(){
   questionNode.replaceChildren();
   questionNode.classList.add('pair-reading-chunks');
   marks=[];
   for(const [i,row] of rows.entries()){
    if(i>0){
     questionNode.append(doc.createTextNode(' '));
     const slash=doc.createElement('span');
     slash.className='pair-reading-slash';slash.setAttribute('aria-hidden','true');slash.textContent='/';
     questionNode.append(slash,' ');
    }
    const mark=doc.createElement('span');
    mark.className='pair-reading-chunk';
    const text=doc.createElement('span');text.lang='en';text.textContent=row.text;mark.append(text);
    questionNode.append(mark);marks.push(mark);
   }
  }
  function set(next){
   if(!next?.question){
    stop();key=null;controls.hidden=true;questionNode.classList.remove('pair-reading-chunks');
    return false;
   }
   const identity=JSON.stringify([next.key,next.question]);
   if(key===identity)return true;
   stop();key=identity;question=next.question;rows=segments(question,data);
   status.textContent=available?'':'この端末ではお手本音声を利用できません。';
   controls.hidden=false;
   draw();
   return true;
  }
  return {set,stop};
 }
 const api={segments,forAsker,create};
 if(typeof module==='object')module.exports=api;else root.YoshiPairReading=api;
})(globalThis);
