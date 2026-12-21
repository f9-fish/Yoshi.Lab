"""Offline production-studio integration checks; all external requests mocked/blocked."""
from pathlib import Path
from urllib.parse import urlparse,unquote
import json,mimetypes,re
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
questions={'vocabulary':[{'question':'ocean','answer':'海','translation':'海の意味'}],'cloze':[{'question':'We (protect) the ocean.','answer':'私たちは海を守る。','translation':'protectは守る'}],'qa':[{'question':'What do we protect?','answer':'The ocean.','translation':'何を守りますか'}],'trueFalse':[{'question':'We protect the ocean.','answer':'True','translation':'本文の内容と一致'}],'discussion':[{'question':'How can you help?','answer':'I collect rubbish.','shortAnswer':'By collecting rubbish.','translation':'どう協力できますか'}]}
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for width in [390,1366]:
  context=browser.new_context(viewport={'width':width,'height':900});page=context.new_page();calls=[];errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  shared=False; publication_fixture=False; saved=[]; retry_ids=[]; logic_fixture=False; original_support=True
  recovery_payloads=None; failures=[]; review_fixture=False; mixed_fixture=False; bulk_fixture=False; bulk_published=False
  def route(r):
   global bulk_published
   u=urlparse(r.request.url)
   if u.hostname=='studioapi-bfaa4wjjga-an.a.run.app':
    if u.path=='/generate/quota':
     if original_support=='offline':r.abort();return
     features={'ronpyoFormat':3,'ronpyoAuto':True,'writingConditions':True} if logic_fixture else {}
     if logic_fixture and original_support:features['ronpyoOriginal']=original_support
     r.fulfill(json={'quota':{'successRemaining':10,'requestsRemaining':20,'nextAvailableAt':None,'resetAt':None},**features})
     return
    calls.append(u.path)
    if u.path.startswith('/question-master/republish/'):
     payload=r.request.post_data_json
     assert [payload[key] for key in ['subject','lesson','part']]==['英C','8','2']
     if u.path.endswith('/list'):
      r.fulfill(json={'tabs':[{'batchId':'fixture-batch','title':'英C_Lesson8_Part2','url':'https://docs.google.com/spreadsheets/d/fixture/edit#gid=1235312718'}]})
     elif u.path.endswith('/preview'):
      assert payload['batchId']=='fixture-batch'
      r.fulfill(json={'changes':[{'type':'qa','before':{'question':'Did Mina read the book?'},'after':{'question':'Did Mina read the novel?'}}],
       'version':3,'sha':'fixture-sha','token':'fixture-token'})
     else:
      assert payload['expectedSha']=='fixture-sha' and payload['previewToken']=='fixture-token' and payload['version']==3
      r.fulfill(json={'commit':'fixture-commit','updated':1})
     return
    if u.path=='/generate':
     payload=r.request.post_data_json
     if logic_fixture and payload.get('original'):
      assert payload['subject']=='論表' and payload['practiceFormat']==3
      assert not set(payload).intersection({'registrationType','autoCount','counts','count','grammarTopic'})
      if payload['source'].startswith('\n① Complete'):
       r.fulfill(status=422,json={'error':'問1（原文4行目・1.）の解答ID・順序・項目を原文と照合できませんでした。下書きは保存していません。'})
       return
      complete={kind:[] for kind in ['vocabulary','idiom','cloze','qa','discussion','trueFalse','reorder','composition','wordForm']}
      complete['composition']=[dict(question='① 私は走る。',answer='I run.',translation='私は走る。',sourceOrder=1,conditions={'wordCount':2,'requiredExpressions':['run'],'grammar':'現在形'})]
      complete['composition'].append(dict(question='③ Put the English sentences into Japanese.\n1) He ran.',answer='彼は走った。',translation='過去形',sourceOrder=3,conditions={'distractors':['彼は走る。','彼は走らなかった。']}))
      complete['cloze']=[dict(question='② He\n____ fast.',answer='runs',translation='彼は速く走る。',sourceOrder=2)]
      r.fulfill(json={'questions':complete,'originalCount':3,'warnings':[{'order':2,'message':'原文の時制を確認'}]})
      return
     if logic_fixture and 'autoCount' in payload:
      assert payload['practiceFormat']==3 and payload['subject']=='論表'
      assert payload['autoCount']==0 and not payload['grammarTopic'] and 'counts' not in payload
      complete={kind:[] for kind in ['vocabulary','idiom','cloze','qa','discussion','trueFalse','reorder','composition']}
      complete['wordForm']=[{'question':'This is the dog ( ) by the door. [stand]','answer':'standing','translation':'現在分詞'}]
      r.fulfill(json={'questions':complete,'plan':{'wordForm':1,'cloze':0,'reorder':0,'composition':0}})
      return
     counts=payload['counts']
     if logic_fixture:
      assert payload['subject']=='論表' and payload['practiceFormat']==3 and payload['grammarTopic']=='分詞'
      assert payload['registrationType']=='wordForm' and counts=={'wordForm':1,'cloze':0,'reorder':0,'composition':0}
      complete={kind:[] for kind in ['vocabulary','idiom','cloze','qa','discussion','trueFalse','reorder','composition']}
      complete['wordForm']=[{'question':payload['source'],'answer':'sitting','translation':'現在分詞'}]
      r.fulfill(json={'questions':complete})
      return
     if recovery_payloads is not None:
      recovery_payloads.append(r.request.post_data_json)
      if failures:
       code=failures.pop(0)
       if code=='network':r.abort();return
       r.fulfill(status=code,json={'error':{
        502:'AI生成サービスが応答しませんでした（HTTP 503）',504:'AIの応答がタイムアウトしました',
       }[code],'quota':{'successRemaining':10,'requestsRemaining':20-len(recovery_payloads)}})
       return
     else:assert counts=={'vocabulary':2,'idiom':2,'cloze':2,'qa':2,'discussion':2}
     generated={k:[dict(questions.get(k,questions['vocabulary'])[0],question=questions.get(k,questions['vocabulary'])[0]['question']+(f' {i}' if i else '')) for i in range(n)] for k,n in counts.items()}
     generated['trueFalse']=[]
     r.fulfill(json={'questions':generated,**({'sharedDraft':True} if shared else {})})
    elif u.path=='/question-master/check':
     assert r.request.post_data_json=={}
     r.fulfill(json={'connected':True,'readOnly':True})
    elif u.path=='/question-master/save':
     batch=r.request.post_data_json
     retry_ids.append(batch['batchId'])
     if len(retry_ids)==1:r.fulfill(status=502,json={'error':'mock timeout'})
     else:
      saved.append(batch)
      review={'reviewVersion':1,'reviewIds':{kind:[f'{kind}-{i}' for i in range(len(rows))] for kind,rows in batch['questions'].items()}} if review_fixture else {}
      r.fulfill(json={'batchId':batch['batchId'],'savedCount':sum(map(len,batch['questions'].values())),'status':'要確認',**review})
    elif u.path=='/question-master/review':
     payload=r.request.post_data_json
     assert payload['items'][0]['question']=='Edited review question'
     assert not payload['items'][1]['accepted']
     r.fulfill(json={'version':2,'questionIds':[item['id'] for item in payload['items'] if item['accepted']]})
    elif u.path=='/question-master/search':
     if mixed_fixture or bulk_fixture:
      items=[{'id':f'q-{i}','type':'vocabulary' if i<20 else 'qa',
       'question':f'Fixture question {i}', 'answer':'Example answer', 'translation':'訳',
       'status':('公開済' if bulk_published else '要確認') if bulk_fixture else ['要確認','承認済','公開済'][i%3],'accepted':True,
       'pending':not bulk_fixture and i in (1,2),'withdrawing':not bulk_fixture and i==2,'version':1} for i in range(39)]
      r.fulfill(json={'batches':[{'batchId':'mixed','subject':'英C','lesson':'Lesson 8','part':'2',
       'createdAt':'2026-11-30T16:10:00Z','items':items,'pending':not bulk_fixture,'version':3 if bulk_published else 1}],
       'unavailableTabs':1,'nextCursor':'id:10'})
      return
     batch=saved[0]
     r.fulfill(json={'batches':[{'batchId':batch['batchId'],'subject':'英C','lesson':'TEST','part':'1',
       'createdAt':'2026-11-26T15:00:00Z','version':1,'items':[{'id':'mock-id','type':'vocabulary','status':'公開済' if publication_fixture else '要確認',
       'question':'ocean','answer':'海','translation':'海の意味','accepted':True,'version':1}]}],'nextCursor':None})
    elif u.path=='/question-master/sheet/open':
     r.fulfill(json={'url':'https://docs.google.com/spreadsheets/d/mock-sheet/edit#gid=123'})
    elif u.path=='/question-master/sheet/preview':
     r.fulfill(json={'fingerprint':'mock-digest','changes':[{'operation':'追加','type':'qa','question':'New question?','answer':'New answer.', 'translation':'訳'}]})
    elif u.path=='/question-master/sheet/import':
     assert r.request.post_data_json['fingerprint']=='mock-digest'
     r.fulfill(json={'version':2})
    elif u.path=='/question-master/withdraw/preview':
     r.fulfill(json={'sha':'mock-withdraw-sha','question':'ocean'})
    elif u.path=='/question-master/withdraw/apply':
     assert r.request.post_data_json['expectedSha']=='mock-withdraw-sha'
     r.fulfill(json={'commit':'mock-withdraw-commit'})
    elif u.path=='/textbook-master/check':
     assert r.request.post_data_json=={}
     assert r.request.headers.get('authorization')=='Bearer mock-token'
     r.fulfill(json={'headerVerified':True})
    elif u.path=='/textbook-master':
     assert r.request.post_data_json=={'subject':'英C','lesson':'TEST','part':'1'}
     r.fulfill(json={'source':'We protect the ocean.\nWe collect rubbish.','sentenceCount':2})
    elif u.path=='/question-master/approve-selected':
     payload=r.request.post_data_json
     assert bulk_fixture and payload['version']==1 and len(payload['questionIds'])==39
     r.fulfill(json={'version':2,'questionIds':payload['questionIds']})
    elif u.path=='/preview':
     if bulk_fixture:
      assert len(r.request.post_data_json['questionIds'])==39
      r.fulfill(json={'slot':'英C Lesson 8 Part 2','selectedCount':39,'unitTitle':'元の単元名','previousCount':2,'duplicateCount':1,'newCount':38,
       'choices':{'append':{'enabled':True,'afterCount':40,'token':'append-token'},
                  'replace':{'enabled':True,'afterCount':39,'token':'replace-token'}},'sha':'mock-sha'})
      return
     r.fulfill(json={'slot':'英C / Lesson 8 / Part 2' if bulk_fixture else '英C / TEST / 1',
      'newCount':39 if bulk_fixture else 5,'previousCount':0,'replacing':False,'appending':bulk_fixture,'sha':'mock-sha'})
    elif u.path=='/publish':
     assert r.request.post_data_json['expectedSha']=='mock-sha'
     if bulk_fixture:
      assert len(r.request.post_data_json['questionIds'])==39 and r.request.post_data_json['version']==2
      assert r.request.post_data_json['publicationMode']=='append'
      assert r.request.post_data_json['previewToken']=='append-token'
      assert r.request.post_data_json['unitTitle']=='更新した単元名'
      bulk_published=True
     r.fulfill(json={'url':'mock-commit','commit':'mock-commit'})
    else:raise AssertionError(u.path)
    return
   if u.hostname=='www.gstatic.com':
    assert u.path.endswith('/firebase-auth.js');r.fulfill(content_type='text/javascript',body='export const getAuth=()=>({currentUser:window.YoshiAccount.user});');return
   if u.hostname!='local.test':r.abort();return
   if u.path=='/account.js':
    r.fulfill(content_type='text/javascript',body="""const fns=[];window.YoshiAccount={user:null,teacher:true,subscribe(fn){fns.push(fn);fn(this.user)},async login(){this.user={uid:'mock-teacher',getIdToken:async()=>'mock-token'};for(const fn of fns)await fn(this.user)},async logout(){this.user=null;for(const fn of fns)await fn(null)},async isTeacher(){return !!this.user&&this.teacher}};""");return
   if u.path=='/studio-content.json':
    r.fulfill(json=[{'subject':'英C','id':'TEST','name':'1','questions':questions}]);return
   path=(root/unquote(u.path).lstrip('/')).resolve()
   if not path.is_relative_to(root) or not path.is_file():r.fulfill(status=404,body='missing');return
   r.fulfill(body=path.read_bytes(),content_type=mimetypes.guess_type(str(path))[0] or 'application/octet-stream')
  page.route('**/*',route)
  page.goto('https://local.test/teacher-studio.html');page.wait_for_function('!!window.YoshiAccount')
  assert page.locator('#editor').is_hidden()
  page.evaluate('window.YoshiAccount.login()');page.locator('#editor').wait_for(state='visible')
  assert page.locator('#countTotal').inner_text()=='合計 10 問'
  page.wait_for_function("document.getElementById('generationQuota').textContent.includes('成功枠')")
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  assert page.evaluate('''() => {
   const rect = selector => document.querySelector(selector).getBoundingClientRect();
   const auth = rect('#authStatus'), history = rect('.history-link');
   const left = rect('.material'), right = rect('.settings');
   return (history.bottom <= auth.top || history.right <= auth.left) &&
    (innerWidth > 800 ? left.right <= right.left : left.bottom <= right.top);
  }''')
  page.screenshot(path=f'/tmp/studio-149-start-{width}.png',full_page=True)
  plus=page.get_by_role('button',name='単語を1問増やす',exact=True)
  minus=page.get_by_role('button',name='単語を1問減らす',exact=True)
  plus.click()
  assert page.locator('#countTotal').inner_text()=='合計 11 問'
  minus.click()
  assert page.locator('#countTotal').inner_text()=='合計 10 問'
  page.locator('#categoryCounts input').first.fill('0')
  assert minus.is_disabled()
  assert page.locator('#countTotal').inner_text()=='合計 8 問'
  for category in page.locator('#categoryCounts input').all():category.fill('20')
  assert plus.is_disabled()
  assert page.locator('#countTotal').inner_text()=='合計 100 問'
  page.locator('#resetCounts').click()
  assert page.locator('#countTotal').inner_text()=='合計 10 問'
  page.wait_for_function("document.getElementById('generationQuota').textContent.includes('成功枠 10 / 10')")
  page.get_by_text('接続の確認',exact=True).click()
  page.locator('#checkMaster').click()
  page.wait_for_function("document.getElementById('masterCheckStatus').textContent.includes('10列')")
  assert calls==['/textbook-master/check']
  assert page.locator('#source').input_value()==''
  calls.clear()
  page.locator('#lesson').fill('TEST');page.locator('#source').fill('Manual draft')
  page.locator('#fetchMaster').click();page.locator('#masterPreview').wait_for(state='visible')
  assert page.locator('#sourceSize').inner_text()=='12 / 20,000 文字'
  assert page.locator('#source').input_value()=='Manual draft'
  assert 'We protect the ocean.' in page.locator('#masterText').inner_text()
  assert calls==['/textbook-master']
  page.locator('#part').fill('2');assert page.locator('#masterPreview').is_hidden()
  assert page.locator('#masterText').inner_text()==''
  page.locator('#part').fill('1');page.locator('#fetchMaster').click()
  page.locator('#masterPreview').wait_for(state='visible');page.locator('#applyMaster').click()
  assert page.locator('#source').input_value()=='We protect the ocean.\nWe collect rubbish.'
  assert calls==['/textbook-master','/textbook-master']
  page.evaluate("document.getElementById('generate').click();document.getElementById('generate').click()")
  page.locator('.question').first.wait_for();assert calls==['/textbook-master','/textbook-master','/generate'];assert page.locator('.category').count()==5
  page.get_by_label('簡単 ver.',exact=True).first.fill('By picking up rubbish.')
  assert page.get_by_label('難しい ver.',exact=True).count()==2
  page.locator('.question textarea').first.fill('Edited ocean');page.get_by_text('この端末の下書き',exact=True).click();page.locator('#save').click();page.reload();page.wait_for_function('!!window.YoshiAccount');page.evaluate('window.YoshiAccount.login()');page.get_by_text('この端末の下書き',exact=True).click();page.locator('#restore').click()
  page.locator('.question').first.wait_for();assert page.locator('.question textarea').first.input_value()=='Edited ocean'
  assert page.get_by_label('簡単 ver.',exact=True).first.input_value()=='By picking up rubbish.'
  def cancel(dialog):dialog.dismiss()
  page.on('dialog',cancel);page.locator('#publish').click();page.wait_for_function("document.getElementById('publishStatus').textContent==='公開を取り消しました'");assert calls==['/textbook-master','/textbook-master','/generate','/preview']
  page.remove_listener('dialog',cancel);page.once('dialog',lambda d:d.accept());page.locator('#publish').click();page.wait_for_function("document.getElementById('publishStatus').textContent.includes('mock-commit')");assert calls[-2:]==['/preview','/publish']
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.screenshot(path=f'/tmp/studio-production-teacher-{width}.png',full_page=True)
  page.evaluate('window.YoshiAccount.logout()');assert page.locator('#review').is_hidden();assert page.locator('#publishPanel').is_hidden()
  page.evaluate('window.YoshiAccount.teacher=false;window.YoshiAccount.login()');assert page.locator('#editor').is_hidden()
  page.goto('https://local.test/studio-study.html');expect(page.locator('#unit option')).to_have_text(['Part 1','✦ 全パート'])
  for kind in questions:
   page.locator('#type').select_option(kind);page.locator('#start').click();page.locator('#practice').wait_for(state='visible')
   if kind=='cloze':assert '(protect)' not in page.locator('#prompt').inner_text()
   if kind=='trueFalse':page.locator('#inputArea button').first.click();assert '正解' in page.locator('#feedback').inner_text()
   else:page.locator('#reveal').click()
   if kind=='discussion':
    assert '簡単 ver.' in page.locator('#answer').inner_text() and '難しい ver.' in page.locator('#answer').inner_text()
   assert page.locator('#answer').is_visible();page.locator('#next').click();assert page.locator('#practice').is_hidden()
  page.locator('#subject').select_option('論表');assert page.locator('#start').is_disabled();assert page.locator('#unit option').count()==0
  page.locator('#subject').select_option('英C');page.locator('#start').click();page.locator('#type').select_option('qa');page.get_by_role('button',name='保存せずに終了する').click();expect(page.locator('#practice')).to_be_hidden()
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.locator('#start').click();page.screenshot(path=f'/tmp/studio-production-study-{width}.png',full_page=True)
  # No student-side API/record writes: only the six mocked teacher requests above.
  assert calls==['/textbook-master','/textbook-master','/generate','/preview','/preview','/publish'];assert not errors,errors
  context.close()
  shared=True
  def teacher_context():
   ctx=browser.new_context(viewport={'width':width,'height':900})
   tab=ctx.new_page()
   tab.on('pageerror',lambda e:errors.append(str(e)))
   tab.route('**/*',route)
   tab.goto('https://local.test/teacher-studio.html')
   tab.wait_for_function('!!window.YoshiAccount')
   tab.evaluate('window.YoshiAccount.login()')
   tab.locator('#editor').wait_for(state='visible')
   return ctx,tab
  source_context,source_page=teacher_context()
  source_page.get_by_text('問題マスターの接続確認',exact=True).click()
  source_page.locator('#checkQuestionMaster').click()
  source_page.wait_for_function("document.getElementById('questionMasterConnection').textContent.includes('確認しました')")
  source_page.locator('#lesson').fill('TEST');source_page.locator('#source').fill('We protect the ocean.')
  source_page.locator('#generate').click()
  source_page.wait_for_function("document.getElementById('sharedStatus').textContent.includes('未保存')")
  assert source_page.locator('#publishPanel').is_hidden()
  source_page.locator('#retryShared').click()
  source_page.wait_for_function("document.getElementById('sharedStatus').textContent.includes('保存しました')")
  assert retry_ids[0]==retry_ids[1]
  source_context.close()
  history_context,history_page=teacher_context()
  history_page.locator('#historyForm [name=lesson]').fill('TEST')
  history_page.get_by_role('button',name='履歴を検索').click()
  history_page.locator('#historyResults summary .history-state').first.wait_for(state='visible')
  history_page.locator('#historyResults > details > summary').click()
  history_page.get_by_text('単語 / 要確認 / ocean').click()
  assert history_page.get_by_role('button',name='保存済みの内容を承認').is_visible()
  assert not errors,errors
  history_page.get_by_text('詳細操作｜シートで編集して取り込む',exact=True).click()
  history_page.get_by_role('button',name='シート編集タブを準備').click()
  assert history_page.get_by_role('link',name='Google Sheetsで編集タブを開く').get_attribute('href').endswith('#gid=123')
  history_page.get_by_role('button',name='シート編集の取込を確認').click()
  dialog=history_page.get_by_role('dialog',name='シート編集の取込内容')
  assert 'New question?' in dialog.inner_text()
  assert dialog.evaluate('(dialog) => dialog.getBoundingClientRect().width <= innerWidth')
  dialog.get_by_role('button',name='キャンセル').click()
  assert '/question-master/sheet/import' not in calls
  history_page.get_by_role('button',name='シート編集の取込を確認').click()
  dialog.get_by_role('button',name='この差分を取り込む').click()
  history_page.get_by_text('シート編集を取り込みました。変更した問題は要確認です').wait_for()
  publication_fixture=True
  history_page.get_by_role('button',name='履歴を検索').click()
  history_page.wait_for_function("document.querySelector('.history-question summary')?.textContent.includes('公開済')")
  published_summary=history_page.get_by_text('単語 / 公開済 / ocean')
  if not published_summary.locator('..').evaluate('(el)=>el.open'):published_summary.click()
  history_page.once('dialog',lambda confirm:confirm.dismiss())
  history_page.get_by_role('button',name='取り下げ内容を確認').click()
  history_page.wait_for_function("!Array.from(document.querySelectorAll('button')).find(x=>x.textContent==='取り下げ内容を確認').disabled")
  assert '/question-master/withdraw/apply' not in calls
  history_page.once('dialog',lambda confirm:confirm.accept())
  history_page.get_by_role('button',name='取り下げ内容を確認').click()
  history_page.get_by_text('公開教材から取り下げました。コミット mock-withdraw-commit').wait_for()
  assert not errors,errors
  history_context.close()
  manual_context,manual_page=teacher_context()
  manual_page.locator('#lesson').fill('MANUAL');manual_page.locator('#source').fill('Original passage.')
  before_manual=len(calls)
  manual_page.locator('#beginManual').click()
  manual_page.locator('#manualType').select_option('qa')
  manual_page.locator('#addManual').click()
  fields=manual_page.locator('.question textarea')
  for i,value in enumerate(['What did Mina do?','She read.','ミナは読んだ。']):
   fields.nth(i).fill(value)
  manual_page.locator('#saveManualShared').click()
  manual_page.wait_for_function("document.getElementById('sharedStatus').textContent.includes('1問を共有下書きに保存')")
  assert calls[before_manual:]==['/question-master/save']
  assert saved[-1]['manual'] is True
  assert len(saved[-1]['questions']['qa'])==1
  assert not errors,errors
  manual_context.close()
  shared=False
  recovery_payloads=[];failures=[502,504,'network']
  recovery_context,recovery_page=teacher_context()
  recovery_page.locator('#lesson').fill('RETRY')
  passage='First paragraph.\n\nSecond paragraph.'
  recovery_page.locator('#source').fill(passage)
  fields=recovery_page.locator('#categoryCounts input')
  expected_counts=['1','0','3','2','0']
  for field,value in zip(fields.all(),expected_counts):field.fill(value)
  before=len(calls)
  for message in ['一時的に応答できません','制限時間内に届きませんでした','通信が途切れました']:
   recovery_page.locator('#generate').click()
   recovery_page.get_by_text(message,exact=False).wait_for()
   assert recovery_page.locator('#generate').inner_text()=='AIで再生成'
   assert recovery_page.locator('#source').input_value()==passage
   assert [field.input_value() for field in fields.all()]==expected_counts
   assert recovery_page.locator('#review').is_hidden()
   assert '成功枠 10 / 10' in recovery_page.locator('#generationQuota').inner_text()
  assert calls[before:]==['/generate']*3
  recovery_page.get_by_role('button',name='AIで再生成').click()
  recovery_page.get_by_text('生成完了。',exact=False).wait_for()
  assert recovery_page.locator('.question').count()==6
  assert len(recovery_payloads)==4 and all(item==recovery_payloads[0] for item in recovery_payloads)
  assert not errors,errors
  recovery_context.close()
  shared=True; review_fixture=True; recovery_payloads=None
  review_context,review_page=teacher_context()
  review_page.locator('#lesson').fill('REVIEW');review_page.locator('#source').fill('Original passage.')
  before_review=len(calls)
  review_page.locator('#generate').click()
  review_page.locator('#publish').wait_for(state='visible')
  review_page.locator('.question textarea').first.fill('Edited review question')
  review_page.locator('.question input[type=checkbox]').nth(1).uncheck()
  assert review_page.locator('#adoption').inner_text()=='採用 9 / 10 問'
  assert '採用 9 問' in review_page.locator('#publishTarget').inner_text()
  confirmations=[]
  def confirm_review(dialog):
   confirmations.append(dialog.message)
   dialog.accept()
  review_page.on('dialog',confirm_review)
  assert review_page.locator('#workflow [aria-current="step"]').get_attribute('data-step')=='2'
  review_page.locator('#review').screenshot(path=f'/tmp/studio-149-review-{width}.png')
  review_page.locator('#publish').click()
  review_page.get_by_text('GitHubに公開しました。コミット mock-commit').wait_for()
  assert calls[before_review:]==['/generate','/question-master/save','/question-master/review','/preview','/publish']
  assert len(confirmations)==2
  assert not errors,errors
  review_context.close()
  mixed_fixture=True
  mixed_context,mixed_page=teacher_context()
  mixed_page.get_by_role('button',name='履歴を検索').click()
  mixed_page.get_by_text('英C Lesson 8 Part 2',exact=True).click()
  assert '取得 39問' in mixed_page.locator('.history-meta').inner_text()
  assert '12/1' in mixed_page.locator('.history-meta').inner_text()
  assert mixed_page.locator('.history-state').count()==5
  assert mixed_page.locator('.history-category').count()==2
  assert mixed_page.locator('.history-question').count()==39
  assert '取得できなかったタブ 1件' in mixed_page.locator('#historyStatus').inner_text()
  assert mixed_page.locator('#historyNext').is_visible()
  assert not mixed_page.get_by_role('button',name='保存済みの内容を承認').count()
  assert mixed_page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  mixed_page.locator('#history').screenshot(path=f'/tmp/studio-149-history-{width}.png')
  assert not errors,errors
  mixed_context.close()
  mixed_fixture=False;bulk_fixture=True
  bulk_context,bulk_page=teacher_context()
  bulk_page.get_by_role('button',name='履歴を検索').click()
  bulk_page.get_by_text('英C Lesson 8 Part 2',exact=True).click()
  bulk_page.get_by_text('単語（20問）',exact=True).click()
  bulk_page.get_by_role('button',name='単語をすべて選択',exact=True).click()
  bulk_page.get_by_role('button',name='単語の選択を解除',exact=True).click()
  bulk_page.get_by_text('選択中 0問 / 選択可能 39問',exact=True).wait_for()
  bulk_page.get_by_role('button',name='単語をすべて選択',exact=True).click()
  bulk_page.get_by_text('選択中 20問 / 選択可能 39問',exact=True).wait_for()
  bulk_page.get_by_role('checkbox',name='選択：Fixture question 0',exact=True).uncheck()
  bulk_page.get_by_text('選択中 19問 / 選択可能 39問',exact=True).wait_for()
  bulk_page.get_by_role('button',name='選択解除',exact=True).click()
  bulk_page.get_by_text('選択中 0問 / 選択可能 39問',exact=True).wait_for()
  bulk_page.get_by_role('button',name='すべて選択',exact=True).click()
  bulk_page.get_by_text('選択中 39問 / 選択可能 39問',exact=True).wait_for()
  bulk_page.get_by_role('button',name='一括承認',exact=True).click()
  bulk_page.get_by_text('39問を承認しました。',exact=False).wait_for()
  bulk_page.locator('.history-bulk').screenshot(path=f'/tmp/studio-149-bulk-{width}.png')
  bulk_page.get_by_role('button',name='公開内容を確認',exact=True).click()
  options=bulk_page.get_by_role('dialog',name='公開内容を確認')
  assert '既存 2問 ／ 重複 1問 ／ 新規追加 38問' in options.inner_text()
  assert options.get_by_role('radio',name='追加公開 ／ 公開後 40問').is_checked()
  options.screenshot(path=f'/tmp/studio-152-publication-{width}.png')
  options.get_by_role('radio',name='上書き公開 ／ 公開後 39問').check()
  bulk_page.once('dialog',lambda dialog:dialog.dismiss())
  options.get_by_role('button',name='上書き内容を最終確認').click()
  assert not bulk_published
  options.get_by_role('button',name='キャンセル').click()
  bulk_page.get_by_text('公開を取り消しました。承認済みの下書きは保存されています。',exact=True).wait_for()
  bulk_page.get_by_role('button',name='公開内容を確認',exact=True).click()
  field=options.get_by_label('単元名（Lesson共通・任意）')
  assert field.input_value()=='元の単元名'
  field.fill('更新した単元名')
  options.get_by_role('button',name='重複を除いて追加公開').click()
  bulk_page.get_by_text('GitHubに公開しました。コミット mock-commit').wait_for()
  assert bulk_page.locator('.history-state').inner_text()=='公開済 39問'
  assert not errors,errors
  bulk_context.close()
  # A pre-261 API supports the other two modes, but must never receive an original import.
  logic_fixture=True; original_support=False
  fallback_context,fallback=teacher_context()
  fallback.locator('#subject').select_option('論表')
  mode=fallback.locator('#ronpyoAction')
  mode.select_option('original')
  fallback.locator('#lesson').fill('8')
  fallback.locator('#source').fill('① 私は走る。')
  action=fallback.locator('#generate')
  expect(fallback.locator('#originalStatus')).to_contain_text('未対応')
  expect(action).to_be_disabled()
  assert '現在利用できます' not in fallback.locator('#generationQuota').inner_text()
  fallback.locator('.settings').screenshot(path=f'/tmp/studio-original-unsupported-{width}.png')
  n=len(calls)
  action.evaluate("b=>b.dispatchEvent(new Event('click'))")
  mode.select_option('generate')
  expect(action).to_be_enabled()
  mode.select_option('original')
  fallback.locator('#subject').select_option('英C')
  expect(action).to_be_enabled()
  expect(fallback.locator('#originalStatus')).to_be_hidden()
  fallback.locator('#subject').select_option('論表')
  expect(action).to_be_disabled()
  original_support='offline'
  fallback.locator('#retryOriginal').click()
  expect(fallback.locator('#originalStatus')).to_contain_text('確認できませんでした')
  expect(action).to_be_disabled()
  original_support=True
  fallback.locator('#retryOriginal').click()
  expect(action).to_be_enabled()
  expect(fallback.locator('#originalStatus')).to_be_hidden()
  expect(mode).to_have_value('original')
  expect(fallback.locator('#source')).to_have_value('① 私は走る。')
  expect(fallback.locator('#lesson')).to_have_value('8')
  assert len(calls)==n
  fallback_context.close()
  logic_context,logic_page=teacher_context()
  logic_page.locator('#subject').select_option('論表')
  logic_page.locator('#ronpyoSettings').wait_for(state='visible')
  assert logic_page.locator('#categoryCounts label').all_text_contents()==['語形変化','文法・穴埋め','並べ替え','英作文']
  logic_page.locator('#lesson').fill('8')
  assert logic_page.locator('#autoCount').input_value()=='0'
  assert logic_page.locator('#autoCount option').count()==4
  assert logic_page.locator('#countSettings').is_hidden()
  assert logic_page.locator('#grammarTopic').is_hidden()
  logic_page.locator('#ronpyoAdvanced summary').click()
  logic_page.locator('#ronpyoManualCounts').check()
  assert logic_page.locator('#countSettings').is_visible()
  logic_page.locator('#ronpyoManualCounts').uncheck()
  logic_page.locator('#ronpyoAdvanced summary').click()
  logic_page.locator('#source').fill('Kaito is the boy ( ) in the front row. [sit]')
  logic_page.locator('#generate').click()
  logic_page.get_by_text('語形変化 (1問)',exact=True).wait_for()
  assert logic_page.locator('#questions textarea').first.input_value().startswith('This is the dog')
  logic_page.locator('#ronpyoAction').select_option('register')
  logic_page.locator('#grammarTopic').fill('分詞')
  logic_page.locator('#registrationType').select_option('wordForm')
  original='Kaito is the boy ( ) in the front row. [sit]'
  logic_page.locator('#source').fill(original)
  logic_page.locator('#generate').click()
  logic_page.locator('#questions textarea').first.wait_for(state='visible')
  expect(logic_page.locator('#questions textarea').first).to_have_value(original)
  assert logic_page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  logic_page.locator('#ronpyoAction').select_option('original')
  expect(logic_page.locator('#ronpyoHelp')).to_have_text('貼り付けた問題を変更せずに、AIが出題形式を判別し、Yoshi.Labで練習できる形式に変換します。')
  for hidden in ['countSettings','grammarTopicField','registrationField','autoCountField','ronpyoAdvanced','masterTools']:
   expect(logic_page.locator('#'+hidden)).to_be_hidden()
  pasted='\n① Complete the sentences. Put the verbs in the correct form.\n\n1. I am sorry to have kept you (       ). [wait]\n'
  logic_page.locator('#source').fill(pasted)
  logic_page.locator('#generate').click()
  expect(logic_page.locator('#message')).to_contain_text('問1（原文4行目・1.）')
  assert logic_page.locator('#source').input_value()==pasted
  expect(logic_page.locator('#generate')).to_be_enabled()
  logic_page.locator('#source').fill('① 私は走る。\n② He\n____ fast.\n③ Put the English sentences into Japanese.\n1) He ran.')
  logic_page.locator('#generate').click()
  expect(logic_page.locator('#questions .question strong')).to_have_text(['問1','問2','問3'])
  expect(logic_page.locator('#questions h3').last).to_have_text('和訳')
  expect(logic_page.locator('#questions .error')).to_contain_text('原文の時制を確認')
  cards=logic_page.locator('#questions .question')
  first=cards.nth(0)
  expect(first.get_by_label('日本語の問題文')).to_have_value('① 私は走る。')
  first.get_by_label('模範解答').fill('I run fast.')
  expect(first.get_by_label('指定語数')).to_have_value('3')
  first.get_by_label('許容解答').fill('I run quickly.')
  first.get_by_label('解説').fill('先生の補足')
  logic_page.get_by_text('この端末の下書き',exact=True).click()
  logic_page.locator('#save').click()
  first.get_by_label('解説').fill('未保存')
  logic_page.locator('#restore').click()
  expect(first.get_by_label('解説')).to_have_value('先生の補足')
  expect(first.get_by_label('許容解答')).to_have_value('I run quickly.')
  expect(first.get_by_label('指定語句')).to_have_value('run')
  expect(first.get_by_label('指定文法事項')).to_have_value('現在形')
  expect(cards.nth(1).locator('textarea').first).to_have_value('② He\n____ fast.')
  expect(cards.nth(2).get_by_label('正しい和訳')).to_have_value('彼は走った。')
  expect(cards.nth(2).get_by_label('誤訳 2')).to_have_value('彼は走らなかった。')
  assert logic_page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  assert not errors,errors
  logic_context.close()
  reflect_context,reflect_page=teacher_context()
  reflect_page.locator('#lesson').fill('8')
  reflect_page.locator('#part').fill('2')
  calls.clear()
  reflect_page.locator('#reflectSheet').click()
  reflection=reflect_page.get_by_role('dialog',name='シートの変更を公開する')
  reflection.wait_for()
  assert 'Did Mina read the book?' in reflection.locator('del').inner_text()
  assert 'Did Mina read the novel?' in reflection.locator('ins').inner_text()
  assert calls==['/question-master/republish/list','/question-master/republish/preview']
  reflection.screenshot(path=f'/tmp/studio-sheet-republish-{width}.png')
  reflection.get_by_role('button',name='確認した変更を公開').click()
  reflect_page.get_by_text('1問の変更を公開しました。').wait_for()
  assert calls[-1]=='/question-master/republish/apply'
  assert reflect_page.evaluate('document.documentElement.scrollWidth <= innerWidth')
  assert not errors,errors
  reflect_context.close()
  print('PASS',width,'teacher auth, generation, edit, draft, publish cancel/confirm (mock), logout; student five types, subjects, filters, no XP writes',flush=True)
 browser.close()
