'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {entries,simplify}=require('../pair-studio-qa.js');
const root=path.resolve(__dirname,'..');

function main(){
 const draft=JSON.parse(fs.readFileSync(path.join(root,'pair-qa-simple.review.json')));
 const legacy=JSON.parse(fs.readFileSync(path.join(root,'pair_text_qa.json'))).filter(q=>q.subject==='英C'&&q.status==='公開');
 const published=JSON.parse(fs.readFileSync(path.join(root,'studio-content.json')));
 const studio=entries(published,'open').filter(g=>g.subject==='英C').flatMap(g=>
  g.rows.map(row=>({...row,lesson:g.id,part:g.name})));
 const results=draft.map(item=>{
  const rows=item.source==='legacy'?legacy:studio;
  const matches=rows.filter(row=>row.lesson===item.lesson&&row.part===item.part&&
   (item.source!=='legacy'||row.id===item.id)&&row.question===item.originalQuestion&&row.modelAnswer===item.originalAnswer);
  if(matches.length!==1||simplify(matches,draft,item)[0]===matches[0])throw Error('古い・不正・重複した簡略化案があります: '+item.originalQuestion);
  return item;
 });
 const wordCount=text=>(text.match(/[A-Za-z0-9]+(?:[’',-][A-Za-z0-9]+)*/g)||[]).length;
 const report=results.map(({question,answer,...source})=>({...source,question,answer,questionWords:wordCount(question),answerWords:wordCount(answer)}));
 const args=process.argv.slice(2);
 if(args.length!==0&&(args.length!==1||args[0]!=='--write-reviewed'))throw Error('使い方: node scripts/review-pair-simple-235.cjs [--write-reviewed]');
 if(args.length)fs.writeFileSync(path.join(root,'pair-qa-simple.json'),JSON.stringify(results,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify(report,null,2));
}
try{main();}catch(error){console.error(error.message);process.exitCode=1;}
