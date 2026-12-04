"""Exercise additive AI material in the existing interfaces without external requests."""
import json
import mimetypes
from pathlib import Path
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
group = {'subject':'英C','id':'8','name':'1','publishedAt':'2026-11-27T00:00:00Z','questions':{
    'vocabulary':[{'question':'coast','answer':'海岸','translation':'名詞'}],
    'idiom':[{'question':'due to','answer':'〜のために','translation':'熟語'}],
    'cloze':[{'question':'It was (cold).','answer':'寒かった。','translation':'過去形'}],
    'qa':[{'question':'Was it cold?','answer':'Yes, it was.','translation':'寒かったですか。'}],
    'discussion':[{'question':'How do you feel?','answer':'I feel cold.','translation':'理由を伝えましょう。'}],
}}
def route(request):
    url = urlparse(request.request.url)
    if url.hostname != 'local.test':
        request.abort()
        return
    if url.path == '/studio-content.json':
        request.fulfill(json=[group,{**group,'id':'99','name':'1'}])
        return
    if url.path == '/writing_questions.json':
        request.fulfill(json=[])
        return
    if url.path == '/account.js':
        request.fulfill(content_type='text/javascript',body='''
         window.savedPractice=[];
         window.YoshiAccount={user:{uid:'mock'},records:async()=>savedPractice,save:async row=>savedPractice.push(row),leaderboard:async()=>({}),syncXP:async()=>({totalXP:1})};
        ''')
        return
    path = (root/unquote(url.path).lstrip('/')).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        request.fulfill(status=404,body='missing')
        return
    request.fulfill(body=path.read_bytes(),content_type=mimetypes.guess_type(str(path))[0] or 'application/octet-stream')

def assert_next_in_viewport(page, selector):
    button=page.locator(selector)
    page.evaluate('window.scrollTo(0, 0)')
    assert button.evaluate("el => { const rect=el.getBoundingClientRect(); return getComputedStyle(el).position==='fixed' && rect.height>=56 && rect.top>=0 && rect.bottom<=innerHeight; }")
    button.click()

