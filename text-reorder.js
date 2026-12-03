/* Build one word-order exercise per existing textbook card. */
globalThis.YoshiTextReorder=(()=>{
 function tokens(text){
  return (text.normalize('NFKC').replace(/[’‘]/g,"'")
   .match(/[\p{L}\p{N}]+(?:(?:['\-‐‑]|\.(?=\d)|,(?=\d))[\p{L}\p{N}]+)*/gu)||[])
   .map(word=>word.toLowerCase().replace(/[‐‑]/g,'-'));
 }
 function questions(cards){
  return cards.flatMap(([source,translation])=>{
   const variants=YoshiAnswers.lines(source).map(line=>line.replace(/[()（）]/g,' ').replace(/\s+([,.!?;:])/g,'$1').replace(/\s+/g,' ').trim());
   const model=variants.find(line=>new Set(tokens(line)).size>1);
   if(!model||!String(translation??'').trim())return [];
   const words=tokens(model);
   const signature=JSON.stringify(words.slice().sort());
   const answers=variants.map(tokens).filter(row=>JSON.stringify(row.slice().sort())===signature).map(row=>JSON.stringify(row));
   return [{model,translation:String(translation).replace(/[()（）]/g,'').trim(),words,answers}];
  });
 }
 function shuffle(words,random=Math.random){
  const tiles=words.map((label,id)=>({label,id}));
  for(let i=tiles.length-1;i>0;i--){
   const j=Math.floor(random()*(i+1));
   [tiles[i],tiles[j]]=[tiles[j],tiles[i]];
  }
  if(tiles.every((tile,i)=>tile.label===words[i])){
   const other=tiles.findIndex(tile=>tile.label!==tiles[0].label);
   if(other>0)[tiles[0],tiles[other]]=[tiles[other],tiles[0]];
  }
  return tiles;
 }
 const matches=(question,tiles)=>question.answers.includes(JSON.stringify(tiles.map(tile=>tile.label)));
 return Object.freeze({questions,shuffle,matches});
})();
