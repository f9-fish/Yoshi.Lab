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
    'cloze':[item('Please ( ) your seat.','take')],
    'reorder':[item('This notebook (paper, is, recycled, made of).','This notebook is made of recycled paper.')],
    'composition':[item('Bags ( ) are generally expensive.','made in Italy'),item('アオイは雨の中走り続けた。','Aoi kept running in the rain.')],
})
def route(request):
    url=urlparse(request.request.url)
    if url.hostname!='local.test':
        request.abort()
    elif url.path=='/studio-content.json':
        request.fulfill(json=[group,{**group,"name":"3","publishedAt":None}])
    elif url.path=='/account.js':
        request.fulfill(body='window.saved=[];window.YoshiAccount={user:{uid:"mock"},records:async()=>[],save:async(x,o)=>saved.push({x,o}),leaderboard:async()=>({}),syncXP:async()=>({totalXP:10})};',content_type='text/javascript')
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
        page.evaluate("document.getElementById('welcomeCover')?.remove()")
        page.locator('#subjects [data-subject="論表"]').click()
        expect(page.locator('#pickVocab')).to_be_enabled()
        labels={'wordForm':'語形変化','cloze':'穴埋め','reorder':'並べ替え','composition':'英作文'}
        def start(kind):
            if page.locator('#ronpyoPractice').is_visible():
                page.locator('#ronpyoBack').click()
                page.evaluate("window.YoshiAccount.syncXP=async()=>null")
                page.evaluate("document.getElementById('xpCelebrationOverlay').classList.remove('open')")
                page.locator('#selectionSubjectBack').click()
            page.locator(f'#ronpyoModes [data-logic-type={kind}]').click()
            page.locator('#unitList button').get_by_text('Lesson 8',exact=True).click()
            expect(page.locator('#partList button').get_by_text('Part 3',exact=True)).to_have_count(0)
            page.locator('#partList button').get_by_text('Part 2',exact=True).click()
        start('wordForm')
        page.get_by_label('空欄 1').fill('exciting')
        page.get_by_label('空欄 2').fill('disappointed')
        page.get_by_role('button',name='答え合わせ').click()
        expect(page.locator('#ronpyoFeedback')).to_have_text('正解！')
        start('cloze')
        page.get_by_label('空欄 1').fill('take')
        page.get_by_role('button',name='答え合わせ').click()
        expect(page.locator('#ronpyoFeedback')).to_have_text('正解！')
        start('reorder')
        for chunk in ['is','made of','recycled','paper']:
            page.get_by_role('button',name=chunk,exact=True).click()
        page.get_by_role('button',name='答え合わせ').click()
        expect(page.locator('#ronpyoFeedback')).to_have_text('正解！')
        start('composition')
        page.get_by_label('空欄 1').fill('manufactured in Italy')
        page.get_by_role('button',name='解答例で確認する').click()
        expect(page.locator('#ronpyoFeedback')).to_contain_text('自己確認')
        page.locator('#ronpyoNext').click()
        page.get_by_label('自分の英文').fill('Aoi kept running in the rain.')
        page.get_by_role('button',name='解答例で確認する').click()
        expect(page.locator('#ronpyoFeedback')).to_have_text('正解！')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.locator('#ronpyoBack').click()
        page.wait_for_function('window.saved.length===4')
        records=page.evaluate('window.saved')
        assert [r['x']['right'] for r in records]==[1,1,1,1]
        assert [r['x']['total'] for r in records]==[1,1,1,2]
        assert all(r['x']['xpMode']=='textTyping' and r['x']['completedSet'] for r in records)
        assert len({r['o']['sessionId'] for r in records})==4
        expect(page.locator('#parts')).to_be_visible()
        expect(page.locator('#ronpyoPractice')).to_be_hidden()
        print(f'PASS {width} Logic word form, cloze, reorder, partial and full composition',flush=True)
        page.close()
    for state in ['empty','error','live']:
        page=browser.new_page(viewport={'width':390,'height':900})
        def feed(request):
            if urlparse(request.request.url).path=='/studio-content.json':
                if state=='error':request.fulfill(status=503)
                elif state=='empty':request.fulfill(json=[])
                else:request.fulfill(json=json.loads((root/'studio-content.json').read_text()))
            else:route(request)
        page.route('**/*',feed);page.goto('https://local.test/index.html?view=subjects')
        page.evaluate("document.getElementById('welcomeCover')?.remove()")
        page.locator('#subjects [data-subject="論表"]').click()
        if state=='live':
            page.locator('#ronpyoModes [data-logic-type=wordForm]').click()
            page.locator('#unitList button').get_by_text('Lesson 17',exact=True).click()
            page.locator('#partList button').get_by_text('Part 1',exact=True).click()
            expect(page.locator('#ronpyoProgress')).to_have_text('1 / 9 問')
            page.locator('#ronpyoReveal').click()
            page.locator('#ronpyoBack').click()
            assert page.evaluate('window.saved.length===0')
        else:
            if state=='error':expect(page.locator('#modeNotice')).to_contain_text('公開教材を読み込めませんでした')
            expect(page.locator('#ronpyoModes [data-logic-type=wordForm]')).to_be_disabled()
            expect(page.locator('#pickVocab')).to_be_enabled()
            page.locator('#ronpyoModes [data-logic-type=cloze]').click()
            page.locator('#unitList button').get_by_text('Lesson 12 不定詞(1)',exact=True).click()
            page.locator('#partList button').get_by_text('Part 1',exact=True).click()
            page.get_by_label('空欄 1').fill('hope to study abroad')
            page.get_by_role('button',name='答え合わせ').click()
            expect(page.locator('#ronpyoFeedback')).to_have_text('正解！')
            page.locator('#ronpyoBack').click()
            page.wait_for_function('window.saved.length===1')
            assert page.evaluate('window.saved[0].x.lesson')=='12 不定詞(1)'
            assert page.evaluate('window.saved[0].x.completedSet') is False
        page.close()
    print('PASS empty/error fallback and actual published Lesson 17 Part 1')
    browser.close()
