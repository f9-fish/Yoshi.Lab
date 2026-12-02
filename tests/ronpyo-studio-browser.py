"""Chromium checks with published Logic fixtures. All external network is blocked."""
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
        request.fulfill(json=[group])
    elif url.path=='/account.js':
        request.fulfill(body='window.saved=[];window.YoshiAccount={save:x=>saved.push(x)};',content_type='text/javascript')
    elif (root/url.path.lstrip('/')).is_file():
        path=root/url.path.lstrip('/')
        request.fulfill(body=path.read_bytes(),content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
    else:
        request.fulfill(status=404)

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    for width in (390,1366):
        page=browser.new_page(viewport={'width':width,'height':900});page.route('**/*',route)
        page.goto('https://local.test/studio-study.html')
        assert page.locator('#type option[value=wordForm]').count()==0
        page.locator('#subject').select_option('論表')
        def start(kind):
            page.locator('#type').select_option(kind)
            page.locator('#start').click()
        start('wordForm')
        page.get_by_label('空欄 1').fill('exciting')
        page.get_by_label('空欄 2').fill('disappointed')
        page.get_by_role('button',name='答え合わせ').click()
        expect(page.locator('#feedback')).to_have_text('正解！')
        start('cloze')
        page.get_by_label('空欄 1').fill('take')
        page.get_by_role('button',name='答え合わせ').click()
        expect(page.locator('#feedback')).to_have_text('正解！')
        start('reorder')
        for chunk in ['is','made of','recycled','paper']:
            page.get_by_role('button',name=chunk,exact=True).click()
        page.get_by_role('button',name='答え合わせ').click()
        expect(page.locator('#feedback')).to_have_text('正解！')
        start('composition')
        page.get_by_label('空欄 1').fill('manufactured in Italy')
        page.get_by_role('button',name='解答例で確認する').click()
        expect(page.locator('#feedback')).to_contain_text('自己確認')
        page.locator('#next').click()
        page.get_by_label('自分の英文').fill('Aoi kept running in the rain.')
        page.get_by_role('button',name='解答例で確認する').click()
        expect(page.locator('#feedback')).to_have_text('正解！')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert page.evaluate('window.saved.length===0')
        print(f'PASS {width} Logic word form, cloze, reorder, partial and full composition',flush=True)
        page.close()
    browser.close()
