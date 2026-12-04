'use strict';

const { readFileSync, statSync } = require('node:fs');
const { parseArgs, isDeepStrictEqual } = require('node:util');
const { audit } = require('./audit-season-s3-backups.cjs');
const { period, sourceHash } = require('./season-achievements.cjs');
const { forEachEarned } = require('../learning-xp.js');
const { publishProjection } = require('./publish-season-badge-details.cjs');

const season = period('2026-S3');
const projectId = 'yoshi-lab-db3eb';
const databaseURL = 'https://yoshi-lab-db3eb-default-rtdb.firebaseio.com';
const detailsPath = 'seasonBadgeDetails/' + season.id;
const capture = {
  beforeTime: Date.parse('2026-11-27T11:58:13+09:00'),
  afterTime: Date.parse('2026-11-28T11:13:15+09:00'),
};
const policy = 'later-backup-recorded-cutoff-for-game-badges';
const reportedTiers = { Radiant:10, Master:26, Diamond:18, Platinum:26, Gold:32, Silver:29, Bronze:45 };
const own = (obj,key) => obj && Object.hasOwn(obj,key) ? obj[key] : undefined;
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key,canonical(value[key])]));
}

function explainScore(records, candidate) {
  const rows = Object.values(records || {}).filter(row => Number(row.createdAt) < season.cutoff &&
    (row.dailyV1 !== true || row.dailyCompleted !== true || row.finishedAt == null || Number(row.finishedAt) < season.cutoff));
  const totals = { ordinaryXp:0, dailyXp:0, weeklyBonusXp:candidate.weeklyBonusXp,
    xpCapAdjustment:0, samePayloadExtras:0 };
  const duplicates = new Set();
  forEachEarned(rows,(row,xp)=>{
    if (Number(row.createdAt) < season.start || (row.dailyV1 === true && row.dailyCompleted !== true)) return;
    if (row.dailyV1 === true) totals.dailyXp += xp;
    else totals.ordinaryXp += xp;
    const signature = JSON.stringify(canonical(row));
    if (duplicates.has(signature)) totals.samePayloadExtras++;
    duplicates.add(signature);
  });
  const total = totals.ordinaryXp + totals.dailyXp + totals.weeklyBonusXp;
  totals.xpCapAdjustment = Math.min(total,99999999) - total;
  if (total + totals.xpCapAdjustment !== candidate.seasonXp) throw Error('既存集計と内訳が一致しません');
  return { ...totals, seasonXp:candidate.seasonXp };
}

function reportedAuditMismatches(report) {
  const candidate=report.candidates.laterBackupWithTimestampCutoff;
  const {profiles,records,candidates}=report.differences;
  const byPeriod=records.byRecordedPeriod;
  const checks={
    'candidates.students':candidate.students===186,
    'candidates.sumSeasonXp':candidate.sumSeasonXp===1371986,
    'after.records.inSeason':report.after.records.inSeason===11964,
    'after.records.afterCutoff':report.after.records.afterCutoff===48,
    'differences.candidates.maxAbsoluteXpDelta':candidates.maxAbsoluteXpDelta===13915,
    'differences.profiles':profiles.unchanged===186 &&
      ['added','removed','modified'].every(key=>profiles[key]===0),
    'differences.records.removedOrModified':Object.values(byPeriod).every(bucket=>bucket.removed===0&&bucket.modified===0),
    'candidates.rankTiers':isDeepStrictEqual(candidate.rankTiers,reportedTiers),
    'existingSeasonPath':!report.before.existingSeasonPath && !report.after.existingSeasonPath,
  };
  for (const [period,expected] of Object.entries({inSeason:123,afterCutoff:48,beforeSeason:0,unknown:0})) {
    checks['differences.records.'+period+'.added']=byPeriod[period].added===expected;
  }
  return Object.keys(checks).filter(key=>!checks[key]);
}

function prepare(beforeBytes, afterBytes, now = Date.now()) {
  if (!Number.isSafeInteger(now) || now < capture.afterTime) throw Error('指定バックアップの取得日時より前には復元できません');
  const before = JSON.parse(beforeBytes),after = JSON.parse(afterBytes);
  const {report,beforeRows,afterRows}=audit(before,after,capture);
  const oldRows = new Map(beforeRows.map(row=>[row.id,row]));
  const max = report.differences.candidates.maxAbsoluteXpDelta;
  const maxDeltaBreakdowns = [];
  const students = Object.create(null),badges = Object.create(null),top10 = Object.create(null),details = Object.create(null);
  for(const row of afterRows){
    const {id,name,finalPosition,finalRankTier,seasonXp,studyDays,badgeType,badgeLabel}=row;
    const badge={finalRankTier,badgeType,badgeLabel};
    students[id]={seasonId:season.id,...badge,finalPosition,seasonXp,studyDays,highestRankTier:'unknown',recovered:true};
    badges[id]={...badge,...(badgeType==='radiant_top10'?{finalPosition}:{})};
    if(finalPosition<=10)top10[finalPosition]={name,finalPosition,...badge};
    details[id]={finalPosition,seasonXp};
    const old=oldRows.get(id);
    if(max>0&&old&&Math.abs(seasonXp-old.seasonXp)===max){
      const earlier=explainScore(own(before.learningRecords,id),old);
      const later=explainScore(own(after.learningRecords,id),row);
      maxDeltaBreakdowns.push(Object.fromEntries(Object.keys(earlier).map(key=>[key,later[key]-earlier[key]])));
    }
  }
  const auditMismatches=reportedAuditMismatches(report);
  const matchesReportedAudit=auditMismatches.length===0;
  const metadata={
    seasonId:season.id,cutoff:season.cutoff,schemaVersion:2,recovered:true,cutoffProven:false,policy,
    sourceHash:sourceHash(afterBytes),earlierSourceHash:sourceHash(beforeBytes),
    reportedCaptureAt:capture.afterTime,captureTimestampVerified:false,
    aggregateSha256:sourceHash(JSON.stringify(canonical({students,ranking:{badges,top10},details}))),
    count:afterRows.length,locale:Intl.Collator().resolvedOptions().locale,
  };
  const approvalSha256=sourceHash(JSON.stringify(canonical({projectId,databaseURL,metadata})));
  return {metadata,students,ranking:{badges,top10,recovered:true},details,
    summary:{status:'dry-run-recovery',cutoffProven:false,backupTimeVerified:false,matchesReportedAudit,auditMismatches,
      report,maxDeltaBreakdowns,sourceSha256:metadata.sourceHash,aggregateSha256:metadata.aggregateSha256,approvalSha256}};
}

