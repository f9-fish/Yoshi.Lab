'use strict';

const {randomUUID}=require('node:crypto');
const WINDOW_MS=3600000;
// Longer than the existing 90-second function execution limit.
const LEASE_MS=120000;
const LIMITS={success:10,requests:20,concurrent:2};
const MESSAGES={
 success:'生成成功回数の上限（1時間に10回）に達しました。',
 requests:'生成リクエストの上限（1時間に20回）に達しました。',
 concurrent:'同時生成の上限（2件）に達しました。進行中の生成が終了してからお試しください。',
};
const count=value=>Number.isSafeInteger(value)&&value>=0?value:0;

function stateAt(raw,now){
 const start=raw?.start;
 const active=Number.isSafeInteger(start)&&start<=now&&now-start<WINDOW_MS;
 const activeLeases=Object.fromEntries(Object.entries(raw?.leases||{}).filter(([,lease])=>
  Number.isSafeInteger(lease?.expiresAt)&&lease.expiresAt>now&&Number.isSafeInteger(lease.window)));
 return {
  version:2,start:active?start:null,count:active?count(raw.count):0,
  successes:active&&raw.version===2?count(raw.successes):0,
  // Legacy rows counted both outcomes. Hold these slots until the legacy window expires.
  legacyHeld:active?(raw.version===2?count(raw.legacyHeld):count(raw.count)):0,
  leases:activeLeases,
 };
}

function report(state){
 const leases=Object.values(state.leases);
 const reserved=leases.filter(lease=>lease.window===state.start);
 const used=state.successes+state.legacyHeld;
 const resetAt=state.start===null?null:state.start+WINDOW_MS;
 const requestsRemaining=Math.max(0,LIMITS.requests-state.count);
 const successRemaining=Math.max(0,LIMITS.success-used-reserved.length);
 const successAt=successRemaining?null:used>=LIMITS.success?resetAt:
  Math.min(resetAt,...reserved.map(lease=>lease.expiresAt));
 const concurrentAt=leases.length<LIMITS.concurrent?null:Math.min(...leases.map(lease=>lease.expiresAt));
 const nextAvailableAt=Math.max(successAt||0,requestsRemaining?0:resetAt||0,concurrentAt||0)||null;
 const reason=!requestsRemaining?'requests':!successRemaining?'success':concurrentAt?'concurrent':null;
 return {successRemaining,requestsRemaining,inFlight:leases.length,resetAt,nextAvailableAt,reason};
}

function createGenerationQuota(databaseRef,{clock=Date.now,newId=randomUUID}={}){
 return {
  async read(){
   return report(stateAt((await databaseRef.get()).val(),clock()));
  },
  async reserve(){
   const id=newId();
   const result=await databaseRef.transaction(raw=>{
    const now=clock(), state=stateAt(raw,now);
    if(report(state).reason)return;
    state.start??=now;
    state.count++;
    state.leases[id]={window:state.start,expiresAt:now+LEASE_MS};
    return state;
   },undefined,false);
   const quota=report(stateAt(result.snapshot.val(),clock()));
   if(!result.committed){
    const reason=quota.reason;
    throw Object.assign(new Error(MESSAGES[reason]||'生成枠を確保できませんでした。再度お試しください。'),
     {status:429,quota,...(reason?{quotaReason:reason}:{})});
   }
   return id;
  },
  async finish(id,success){
   let finalized=false;
   const result=await databaseRef.transaction(raw=>{
    const now=clock(),state=stateAt(raw,now),lease=state.leases[id];
    finalized=Boolean(lease);
    if(!lease)return raw;
    delete state.leases[id];
    if(success&&lease.window===state.start)state.successes++;
    return state;
   },undefined,false);
   if(success&&(!result.committed||!finalized))
    throw Object.assign(new Error('生成枠の確定に失敗しました。再度お試しください。'),{status:503});
   return report(stateAt(result.snapshot.val(),clock()));
  },
 };
}

module.exports={createGenerationQuota,WINDOW_MS,LEASE_MS};