def verify_current_public_data(browser,width):
    public = json.loads((root/'studio-content.json').read_text())
    slot = next(entry for entry in public if (entry['subject'],str(entry['id']),str(entry['name']))==('英C','8','1'))
    vocabulary = json.loads((root/'vocabulary.json').read_text())
    original = next(entry for entry in vocabulary if (entry['subject'],str(entry['id']),str(entry['name']))==('英C','8','1'))

    def real_content(request):
        if urlparse(request.request.url).path == '/studio-content.json':
            request.fulfill(json=public)
        else:
            route(request)

    page = browser.new_page(viewport={'width':width,'height':900})
    page.route('**/*',real_content)
    page.goto('https://local.test/index.html?view=subjects')
    page.evaluate("document.getElementById('welcomeCover')?.remove()")
    page.locator('#subjects [data-subject="英C"]').click()
    assert page.locator('#pickStudioVocab').count()==0
    page.locator('#pickVocabTyping').click()
    page.locator('#unitList button').get_by_text('Lesson 8',exact=True).click()
    page.locator('#partList button').get_by_text('Part 1',exact=True).click()
    assert page.evaluate('selectedVocabulary.words')==original['words']
    page.locator('#vocabStart').click()
    assert page.locator('#vocabNext').is_hidden()
    page.locator('#vocabInput').fill('incorrect')
    page.locator('#vocabSubmit').click()
    assert_next_in_viewport(page,'#vocabNext')
    assert page.locator('#vocabNext').is_hidden()
    assert page.locator('#vocabSource').input_value()=='regular'
    assert page.locator('#vocabSource').is_visible()
    assert page.locator('#vocabSource').is_disabled()
    page.locator('#vocabStart').click()
    page.wait_for_function('window.savedPractice.length===1')
    assert page.evaluate('window.savedPractice[0].xpMode')=='vocabTyping'
    page.locator('#xpCelebrationClose').click()
    page.locator('#vocabSource').select_option('studio')
    assert page.evaluate('selectedVocabulary.words.length')==len(slot['questions']['vocabulary'])+len(slot['questions']['idiom'])
    assert 'XPなし' in page.locator('#pageSub').inner_text()
    page.locator('#vocabStart').click()
    page.locator('#vocabInput').fill(page.evaluate('vocabDeck[0].word'))
    page.locator('#vocabSubmit').click()
    page.locator('#vocabStart').click()
    assert page.evaluate('savedPractice.length')==1
    page.close()
    for mode in ['#pickVocab','#pickVocabTyping']:
        page=browser.new_page(viewport={'width':width,'height':900})
        page.route('**/*',real_content)
        page.goto('https://local.test/index.html?view=subjects')
        page.evaluate("document.getElementById('welcomeCover')?.remove()")
        page.locator('#subjects [data-subject="英C"]').click()
        page.locator(mode).click()
        page.locator('#unitList button').get_by_text('Lesson 8',exact=True).click()
        page.locator('#partList button').get_by_text('Part 2',exact=True).click()
        assert page.locator('#vocabSource').input_value()=='regular'
        assert page.locator('#vocabSource').is_hidden()
        assert 'XPなし' not in page.locator('#pageSub').inner_text()
        assert page.evaluate('selectedVocabulary.words.length')==19
        if mode=='#pickVocab':
            page.wait_for_function("document.querySelector('#vocabPractice .practice-attempt-count b').textContent==='1回目'")
            assert page.locator('#vocabPractice .repeat-xp-notice').is_visible()
        else:
            assert page.locator('#vocabPractice .repeat-xp-notice').is_hidden()
        page.locator('#vocabStart').click()
        if mode=='#pickVocab':
            assert page.evaluate('vocabDeck.length')==19
            page.locator('#vocabOptions button').get_by_text(page.evaluate('vocabDeck[0].meaning'),exact=True).click()
        else:
            page.locator('#vocabInput').fill(page.evaluate('vocabDeck[0].word'))
            page.locator('#vocabSubmit').click()
        page.locator('#vocabStart').click()
        page.wait_for_function('savedPractice.length===1')
        record=page.evaluate('savedPractice[0]')
        assert (record['subject'],record['lesson'],record['part'],record['right'],record['total'])==('英C','8','2',1,1)
        assert record['xpMode']==('vocab' if mode=='#pickVocab' else 'vocabTyping')
        assert record.get('repeatPolicyV2',False)==(mode=='#pickVocab')
        assert not record['completedSet']
        xp = 1 if mode=='#pickVocab' else 7
        page.route('**/account.js?*',lambda request: request.fulfill(
            content_type='text/javascript',body=f'''
            window.YoshiAccount={{
              user:{{uid:'mock'}},
              subscribe(callback){{callback()}},
              profile:async()=>({{name:'Fixture',classNumber:1,studentNumber:1}}),
              records:async()=>{json.dumps([record])},
              leaderboard:async()=>({{mock:{{totalXP:{xp}}}}}),
              syncXP:async()=>({{totalXP:{xp}}})
            }};
            document.dispatchEvent(new Event('yoshi-auth-ready'));
            '''))
        page.goto('https://local.test/mypage.html')
        page.locator('#report').wait_for()
        page.locator('#subject').select_option('英C')
        page.locator('#lesson').select_option('8')
        page.locator('#part').select_option('2')
        page.locator('#vocabMode').click()
        assert page.locator('#count').inner_text()=='1回'
        assert page.locator('#xpTotal').inner_text()==f'{xp} XP'
        page.close()

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    for width in (390,1366):
        verify_current_public_data(browser,width)
        page=browser.new_page(viewport={'width':width,'height':900})
        page.route('**/*',route)
        page.goto('https://local.test/index.html?view=subjects')
        page.evaluate("document.getElementById('welcomeCover')?.remove()")
        page.locator('#subjects [data-subject="英C"]').click()
        assert page.locator('#pickStudioGrammar').count()==0
        assert page.locator('#modePicker .mode-choice:visible').count()==5
        page.locator('#pickVocab').click()
        page.locator('#unitList button').get_by_text('Lesson 99',exact=True).click()
        page.locator('#partList button').get_by_text('Part 1',exact=True).click()
        assert page.locator('#vocabSource').input_value()=='regular'
        assert page.locator('#vocabPractice .repeat-xp-notice').is_visible()
        page.goto('https://local.test/writing.html')
        page.locator('[data-writing-subject="英C"]').click()
        page.locator('#lessonList button').get_by_text('Lesson 8',exact=True).click()
        assert page.locator('#prompt').inner_text()=='Was it cold?'
        page.locator('#answer').fill('Yes, it was.')
        page.locator('#submitAnswer').click()
        assert page.locator('#judgment').inner_text()=='正解！'
        assert_next_in_viewport(page,'#next')
        assert page.locator('#prompt').inner_text()=='How do you feel?'
        page.locator('#answer').fill('I feel warm.')
        page.locator('#submitAnswer').click()
        assert page.locator('#judgment').inner_text()=='解答例で自己確認'
        assert page.evaluate('window.savedPractice.length')==0
        page.close()
        print('PASS',width,'existing vocab, studio-only XP recording, future Part, writing Q&A',flush=True)
    browser.close()
