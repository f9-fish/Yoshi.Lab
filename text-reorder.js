/* Build one word-order exercise per existing textbook card. */
globalThis.YoshiTextReorder=(()=>{
 const normalize=text=>String(text??'').normalize('NFKC').replace(/[’‘]/g,"'");
 // Keep commas used inside numbers (1,200) in the word itself. Only a trailing
 // sentence comma becomes a visible suffix, never a separate tile.
 function wordParts(text){
  const source=normalize(text);
  return [...source.matchAll(/[\p{L}\p{N}]+(?:(?:['\-‐‑]|\.(?=\d)|,(?=\d))[\p{L}\p{N}]+)*/gu)].map(match=>{
   const word=match[0].toLowerCase().replace(/[‐‑]/g,'-');
   return {word,label:word+(/^[”"']?\s*,/.test(source.slice(match.index+match[0].length))?',':'')};
  });
 }
 const tokens=text=>wordParts(text).map(part=>part.word);
 const labels=text=>wordParts(text).map(part=>part.label);
 const key=text=>normalize(text).toLowerCase().replace(/\s+/g,' ').trim();
 const signature=row=>JSON.stringify(row.slice().sort());
 // Explicitly reviewed word-order alternatives for the existing English textbook
 // cards. Keyed by the full sentence, not by a guessed grammar rule. Teachers can
 // still register further alternatives in the source cell with a newline.
 const reviewed=new Map([
  ["We were able to slip into the sea directly from our cottage.",["We were able to slip directly into the sea from our cottage."]],
  ["We also took an afternoon nap and looked up at the stars at night in our hammocks.",["We also took an afternoon nap and looked up at the stars in our hammocks at night."]],
  ["We saw a huge whale shark pass slowly in front of us.",["We saw a huge whale shark slowly pass in front of us."]],
  ["However, it may be difficult for tourists to interact with local people.",["It may, however, be difficult for tourists to interact with local people."]],
  ["Now we suffer from a serious garbage problem caused by overtourism.",["We now suffer from a serious garbage problem caused by overtourism."]],
  ["In 1991, the government decided to use the seven-kilometer-long Thilafalhu lagoon as a garbage dump.",["The government in 1991 decided to use the seven-kilometer-long Thilafalhu lagoon as a garbage dump."]],
  ["Then more garbage was piled on top.",["More garbage was then piled on top."]],
  ["However, we want them to understand that they may damage our environment.",["We, however, want them to understand that they may damage our environment."]],
  ["The public transportation is now crowded with tourists.",["Now the public transportation is crowded with tourists."]],
  ["As a result, local residents sometimes cannot get on the buses.",["Local residents, as a result, sometimes cannot get on the buses."]],
  ["Local people see tourists walking with a snack in hand on the narrow shopping streets.",["On the narrow shopping streets, local people see tourists walking with a snack in hand."]],
  ["Now we need to think about how to deal with the problem of overtourism.",["We now need to think about how to deal with the problem of overtourism."]],
  ["They temporarily closed the beach and banned cruise ships during peak seasons.",["During peak seasons, they temporarily closed the beach and banned cruise ships."]],
  ["Local residents, however, cannot move around freely because there are too many tourists.",["However, local residents cannot move around freely because there are too many tourists."]],
  ["Therefore, the government built gates in busy areas.",["The government therefore built gates in busy areas."]],
  ["In Kyoto, Nijo-jo Castle began to open earlier in the morning.",["Nijo-jo Castle in Kyoto began to open earlier in the morning."]],
  ["This helped to reduce the crowds in the daytime.",["In the daytime, this helped to reduce the crowds."]],
  ["Kazu Hiro was born in Kyoto in 1969.",["In 1969, Kazu Hiro was born in Kyoto.","Kazu Hiro was born in 1969 in Kyoto."]],
  ["Since childhood, Kazu has been full of curiosity and creativity.",["Kazu has been full of curiosity and creativity since childhood."]],
  ["In his high school days, he watched many sci-fi movies.",["He watched many sci-fi movies in his high school days."]],
  ["One day, Kazu found a picture of an actor in an American movie magazine.",["Kazu found a picture of an actor in an American movie magazine one day."]],
  ["With the help of his English teacher, Kazu exchanged letters with Dick.",["Kazu exchanged letters with Dick with the help of his English teacher.","Kazu, with the help of his English teacher, exchanged letters with Dick."]],
  ["In 1987, Dick visited Tokyo and met Kazu.",["Dick visited Tokyo and met Kazu in 1987."]],
  ["Afterward, Kazu worked at a makeup studio and then became an independent special effects makeup artist.",["Kazu worked at a makeup studio afterward and then became an independent special effects makeup artist."]],
  ["In 1995, Kazu finally got a chance to work on a Hollywood movie, Men in Black.",["Kazu finally got a chance in 1995 to work on a Hollywood movie, Men in Black."]],
  ["Then he worked on other famous movies.",["He then worked on other famous movies."]],
  ["He was nominated for an Academy Award in 2006 and 2007.",["In 2006 and 2007, he was nominated for an Academy Award."]],
  ["However, the movie industry always focuses on time and money.",["The movie industry, however, always focuses on time and money."]],
  ["In 2012, he moved to the field of modern art.",["He moved to the field of modern art in 2012."]],
  ["In 2016, Kazu received an unexpected offer.",["Kazu received an unexpected offer in 2016."]],
  ["Dick Smith once transformed an actor into Lincoln.",["Once, Dick Smith transformed an actor into Lincoln.","Dick Smith transformed an actor into Lincoln once."]],
  ["In 2018, Kazu was finally given the Academy Award for Best Makeup and Hairstyling.",["Kazu was finally given the Academy Award for Best Makeup and Hairstyling in 2018."]],
  ["Today I will introduce two memorable suggestions by Kazu Hiro.",["I will introduce two memorable suggestions by Kazu Hiro today."]],
  ["When you are pursuing your dream, you may lose confidence and want to give up.",["You may lose confidence and want to give up when you are pursuing your dream."]],
  ["You often compare yourself with other people.",["Often, you compare yourself with other people.","You compare yourself with other people often."]],
  ["Rather than worrying about others, spend your time working toward your own goal.”",["Spend your time working toward your own goal rather than worrying about others."]],
  ["Kazu Hiro moved from the movie industry to the field of modern art in 2012.",["In 2012, Kazu Hiro moved from the movie industry to the field of modern art."]],
  ["As an artist, Kazu deeply understood the joy and sorrow of these famous figures.",["Kazu, as an artist, deeply understood the joy and sorrow of these famous figures."]],
  ["He expressed both of these emotions vividly in his unique artworks.",["He vividly expressed both of these emotions in his unique artworks.","In his unique artworks, he expressed both of these emotions vividly."]],
 ].map(([model,alternatives])=>[key(model),alternatives]));
 function questions(cards){
  return cards.flatMap(([source,translation])=>{
   const variants=YoshiAnswers.lines(source).map(line=>line.replace(/[()（）]/g,' ').replace(/\s+([,.!?;:])/g,'$1').replace(/\s+/g,' ').trim());
   const model=variants.find(line=>new Set(tokens(line)).size>1);
   if(!model||!String(translation??'').trim())return [];
   const words=tokens(model),offered=signature(words);
   const answerTexts=Object.create(null);
   for(const text of [...variants,...(reviewed.get(key(model))||[])]){
    const row=tokens(text);
    if(signature(row)!==offered)continue;
    const answer=JSON.stringify(row);
    if(!(answer in answerTexts))answerTexts[answer]=text;
   }
   return [{model,translation:String(translation).replace(/[()（）]/g,'').trim(),words,labels:labels(model),
    answers:Object.keys(answerTexts),answerTexts}];
  });
 }
 function shuffle(words,random=Math.random,displayLabels=words){
  const tiles=words.map((word,id)=>({word,label:displayLabels[id]??word,id}));
  for(let i=tiles.length-1;i>0;i--){
   const j=Math.floor(random()*(i+1));
   [tiles[i],tiles[j]]=[tiles[j],tiles[i]];
  }
  if(tiles.every((tile,i)=>tile.word===words[i])){
   const other=tiles.findIndex(tile=>tile.word!==tiles[0].word);
   if(other>0)[tiles[0],tiles[other]]=[tiles[other],tiles[0]];
  }
  return tiles;
 }
 function acceptedAnswer(question,tiles){
  // Compare lexical tokens, not comma placement. The verified accepted sentence
  // supplies the actual punctuation for the answer review.
  const answer=JSON.stringify(tiles.map(tile=>tile.word??String(tile.label).replace(/,$/,'')));
  return question.answers.includes(answer)?(question.answerTexts?.[answer]??question.model):null;
 }
 const matches=(question,tiles)=>acceptedAnswer(question,tiles)!==null;
 return Object.freeze({questions,shuffle,matches,acceptedAnswer,labels});
})();
