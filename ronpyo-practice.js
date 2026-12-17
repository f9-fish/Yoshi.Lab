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
    const targets=/\(([^()]+)\)|（([^（）]+)）/g;
    if(!variants.length||!instruction){unclassified.push(group.id);continue;}
    const forms=new Map();
    for(const line of variants){
     const answers=[...line.matchAll(targets)].map(match=>match[1]??match[2]);
     if(!answers.length)continue;
     const template=line.replace(targets,'( )');
     const key=format.normalize(template),form=forms.get(key)||{template,answers:[]};
     form.answers.push(answers);forms.set(key,form);
    }
    if(forms.size&&variants.some(line=>![...line.matchAll(targets)].length)){unclassified.push(group.id);continue;}
    const type=forms.size?'cloze':'composition';
    const legacyForms=[...forms.values()];
    const answer=type==='cloze'?legacyForms.flatMap(form=>form.answers.map(row=>row.join(' / '))).join('\n'):variants.join('\n');
    const question=type==='cloze'?legacyForms[0].template+'\n'+instruction:instruction;
    const rows=slot.questions[type]??=[];
    rows.push({question,answer,translation:instruction,...(forms.size?{legacyForms}: {})});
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
  // Preserve the existing round-robin for ordinary decks. Registration order
  // is local to a single import; optional shuffling still happens in startReview.
  const imports=new Map();
  const decks=Object.keys(labels).map(type=>{
   const rows=[];
   for(const question of questions[type]||[]){
    if(!question.sourceOrder){rows.push(question);continue;}
    const batch=question.studioQuestionId?.split(':')[0]||question.sourceBatch||'';
    if(!imports.has(batch))imports.set(batch,[]);
    imports.get(batch).push({type,question});
   }
   return {type,rows};
  });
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
  for(const items of imports.values()){
   mixed.push(...items.sort((a,b)=>a.question.sourceOrder-b.question.sourceOrder));
  }
  return mixed;
 }
 function prompt(q,type){
  if(q.sourceOrder)return q.question;
  const spaced='（　　　）';
  const displayed=type==='cloze'&&!format.blankCount(q.question)?
   q.question.replace(/\([^()]+\)/g,spaced):q.question.replace(format.blanks,spaced);
  return displayed.split(/\r?\n/).map(line=>line.trim().replace(/[ \t]+/g,' ').replace(/（　　　）[ \t]+(?=（　　　）)/g,spaced)).join('\n');
 }
 function splitPrompt(question){
  const match=/^([\s\S]*?[。！？])\s*(?=(?:[A-Za-z]|[（(]))([\s\S]+)$/.exec(question);
  return match&&/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]/u.test(match[1])?
   {japanese:match[1].trim(),english:match[2].trim()}:{japanese:'',english:question};
 }
 function translationChoices(q,random=Math.random){
  const correct=q.answer.trim();
  const options=[correct,...format.distractors(q)];
  for(let i=2;i>0;i--){
   const j=Math.floor(random()*(i+1));
   [options[i],options[j]]=[options[j],options[i]];
  }
  return options;
 }
 function translationInputs(q,root,submitMount,feedback,isShown,reveal){
  let selected;
  const choices=document.createElement('div'),submit=document.createElement('button');
  choices.className='translation-options';
  submit.type='button';submit.className='primary';submit.disabled=true;submit.textContent='答え合わせ';
  for(const text of translationChoices(q)){
   const option=document.createElement('button');
   option.type='button';option.textContent=text;option.setAttribute('aria-pressed','false');
   option.onclick=()=>{
    if(isShown())return;
    selected=option;
    for(const button of choices.children)button.setAttribute('aria-pressed',String(button===selected));
    submit.disabled=false;
   };
   choices.append(option);
  }
  submit.onclick=()=>{
   if(!selected||isShown()||submit.disabled)return;
   const correct=selected.textContent===q.answer.trim();
   submit.disabled=true;
   for(const button of choices.children){
    button.disabled=true;
    if(button.textContent===q.answer.trim())button.classList.add('correct-translation');
   }
   feedback.textContent=correct?'正解！':'不正解。正しい訳と解説を確認しよう。';
   feedback.className='feedback '+(correct?'good':'error');
   reveal({correct});
  };
  root.append(choices);
  if(root===submitMount)root.append(submit);else submitMount.replaceChildren(submit);
 }
 function labelFor(type,q){return format.isTranslation(type,q)?'和訳':labels[type];}
 function directions(type,q){
  if(format.isTranslation(type,q))return '英文に合う日本語訳を1つ選びなさい。';
  return {
   wordForm:'与えられた語を適切な形に変えて、空欄に入れなさい。',
   cloze:'空欄に入る英語を書きなさい。',
   reorder:'語句を選んで、意味の通る英文に並べ替えなさい。',
   composition:format.blankCount(format.practiceText(type,q))?'日本語の意味に合うように、空欄に英語を書きなさい。':'日本語の意味に合う英文を書きなさい。',
  }[type];
 }
 function compositionWordCounts(q,index){
  return [...new Set(q.answer.split(/\r?\n/).map(line=>{
   const answer=index===undefined?line:format.answers(line)[index]||'';
   return format.wordCount(answer);
  }).filter(Boolean))].sort((a,b)=>a-b);
 }
 function renderPrompt(element,q,type){
  let text=prompt(q,type),instruction='';
  if(q.legacyForms?.length){
   const [english,...lines]=text.split('\n');
   text=english;instruction=lines.join('\n');
  }
  element.replaceChildren();
  if(q.sourceOrder){element.textContent=q.question;return;}
  if(!q.legacyForms?.length){
   const {japanese,english}=splitPrompt(text);
   if(japanese){
    const line=document.createElement('span');line.className='ronpyo-japanese';line.lang='ja';line.textContent=japanese;
    element.append(line);text=english;
   }
  }
  for(const [i,part] of text.split('（　　　）').entries()){
   if(i){
    const blank=document.createElement('span');
    if(type==='composition'){
     blank.className='ronpyo-composition-blank';
     const line=document.createElement('span');line.textContent='＿＿＿＿＿＿';line.setAttribute('aria-hidden','true');
     blank.append(line);
     const counts=compositionWordCounts(q,i-1);
     if(counts.length){
      const hint=document.createElement('small');hint.textContent=counts.join('・')+'語';blank.append(hint);
     }
    }else{
     blank.className='ronpyo-blank';blank.textContent='（　　　）';
    }
    element.append(blank);
   }
   element.append(document.createTextNode(part));
  }
  if(type==='composition'&&!q.conditions&&!format.blankCount(q.question)){
   const counts=compositionWordCounts(q);
   if(counts.length){
    const hint=document.createElement('small');
    hint.className='ronpyo-composition-count';
    hint.textContent=counts.join('・')+'語';
    element.append(hint);
   }
  }
  if(instruction){
   const help=document.createElement('span');help.className='ronpyo-instruction';help.textContent=instruction;
   element.append(help);
  }
 }
 function model(q,type){
  if(q.conditions?.acceptedAnswers?.length)return [q.answer,...q.conditions.acceptedAnswers].join('\n');
  return !q.sourceOrder&&type==='cloze'&&!format.blankCount(q.question)?q.question.replace(/\(([^()]*)\)/g,'$1')+'\n'+q.answer:q.answer;
 }
