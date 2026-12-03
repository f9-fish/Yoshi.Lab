'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { parseArgs } = require('node:util');
const { period, rankCandidates } = require('./season-achievements.cjs');
const { today } = require('../weekly-daily.js');

const season = period('2026-S3');
const present = x => x != null && x !== '';
const millis = x => present(x) && ['number','string'].includes(typeof x) &&
  Number.isSafeInteger(Number(x)) && Number(x) > 0 && Number(x) <= 8640000000000000 ? Number(x) : null;
const object = x => x !== null && typeof x === 'object';
const get = (dict,key) => Object.hasOwn(dict,key) ? dict[key] : undefined;
const keys = (a,b) => new Set([...Object.keys(a),...Object.keys(b)]);
const delta = () => ({added:0,removed:0,modified:0,unchanged:0});
function changes(a,b,visit=()=>{}) {
  const counts=delta();
  for(const key of keys(a,b)){
    const left=get(a,key),right=get(b,key);
    const kind=left===undefined?'added':right===undefined?'removed':isDeepStrictEqual(left,right)?'unchanged':'modified';
    counts[kind]++;
    visit(left,right,kind);
  }
  return counts;
}
function stratum(time) {
  return time===null?'unknown':time<season.start?'beforeSeason':time<season.cutoff?'inSeason':'afterCutoff';
}
function validate(input) {
  if(!object(input?.studentProfiles)||Array.isArray(input.studentProfiles)||
     !Object.hasOwn(input,'learningRecords')||(input.learningRecords!==null&&!object(input.learningRecords))) {
    throw Error('原本に studentProfiles と learningRecords が必要です');
  }
  const learningRecords=input.learningRecords||{};
  if(Object.values(learningRecords).some(rows=>!object(rows)||Object.values(rows).some(row=>!object(row)||Array.isArray(row)))){
    throw Error('原本の学習記録形式を確認してください');
  }
  return {...input,learningRecords};
}
function inspect(input, captureTime) {
  const profileTimes={missingOrInvalid:0,atOrAfterCutoff:0,afterCapture:0};
  for(const profile of Object.values(input.studentProfiles)){
    const created=millis(profile?.createdAt);
    if(created===null)profileTimes.missingOrInvalid++;
    else {
      if(created>=season.cutoff)profileTimes.atOrAfterCutoff++;
      if(created>captureTime)profileTimes.afterCapture++;
    }
  }
  const records={beforeSeason:0,inSeason:0,afterCutoff:0,unknown:0,
    withinOneHourBeforeCutoff:0,withinOneHourAfterCutoff:0,afterCapture:0,
    oldXpPolicy:0,noXpMode:0,invalidScore:0};
  const daily={startsBeforeCutoff:0,startsAfterCutoff:0,startsUnknown:0,incomplete:0,
    completedBeforeCutoff:0,completedAtOrAfterCutoff:0,completedWithoutFinishTime:0,
    invalidFinishTime:0,finishBeforeStart:0,finishAfterCapture:0,attemptDateMismatch:0};
  for(const rows of Object.values(input.learningRecords))for(const row of Object.values(rows)){
    const created=millis(row.createdAt);
    records[stratum(created)]++;
    if(created>=season.cutoff-3600000&&created<season.cutoff)records.withinOneHourBeforeCutoff++;
    if(created>=season.cutoff&&created<season.cutoff+3600000)records.withinOneHourAfterCutoff++;
    if(created>captureTime)records.afterCapture++;
    if(row.dailyV1!==true){
      if(row.xpPolicyV2!==true&&row.xpPolicyV3!==true)records.oldXpPolicy++;
      if(typeof row.xpMode!=='string'||!row.xpMode)records.noXpMode++;
    }
    if((row.dailyV1!==true||row.dailyCompleted===true)&&
       (!Number.isFinite(Number(row.total))||Number(row.total)<=0||!Number.isFinite(Number(row.right))||
        Number(row.right)<0||Number(row.right)>Number(row.total)))records.invalidScore++;
    if(row.dailyV1!==true)continue;
    daily[created===null?'startsUnknown':created<season.cutoff?'startsBeforeCutoff':'startsAfterCutoff']++;
    if(created!==null&&row.dailyDate!==today(created))daily.attemptDateMismatch++;
    if(row.dailyCompleted!==true){daily.incomplete++;continue;}
    const finish=millis(row.finishedAt);
    if(finish===null){
      daily[present(row.finishedAt)?'invalidFinishTime':'completedWithoutFinishTime']++;
    }else{
      daily[finish<season.cutoff?'completedBeforeCutoff':'completedAtOrAfterCutoff']++;
      if(created!==null&&finish<created)daily.finishBeforeStart++;
      if(finish>captureTime)daily.finishAfterCapture++;
    }
  }
  return {registered:Object.keys(input.studentProfiles).length,learners:Object.values(input.learningRecords)
    .filter(rows=>Object.keys(rows).length).length,leaderboardEntries:Object.keys(input.leaderboard||{}).length,
    existingSeasonPath:input.seasonAchievements?.[season.id]!=null,profileTimes,records,daily};
}
function compareRecords(before,after){
  const buckets=Object.fromEntries(['beforeSeason','inSeason','afterCutoff','unknown'].map(key=>[key,delta()]));
  let preCutoffDailyCompletedBetweenBackups=0,changedTimestamp=0,changedDailyDate=0;
  for(const uid of keys(before,after)){
    changes(get(before,uid)||{},get(after,uid)||{},(a,b,kind)=>{
      // Attribute modified rows to either side that could affect S1. A moved
      // timestamp must not disappear from the comparison's pre-cutoff totals.
      const strata=new Set([a,b].filter(Boolean).map(row=>stratum(millis(row.createdAt))));
      for(const bucket of strata)buckets[bucket][kind]++;
      if(kind!=='modified')return;
      if(!isDeepStrictEqual(a.createdAt,b.createdAt))changedTimestamp++;
      if((a.dailyV1===true||b.dailyV1===true)&&a.dailyDate!==b.dailyDate)changedDailyDate++;
      if(a.dailyV1===true&&b.dailyV1===true&&a.dailyCompleted!==true&&b.dailyCompleted===true&&
         millis(a.createdAt)!==null&&millis(a.createdAt)<season.cutoff)preCutoffDailyCompletedBetweenBackups++;
    });
  }
  return {byRecordedPeriod:buckets,preCutoffDailyCompletedBetweenBackups,changedTimestamp,changedDailyDate};
}
function summarizeCandidates(rows){
  const result={students:rows.length,sumSeasonXp:0,sumWeeklyBonusXp:0,rankTiers:{},badgeTypes:{}};
  for(const row of rows){
    result.sumSeasonXp+=row.seasonXp;
    result.sumWeeklyBonusXp+=row.weeklyBonusXp;
    result.rankTiers[row.finalRankTier]=(result.rankTiers[row.finalRankTier]||0)+1;
    result.badgeTypes[row.badgeType]=(result.badgeTypes[row.badgeType]||0)+1;
  }
  return result;
}
function compareCandidates(a,b){
  const before=new Map(a.map(row=>[row.id,row])),after=new Map(b.map(row=>[row.id,row]));
  const result={beforeOnly:0,afterOnly:0,common:0,seasonXpChanged:0,finalPositionChanged:0,
    rankTitleChanged:0,badgeChanged:0,weeklyBonusChanged:0,maxAbsoluteXpDelta:0};
  for(const uid of new Set([...before.keys(),...after.keys()])){
    const old=before.get(uid),next=after.get(uid);
    if(!old){result.afterOnly++;continue;}
    if(!next){result.beforeOnly++;continue;}
    result.common++;
    for(const key of ['seasonXp','finalPosition','rankTitle'])if(old[key]!==next[key])result[key+'Changed']++;
    if(old.badgeLabel!==next.badgeLabel)result.badgeChanged++;
    if(old.weeklyBonusXp!==next.weeklyBonusXp)result.weeklyBonusChanged++;
    result.maxAbsoluteXpDelta=Math.max(result.maxAbsoluteXpDelta,Math.abs(next.seasonXp-old.seasonXp));
  }
  return result;
}
function audit(before,after,{beforeTime,afterTime}){
  if(!Number.isSafeInteger(beforeTime)||!Number.isSafeInteger(afterTime)||beforeTime>=season.cutoff||afterTime<=season.cutoff){
    throw Error('バックアップ日時は締切を挟む実際の取得日時を指定してください');
  }
  before=validate(before);after=validate(after);
  // No reconstruction of missing rows or combinations of states from two files.
  // The later candidate uses the production scorer's timestamp cutoff only.
  const beforeRows=rankCandidates(before,season),afterRows=rankCandidates(after,season);
  const report={status:'candidate-only',cutoffProven:false,seasonId:season.id,cutoff:new Date(season.cutoff).toISOString(),
    suppliedCaptureTimes:{before:new Date(beforeTime).toISOString(),after:new Date(afterTime).toISOString(),verifiedByTool:false},
    before:inspect(before,beforeTime),after:inspect(after,afterTime),
    differences:{profiles:changes(before.studentProfiles,after.studentProfiles),
      records:compareRecords(before.learningRecords,after.learningRecords),
      candidates:compareCandidates(beforeRows,afterRows)},
    candidates:{earlierBackup:summarizeCandidates(beforeRows),laterBackupWithTimestampCutoff:summarizeCandidates(afterRows)},
    evidenceNeeded:[
      '両ファイルと実取得日時を結び付ける取得元の記録',
      '締切直前の同一復元点に由来する、検証済みのプロフィールと学習記録',
      'または、対象2パスの追加・変更・削除・Daily完了を締切前後で漏れなく追跡し、締切時点を再現できる証跡',
    ],
    limitations:[
      '記録上の日時はサーバーによる保存時刻の証明ではなく、端末の時計ずれや通信遅延を区別できません。',
      '取得間に発生して消えた記録や、一度変更されて元に戻ったデータは観測できません。',
      '前後の候補が一致しても、締切直前の状態の証明にはなりません。完了時刻がない旧Dailyには既存集計の互換ルールが適用されます。',
    ]};
  return {report,beforeRows,afterRows};
}
function saveCandidates(directory,{report,beforeRows,afterRows}) {
  const resolved=fs.realpathSync(directory);
  const stat=fs.statSync(resolved);
  if(!stat.isDirectory()||stat.uid!==process.getuid()||(stat.mode&0o077)!==0)throw Error('所有者限定（chmod 700）の出力ディレクトリを指定してください');
  for(let current=resolved;;current=path.dirname(current)){
    const gitEntry=path.join(current,'.git');
    const gitStat=fs.statSync(gitEntry,{throwIfNoEntry:false});
    if(gitStat?.isFile()||fs.existsSync(path.join(gitEntry,'HEAD'))||
       (fs.existsSync(path.join(current,'HEAD'))&&fs.existsSync(path.join(current,'objects')))){
      throw Error('出力先をGitの外に作成してください');
    }
    if(path.dirname(current)===current)break;
  }
  // Strip names; only retain the UID for the administrator's local comparison.
  const privateRows=rows=>rows.map(({name,...row})=>row);
  fs.writeFileSync(path.join(resolved,'season-s3-audit-candidates.json'),JSON.stringify({
    report,earlierBackup:privateRows(beforeRows),laterBackupWithTimestampCutoff:privateRows(afterRows),
  },null,2)+'\n',{flag:'wx',mode:0o600});
}
function readBackup(filename) {
  try{return JSON.parse(fs.readFileSync(filename,'utf8'));}
  catch{throw Error('原本JSONを読み取れません。ファイルの存在とJSON形式を確認してください');}
}
function captureTime(value) {
  if(!/(?:Z|[+-]\d{2}:\d{2})$/.test(value||''))return NaN;
  return Date.parse(value);
}
function main() {
  const {values}=parseArgs({options:{
    before:{type:'string'},after:{type:'string'},'before-time':{type:'string'},'after-time':{type:'string'},
    'output-dir':{type:'string'},
  }});
  if(!values.before||!values.after)throw Error('--before と --after の原本を指定してください');
  if(Intl.Collator().resolvedOptions().locale!=='ja-JP')throw Error('LC_ALL=ja_JP.UTF-8 LANG=ja_JP.UTF-8 を指定してください');
  const beforeTime=captureTime(values['before-time']),afterTime=captureTime(values['after-time']);
  const oldFile=fs.statSync(values.before),newFile=fs.statSync(values.after);
  if(!oldFile.isFile()||!newFile.isFile()||(oldFile.dev===newFile.dev&&oldFile.ino===newFile.ino)){
    throw Error('異なる2件のバックアップファイルを指定してください');
  }
  const result=audit(readBackup(values.before),readBackup(values.after),{beforeTime,afterTime});
  if(values['output-dir'])saveCandidates(values['output-dir'],result);
  console.log(JSON.stringify({...result.report,privateCandidateFileWritten:Boolean(values['output-dir'])},null,2));
}
if(require.main===module)try{main();}
catch(error){
  // Node filesystem/argument errors may include an input path or raw argument.
  console.error(error.code?'検証に失敗しました。引数、ファイル権限、既存の出力ファイルを確認してください。':error.message);
  process.exitCode=1;
}
module.exports={audit,saveCandidates};
