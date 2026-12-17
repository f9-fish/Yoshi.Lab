// Offline only. The optional candidate is always a new file, never the source.
const fs=require('node:fs');
const materials=require('../studio-functions/material-lessons.js');
const settings=require('../material-seasons.json');
function project(content,config=settings){
 const lookup=materials.catalog(config,content);
 const changes=[],unclassified=[],missingTitles=[],conflicts=[];
 const result=content.map(g=>{
  if(!materials.published(g))return g;
  const {subject,id,name}=g,slot={subject,id,name},info=lookup(subject,id);
  if(info?.conflict){conflicts.push(slot);return g;}
  if(!info?.season){unclassified.push(slot);return g;}
  const updated={...g,materialSeason:info.season};
  if(info.unitTitle)updated.unitTitle=info.unitTitle;
  else if(!materials.legacyTitle(id))missingTitles.push(slot);
  if(g.materialSeason!==updated.materialSeason||g.unitTitle!==updated.unitTitle){
   changes.push({...slot,materialSeason:info.season,unitTitle:info.unitTitle});
  }
  return updated;
 });
 return {result,changes,unclassified,missingTitles,conflicts};
}
if(require.main===module){
 const [mode,path,...extra]=process.argv.slice(2);
 if(extra.length||!(mode==='--dry-run'&&!path||mode==='--output'&&path))
  throw Error('使い方  --dry-run または --output 新規ファイル');
 const {result,...report}=project(require('../studio-content.json'));
 const lookup=materials.catalog(settings,result);
 const legacy={};
 for(const file of ['lessons','vocabulary','ronpyo_text','ronpyo_vocab','writing_questions','pair_text_qa','extension_questions']){
  const lessons=new Map();
  for(const row of require('../'+file+'.json')){
   const id=row.lesson??row.unitId??row.id,subject=row.subject;
   const info=lookup(subject,id);
   lessons.set(JSON.stringify([subject,id]),{subject,id,season:info?.season??null,unitTitle:info?.unitTitle||materials.legacyTitle(id)});
  }
  legacy[file]=[...lessons.values()];
 }
 console.log(JSON.stringify({...report,legacy},null,2));
 if(report.conflicts.length||report.unclassified.length)process.exitCode=1;
 else if(mode==='--output')fs.writeFileSync(path,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
}
module.exports={project};
