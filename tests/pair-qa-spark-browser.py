"""Run local helper server first. Requires Python Playwright + Chromium. Blocks all production hosts."""
import json,mimetypes,http.client,re,hashlib
from pathlib import Path
from urllib.parse import urlparse,unquote
from playwright.sync_api import expect,sync_playwright
root=Path(__file__).resolve().parents[1]
port=int(Path('/tmp/yoshi-spark-test-port').read_text())
resynced=False
dual_legacy=json.loads((root/'pair_text_qa.json').read_text())
dual_legacy[0]['shortAnswer']='At the airport.'
dual_catalog=json.loads((root/'pair_text_qa_catalog.json').read_text())
first=[q for q in dual_legacy if q['lesson']=='7' and q['part']=='1' and q['status']=='公開']
dual_catalog[0]['version']=hashlib.sha256(json.dumps(first,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
def server(data):
 c=http.client.HTTPConnection('127.0.0.1',port,timeout=20);c.request('POST','/',json.dumps(data),{'Content-Type':'application/json'});r=c.getresponse();body=r.read();status=r.status;c.close();return status,body

def routes(uid):
 def route(r):
  u=urlparse(r.request.url)
  if u.hostname=='www.gstatic.com':
   name=u.path.rsplit('/',1)[-1]
   db='''const send=async(op,p,value,old)=>{const r=await fetch('/__db',{method:'POST',body:JSON.stringify({op,p,value,old})});const d=await r.json();if(d.error)throw Object.assign(Error(d.error),{code:d.error});return d;};
export const serverTimestamp=()=>Date.now(),getDatabase=()=>({}),ref=(_,p)=>({p}),get=async r=>{const d=await send('get',r.p);return {val:()=>d.value};},set=async(r,v)=>send('set',r.p,v),update=async(r,v)=>send('update',r.p,v),runTransaction=async(r,fn)=>{for(let i=0;i<10;i++){const old=(await send('get',r.p)).value,value=fn(old);if(value===undefined)return {committed:false};const d=await send('tx',r.p,value,old);if(!d.retry)return {committed:true,snapshot:{val:()=>d.value}};}throw Error('retry limit');},onValue=(r,fn,error)=>{if(r.p==='.info/serverTimeOffset'){fn({val:()=>0});return ()=>{};}let stopped=false,busy=false,last;const poll=async()=>{if(stopped||busy)return;busy=true;try{const d=await send('get',r.p),s=JSON.stringify(d.value);if(s!==last&&!stopped){last=s;fn({val:()=>d.value});}}catch(e){if(!stopped)error?.(e);}finally{busy=false;}};void poll();const timer=setInterval(poll,120);return ()=>{stopped=true;clearInterval(timer);};};'''
   scripts={'firebase-app.js':'export const initializeApp=(config,name)=>({name});','firebase-auth.js':f'const auth={{currentUser:{{uid:{json.dumps(uid)},isAnonymous:true}},authStateReady:async()=>{{}}}};export const getAuth=()=>auth,signInAnonymously=async()=>auth,onAuthStateChanged=()=>{{}},inMemoryPersistence="memory",browserSessionPersistence="session",setPersistence=async()=>{{}};','firebase-database.js':db}
   if name in scripts:r.fulfill(body=scripts[name],content_type='text/javascript');return
  if u.hostname!='local.test':r.abort();return
  if u.path=='/__db':
   data=json.loads(r.request.post_data);data['uid']=uid;status,body=server(data);r.fulfill(status=status,body=body,content_type='application/json');return
  if u.path=='/pair_text_qa.json':
   r.fulfill(json=[] if resynced else dual_legacy);return
  if u.path=='/pair_text_qa_catalog.json':
   r.fulfill(json=dual_catalog);return
  f=(root/unquote(u.path).lstrip('/')).resolve()
  if f.is_relative_to(root) and f.is_file():
   body=f.read_bytes()
   if f.name=='index.html':body=re.sub(r'<script\b[^>]*>[\s\S]*?</script>','',body.decode(),flags=re.I).encode()
   r.fulfill(body=body,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
  else:r.fulfill(status=404,body='missing')
 return route
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for width,rotation in [(320,'half'),(390,'one'),(1366,'two')]:
  resynced=False
  server({'op':'reset'});contexts=[];pages=[];errors=[]
  for uid in ['A','B']:
   context=browser.new_context(viewport={'width':width,'height':950});page=context.new_page();page.route('**/*',routes(uid));page.on('pageerror',lambda e:errors.append(str(e)));page.goto('https://local.test/pair.html');page.locator('#lobby').wait_for(state='visible');contexts.append(context);pages.append(page)
  A,B=pages
  B.locator('#stepChoices button').filter(has_text='論表').click();assert B.locator('#stepChoices button').filter(has_text='オープンクエスチョン').is_disabled();B.locator('#stepBack').click()
  A.locator('#stepChoices button').filter(has_text='英C').click();A.locator('#stepChoices button').get_by_text('オープンクエスチョン',exact=True).click();A.locator('#stepChoices button').filter(has_text='Lesson 7').click();A.locator('#stepChoices button').filter(has_text='Part 1').click();A.locator('#stepChoices button').filter(has_text='部屋を作る').click();A.locator('#waiting').wait_for(state='visible')
  code=A.locator('#roomCode').inner_text();assert re.fullmatch(r'0\d{5}',code)
  B.locator('#joinCode').fill(code);B.locator('#join').click();A.locator('#rotationSetup').wait_for(state='visible');B.locator('#rotationSetup').wait_for(state='visible');assert B.locator('#rotationOptions button').count()==0
  A.locator('#rotationOptions button').filter(has_text={'half':'半分で交代する','one':'1問ずつ交代する','two':'2問ずつ交代する'}[rotation]).click();A.locator('#briefing').wait_for(state='visible');A.locator('#startPair').click();B.locator('#game').wait_for(state='visible')
  A.locator('#qaModel').wait_for(state='visible');assert A.locator('#qaAnswerOpen').is_hidden();assert not B.locator('#qaModel').is_visible();assert not B.locator('#qaAnswerOpen').is_visible();assert B.locator('#english').inner_text()=='Answer the question.';assert B.locator('#instruction').inner_text()=='';assert B.locator('#roleHint').inner_text()=='';assert B.locator('#qaHintRequest').inner_text()=='💡 Ask for a hint'
  expect(A.locator('#qaModel')).to_contain_text('At the airport.')
  expect(A.locator('#qaModel')).to_contain_text(dual_legacy[0]['modelAnswer'])
  expect(A.locator('#arenaRoleA')).to_have_text('出題者')
  expect(B.locator('#arenaRoleB')).to_have_text('回答者')
  expect(B.locator('#arenaOwnerB')).to_have_text('自分')
  expect(B.locator('#arenaOwnerA')).to_have_text('相手')
  for page in pages:expect(page.locator('#timer')).to_be_hidden()
  assert B.locator('#arenaProgress').evaluate('el=>[el.value,el.max]')==[1,5]
  assert B.locator('#qaHintRequest').evaluate('el=>el.getBoundingClientRect().bottom<=innerHeight')
  for name,page in [('asker',A),('answerer',B)]:
   page.screenshot(path=f'/tmp/pair-arena-{name}-{width}.png')
  B.emulate_media(reduced_motion='reduce')
  assert B.locator('#arenaPlayerB').evaluate('el=>getComputedStyle(el).transitionDuration')=='0s'
  B.emulate_media(reduced_motion='no-preference')
  B.screenshot(path=f'/tmp/qa-answerer-before-hint-{width}.png',full_page=True)
  B.locator('#qaHintRequest').click();A.wait_for_function('document.getElementById("pairHintText").textContent.includes("お願い")');assert B.locator('#english').inner_text()=='Answer the question.';A.locator('#pairHintButton').click();B.wait_for_function('document.getElementById("english").textContent!=="Answer the question."');assert B.locator('#english').inner_text()==A.locator('#english').inner_text();assert not B.locator('#qaModel').is_visible();B.reload();B.locator('#game').wait_for(state='visible');assert B.locator('#english').inner_text()==A.locator('#english').inner_text();assert not B.locator('#qaModel').is_visible();B.screenshot(path=f'/tmp/qa-question-hint-{width}.png',full_page=True)
  assert A.locator('#pairHintButton').inner_text()=='相手の画面に質問を表示してあげる'
  assert A.locator('#pairHintButton').is_disabled() and B.locator('#qaHintRequest').is_disabled()
  assert A.locator('#pairHintText').inner_text()==B.locator('#pairHintText').inner_text()==''
  for index in range(5):
   asker=A if (index//(1 if rotation=='one' else 2 if rotation=='two' else 3))%2==0 else B
   other=B if asker==A else A
   if index>0:assert other.locator('#english').inner_text()=='Answer the question.'
   assert asker.locator('#game').get_attribute('data-turn')=='asker'
   assert other.locator('#game').get_attribute('data-turn')=='answerer'
   asker.locator('#qaModel').wait_for(state='visible');assert not other.locator('#qaModel').is_visible()
   asker.locator('#wrong' if index==2 else '#correct').click();other.locator('#qaModel').wait_for(state='visible');assert other.locator('#next').is_hidden()
   expect(other.locator('#game')).to_have_attribute('data-outcome','incorrect' if index==2 else 'correct')
   if index==0:expect(other.locator('#qaModel')).to_contain_text('At the airport.')
   for side,page in zip(['A','B'],pages):
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');
    if index==0:page.screenshot(path=f'/tmp/spark-{side}-{width}.png',full_page=True)
   asker.evaluate('window.scrollTo(0, 0)')
   assert asker.locator('#next').evaluate("el => { const rect=el.getBoundingClientRect(); return getComputedStyle(el).position==='fixed' && rect.height>=56 && rect.top>=0 && rect.bottom<=innerHeight; }")
   asker.locator('#next').click()
   if index<4:
    for page in pages:page.wait_for_function(f'document.getElementById("counter").textContent.startsWith("{index+2:02d} /")')
   if index==1:
    resynced=True;A.reload();A.locator('#game').wait_for(state='visible')
  for page in pages:
   page.locator('#done').wait_for(state='visible');assert page.locator('#result').inner_text()=='4 / 5 問正解';assert page.locator('#qaExit').is_hidden()
  # Start a second room and verify a cancelled/confirmed exit from either role.
  resynced=False
  for page in pages:
   assert page.locator('#back').inner_text()=='Home'
   page.locator('#back').click();page.wait_for_url('**/index.html?view=subjects')
   page.goto('https://local.test/pair.html');page.locator('#lobby').wait_for(state='visible');assert page.locator('#qaExit').is_hidden()
  A.locator('#stepChoices button').filter(has_text='英C').click();A.locator('#stepChoices button').get_by_text('オープンクエスチョン',exact=True).click();A.locator('#stepChoices button').filter(has_text='Lesson 7').click();A.locator('#stepChoices button').filter(has_text='Part 1').click();A.locator('#stepChoices button').filter(has_text='部屋を作る').click();A.locator('#waiting').wait_for(state='visible')
  code=A.locator('#roomCode').inner_text();B.locator('#joinCode').fill(code);B.locator('#join').click();A.locator('#rotationSetup').wait_for(state='visible');A.locator('#rotationOptions button').filter(has_text='1問ずつ交代する').click();A.locator('#briefing').wait_for(state='visible');A.locator('#startPair').click()
  for page in pages:
   page.locator('#game').wait_for(state='visible');page.locator('#qaExit').wait_for(state='visible')
   box=page.locator('#qaExit').bounding_box();assert box['width']<=100 and box['height']<=48;card=page.locator('#game .card').bounding_box();assert box['x']>=card['x'] and box['x']+box['width']<=card['x']+card['width'];assert box['y']>=card['y'] and box['y']+box['height']<=card['y']+card['height'];assert page.locator('#qaExit').evaluate('el=>getComputedStyle(el).position')!='fixed'
  if width==390:
   A.locator('#qaModel').wait_for(state='visible');A.locator('#correct').click();B.locator('#feedback').wait_for(state='visible')
  # A rejected server write must not pretend either device has ended.
  if width==390:
   B.evaluate("()=>{window.originalQACall=window.YoshiPairQA.call;window.YoshiPairQA.call=async()=>{throw Object.assign(Error('PERMISSION_DENIED'),{code:'PERMISSION_DENIED'})};}")
   B.locator('#qaExit').click();B.locator('dialog.practice-exit [data-discard]').click()
   B.wait_for_function("document.getElementById('status').textContent.includes('Rulesの公開')")
   assert A.locator('#game').is_visible() and B.locator('#game').is_visible()
   B.evaluate('()=>{window.YoshiPairQA.call=window.originalQACall;}')
  quitter=A if width==1366 else B
  quitter.locator('#qaExit').click();quitter.locator('dialog.practice-exit [data-stay]').click();assert quitter.locator('#game').is_visible()
  A.screenshot(path=f'/tmp/qa-exit-button-{width}.png',full_page=True)
  quitter.locator('#qaExit').click();quitter.locator('dialog.practice-exit [data-discard]').click()
  for page in pages:
   page.locator('#done').wait_for(state='visible');assert '途中で終了' in page.locator('#detail').inner_text();assert page.locator('#qaExit').is_hidden();assert page.locator('#result').inner_text()==('1 / 1 問正解' if width==390 else '0 / 0 問正解')
  # Reconnection preserves the shared ended result and cannot restart the room.
  if width==320:B.wait_for_timeout(11000)
  B.reload();B.locator('#done').wait_for(state='visible');assert B.locator('#qaExit').is_hidden();assert '途中で終了' in B.locator('#detail').inner_text()
  print('PASS',width,'compact exit, cancel, A/B shared finish, summary, ended reconnect')
  assert not errors,errors
  for context in contexts:context.close()
  print('PASS',width,rotation,'A/B, hints, reveal, rotation, reconnect, 5 answers, layout')
 for width in [320,390,1280]:
  context=browser.new_context(viewport={'width':width,'height':950});page=context.new_page();base=routes('legacy');held=[]
  def stalled(r):
   path=urlparse(r.request.url).path
   if path=='/pair_text_qa_catalog.json':held.append(r);return
   if path=='/pair-qa-config.js':r.fulfill(body='window.YoshiPairQAConfig={enabled:false,backend:"spark"};',content_type='text/javascript');return
   base(r)
  page.route('**/*',stalled);page.goto('https://local.test/pair.html');page.locator('#lobby').wait_for(state='visible',timeout=3000)
  page.locator('#stepChoices button').filter(has_text='英C').click();assert page.locator('#stepChoices button').filter(has_text='オープンクエスチョン').is_disabled();assert page.locator('#qaExit').is_hidden()
  for label in ['本文穴埋め','単語チェック']:
   page.locator('#stepChoices button').filter(has_text=label).click();page.locator('#stepChoices button').first.click();page.locator('#stepChoices button:enabled').first.click();expect(page.locator('#pairCreateRoom')).to_be_enabled()
   for _ in range(3):page.locator('#stepBack').click()
  page.locator('#stepBack').click();page.locator('#stepChoices button').filter(has_text='論表').click();assert page.locator('#stepChoices button').filter(has_text='オープンクエスチョン').is_disabled()
  page.locator('#stepChoices button').filter(has_text='本文穴埋め').click();page.locator('#stepChoices button').first.click();page.locator('#stepChoices button:enabled').first.click();expect(page.locator('#pairCreateRoom')).to_be_enabled()
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  for request in held:
   try:request.abort()
   except Exception:pass
  page.wait_for_timeout(50);context.close();print('PASS',width,'legacy cloze/vocabulary/Logic navigation with stalled QA catalog')
 for width in [390,1366]:
  server({'op':'reset'});contexts=[];pages=[]
  qa={'question':'Did the train arrive?','answer':'Yes, it did.','translation':'列車は到着しました。'}
  open_qa={'question':'How would you get to school?','answer':'I would take the train.','translation':'解答例の訳'}
  published=[{'subject':'論表','id':'9','name':'2','publishedAt':'2026-11-29T00:00:00Z','questions':{'qa':[qa,qa],'discussion':[open_qa]}},
             {'subject':'論表','id':'9','name':'3','questions':{'qa':[qa]}}]
  for uid in ['A','B']:
   context=browser.new_context(viewport={'width':width,'height':950})
   page=context.new_page()
   def studio_route(r,*,base=routes(uid)):
    if urlparse(r.request.url).path=='/studio-content.json':
     r.fulfill(json=published)
    else:base(r)
   page.route('**/*',studio_route)
   page.goto('https://local.test/pair.html');page.locator('#lobby').wait_for(state='visible')
   contexts.append(context);pages.append(page)
  A,B=pages
  A.locator('#stepChoices button').filter(has_text='論表').click()
  formats=A.locator('#stepChoices button[data-kind=qa], #stepChoices button[data-kind=tf]')
  assert formats.locator('.pair-menu-title').all_text_contents()==['オープンクエスチョン','クローズドクエスチョン','両方','True or False']
  assert formats.locator('small').all_text_contents()==['文章で答える','Yes Noで答える','オープン＋クローズド','正誤を答える']
  assert A.locator('#stepChoices').get_by_text('公開済み',exact=False).count()==0
  A.get_by_text('両方',exact=True).click()
  A.locator('#stepChoices button').filter(has_text='Lesson 9').click()
  assert A.locator('#stepChoices button').filter(has_text='Part 3').count()==0
  A.locator('#stepChoices button').filter(has_text='Part 2').click()
  A.locator('#stepChoices button').filter(has_text='部屋を作る').click()
  A.locator('#waiting').wait_for(state='visible')
  B.locator('#joinCode').fill(A.locator('#roomCode').inner_text());B.locator('#join').click()
  A.locator('#rotationOptions button').filter(has_text='1問ずつ交代する').click()
  A.locator('#briefing').wait_for(state='visible')
  assert '論表 / Lesson 9 / Part 2' in A.locator('#briefingSummary').inner_text()
  A.locator('#startPair').click()
  B.locator('#game').wait_for(state='visible')
  assert A.locator('#english').inner_text()==qa['question']
  assert B.locator('#english').inner_text()=='Answer the question.'
  B.locator('#qaHintRequest').click()
  A.wait_for_function('document.getElementById("pairHintText").textContent.includes("お願い")')
  A.locator('#pairHintButton').click()
  expect(B.locator('#english')).to_have_text(qa['question'])
  assert B.locator('#qaModel').is_hidden()
  expect(A.locator('#qaModel')).to_contain_text(qa['answer'])
  A.locator('#correct').click()
  expect(B.locator('#qaModel')).to_contain_text(qa['answer'])
  A.locator('#next').click()
  expect(B.locator('#english')).to_have_text(open_qa['question'])
  assert A.locator('#qaModel').is_hidden()
  expect(B.locator('#qaModel')).to_contain_text(open_qa['answer'])
  for page in pages:assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  B.screenshot(path=f'/tmp/pair-studio-qa-{width}.png',full_page=True)
  for context in contexts:context.close()
  print('PASS',width,'Studio filter, unpublished exclusion, both QA types, hint, model answer and role rotation',flush=True)
 server({'op':'reset'})
 context=browser.new_context(viewport={'width':390,'height':950})
 page=context.new_page()
 legacy=json.loads((root/'pair_text_qa.json').read_text())
 legacy_rows=[q for q in legacy if q['lesson']=='7' and q['part']=='1' and q['status']=='公開']
 studio_rows=[
  {'question':legacy_rows[0]['question'],'answer':'Duplicate answer','translation':'重複'},
  {'question':'What would you say to a visitor?','answer':'I would say hello.','translation':'解答例'}]
 def overlap_route(r):
  if urlparse(r.request.url).path=='/studio-content.json':
   r.fulfill(json=[{'subject':'英C','id':'7','name':'1','publishedAt':'2026-11-29T00:00:00Z','questions':{'discussion':studio_rows}}])
  else:base_route(r)
 base_route=routes('A');resynced=False
 page.route('**/*',overlap_route);page.goto('https://local.test/pair.html')
 page.locator('#stepChoices button').filter(has_text='英C').click()
 page.get_by_text('オープンクエスチョン',exact=True).click()
 page.get_by_text('Lesson 7',exact=True).click()
 part=page.locator('#stepChoices button').filter(has_text='Part 1')
 assert part.count()==1
 part.click()
 page.locator('#stepChoices button').filter(has_text='部屋を作る').click()
 page.locator('#waiting').wait_for(state='visible')
 code=page.locator('#roomCode').inner_text()
 status,body=server({'op':'get','p':f'pairQaSpark/rooms/{code}','uid':'A'})
 assert status==200 and json.loads(body)['value']['count']==len(legacy_rows)+1
 context.close()
 print('PASS shared Lesson/Part contains legacy and Studio written questions, with duplicates removed',flush=True)
 server({'op':'reset'})
 contexts=[];pages=[]
 for uid in ['A','B']:
  context=browser.new_context(viewport={'width':390,'height':950})
  page=context.new_page();page.route('**/*',routes(uid))
  page.goto('https://local.test/pair.html');page.locator('#lobby').wait_for(state='visible')
  contexts.append(context);pages.append(page)
 A,B=pages
 A.locator('#stepChoices button').filter(has_text='英C').click()
 A.get_by_text('単語チェック',exact=True).click()
 A.get_by_text('Lesson 8',exact=True).click()
 part=A.locator('#stepChoices button').filter(has_text='Part 2')
 expected=part.locator('small').inner_text()
 assert '19語' in expected,expected
 part.click()
 A.locator('#stepChoices button').filter(has_text='部屋を作る').click()
 A.locator('#waiting').wait_for(state='visible')
 B.locator('#joinCode').fill(A.locator('#roomCode').inner_text());B.locator('#join').click()
 A.locator('#rotationOptions button').filter(has_text='1問ずつ交代する').click()
 A.locator('#startPair').click()
 for page in pages:
  page.locator('#game').wait_for(state='visible')
  expect(page.locator('#counter')).to_contain_text('01 / 19')
 for context in contexts:context.close()
 print('PASS English Lesson 8 Part 2 Studio vocabulary and idioms appear on both devices',flush=True)
 browser.close()
