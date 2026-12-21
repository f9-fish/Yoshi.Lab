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
 const number=/^(?:[（(]\s*[0-9０-９]+\s*[）)]|[①-⑳]|(?:問\s*)?[0-9０-９]+[ \t　]*[.．、)）](?![0-9０-９])|問\s*[0-9０-９]+)/;
 const heading=/^(?:大問|第\s*[0-9０-９一二三四五六七八九十]+\s*問|【[^】]+】|[Ⅰ-Ⅹ]|[IVX]+[.．]\s|次の|以下の|各文を|空欄に|日本語の意味に|.*(?:しなさい|せよ|なさい|してください)[。．]?$)/;
 const stripNumber=text=>text.replace(number,'').trim();
 // Match complete directions, not exercise sentences starting with "Put" or "Fill".
 function sectionTask(text){
  // Normalize only a comparison copy. Never NFKC the source or its circled numbers.
  const value=stripNumber(text).replace(/^(?:大問\s*\d+|第\s*\d+\s*問|【[^】]+】)\s*/,'').normalize('NFKC').replace(/\s+/g,' ').trim();
  if(/^(?:put|arrange|rearrange) (?:the |these |the following )?(?:words|phrases|words and phrases)(?: in (?:parentheses|brackets))? (?:in|into) (?:the )?(?:correct|right) order[.:。]?$/i.test(value))return 'reorder';
  const translation=/^(?:put|translate) (?:the |these |the following )?(?:English |Japanese )?sentences? (?:into|in|to) (Japanese|English)(?:[.:。](?:\s+Use .+)?)?$/i.exec(value);
  if(translation)return translation[1].toLowerCase()==='japanese'?'toJapanese':'composition';
  const complete=/^(?:complete (?:the |these |the following )?sentences?|fill (?:in )?(?:the |these )?(?:blanks?|gaps?))\b/i;
  const direction=value.replace(complete,'').replace(/^[.:。]\s*/,'').trim()
   .replace(/\.\s+(?:change|use) (?:the |their )?(?:verb )?forms? (?:if|where) necessary\.?$/i,'');
  if(/^(?:put|write|use|choose|using|with|change)\b/i.test(direction)&&!/[（(]\s*[)）]|[_＿]{2,}/.test(direction)){
   if(/\b(?:correct|appropriate|right|proper) forms?(?: of (?:the )?(?:verbs?|words?)(?: in (?:brackets|parentheses|the box))?)?[.:。]?$/i.test(direction))return 'wordForm';
   if(/\b(?:words?|verbs?|phrases?|expressions?|options?|ones?)\b/i.test(direction)&&/\b(?:box|word bank|list|words? (?:below|provided))[.:。]?$/i.test(direction))return 'cloze';
  }
  if(complete.test(value)&&!direction)return 'cloze';
  if(/(?:しなさい|せよ|なさい|してください)[。.]?$/.test(value)){
   if(/並べ[替か]/.test(value))return 'reorder';
   if(/和訳|日本語に/.test(value))return 'toJapanese';
   if(/英訳|英語に|英文に/.test(value))return 'composition';
   if(/語形|(?:正しい|適切な)形/.test(value))return 'wordForm';
   if(/空欄|語群/.test(value))return 'cloze';
  }
  return '';
 }
 const isInstruction=text=>{
  const value=stripNumber(text);
  return !!sectionTask(text)||heading.test(value)&&(!/[a-z]{2,}/i.test(value.replace(/^[IVX]+\./,''))||/なさい[。．]?$/.test(value));
 };
 const isNote=text=>/^(?:[*＊※]|(?:ヒント|注釈?|語群|Hint|Note|Word bank|Box)\s*[:：]|【(?:語群|ヒント|注釈?)】)/i.test(text);
 // Derive an input template without rewriting the saved or displayed worksheet.
 function practiceText(type,q){
  if(!q.sourceOrder)return q.question;
  const body=q.question.split(/\r?\n/).filter(line=>!isInstruction(line)&&!isNote(line)).join('\n');
  if(type==='reorder'){
   const group=/[（(［\[]([^（(［\[\]］)）]*?[,，/／][^（(［\[\]］)）]*?)[）)］\]]/.exec(body);
   if(!group)return '';
   const prefix=body.slice(0,group.index).split(/[。！？\n]/).pop();
   const before=prefix.trimStart().replace(number,'').trimStart();
   const after=body.slice(group.index+group[0].length).split('\n')[0];
   return before+'('+group[1].replace(/[／/]/g,',')+')'+after;
  }
  const text=body.replace(/[（(]\s*[）)]|[_＿]{2,}|\[\s*\]|［\s*］/g,'( )');
  // A full-line answer space after a Japanese sentence needs a textarea.
  if(type==='composition'&&blankCount(text)===1&&/[。！？]\s*\( \)$/.test(text))return text.slice(0,-3);
  return type==='wordForm'&&!blankCount(text)?text.replace(/[（(]\s*[a-zA-Z'-]+\s*[）)]/g,'( )'):text;
 }
 function validate(type,q){
  const text=practiceText(type,q);
  const count=blankCount(text);
  if(q.sourceOrder&&type==='cloze'&&!count)return '原文の穴埋めの空欄を確認してください';
  if(type==='wordForm'&&!count)return '語形変化には空欄 ( ) が必要です';
  if((type==='wordForm'||type==='cloze'||type==='composition')&&count){
   const candidates=q.answer.split(/\r?\n/);
   if(!candidates.every(line=>answers(line).length===count&&answers(line).every(Boolean)))
    return '空欄の数と解答を合わせ、複数の解答は「 / 」で区切ってください';
  }
  if(type==='reorder'&&!reorder(text))return '並べ替えには (paper, is, recycled, made of) のような語群が必要です';
  return '';
 }
 // Keep the existing free-response storage type, including after a Sheets round trip.
 const isTranslation=(type,q)=>type==='composition'&&q.answer!=='要確認'&&/[a-z]/i.test(q.question)&&/[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}]/u.test(q.answer);
 // A contraction or hyphenated compound counts as one word. Tokenization
 // is for instructions only. Grading still compares complete registered answers.
 const words=value=>normalize(value).replace(/[‐‑]/g,'-').match(/[\p{L}\p{N}]+(?:['.-][\p{L}\p{N}]+)*/gu)||[];
 const wordCount=value=>words(value).length;
 const writingKey=value=>value.normalize('NFKC').trim().replace(/[’‘]/g,"'").replace(/[‐‑]/g,'-')
  .replace(/\s+/g,' ').replace(/\s+([,;:])/g,'$1').replace(/[.!?。]+$/u,'').trim().replace(/^[A-Z]/,letter=>letter.toLowerCase());
 // Existing worksheet rows predate the conditions field. Key by the original
 // Japanese answer so a corrected answer cannot inherit its old distractors.
 const translations=new Map([
  ['どの辞書を買うか決められなかったので、私はレビューをチェックした。',
   ['どの辞書を買うか決めたので、私はレビューをチェックした。','どの辞書を買うか決められなかったが、私はレビューを読まなかった。']],
  ['海に囲まれているので、日本は温暖な気候をしている。',
   ['海に囲まれているので、日本は寒冷な気候をしている。','日本は気候が温暖なので、海に囲まれている。']],
  ['ドイツに住んでいたことがあるので、カオルはドイツ料理についてよく知っている。',
   ['ドイツに住む予定なので、カオルはドイツ料理について学び始めた。','ドイツに住んでいたことがあるが、カオルはドイツ料理をほとんど知らない。']],
  ['厳密に言うと、クモは昆虫ではない。',
   ['厳密に言うと、クモは昆虫の一種である。','一般的に言うと、昆虫はクモの一種である。']],
  ['すべてのことを考慮に入れると、私たちの文化祭は成功だった。',
   ['すべてのことを考慮に入れると、私たちの文化祭は失敗だった。','すべてのことを考慮に入れれば、私たちの文化祭は成功するだろう。']],
 ]);
 function distractors(q){
  const correct=q.answer.trim();
  // Old unpublished drafts may have no custom choices. Keep these playable
  // with distinct answers from the same worksheet, editable before release.
  const candidates=q.conditions?.distractors||translations.get(correct)||[];
  return [...new Set([correct,...candidates,...translations.keys()])].slice(1,3);
 }
 const inflections={
  give:'gives gave given giving',go:'goes went gone going',have:'has had having',do:'does did done doing',
  be:'is am are was were been being',take:'takes took taken taking',make:'makes made making',lose:'loses lost losing',
  get:'gets got gotten getting',run:'runs ran running',see:'sees saw seen seeing',come:'comes came coming',
  write:'writes wrote written writing',say:'says said saying',know:'knows knew known knowing',keep:'keeps kept keeping',
  put:'puts putting',find:'finds found finding',leave:'leaves left leaving',think:'thinks thought thinking',
  eat:'eats ate eaten eating',buy:'buys bought buying',speak:'speaks spoke spoken speaking',tell:'tells told telling',
 };
 function form(base,token){
  if(base===token)return true;
  if(Object.hasOwn(inflections,base))return inflections[base].split(' ').includes(token);
  if(!/^[a-z]{2,}$/.test(base))return false;
  const stem=base.replace(/e$/,'');
  return [base+'s',base+'es',stem+'ed',stem+'ing',...(/[^aeiou]y$/.test(base)?[base.slice(0,-1)+'ied',base.slice(0,-1)+'ies']:[]),
   ...(/[^aeiou][aeiou][b-dgmnprt]$/.test(base)?[base+base.at(-1)+'ed',base+base.at(-1)+'ing']:[])].includes(token);
 }
 function containsExpression(answer,expression){
  const tokens=words(answer),required=words(expression);
  return required.length>0&&tokens.some((_,i)=>required.every((word,j)=>form(word,tokens[i+j])));
 }
 // Check recognizable forms only. An English phrase can be a target in its
 // own right, so compare against the completed sentence for grammar checks.
 const pastParticiples=new Set('given gone had done been taken made lost got gotten run seen come written said known kept put found left thought eaten bought spoken told'.split(' '));
 function writingConditions(q){
  const c=q.conditions;
  if(!c||typeof c!=='object'||Array.isArray(c))throw Error('解答条件を確認してください');
  const list=(key,max=10)=>{
   const value=c[key]??[];
   if(!Array.isArray(value)||value.length>max||value.some(x=>typeof x!=='string'||!x.trim()||x.length>500||/[\r\n]/.test(x)))
    throw Error('指定語句と別解・選択肢は1件ずつ入力してください');
   return value.map(x=>x.trim());
  };
  const translation=isTranslation('composition',q);
  const allowed=translation?['distractors']:['requiredExpressions','wordCount','grammar','opening','acceptedAnswers'];
  if(Object.keys(c).some(key=>!allowed.includes(key)))throw Error('解答条件が問題形式と一致しません');
  if(translation){
   const distractors=list('distractors',2);
   const choices=[q.answer,...distractors];
   if(distractors.length!==2||choices.some(s=>!/[ぁ-んァ-ヶ一-龠]/u.test(s))||
      new Set(choices.map(s=>writingKey(s).replace(/[\s、。]/g,''))).size!==3)
    throw Error('和訳は正解と異なる日本語の誤訳を2つ入力してください');
   return {distractors};
  }
  const requiredExpressions=list('requiredExpressions'),acceptedAnswers=list('acceptedAnswers');
  const grammar=c.grammar??'',opening=c.opening??'';
  if([grammar,opening].some(s=>typeof s!=='string'||s.length>120||/[\r\n]/.test(s)))throw Error('書き出しと文法事項は120文字以内の1行で入力してください');
  const inline=q.question.normalize('NFKC').match(/(\d+)\s*語(?:で|指定|[)】。]|$)/u);
  const count=wordCount(q.answer.split(/\r?\n/)[0]);
  if(!count||(inline&&Number(inline[1])!==count)||(c.wordCount!==undefined&&c.wordCount!==count))throw Error('指定語数と模範解答が一致しません');
  const blanks=blankCount(practiceText('composition',q));
  for(const answer of [...q.answer.split(/\r?\n/),...acceptedAnswers]){
   if(!/[a-z]/i.test(answer)||/[ぁ-んァ-ヶ一-龠]/u.test(answer)||wordCount(answer)!==count||
      answers(answer).length!==(blanks||1)||answers(answer).some(x=>!x))
    throw Error('模範解答と許容解答の英語・語数・空欄数を確認してください');
   if(requiredExpressions.some(expr=>!containsExpression(answer,expr)))throw Error('指定語句が模範解答または許容解答にありません。必要に応じて活用後の形を指定してください');
   if(opening.trim()&&(!words(opening).length||!words(opening).every((word,i)=>words(answer)[i]===word)))
    throw Error('指定した書き出しが解答と一致しません');
   let i=0;
   const pieces=answers(answer);
   const sentence=normalize(blanks?practiceText('composition',q).replace(/\(\s*\)|（\s*）/g,()=>pieces[i++]):answer);
   const participle=/\bhaving\s+(?:(?:not|already|just|never|once)\s+)*([a-z]+)/.exec(sentence)?.[1];
   const notParticiple=participle&&Object.entries(inflections).some(([base,forms])=>
    (base===participle||forms.split(' ').includes(participle))&&!pastParticiples.has(participle));
   if(/^過去形$/.test(grammar.trim())&&/^(?:i|you|he|she|we|they|it) (?:am|is|are|will|do|does|gives?|go|goes|has|have|runs?)\b/.test(sentence)||
      /^否定文$/.test(grammar.trim())&&!/\b(?:not|never|no|nothing|nobody)\b|n't\b/.test(sentence)||
      /完了形?の?分詞構文/.test(grammar)&&(!participle||notParticiple)||
      /現在完了/.test(grammar)&&!/(?:\b(?:have|has)|'ve|'s)\s/.test(sentence)||
      /過去完了/.test(grammar)&&!/(?:\bhad|'d)\s/.test(sentence)||
      /不定詞/.test(grammar)&&! /\bto\s+[a-z]/.test(sentence)||
      /動名詞/.test(grammar)&&! /\b[a-z]+ing\b/.test(sentence))
    throw Error('指定文法と解答の形が一致しません');
  }
  return {wordCount:count,requiredExpressions,opening:opening.trim(),grammar:grammar.trim(),acceptedAnswers};
 }
 function conditionText(c){
  return [c.wordCount&&'指定 '+c.wordCount+'語',c.requiredExpressions?.length&&'指定語句　'+c.requiredExpressions.join(' / '),
   c.opening&&'書き出し　'+c.opening,c.grammar&&'文法　'+c.grammar].filter(Boolean).join('　｜　');
 }
 function counter(mount,fields,target){
  const line=document.createElement('div');
  line.className='writing-counter';line.setAttribute('aria-live','polite');
  const update=()=>{
   const count=wordCount(fields.map(field=>field.value).join(' '));
   const match=target&&target===count;
   line.classList.toggle('matched',!!match);
   line.textContent=(match?'✓ ':'')+count+(target?' / '+target:'')+'語';
   return count;
  };
  fields.forEach(field=>field.addEventListener('input',update));
  if(fields.at(-1).parentElement===mount)fields.at(-1).after(line);else mount.append(line);
  update();
  return {dispose:()=>{fields.forEach(field=>field.removeEventListener('input',update));line.remove();},
   confirm:()=>{const n=update();return !target||n===target||root.confirm('指定は'+target+'語、入力は'+n+'語です。このまま解答しますか？');}};
 }
 const api={distractors,wordCount,writingKey,containsExpression,writingConditions,conditionText,counter,isTranslation,sectionTask,isInstruction,isNote,stripNumber,practiceText,types,blanks,blankCount,answers,reorder,normalize,validate};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.YoshiRonpyoFormat=api;
})(globalThis);
