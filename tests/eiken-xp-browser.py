"""EIKEN V3 XP browser checks; all Firebase calls are replaced, all external traffic blocked."""
import json,mimetypes,re
from pathlib import Path
from urllib.parse import urlparse,unquote
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
def route(r):
 u=urlparse(r.request.url)
 if u.hostname!='local.test':r.abort();return
 if u.path=='/account.js':
  r.fulfill(content_type='text/javascript',body="""import './practice-xp.js';const rows={};window.YoshiAccount={user:{uid:'test-student'},authReady:true,subscribe(fn){fn(this.user);},async saveEikenResult(p){return rows[p.sessionId]??=( {...p,subject:'英検',lesson:p.grade,xpMode:'eikenChoice'});},async syncXP(){return {totalXP:Object.values(rows).reduce((n,r)=>n+YoshiPracticeXP.recordXP(r),0)};}};document.dispatchEvent(new Event('yoshi-auth-ready'));""");return
 f=(root/unquote(u.path).lstrip('/')).resolve()
 if not f.is_relative_to(root) or not f.is_file():r.fulfill(status=404,body='missing');return
 r.fulfill(body=f.read_bytes(),content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for width in [320,390,768,1366]:
  for grade,file in [('pre2','eiken_pre2.json'),('2','eiken_2.json')]:
   ctx=browser.new_context(viewport={'width':width,'height':950});page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.route('**/*',route)
   data=json.loads((root/file).read_text());by_sentence={q['sentence']:q for q in data}
   page.goto('https://local.test/eiken.html');page.wait_for_function('window.YoshiAccount?.authReady')
   page.locator('#practiceSetup').wait_for(state='visible')
   assert page.locator('#gradeScreen').count()==0 and page.locator('.intro').is_hidden()
   assert page.locator('#practiceSetup #start').is_disabled()
   assert page.locator('#practiceSetup #reloadData').is_disabled()
   assert page.locator('#practiceSetupBack').inner_text()=='← HOMEに戻る'
   grade_buttons=page.locator('#practiceSetup [data-grade]')
   assert grade_buttons.count()==2
   boxes=[grade_buttons.nth(i).bounding_box() for i in range(2)]
   assert all(b and b['height']>=76 and b['width']>=100 for b in boxes), (width,boxes)
   assert abs(boxes[0]['y']-boxes[1]['y'])<=1 and boxes[0]['x']+boxes[0]['width']<boxes[1]['x']
   page.locator('#practiceSetup [data-cloze-theme-choice="alpine"]').click()
   page.locator(f'[data-grade="{ "2" if grade=="pre2" else "pre2" }"]').click()
   page.locator(f'[data-grade="{grade}"]').click()
   assert page.locator(f'[data-grade="{grade}"]').get_attribute('aria-pressed')=='true'
   assert page.locator('#practiceSetup [aria-pressed="true"][data-grade]').count()==1
   assert page.locator('#readyScreen').get_attribute('data-practice-theme')=='alpine'
   assert page.locator('#practiceSetup #authStatus').is_visible()
   assert page.locator('#practiceSetup #dataStatus').is_visible()
   assert not page.locator('#practiceSetup [data-cloze-order="ordered"]').is_visible()
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
   page.locator('#practiceSetup #reloadData').click()
   page.locator('#practiceSetup #start').wait_for(state='visible');page.wait_for_function('!document.getElementById("start").disabled')
   assert page.locator('#readyScreen').get_attribute('data-practice-theme')=='alpine'
   if width in (390,1366):page.screenshot(path=f'/tmp/eiken-setup-{grade}-{width}.png',full_page=True)
   page.locator('#start').click()
   assert page.locator('.intro').is_hidden()
   assert page.locator('#quizScreen').get_attribute('data-practice-stage')=='session'
   assert page.locator('#quizScreen').get_attribute('data-practice-theme')=='alpine'
   assert page.locator('#quizScreen .battle-mode').is_hidden()
   assert page.locator('.training-tagline').is_hidden()
   assert page.locator('#quizScreen .battle-context').is_visible()
   assert page.locator('.training-breadcrumb').is_visible()
   page.mouse.move(1,1)
   sentence=page.locator('#sentence')
   style=sentence.evaluate("el=>{const s=getComputedStyle(el);return {image:s.backgroundImage,blend:s.backgroundBlendMode,color:s.color,weight:s.fontWeight}}")
   assert '238, 231, 216' in style['image'] and 'alpine.webp' in style['image'],style
   assert 'luminosity' in style['blend'] and style['color']=='rgb(38, 50, 56)' and style['weight']=='600',style
   for option in page.locator('#choices button').all():
    style=option.evaluate("el=>{const s=getComputedStyle(el),letter=getComputedStyle(el,'::before');return {image:s.backgroundImage,bg:s.backgroundColor,color:s.color,weight:s.fontWeight,letter:letter.color}}")
    assert '45, 59, 62' in style['image'] and 'url(' not in style['image'],style
    assert style['bg']=='rgb(38, 55, 59)' and style['color']=='rgb(234, 231, 221)' and style['weight']=='500' and style['letter']=='rgb(225, 201, 157)',style
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
   if width in (390,1366):page.screenshot(path=f'/tmp/eiken-contrast-{grade}-{width}.png',full_page=True)
   for i in range(10):
    q=by_sentence[sentence.inner_text()]
    correct=page.locator('#choices button').nth(q['answer']-1)
    correct.click()
    assert correct.evaluate("el=>getComputedStyle(el).backgroundColor").startswith('rgba(18, 61, 56')
    assert page.locator('#judgment').inner_text()=='✓ 正解！'
    neutral=page.locator('#choices button:not(.correct,.wrong,.good,.bad) .choice-meaning')
    if neutral.count():assert neutral.first.evaluate("el=>getComputedStyle(el).color")=='rgb(199, 200, 190)'
    page.locator('#next').click()
   page.wait_for_function("document.getElementById('resultXP').textContent==='獲得 +70 XP'")
   assert page.locator('.intro').is_visible()
   page.locator('#xpCelebrationOverlay.open').wait_for();assert page.locator('#xpCelebrationEarned').inner_text()=='+70 XP';assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
   page.screenshot(path=f'/tmp/eiken-xp-{grade}-{width}.png',full_page=True)
   page.locator('#xpCelebrationClose').click();page.locator('#resultGrades').click()
   page.locator('#practiceSetup').wait_for(state='visible')
   assert page.locator('#practiceSetup #start').is_disabled()
   assert page.locator('#practiceSetup [aria-pressed=true][data-grade]').count()==0
   assert page.locator('#readyScreen').get_attribute('data-practice-theme')=='alpine'
   # Verify the wrong-answer color is retained too, without writing a second result.
   page.locator(f'[data-grade="{grade}"]').click();page.wait_for_function('!document.getElementById("start").disabled')
   page.locator('#practiceSetup [data-cloze-theme-choice="sunset"]').click();page.locator('#start').click()
   assert 'sunset.webp' in page.locator('#sentence').evaluate("el=>getComputedStyle(el).backgroundImage")
   assert 'url(' not in page.locator('#choices button').first.evaluate("el=>getComputedStyle(el).backgroundImage")
   q=by_sentence[page.locator('#sentence').inner_text()];wrong=page.locator('#choices button').nth(q['answer']%4);wrong.click()
   assert wrong.evaluate("el=>getComputedStyle(el).backgroundColor").startswith('rgba(73, 35, 52')
   assert page.locator('#choices button.correct').evaluate("el=>getComputedStyle(el).backgroundColor").startswith('rgba(18, 61, 56')
   assert page.locator('#judgment').inner_text()=='✕ 不正解'
   page.locator('#quit').click();page.locator('[data-discard]').click()
   page.locator('#practiceSetup').wait_for(state='visible')
   assert not errors,errors;ctx.close();print('PASS',width,grade,'unified setup, grade switching, 7 XP / 70 XP completion and popup',flush=True)
 browser.close()
