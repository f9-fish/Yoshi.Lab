/* Shared inputs and grading for published Logic and Expression exercises. */
(function(root){
 'use strict';
 const format=root.YoshiRonpyoFormat;
 const labels={wordForm:'語形変化',cloze:'穴埋め',reorder:'並べ替え',composition:'英作文'};
 function valid(type,q){
  return q&&[q.question,q.answer,q.translation].every(value=>typeof value==='string'&&value.trim())&&!format.validate(type,q);
 }
 function groups(data){
  const slots=new Map();
  for(const group of data){
   if(group?.subject!=='論表'||typeof group.publishedAt!=='string'||!Number.isFinite(Date.parse(group.publishedAt)))continue;
   const id=String(group.id??'').trim().replace(/^lesson\s+(?=\d+$)/i,'');
   const name=String(group.name??'').trim().replace(/^part\s*(?=\d+$)/i,'');
   if(!id||!name)continue;
   const key=JSON.stringify([id,name]);
   const slot=slots.get(key)||{subject:'論表',id,name,questions:{}};
   for(const type of Object.keys(labels)){
    const list=group.questions?.[type];
    if(!Array.isArray(list))continue;
    const rows=slot.questions[type]??=[];
    const seen=new Set(rows.map(q=>format.normalize(q.question)));
    for(const q of list){
     if(!valid(type,q))continue;
     const key=format.normalize(q.question);
     if(!seen.has(key)){seen.add(key);rows.push(q);}
    }
   }
   if(Object.values(slot.questions).some(rows=>rows.length))slots.set(key,slot);
  }
  return [...slots.values()];
 }
 // Legacy cards contain English answers in parentheses and Japanese prompts.
 // Collapse adjacent blanks so alternate phrasings can have different word counts.
 function integrate(published,legacy){
  const slots=new Map(),aliases=new Map(),unclassified=[];
  for(const group of legacy){
   if(group.subject!=='論表')continue;
   const number=/^(\d+)(?:\s|$)/.exec(group.id)?.[1];
   if(number){const ids=aliases.get(number)||new Set();ids.add(group.id);aliases.set(number,ids);}
   const name=String(group.name).replace(/^part\s*/i,'').trim();
   const key=JSON.stringify([group.id,name]);
   const slot=slots.get(key)||{subject:'論表',id:group.id,name,questions:{}};
   slots.set(key,slot);
   for(const [english,japanese] of group.cards||[]){
    const variants=english.replace(/[\u200B\uFEFF]/g,'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    const instruction=japanese.replace(/[()（）\u200B\uFEFF]/g,'').trim();
    const targets=/\([^()]+\)(?:\s+\([^()]+\))*/g;
    const templates=variants.map(x=>x.replace(targets,'( )'));
    const hasBlanks=templates.map(x=>format.blankCount(x)>0);
    const uniform=templates.every(x=>format.normalize(x)===format.normalize(templates[0]));
    if(!variants.length||!instruction||hasBlanks.some(Boolean)&&(!uniform||!hasBlanks.every(Boolean))){
     unclassified.push(group.id);continue;
    }
    const type=hasBlanks[0]?'cloze':'composition';
    const answer=type==='cloze'?variants.map(line=>[...line.matchAll(targets)].map(match=>
      [...match[0].matchAll(/\(([^()]+)\)/g)].map(m=>m[1]).join(' ')).join(' / ')).join('\n'):variants.join('\n');
    const question=type==='cloze'?templates[0]+'\n'+instruction:instruction;
    const rows=slot.questions[type]??=[];
    rows.push({question,answer,translation:instruction});
   }
  }
  for(const group of published){
   const ids=aliases.get(group.id);
   const id=ids?.size===1?[...ids][0]:group.id;
   const key=JSON.stringify([id,group.name]),slot=slots.get(key)||{...group,id,questions:{}};
   for(const [type,items] of Object.entries(group.questions)){
    const rows=slot.questions[type]??=[];
    const key=q=>format.normalize(q.question).replace(/\(\s*\)/g,'( )');
    const seen=new Set(rows.map(key));
    for(const q of items)if(!seen.has(key(q))){seen.add(key(q));rows.push(q);}
   }
   slots.set(JSON.stringify([id,group.name]),slot);
  }
  return {groups:[...slots.values()].filter(g=>Object.values(g.questions).some(rows=>rows.length)),unclassified};
 }
 function mixedQuestions(questions){
  const decks=Object.keys(labels).map(type=>({type,rows:questions[type]||[]}));
  const seen=new Set(),mixed=[];
  const length=Math.max(...decks.map(deck=>deck.rows.length));
  for(let i=0;i<length;i++){
   for(const {type,rows} of decks){
    const question=rows[i];
    if(!question)continue;
    const key=JSON.stringify([format.normalize(question.question),format.normalize(question.answer)]);
    if(seen.has(key))continue;
    seen.add(key);mixed.push({type,question});
   }
  }
  return mixed;
 }
 function prompt(q,type){
  return type==='cloze'&&!format.blankCount(q.question)?q.question.replace(/\([^()]+\)/g,'（　　）'):q.question;
 }
 function model(q,type){
  return type==='cloze'&&!format.blankCount(q.question)?q.question.replace(/\(([^()]*)\)/g,'$1')+'\n'+q.answer:q.answer;
 }
function showInputs(q,type,{root,feedback,isShown,reveal}){
 const placeholders=format.blankCount(q.question);
 const legacy=type==='cloze'&&!placeholders?[...q.question.matchAll(/\(([^()]+)\)/g)].map(match=>match[1]):[];
 const count=placeholders||legacy.length,group=type==='reorder'?format.reorder(q.question):null;
 const selfCheck=type==='composition';
 const fields=[];
 const chosen=[];
 if(group){
  const available=document.createElement('div');available.className='choices';
  const ordered=document.createElement('p');ordered.className='question';ordered.setAttribute('aria-live','polite');
  const reset=document.createElement('button');reset.type='button';reset.textContent='並べ直す';
  const update=()=>ordered.textContent=group.before+chosen.join(' ')+group.after;
  for(const chunk of group.chunks){
   const button=document.createElement('button');button.type='button';button.textContent=chunk;
   button.onclick=()=>{if(isShown())return;chosen.push(chunk);button.disabled=true;update();submit.disabled=chosen.length!==group.chunks.length;};
   available.append(button);
  }
  reset.onclick=()=>{if(isShown())return;chosen.length=0;for(const button of available.children)button.disabled=false;update();submit.disabled=true;};
  root.append(available,ordered,reset);update();
 }else{
  for(let i=0;i<(count||1);i++){
   const label=document.createElement('label');label.textContent=count?'空欄 '+(i+1):'自分の英文';
   const input=document.createElement(count?'input':'textarea');input.lang='en';input.autocomplete='off';
   label.append(input);root.append(label);fields.push(input);
  }
 }
 const submit=document.createElement('button');submit.type='button';submit.className='primary';
 submit.textContent=selfCheck?'解答例で確認する':'答え合わせ';
 submit.disabled=Boolean(group);
 submit.onclick=()=>{
  if(isShown()||(!group&&fields.some(field=>!field.value.trim())))return;
  const entered=group?[group.before+chosen.join(' ')+group.after]:fields.map(field=>field.value);
  const candidates=legacy.length?[legacy]:q.answer.split(/\r?\n/).map(line=>count?format.answers(line):[line]);
  const match=candidates.some(expected=>{
   return expected.length===entered.length&&expected.every((value,i)=>format.normalize(value)===format.normalize(entered[i]));
  });
  feedback.textContent=match?'正解！':selfCheck?'解答例と比べて自己確認しよう。別の表現でも正解の場合があります。':'解答と解説を確認しよう。';
  feedback.className='feedback '+(match?'good':selfCheck?'':'error');
  for(const field of root.querySelectorAll('input,textarea,button'))field.disabled=true;
  reveal({correct:match});
 };
 root.append(submit);
}
 root.YoshiRonpyoPractice={groups,integrate,mixedQuestions,labels,valid,prompt,model,showInputs};
})(window);
