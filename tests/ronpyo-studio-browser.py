"""Chromium checks with published Logic fixtures. All external network is blocked."""
import json
import mimetypes
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

root=Path(__file__).resolve().parents[1]
def item(question,answer):
    return dict(question=question,answer=answer,translation='説明')
group=dict(subject='論表',id='8',name='2',publishedAt='2026-12-02T00:00:00Z',questions={
    'wordForm':[item('The movie was ( ), but I was ( ). [excite, disappoint]','exciting / disappointed')],
    'cloze':[item('We ( ) ( ) ( ) ( ) the park every weekend.','are / proud / of / cleaning')],
    'reorder':[item('このノートは再生紙でできている。 This notebook (paper, is, recycled, made of).','This notebook is made of recycled paper.')],
    'composition':[item('私たちは，明日のコンサートにとても興奮しています。（　　　） the concert tomorrow.','We are very excited about'),item('アオイは雨の中走り続けた。','Aoi kept running in the rain.')],
})
def route(request):
    url=urlparse(request.request.url)
    if url.hostname!='local.test':
        request.abort()
    elif url.path=='/studio-content.json':
        request.fulfill(json=[group,{**group,"name":"3","publishedAt":None}])
    elif url.path=='/account.js':
        request.fulfill(body='import "./learning-xp.js";window.saved=[];window.YoshiAccount={user:{uid:"mock"},getSeason:()=>null,records:async()=>[],save:async(x,o)=>saved.push({x,o}),leaderboard:async()=>({}),syncXP:async({ronpyoSessionId,practiceSessions}={})=>{const ids=practiceSessions?.map(s=>s.id)||[ronpyoSessionId];return {totalXP:40,earnedXP:saved.filter(r=>ids.includes(r.o?.sessionId)).reduce((n,r)=>n+r.x.right*10,0)};}};',content_type='text/javascript')
    elif (root/url.path.lstrip('/')).is_file():
        path=root/url.path.lstrip('/')
        request.fulfill(body=path.read_bytes(),content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
    else:
        request.fulfill(status=404)

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    for width in (390,1366):
        page=browser.new_page(viewport={'width':width,'height':900});page.route('**/*',route)
        page.goto('https://local.test/index.html?view=subjects')
        page.evaluate("yoshiDataReady.then(()=>document.getElementById('welcomeCover')?.remove())")
        page.locator('#subjects [data-subject="論表"]').click()
        expect(page.locator('#pickVocab')).to_be_enabled()
        expect(page.locator('#modePicker .mode-choice:visible')).to_have_count(5)
        review=page.get_by_role('button',name='テキスト問題復習',exact=False)
        expect(review).to_contain_text('+10 XP')
        assert page.locator('#pickTyping .mode-card-xp').evaluate("el=>getComputedStyle(el).boxShadow")=='none'
        for target in [review,review.locator('.mode-card-xp')]:
            shadow=target.evaluate("el=>getComputedStyle(el).boxShadow")
            # Rounded, low-glare selection surfaces replace the old pink neon.
            assert '236, 71, 125' not in shadow, shadow
            assert target.evaluate("el=>parseFloat(getComputedStyle(el).borderRadius)>=10")
        card=review.bounding_box()
        title=review.locator('.mode-card-name').bounding_box()
        assert abs((title['x']+title['width']/2)-(card['x']+card['width']/2))<18
        cards=page.locator('#modePicker .mode-choice:visible').evaluate_all(
            "nodes=>nodes.map(node=>{const box=node.getBoundingClientRect();return {top:box.top,bottom:box.bottom,width:box.width,height:box.height}})")
        assert cards[-1]['top']>=max(card['bottom'] for card in cards[:-1])
        assert cards[-1]['width']>2*cards[-1]['height']
        assert cards[-1]['width']>max(card['width'] for card in cards[:-1])
        assert review.evaluate("el => getComputedStyle(el).transform === 'none'")
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        review.click()
        page.locator('#unitList button').get_by_text('Lesson 8',exact=True).click()
        expect(page.locator('#practiceSetup')).to_be_visible()
        expect(page.locator('#ronpyoOrder')).to_be_hidden()
        page.locator('#practiceSetup [data-cloze-theme-choice="sunset"]').click()
        assert page.locator('#ronpyoPractice').get_attribute('data-practice-theme')=='sunset'
        order_buttons=page.locator('#practiceSetup [data-cloze-order]').evaluate_all("buttons=>buttons.map(b=>[getComputedStyle(b).background,b.getBoundingClientRect().width,b.getBoundingClientRect().height])")
        first, second = order_buttons
        assert first[0] != second[0] and abs(first[1] - second[1]) < .5 and first[2] == second[2] >= 44
        expect(page.locator('#ronpyoQuestion')).to_be_hidden()
        assert page.evaluate('window.saved.length===0')
        page.locator('#practiceSetup [data-cloze-order="ordered"]').click()
        page.locator('#practiceSetupStart').click()
        expect(page.locator('#parts')).to_be_hidden()
        assert page.locator('#ronpyoPractice').get_attribute('data-practice-stage')=='session'
        assert page.locator('#ronpyoPractice').get_attribute('data-practice-theme')=='sunset'
        expect(page.locator('#ronpyoQuestionType')).to_have_text('語形変化')
        expect(page.locator('#ronpyoDirections')).to_contain_text('適切な形')
        short_width=page.get_by_label('空欄 1').bounding_box()['width']
        page.get_by_label('空欄 1').fill('exciting')
        page.get_by_label('空欄 2').fill('disappointed')
        page.get_by_role('button',name='答え合わせ').click()
        expect(page.locator('#ronpyoFeedback')).to_contain_text('正解！')
        page.locator('#ronpyoNext').click()
        expect(page.locator('#ronpyoQuestionType')).to_have_text('穴埋め')
        expect(page.locator('#ronpyoDirections')).to_contain_text('空欄に入る英語')
        assert '（　　　）（　　　）（　　　）（　　　）' in page.locator('#ronpyoPrompt').inner_text()
        boxes=[page.get_by_label(f'空欄 {i}').bounding_box() for i in range(1,5)]
        assert len({box['y'] for box in boxes})==(2 if width==390 else 1)
        assert page.locator('#ronpyoQuestion').bounding_box()['height']<400
        if width==1366:
            prompt=page.locator('#ronpyoPrompt')
            assert prompt.bounding_box()['height']<=30*1.48+2
        page.locator('#ronpyoQuestion').screenshot(path=f'/tmp/yoshilab-compact-blanks-{width}.png')
        for i,answer in enumerate(['are','proud','of','cleaning'],1):
            page.get_by_label(f'空欄 {i}').fill(answer)
        page.get_by_label('空欄 1').press('Enter')
        expect(page.get_by_label('空欄 2')).to_be_focused()
        page.get_by_label('空欄 4').press('Enter')
        expect(page.locator('#ronpyoFeedback')).to_contain_text('正解！')
        page.locator('#ronpyoNext').click()
        expect(page.locator('#ronpyoQuestionType')).to_have_text('並べ替え')
        expect(page.locator('#ronpyoDirections')).to_contain_text('英文に並べ替え')
        expect(page.locator('#ronpyoPrompt .ronpyo-japanese')).to_have_text('このノートは再生紙でできている。')
        assert page.locator('#ronpyoPrompt').inner_text().splitlines()[1].startswith('This notebook')
        answer=page.locator('.ronpyo-ordered-answer')
        assert answer.evaluate("el=>parseFloat(getComputedStyle(el).fontSize)")>=20

        for chunk in ['is','made of','recycled','paper']:
            page.get_by_role('button',name=chunk,exact=True).click()
        expect(answer).to_have_text('This notebook is made of recycled paper.')
        page.get_by_role('button',name='答え合わせ').click()
        expect(page.locator('#ronpyoFeedback')).to_contain_text('正解！')
        page.locator('#ronpyoNext').click()
        expect(page.locator('#ronpyoQuestionType')).to_have_text('英作文')
        expect(page.locator('#ronpyoDirections')).to_contain_text('空欄に英語')
        expect(page.locator('.ronpyo-composition-blank')).to_contain_text('＿＿＿＿＿＿')
        expect(page.locator('.ronpyo-composition-blank small')).to_have_text('5語')
        assert page.get_by_label('空欄 1').bounding_box()['width']>short_width
        page.get_by_label('空欄 1').fill('manufactured in Italy')
        page.get_by_role('button',name='解答例で確認する').click()
        expect(page.locator('#ronpyoFeedback')).to_contain_text('不正解（登録された解答と一致しません）')
        expect(page.locator('#ronpyoFeedback')).to_contain_text('自己確認')
        page.locator('#ronpyoNext').click()
        expect(page.locator('#ronpyoDirections')).to_contain_text('意味に合う英文')
        expect(page.locator('.ronpyo-composition-blank')).to_have_count(0)
        expect(page.locator('.ronpyo-composition-count')).to_have_text('6語')
        writing=page.get_by_label('自分の英文').bounding_box()
        assert writing['width']>=page.locator('#ronpyoQuestion').bounding_box()['width']*.85
        assert writing['height']>=86
        page.locator('#ronpyoQuestion').screenshot(path=f'/tmp/yoshilab-compact-writing-{width}.png')
        page.get_by_label('自分の英文').fill('Aoi kept running in the rain')
        page.get_by_role('button',name='解答例で確認する').click()
        expect(page.locator('#ronpyoFeedback')).to_contain_text('正解！')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.locator('#ronpyoNext').click()
        page.wait_for_function('window.saved.length===1')
        expect(page.locator('#ronpyoStatus')).to_contain_text('獲得XP 40')
        record=page.evaluate('window.saved[0]')
        assert record['x']['part']=='2'
        assert record['x']['right']==4 and record['x']['total']==5
        assert record['x']['xpMode']=='textTyping' and record['x']['completedSet']
        assert record['o']['sessionId']
        page.locator('#xpCelebrationClose').click()
        page.locator('#ronpyoBack').click()
        assert page.evaluate('window.saved.length===1')
        expect(page.locator('#units')).to_be_visible()
        expect(page.locator('#ronpyoPractice')).to_be_hidden()
        page.locator('#unitList button').get_by_text('Lesson 8',exact=True).click()
        page.evaluate('Math.random=()=>0')
        page.locator('#practiceSetup [data-cloze-order="random"]').click()
        page.locator('#practiceSetupStart').click()
        expect(page.locator('#ronpyoQuestionType')).to_have_text('穴埋め')
        expect(page.locator('#ronpyoProgress')).to_have_text('1 / 5 問')
        print(f'PASS {width} Logic word form, cloze, reorder, partial and full composition',flush=True)
        page.close()
    for state in ['empty','error','live','alternate','multiple']:
        page=browser.new_page(viewport={'width':390,'height':900})
        def feed(request):
            if urlparse(request.request.url).path=='/studio-content.json':
                if state=='error':request.fulfill(status=503)
                elif state=='empty':request.fulfill(json=[])
                elif state=='alternate':request.fulfill(json=[])
                elif state=='multiple':
                    request.fulfill(json=[{**group,'name':'1','questions':{'cloze':[item('First ( ).','part')]}},
                                          {**group,'name':'2','questions':{'cloze':[item('Second ( ).','part')]}}])
                else:request.fulfill(json=json.loads((root/'studio-content.json').read_text()))
            elif state=='alternate' and urlparse(request.request.url).path=='/ronpyo_text.json':
                request.fulfill(json=[dict(subject='論表',id='99',name='1',cards=[['Tom (denied) (having) (broken) the window.\nTom (denied) (breaking) the window.','トムは窓を割ったことを否定した。']])])
            else:route(request)
        page.route('**/*',feed);page.goto('https://local.test/index.html?view=subjects')
        page.evaluate("yoshiDataReady.then(()=>document.getElementById('welcomeCover')?.remove())")
        page.locator('#subjects [data-subject="論表"]').click()
        if state=='multiple':
            page.locator('#pickTextReview').click()
            page.locator('#unitList button').get_by_text('Lesson 8',exact=True).click()
            page.locator('#practiceSetup [data-cloze-order="ordered"]').click()
            page.locator('#practiceSetupStart').click()
            expect(page.locator('#parts')).to_be_hidden()
            expect(page.locator('#ronpyoProgress')).to_have_text('Part 1 · 1 / 2 問')
            for name in ['First','Second']:
                expect(page.locator('#ronpyoPrompt')).to_contain_text(name)
                page.get_by_label('空欄 1').fill('part')
                page.get_by_role('button',name='答え合わせ').click()
                page.locator('#ronpyoNext').click()
            page.wait_for_function('window.saved.length===2')
            assert page.evaluate('window.saved.map(row=>row.x.part)')==['1','2']
            assert page.evaluate('window.saved.every(row=>row.x.completedSet&&row.x.total===1&&row.x.right===1)')
            expect(page.locator('#ronpyoStatus')).to_contain_text('獲得XP 20')
        elif state=='live':
            page.locator('#pickTextReview').click()
            page.locator('#unitList button').get_by_text('Lesson 17',exact=True).click()
            page.locator('#practiceSetup [data-cloze-order="ordered"]').click()
            page.locator('#practiceSetupStart').click()
            expect(page.locator('#ronpyoProgress')).to_have_text('1 / 18 問')
            page.locator('#ronpyoReveal').click()
            page.locator('#ronpyoBack').click()
            page.get_by_role('button',name='保存せずに終了する').click()
            assert page.evaluate('window.saved.length===0')
        elif state=='alternate':
            page.locator('#pickTextReview').click()
            page.locator('#unitList button').get_by_text('Lesson 99',exact=True).click()
            page.locator('#practiceSetup [data-cloze-order="ordered"]').click()
            page.locator('#practiceSetupStart').click()
            expect(page.locator('#ronpyoInput input')).to_have_count(3)
            page.get_by_label('空欄の形式').select_option('1')
            expect(page.locator('#ronpyoInput input')).to_have_count(2)
            assert page.locator('#ronpyoPrompt').inner_text().count('（　　　）')==2
            page.get_by_label('空欄 1').fill('denied')
            page.get_by_label('空欄 2').fill('breaking')
            page.get_by_role('button',name='答え合わせ').click()
            expect(page.locator('#ronpyoFeedback')).to_contain_text('正解！')
            page.locator('#ronpyoNext').click()
            page.wait_for_function('window.saved.length===1')
            assert page.evaluate('window.saved[0].x.right')==1
        else:
            if state=='error':expect(page.locator('#modeNotice')).to_contain_text('公開教材を読み込めませんでした')
            expect(page.locator('#pickVocab')).to_be_enabled()
            page.locator('#pickTextReview').click()
            page.locator('#unitList button').get_by_text('Lesson 12',exact=True).click()
            page.locator('#practiceSetup [data-cloze-order="ordered"]').click()
            page.locator('#practiceSetupStart').click()
            expect(page.locator('#ronpyoInput input')).to_have_count(4)
            assert page.locator('#ronpyoPrompt').inner_text().count('（　　　）')==4
            for i,answer in enumerate(['hope','to','study','abroad'],1):
                page.get_by_label(f'空欄 {i}').fill(answer)
            page.get_by_role('button',name='答え合わせ').click()
            expect(page.locator('#ronpyoFeedback')).to_contain_text('正解！')
            page.locator('#ronpyoBack').click()
            page.get_by_role('button',name='保存して終了する',exact=True).click()
            page.wait_for_function('window.saved.length===1')
            assert page.evaluate('window.saved[0].x.lesson')=='12 不定詞(1)'
            assert page.evaluate('window.saved[0].x.completedSet') is False
        page.close()
    print('PASS empty/error fallback and actual published Lesson 17 Part 1')
    # Stored by type, displayed and graded in source order. No fixture on the live site.
    original={**group,'questions':{
        'cloze':[{**item('(2) My friend\nis ____ ____ me.','taller / than'),'sourceOrder':2}],
        'wordForm':[{**item('② He (go) to school.','goes'),'sourceOrder':4}],
        'composition':[{**item('大問1　次の問いに答えなさい。\n(1) 私は昨日公園へ行った。','I went to the park yesterday.'),'sourceOrder':1,
                        'conditions':{'wordCount':6,'requiredExpressions':['go'],'grammar':'過去形','acceptedAnswers':['Yesterday I went to the park.']}},
                       {**item('③ Put the English sentences into Japanese.\n1) We saw a kite*.\n*kite「たこ」','私たちはたこを見た。'),'sourceOrder':5},
                       {**item('④ Put the Japanese sentences into English.\n1) 彼女は歩きながら歌った。\n(　　　）, she sang.', 'Walking'),'sourceOrder':6}],
        'reorder':[{**item('【2】並べ替えなさい。\n① 私は犬が好きだ。\n[dogs / I / like].','I like dogs.'),'sourceOrder':3}],
    }}
    for width in (390,1366):
        page=browser.new_page(viewport={'width':width,'height':900})
        page.route('**/*',route)
        page.route('**/studio-content.json*',lambda r:r.fulfill(json=[original]))
        page.goto('https://local.test/index.html?view=subjects')
        page.evaluate("yoshiDataReady.then(()=>document.getElementById('welcomeCover')?.remove())")
        page.locator('#subjects [data-subject="論表"]').click()
        page.locator('#pickTextReview').click()
        page.locator('#unitList button').get_by_text('Lesson 8',exact=True).click()
        page.locator('#practiceSetup [data-cloze-order="ordered"]').click()
        page.locator('#practiceSetupStart').click()
        deck=sorted(((kind,q) for kind,items in original['questions'].items() for q in items),key=lambda pair:pair[1]['sourceOrder'])
        for index,(kind,q) in enumerate(deck,1):
            assert page.locator('#ronpyoPrompt').text_content()==q['question']
            expect(page.locator('#ronpyoProgress')).to_contain_text(f'{index} / {len(deck)}')
            if index==5:
                expect(page.locator('#ronpyoQuestionType')).to_have_text('和訳')
                expect(page.locator('#ronpyoInput .translation-options button')).to_have_count(3)
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                page.locator('#ronpyoQuestion').screenshot(path=f'/tmp/translation-choices-{width}.png')
                page.get_by_role('button',name=q['answer'],exact=True).click()
            elif index==1:
                page.get_by_label('自分の英文').fill('Yesterday')
                page.once('dialog',lambda d:d.dismiss())
                page.locator('#ronpyoSubmit button').click()
                expect(page.locator('#ronpyoSubmit button')).to_be_enabled()
                page.get_by_label('自分の英文').fill('yesterday I went to the park')
                expect(page.locator('.writing-counter.matched')).to_have_text('✓ 6 / 6語')
                expect(page.locator('.writing-conditions')).to_contain_text('過去形')
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                page.locator('#ronpyoQuestion').screenshot(path=f'/tmp/writing-conditions-{width}.png')
            elif kind=='reorder':
                for chunk in ['I','like','dogs']:
                    page.locator('#ronpyoInput').get_by_role('button',name=chunk,exact=True).click()
                expect(page.locator('.ronpyo-ordered-answer')).to_have_text('I like dogs.')
            else:
                for i,value in enumerate(q['answer'].split(' / '),1):
                    page.get_by_label(f'空欄 {i}').fill(value)
            page.locator('#ronpyoSubmit button').click()
            expect(page.locator('#ronpyoFeedback')).to_contain_text('正解！')
            page.locator('#ronpyoNext').click()
        page.wait_for_function('window.saved.length===1')
        assert page.evaluate('window.saved[0].x.right')==len(deck)
        page.close()
        print('PASS original worksheet',width)
    browser.close()
