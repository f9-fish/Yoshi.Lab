'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createGenerationQuota,WINDOW_MS,LEASE_MS}=require('../generation-quota.cjs');

function harness(initial=null){
 let raw=initial,now=1000,seq=0,version=0,commits=0;
 let pending=Promise.resolve();
 const ref={
  async get(){return {val:()=>structuredClone(raw)}},
  async transaction(update){
   // Start concurrent callbacks from the same snapshot, then replay on a conflict.
   const observed=version;
   let next=update(structuredClone(raw));
   const previous=pending;
   let done;
   pending=new Promise(resolve=>{done=resolve});
   await previous;
   try{
    if(observed!==version)next=update(structuredClone(raw));
    if(next!==undefined){raw=structuredClone(next);version++;commits++;}
    return {committed:next!==undefined,snapshot:{val:()=>structuredClone(raw)}};
   }finally{done()}
  },
 };
 return {api:createGenerationQuota(ref,{clock:()=>now,newId:()=>String(++seq)}),
  move:ms=>{now+=ms},commits:()=>commits};
}

test('ten successes block new generation, including when the last slots are reserved concurrently',async()=>{
 const {api}=harness();
 for(let i=0;i<8;i++)await api.finish(await api.reserve(),true);
 const first=await api.reserve(),second=await api.reserve();
 await assert.rejects(api.reserve(),{status:429,quotaReason:'success'});
 await api.finish(first,true);
 await api.finish(second,true);
 await assert.rejects(api.reserve(),/生成成功回数/);
 assert.equal((await api.read()).requestsRemaining,10);
});

test('failed tasks count as requests, twenty failures consume no success slots',async()=>{
 const {api}=harness();
 for(let i=0;i<20;i++)await api.finish(await api.reserve(),false);
 const status=await api.read();
 assert.equal(status.successRemaining,10);
 assert.equal(status.requestsRemaining,0);
 assert.equal(status.nextAvailableAt,1000+WINDOW_MS);
 await assert.rejects(api.reserve(),{quotaReason:'requests'});
});

test('concurrent transactions admit at most two and abandoned leases expire',async()=>{
 const h=harness(),{api}=h;
 const all=await Promise.allSettled([api.reserve(),api.reserve(),api.reserve()]);
 assert.equal(all.filter(r=>r.status==='fulfilled').length,2);
 assert.equal(all.find(r=>r.status==='rejected').reason.quotaReason,'concurrent');
 assert.equal((await api.read()).inFlight,2);
 assert.equal((await api.read()).nextAvailableAt,1000+LEASE_MS);
 h.move(LEASE_MS);
 const state=await api.read();
 assert.equal(state.inFlight,0);
 assert.equal(state.successRemaining,10);
 assert.equal(state.requestsRemaining,18);
 await assert.rejects(api.finish(all[0].value,true),{status:503});
 await api.finish(await api.reserve(),true);
 assert.equal((await api.read()).successRemaining,9);
});

test('new window keeps concurrent leases from the preceding window without charging old results to the new one',async()=>{
 const h=harness(),{api}=h;
 await api.finish(await api.reserve(),false);
 h.move(WINDOW_MS-1);
 const late=await api.reserve();
 h.move(1);
 assert.equal((await api.read()).inFlight,1);
 assert.equal((await api.read()).requestsRemaining,20);
 const next=await api.reserve();
 await assert.rejects(api.reserve(),{quotaReason:'concurrent'});
 await api.finish(late,true);
 await api.finish(next,true);
 const state=await api.read();
 assert.equal(state.successRemaining,9);
 assert.equal(state.requestsRemaining,19);
});

test('legacy counts remain as request counts and conservatively reserve unclassifiable successes only until rollover',async()=>{
 const h=harness({start:1000,count:4}),{api}=h;
 assert.equal((await api.read()).successRemaining,6);
 assert.equal((await api.read()).requestsRemaining,16);
 assert.equal(h.commits(),0);
 await api.finish(await api.reserve(),false);
 assert.equal((await api.read()).successRemaining,6);
 h.move(WINDOW_MS);
 assert.equal((await api.read()).successRemaining,10);
 assert.equal((await api.read()).requestsRemaining,20);
});
