"""Static HOME layout: scripts removed and external traffic blocked."""
import mimetypes,re
from pathlib import Path
from urllib.parse import urlparse,unquote
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
def route(r):
 u=urlparse(r.request.url)
 if u.hostname!='local.test':r.abort();return
 f=(root/unquote(u.path).lstrip('/')).resolve()
 if not f.is_relative_to(root) or not f.is_file():r.fulfill(status=404,body='missing');return
 body=f.read_bytes()
 if f.name=='index.html':body=re.sub(r'<script\b[^>]*>[\s\S]*?</script>','',body.decode(),flags=re.I).encode()
 r.fulfill(body=body,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for width in [320,390,700,768,800,801,1024,1101,1280,1366,1600]:
  ctx=browser.new_context(viewport={'width':width,'height':950});page=ctx.new_page();page.route('**/*',route);page.goto('https://local.test/index.html?view=subjects');page.evaluate("document.getElementById('welcomeCover')?.remove();document.body.classList.add('home-dashboard');")
  # Use deterministic progress so all seven marks and the limit remain visible in the compact card.
  page.evaluate("""() => {
    const plate=document.querySelector('#dailySeasonPlate');plate.hidden=false;plate.textContent='SEASON 02 ONLY';
    document.querySelector('#dailyHomeSummary').textContent='今週 3 / 7日達成';
    document.querySelector('#dailyHomeDays').innerHTML=[...'月火水木金土日'].map((day,i)=>'<span class="daily-home-day'+(i<3?' is-done':'')+'"><span class="daily-home-weekday">'+day+'</span><span class="daily-home-mark">'+(i<3?'✓':'·')+'</span></span>').join('');
  }""")
  daily=page.locator('.daily-hero-link')
  assert daily.get_attribute('href')=='./daily.html'
  assert 'alpine.webp' in daily.evaluate("el=>getComputedStyle(el).backgroundImage")
  assert daily.locator('.daily-home-mark').count()==7
  for selector in ('.daily-hero-title','.daily-hero-detail','.daily-hero-limit','.library-action','#dailyHomeSummary','.daily-home-days'):
   assert daily.locator(selector).is_visible(),(width,selector)
  if width<=800:
   assert daily.bounding_box()['height']<=175,(width,daily.bounding_box())
   assert daily.bounding_box()['y']+daily.bounding_box()['height'] <= page.locator('#questProgress').bounding_box()['y']+1, width
   assert daily.evaluate("""el=>{
    const box=el.getBoundingClientRect();
    const parts=[...el.querySelectorAll('.daily-hero-title,.daily-hero-detail,.library-action,.daily-home-summary,.daily-home-day')].map(node=>node.getBoundingClientRect());
    const inside=r=>r.left>=box.left&&r.right<=box.right&&r.top>=box.top&&r.bottom<=box.bottom;
    const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
    return parts.every(inside)&&parts.every((r,i)=>parts.slice(i+1).every(s=>!overlap(r,s)));
   }"""),width
   page.locator('#dailyHomeSummary').evaluate("el=>el.textContent='ログインで達成状況を表示'")
   assert daily.bounding_box()['height']<=175,(width,daily.bounding_box())
   page.locator('#dailyHomeSummary').evaluate("el=>el.textContent='今週 3 / 7日達成'")
  if width>800:
   assert daily.bounding_box()['width'] <= page.locator('body>.wrap').bounding_box()['width']*.34
   assert daily.bounding_box()['height'] <= 590, (width,daily.bounding_box())
   # The left card spans the right-hand heading, five cards, and bottom actions.
   card=daily.bounding_box()
   top=page.locator('#questProgress').bounding_box()['y']
   bottom=max((box['y']+box['height']) for box in (page.locator('#favoritesFeature').bounding_box(),page.locator('#pairFeature').bounding_box()))
   assert abs((card['y']+card['height']/2)-(top+bottom)/2)<=2, (width,card,top,bottom)
  if width in [390,1280]:daily.screenshot(path=f'/tmp/home-daily-card-{width}.png')
  cards=page.locator('#subjects .subject-grid>.choice');assert cards.count()==5
  assert cards.locator('.growth-subject-name').all_inner_texts()==['英C','論表','一言英会話','英検対策','単語帳練習']
  assert cards.nth(2).get_attribute('href')=='./quick-english.html'
  assert cards.nth(2).locator('small').inner_text()=='QUICK ENGLISH'
  artwork=['communication','grammar','conversation','eiken','vocabulary']
  for i,photo in enumerate(artwork):
   style=cards.nth(i).evaluate("""el=>{const s=getComputedStyle(el,'::before');return {image:s.backgroundImage,size:s.backgroundSize,width:s.width,height:s.height};}""")
   assert f'/home-cards/{photo}.webp' in style['image'], (width,style)
   assert style['size']=='contain', (width,style)
   surface=cards.nth(i).evaluate("el=>getComputedStyle(el).backgroundImage")
   assert surface.count('radial-gradient(')==5 and 'linear-gradient(' in surface, (width,photo,surface)
   assert float(style['width'][:-2])<=cards.nth(i).bounding_box()['width']*.57
   assert float(style['height'][:-2])<=cards.nth(i).bounding_box()['height']+1
   assert page.evaluate("""async photo=>{const img=new Image();img.src='./home-cards/'+photo+'.webp';await img.decode();return img.naturalWidth===760&&img.naturalHeight===304;}""",photo)
  badge=cards.locator('.quick-new-badge')
  assert badge.count()==1 and badge.inner_text()=='NEW!' and badge.is_visible()
  assert badge.evaluate("""el=>{
    const tile=el.closest('.choice');
    tile.scrollIntoView({block:'center',behavior:'instant'});
    const r=el.getBoundingClientRect(), card=tile.getBoundingClientRect();
    const title=tile.querySelector('.growth-subject-name').getBoundingClientRect();
    const arrow=tile.querySelector('.growth-subject-cta').getBoundingClientRect();
    const previous=tile.previousElementSibling.getBoundingClientRect();
    const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
    // A larger badge floats across the top-right edge, within the card grid's gap.
    if(!(r.top<card.top && r.bottom>card.top && r.top>=previous.bottom-1 &&
         r.right<=card.right && card.right-r.right<=16 && r.left>=card.left && r.right<=innerWidth)) return false;
    if(parseFloat(getComputedStyle(el).fontSize)<13 || overlap(r,title) || overlap(r,arrow)) return false;
    for(const x of [r.left+1,r.right-1]) for(const y of [r.top+1,r.bottom-1]){
      if(document.elementsFromPoint(x,y).some(e=>e.matches('#subjects .choice') && e!==tile)) return false;
    }
    return true;
  }"""), width
  badge.evaluate("el=>el.hidden=true")
  assert badge.is_hidden()
  badge.evaluate("el=>el.hidden=false")
  title=cards.nth(2).locator('.growth-subject-name')
  assert title.evaluate("el=>{const r=document.createRange();r.selectNodeContents(el);return r.getClientRects().length===1;}")
  assert title.evaluate('el=>el.scrollWidth<=el.closest(".choice").clientWidth')
  eiken=page.locator('.eiken-subject-link');assert eiken.get_attribute('href')=='./eiken.html';assert eiken.locator('.growth-subject-name').inner_text()=='英検対策';assert 'XP' not in eiken.inner_text()
  assert eiken.locator('small').inner_text()=='EIKEN TRAINING'
  # Compare positions within each card, including multi-row and phone layouts.
  offsets=cards.evaluate_all("""cards => cards.map(card => {
    const title=card.querySelector('.growth-subject-name'), english=card.querySelector('small');
    const top=card.getBoundingClientRect().top;
    return [title.getBoundingClientRect().bottom-top, english.getBoundingClientRect().top-top,
            getComputedStyle(english,'::before').display];
  })""")
  for index in [0,1]:
   values=[row[index] for row in offsets]
   assert max(values)-min(values)<1, (width, offsets)
  assert all(row[2]=='none' for row in offsets), (width, offsets)
  first=cards.first;assert eiken.evaluate('el=>getComputedStyle(el).borderRadius')==first.evaluate('el=>getComputedStyle(el).borderRadius')
  assert abs(eiken.bounding_box()['height']-first.bounding_box()['height'])<2
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  if width in [390,1280]:page.locator('#subjects .subject-grid').screenshot(path=f'/tmp/home-training-cards-{width}.png')
  # Use the same selection state and data attributes set by syncLearningSelection.
  home_styles=[cards.nth(i).evaluate("""el=>{const s=getComputedStyle(el),art=getComputedStyle(el,'::before');return [s.backgroundColor,s.borderTopColor,art.backgroundImage,getComputedStyle(el.querySelector('small')).color,s.backgroundImage]}""") for i in range(2)]
  page.evaluate("""() => {
   document.body.classList.remove('home-dashboard');document.body.classList.add('learning-selection');
   for(const id of ['subjects','units','parts','pairFeature','favoritesFeature'])document.getElementById(id).classList.add('hidden');
   for(const id of ['selectionContext','modePicker'])document.getElementById(id).classList.remove('hidden');
  }""")
  for i,(subject,english) in enumerate([('英C','English Communication'),('論表','Logic & Expression')]):
   for step in ['modePicker','units','parts']:
    page.evaluate("""([subject,english,step])=>{
     const context=document.getElementById('selectionContext');context.dataset.selectionSubject=subject;context.dataset.step=step;
     document.getElementById('selectionBadgeTitle').textContent=step==='modePicker'?subject:'単語・熟語チェック（タイピング）';
     document.getElementById('selectionBadgeEnglish').textContent=step==='modePicker'?english:'Type the correct word';
     const xp=document.getElementById('selectionBadgeXP');xp.textContent='1問クリア +7 XP';xp.hidden=step==='modePicker';
     for(const id of ['modePicker','units','parts'])document.getElementById(id).classList.toggle('hidden',id!==step);
    }""",[subject,english,step])
    banner=page.locator('.selection-subject-badge')
    assert banner.is_visible(),(width,subject,step)
    style=banner.evaluate("""el=>{const s=getComputedStyle(el),art=getComputedStyle(el,'::before');return {palette:[s.backgroundColor,s.borderTopColor,art.backgroundImage,getComputedStyle(el.querySelector('small')).color,s.backgroundImage],size:art.backgroundSize,w:parseFloat(art.width),h:parseFloat(art.height),right:parseFloat(art.right),boxWidth:el.clientWidth,boxHeight:el.clientHeight}}""")
    assert style['palette']==home_styles[i],(width,subject,step,style,home_styles[i])
    assert style['size']=='contain' and style['w']<=style['boxWidth']*.47 and style['h']<=style['boxHeight']+1
    assert banner.evaluate("""el=>{const rect=el.getBoundingClientRect();return [...el.children].filter(n=>!n.hidden).every(n=>{const r=n.getBoundingClientRect();return r.left>=rect.left&&r.right<=rect.right&&r.top>=rect.top&&r.bottom<=rect.bottom;})}""")
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(width,subject,step)
    if width in [390,1366] and step=='modePicker':banner.screenshot(path=f'/tmp/selection-banner-{i}-{width}.png')
  ctx.close();print('PASS',width,'Home cards, Daily, NEW badge and matching subject banners',flush=True)
 browser.close()
