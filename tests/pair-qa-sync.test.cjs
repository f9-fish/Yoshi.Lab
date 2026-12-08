const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const {questions}=require('./helpers/pair-qa-fixtures.cjs');
const headers=['問題ID','科目','単元ID','Part','問題番号','英語の質問','模範解答','許容解答','ヒント①','ヒント②','本文根拠・解説','公開状態'];
const rows=questions.map(q=>[q.id,q.subject,q.lesson,q.part,q.number,q.question,q.modelAnswer,q.acceptedAnswers.join(' || '),...q.hints,q.explanation,q.status]);
function harness({data=[headers,...rows],unchanged=false,conflict=false}={}){const requests=[],logs=[],props={PAIR_QA_GITHUB_REPO:'example/fixture',PAIR_QA_GITHUB_TOKEN:'mock-token',PAIR_QA_GITHUB_BRANCH:'test/qa'},state={released:false,head:'old-head'};let expected;
 const ctx=vm.createContext({console:{log:m=>logs.push(m),error:m=>logs.push(m)},PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]||null})},SpreadsheetApp:{openById:id=>{assert.equal(id,'1QK19vwZlG5_7uURKLi33W1zutKtAin5sKo8kbULVTrU');return {getSheetByName:name=>{assert.equal(name,'英C本文QA');return {getDataRange:()=>({getDisplayValues:()=>data})};}};}},LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){state.released=true;}})},Utilities:{Charset:{UTF_8:'UTF-8'},DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(_,value)=>[...crypto.createHash('sha256').update(value).digest()],newBlob:value=>({getBytes:()=>Buffer.from(value)}),base64Encode:value=>Buffer.from(value,'utf8').toString('base64')},UrlFetchApp:{fetch:(url,options)=>{requests.push({url,options});let code=200,value={};const payload=options.payload?JSON.parse(options.payload):null;if(url.includes('/contents/')){code=unchanged?200:404;if(unchanged){const filename=url.includes('pair_text_qa_catalog.json')?'pair_text_qa_catalog.json':'pair_text_qa.json';value={content:Buffer.from(expected[filename],'utf8').toString('base64').replace(/(.{60})/g,'$1\n')};}}else if(url.includes('/git/ref/heads/'))value={object:{sha:'old-head'}};else if(url.endsWith('/git/commits/old-head'))value={tree:{sha:'old-tree'}};else if(url.endsWith('/git/trees')){assert.deepEqual(payload.tree.map(t=>t.path),['pair_text_qa.json','pair_text_qa_catalog.json']);assert.equal(payload.base_tree,'old-tree');value={sha:'new-tree'};}else if(url.endsWith('/git/commits')){assert.deepEqual(payload.parents,['old-head']);assert.equal(payload.tree,'new-tree');value={sha:'new-commit'};}else if(url.includes('/git/refs/heads/')){assert.equal(payload.force,false);assert.equal(payload.sha,'new-commit');if(conflict)code=422;else state.head='new-commit';}else throw Error('Unexpected URL');return {getResponseCode:()=>code,getContentText:()=>JSON.stringify(value)};}}});vm.runInContext(fs.readFileSync(require.resolve('../apps-script/pair-text-qa-sync.gs'),'utf8'),ctx);const result=ctx.pairQABuild_(data);expected={'pair_text_qa.json':JSON.stringify(result.questions,null,2)+'\n','pair_text_qa_catalog.json':JSON.stringify(result.catalog,null,2)+'\n'};return {ctx,requests,logs,state};}
test('QA sheet sync: both files are included in one tree/commit and branch advances once',()=>{const h=harness();h.ctx.syncEnglishTextQA();assert.equal(h.requests.filter(r=>r.options.method==='patch').length,1);assert.equal(h.state.head,'new-commit');assert.equal(h.state.released,true);const tree=JSON.parse(h.requests.find(r=>r.url.endsWith('/git/trees')).options.payload);const data=JSON.parse(tree.tree[0].content);assert.equal(data.length,15);assert.equal(data[0].explanation,questions[0].explanation);});
test('QA sheet sync: unchanged UTF-8 content creates no commit',()=>{const h=harness({unchanged:true});h.ctx.syncEnglishTextQA();assert.equal(h.requests.filter(r=>['post','patch'].includes(r.options.method)).length,0);assert.equal(h.state.head,'old-head');assert.equal(h.state.released,true);});
test('QA sheet sync: concurrent branch advancement is not force-overwritten',()=>{const h=harness({conflict:true});assert.throws(()=>h.ctx.syncEnglishTextQA(),/422/);assert.equal(h.state.head,'old-head');assert.equal(h.state.released,true);});
test('QA sheet sync: invalid public rows stop all GitHub writes',()=>{const h=harness({data:[headers,rows[0],rows[0]]});assert.throws(()=>h.ctx.syncEnglishTextQA());assert.equal(h.requests.length,0);assert.equal(h.state.released,true);});
test('QA sheet builder: private/blank rows excluded; empty normalized Part rejected',()=>{const h=harness();const privateRow=[...rows[0]];privateRow[11]='非公開';const good=h.ctx.pairQABuild_([headers,[],privateRow,rows[1]]);assert.equal(good.questions.length,1);const bad=[...rows[0]];bad[3]='Part';assert.equal(h.ctx.pairQABuild_([headers,bad]).errors.length,1);assert.throws(()=>h.ctx.pairQABuild_([[...headers,'Part'],...rows]));});

test('QA sheet builder: hint columns may be removed, while explanation and publication remain correctly mapped',()=>{
 const keep=headers.map((_,i)=>i).filter(i=>i!==8&&i!==9),data=[headers,...rows].map(row=>keep.map(i=>row[i])),h=harness({data});
 const output=JSON.parse(JSON.stringify(h.ctx.pairQABuild_(data)));assert.deepEqual(output.errors,[]);assert.equal(output.questions.length,questions.length);
 for(const q of output.questions){const original=questions.find(row=>row.id===q.id);assert.deepEqual(q.hints,['','']);assert.equal(q.question,original.question);assert.equal(q.modelAnswer,original.modelAnswer);assert.equal(q.explanation,original.explanation);assert.equal(q.status,'公開');}
 h.ctx.syncEnglishTextQA();assert.equal(h.state.head,'new-commit');
});
test('QA sheet builder: deleting only one optional hint column and reordering remaining columns is safe',()=>{
 for(const drop of ['ヒント①','ヒント②']){const keep=headers.map((_,i)=>i).filter(i=>headers[i]!==drop).reverse(),data=[headers,...rows].map(row=>keep.map(i=>row[i])),h=harness({data}),output=h.ctx.pairQABuild_(data);assert.equal(output.errors.length,0);assert.equal(output.questions[0].explanation,questions[0].explanation);}
});

test('QA sheet sync preserves the hard answer, short answer, and the room catalog checksum',()=>{
 const h=harness(),row=[...rows[0]];
 row[6]='簡単 ver.：At the airport.\n難しい ver.：'+rows[0][6];
 const output=JSON.parse(JSON.stringify(h.ctx.pairQABuild_([headers,row])));
 assert.equal(output.questions[0].modelAnswer,rows[0][6]);
 assert.equal(output.questions[0].shortAnswer,'At the airport.');
 assert.equal(output.questions[0].id,rows[0][0]);
 assert.deepEqual(output.catalog,require('../pair-qa-functions/core.cjs').catalog(output.questions));
 row[6]='簡単 ver.：At the airport.';
 assert.equal(h.ctx.pairQABuild_([headers,row]).errors.length,1);
});
