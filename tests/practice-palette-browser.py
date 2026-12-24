"""Visual CSS regression on real page markup, with mock questions and no external traffic."""
import re,mimetypes
from pathlib import Path
from urllib.parse import urlparse,unquote
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
def route(r):
 u=urlparse(r.request.url)
 if u.hostname!='local.test':r.abort();return
 f=(root/unquote(u.path).lstrip('/')).resolve()
 if not f.is_relative_to(root) or not f.is_file():r.fulfill(status=404);return
 body=f.read_bytes()
 if f.suffix=='.html':body=re.sub(rb'<script\b[^>]*>[\s\S]*?</script>',b'',body,flags=re.I)
 r.fulfill(body=body,content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')

# page, battle root, question surface, question text, answer container, answer kind.
cases=[
 ('index.html','#soloBattle','#soloBattle>.card','#question','#question','inline'),
 ('index.html','#vocabGame','#vocabGame>.card','#vocabWord','#vocabOptions','choice'),
 ('index.html','#textReorderCard','#textReorderTranslation','#textReorderTranslation','#textReorderPool','token'),
 ('index.html','#ronpyoBattle','#ronpyoQuestion','#ronpyoPrompt','#ronpyoInput','translation'),
 ('wordbook.html','#wbQuiz','#wbPrompt','#wbPrompt','#wbChoices','choice'),
 ('wordbook.html','#wbQuiz','#wbPrompt','#wbPrompt','#wbTokens','token'),
 ('daily.html','#quiz','#word','#word','#options','choice'),
 ('daily.html','#quiz','#word','#word','#typingArea','input'),
 ('favorites.html','#favoriteReview','#reviewPrompt','#reviewPrompt','#reviewChoices','choice'),
 ('writing.html','#quizScreen','#prompt','#prompt','#answerForm','input'),
 ('studio-study.html','#practice','#practice>.card','#prompt','#inputArea','translation'),
 ('eiken.html','#quizScreen','#sentence','#sentence','#choices','choice'),
]
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for width in (390,1366):
  for file,battle,paper,prompt,container,kind in cases:
   ctx=browser.new_context(viewport={'width':width,'height':950});page=ctx.new_page();page.route('**/*',route)
   page.goto('https://local.test/'+file)
   page.evaluate("""([battle,prompt,container,kind])=>{
    document.querySelector('#welcomeCover')?.remove();
    const root=document.querySelector(battle);
    for(let el=root;el;el=el.parentElement){el.hidden=false;el.classList.remove('hidden','welcome-active');}
    root.classList.add('battle');root.dataset.verdict='';
    const q=document.querySelector(prompt);q.textContent='Practice question';
    const target=document.querySelector(container);
    target.hidden=false;target.classList.remove('hidden');
    for(let el=target;el&&el!==root;el=el.parentElement){el.hidden=false;el.classList.remove('hidden');}
    let option;
    if(kind==='inline'){
     option=document.createElement('input');option.type='text';option.className='cloze-inline-input';target.append(option);
    }else if(kind==='input'){
     option=target.querySelector('input,textarea');option.hidden=false;option.disabled=false;option.classList.remove('hidden');
    }else{
     let parent=target;
     if(kind==='translation'){parent=document.createElement('div');parent.className='translation-options';target.append(parent);}
     option=document.createElement('button');option.type='button';option.textContent='Sample answer';option.className='choice';parent.append(option);
    }
    option.dataset.paletteSample='1';
   }""",[battle,prompt,container,kind])
   surface=page.locator(paper);answer=page.locator('[data-palette-sample="1"]')
   assert surface.is_visible() and answer.is_visible(),(file,battle,kind,width)
   bg=surface.evaluate("el=>getComputedStyle(el).backgroundImage")
   assert '238, 231, 216' in bg and 'luminosity' in surface.evaluate("el=>getComputedStyle(el).backgroundBlendMode"),(file,battle,bg)
   assert page.locator(prompt).evaluate("el=>getComputedStyle(el).color")=='rgb(38, 50, 56)',(file,battle,kind)
   style=answer.evaluate("el=>{const s=getComputedStyle(el);return [s.backgroundColor,s.color]}")
   assert style==['rgb(81, 72, 62)','rgb(243, 237, 227)'],(file,battle,kind,width,style)
   if file!='eiken.html':
    # Compare geometry against the same DOM before the palette is applied.
    boxes=lambda:[el.bounding_box() for el in (surface,answer)]
    after=boxes()
    page.evaluate("document.querySelector('link[href*=practice-palette]').disabled=true")
    before=boxes()
    page.evaluate("document.querySelector('link[href*=practice-palette]').disabled=false")
    assert before and after
    for b,a in zip(before,after):
     assert abs(b['width']-a['width'])<=1 and abs(b['height']-a['height'])<=1,(file,battle,kind,width,b,a)
   if kind in ('choice','translation'):
    answer.evaluate("(el,kind)=>{el.classList.add(kind==='translation'?'correct-translation':'correct');el.disabled=true;}",kind)
    assert answer.evaluate("el=>getComputedStyle(el).backgroundColor")!='rgb(81, 72, 62)',(file,battle,kind,width)
   print('PASS',width,file,battle,kind,flush=True)
   ctx.close()
 browser.close()