function showInputs(q,type,{root,feedback,promptElement,submitMount=root,explicitJudgment=false,isShown,reveal}){
 if(q.legacyForms?.length>1&&promptElement){
  const label=document.createElement('label');label.textContent='空欄の形式';
  const select=document.createElement('select');
  const inputs=document.createElement('div');inputs.className='ronpyo-variant-inputs';
  q.legacyForms.forEach((form,index)=>select.add(new Option('形式 '+(index+1)+'（'+format.blankCount(form.template)+'空欄）',String(index))));
  label.append(select);root.append(label,inputs);
  const render=()=>{
   const form=q.legacyForms[Number(select.value)];
   const variant={...q,question:form.template+'\n'+q.translation,legacyForms:[form]};
   renderPrompt(promptElement,variant,type);
   inputs.replaceChildren();
   showInputs(variant,type,{root:inputs,feedback,submitMount,explicitJudgment,isShown,reveal:result=>{select.disabled=true;reveal(result);}});
  };
  select.onchange=render;render();
  return;
 }
 const template=format.practiceText(type,q);
 const placeholders=format.blankCount(template);
 const legacy=type==='cloze'&&!placeholders?[...q.question.matchAll(/\(([^()]+)\)/g)].map(match=>match[1]):[];
 const count=placeholders||legacy.length,group=type==='reorder'?format.reorder(q.sourceOrder?template:splitPrompt(q.question).english):null;
 const selfCheck=type==='composition';
 const translation=format.isTranslation(type,q);
 if(translation)return translationInputs(q,root,submitMount,feedback,isShown,reveal);
 if(selfCheck&&q.conditions){
  const conditions=document.createElement('div');conditions.className='writing-conditions';
  conditions.textContent=format.conditionText(q.conditions);root.append(conditions);
 }
 const normalizeAnswer=value=>{
  if(selfCheck&&q.conditions)return format.writingKey(value);
  const normalized=format.normalize(value);
  return selfCheck&&!count?normalized.replace(/(?<!\.)\.$/,''):normalized;
 };
 const fields=[];
 const chosen=[];
 if(group){
  const available=document.createElement('div');available.className='choices';
  const ordered=document.createElement('p');ordered.className='ronpyo-ordered-answer';ordered.lang='en';ordered.setAttribute('aria-live','polite');
  const reset=document.createElement('button');reset.type='button';reset.textContent='並べ直す';
  const sentence=()=>group.before+chosen.join(' ')+group.after;
  const update=()=>ordered.textContent=chosen.length?sentence():group.before+' … '+group.after;
  for(const chunk of group.chunks){
   const button=document.createElement('button');button.type='button';button.textContent=chunk;
   button.onclick=()=>{if(isShown())return;chosen.push(chunk);button.disabled=true;update();submit.disabled=chosen.length!==group.chunks.length;};
   available.append(button);
  }
  reset.onclick=()=>{if(isShown())return;chosen.length=0;for(const button of available.children)button.disabled=false;update();submit.disabled=true;};
  root.append(available,ordered,reset);update();
 }else{
  const fieldGrid=document.createElement('div');
  fieldGrid.className=selfCheck?'ronpyo-writing-fields':count>1?'ronpyo-blank-fields':'ronpyo-single-field';
  root.append(fieldGrid);
  for(let i=0;i<(count||1);i++){
   const label=document.createElement('label');label.textContent=count?'空欄 '+(i+1):translation?'自分の和訳':'自分の英文';
   const input=document.createElement(count?'input':'textarea');input.lang=translation?'ja':'en';input.autocomplete='off';
   input.className=selfCheck?'ronpyo-composition-input':'ronpyo-short-input';
   if(selfCheck&&!count)input.rows=4;
   label.append(input);fieldGrid.append(label);fields.push(input);
  }
 }
 const counter=selfCheck?format.counter(root,fields,q.conditions?.wordCount):null;
 const submit=document.createElement('button');submit.type='button';submit.className='primary';
 submit.textContent=selfCheck&&!q.conditions?'解答例で確認する':'答え合わせ';
 submit.disabled=Boolean(group);
 submit.onclick=()=>{
  if(isShown()||(!group&&fields.some(field=>!field.value.trim())))return;
  if(counter&&!counter.confirm())return;
  const entered=group?[group.before+chosen.join(' ')+group.after]:fields.map(field=>field.value);
  const candidates=q.legacyForms?.[0]?.answers||(legacy.length?[legacy]:[...q.answer.split(/\r?\n/),...(q.conditions?.acceptedAnswers||[])].map(line=>count?format.answers(line):[line]));
  const match=candidates.some(expected=>{
   return expected.length===entered.length&&expected.every((value,i)=>normalizeAnswer(value)===normalizeAnswer(entered[i]));
  });
  feedback.textContent=match?'正解！':selfCheck?(explicitJudgment?'不正解（登録された解答と一致しません）。':'')+'解答例と比べて自己確認しよう。別の表現でも正解の場合があります。':(explicitJudgment?'不正解。':'')+'解答と解説を確認しよう。';
  feedback.className='feedback '+(match?'good':selfCheck&&!explicitJudgment?'':'error');
  for(const field of root.querySelectorAll('input,textarea,button'))field.disabled=true;
  submit.disabled=true;
  reveal({correct:match});
 };
 for(const [i,field] of fields.entries()){
  if(field.tagName==='TEXTAREA')continue;
  field.addEventListener('keydown',event=>{
   if(event.key!=='Enter'||event.isComposing||isShown())return;
   event.preventDefault();
   if(fields[i+1])fields[i+1].focus();
   else submit.click();
  });
 }
 if(submitMount===root)root.append(submit);
 else submitMount.replaceChildren(submit);
}
 root.YoshiRonpyoPractice={translationChoices,groups,integrate,mixedQuestions,labels,labelFor,valid,prompt,renderPrompt,directions,model,showInputs};
})(window);