function comparable(snapshot) {
  if (!snapshot?.metadata || !snapshot.students || !snapshot.ranking) return null;
  const {createdAt,...metadata}=snapshot.metadata;
  const students=Object.fromEntries(Object.entries(snapshot.students).map(([uid,{createdAt,...row}])=>[uid,row]));
  const top10=Object.fromEntries(Object.entries(snapshot.ranking.top10||{}).filter(([,row])=>row!=null));
  return canonical({metadata,students,ranking:{...snapshot.ranking,top10}});
}

async function applyRecovery(db, prepared, approvedHash, now = Date.now()) {
  if (!prepared.summary.matchesReportedAudit || approvedHash !== prepared.summary.approvalSha256 ||
      now < capture.afterTime) throw Error('Issue #203の実測値と承認済みSHA-256を確認してください');
  const {metadata,students,ranking,details}=prepared;
  const snapshot={metadata:{...metadata,createdAt:now},students:Object.fromEntries(
    Object.entries(students).map(([id,row])=>[id,{...row,createdAt:now}])),ranking};
  const resultRef=db.ref(season.path),detailRef=db.ref(detailsPath);
  const [previousResult,previousDetails]=await Promise.all([resultRef.get(),detailRef.get()]);
  const prior=previousResult.val(),priorDetails=previousDetails.val();
  const expected=comparable(snapshot);
  if(prior!==null&&!isDeepStrictEqual(comparable(prior),expected))throw Error('既存のS1実績を保護しました');
  if(priorDetails!==null&&(prior===null||!isDeepStrictEqual(canonical(priorDetails),canonical(details)))){
    throw Error('既存のS1公開詳細を保護しました');
  }
  const result=await resultRef.transaction(existing=>existing===null?snapshot:undefined);
  if(!isDeepStrictEqual(comparable(result.snapshot.val()),expected))throw Error('競合したS1実績を保護しました');
  // If writing the projection fails, retry the same approved command. The
  // matching snapshot remains untouched and the projection transaction resumes.
  const detailStatus=await publishProjection(detailRef,details);
  return {status:result.committed?'recovered':'already-recovered',detailStatus,season:season.id};
}

async function main(){
  const {values}=parseArgs({options:{before:{type:'string'},after:{type:'string'},'apply-approved':{type:'string'}}});
  if(!values.before||!values.after||Intl.Collator().resolvedOptions().locale!=='ja-JP')throw Error('原本2件と日本語ロケールが必要です');
  const a=statSync(values.before),b=statSync(values.after);
  if(!a.isFile()||!b.isFile()||(a.dev===b.dev&&a.ino===b.ino))throw Error('異なる原本2件が必要です');
  const prepared=prepare(readFileSync(values.before),readFileSync(values.after));
  if(values['apply-approved']===undefined){console.log(JSON.stringify(prepared.summary,null,2));return;}
  if(process.env.FIREBASE_DATABASE_EMULATOR_HOST||!prepared.summary.matchesReportedAudit||
     values['apply-approved']!==prepared.summary.approvalSha256)throw Error('本番接続前に原本順序・実測値・承認を確認してください');
  const load=require('node:module').createRequire(require.resolve('../studio-functions/package.json'));
  const {applicationDefault,deleteApp,initializeApp}=load('firebase-admin/app');
  const {getDatabase}=load('firebase-admin/database');
  const app=initializeApp({credential:applicationDefault(),databaseURL,projectId});
  try{console.log(JSON.stringify(await applyRecovery(getDatabase(app),prepared,values['apply-approved'])));}
  finally{await deleteApp(app);}
}
if(require.main===module)main().catch(()=>{
  console.error('復元処理は完了していません。原本順序・ロケール・照合値・既存のS1実績・管理者権限を確認してください。既に一部が保存された場合は同じ承認値で再実行できます。');
  process.exitCode=1;
});
module.exports={prepare,applyRecovery,reportedAuditMismatches};
