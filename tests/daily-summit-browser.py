"""Exercise Daily on the real markup with an in-memory account and no external traffic."""
import mimetypes
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ACCOUNT = """
window.reservations = [];
window.finishes = [];
window.YoshiAccount = {
  authReady:true, user:{uid:'test'}, subscribe:fn=>fn(), records:async()=>[],
  isTeacher:async()=>false, syncXP:async()=>{},
  startDailyAttempt:async request=>{reservations.push(request);return 'test-slot'},
  finishDailyAttempt:async (id,data)=>finishes.push({id,...data})
};
"""


def route(request):
    url = urlparse(request.request.url)
    path = (ROOT / url.path.lstrip('/')).resolve()
    if url.hostname != 'local.test' or not path.is_relative_to(ROOT):
        request.abort()
    elif path.name == 'account.js':
        request.fulfill(body=ACCOUNT, content_type='text/javascript')
    elif path.is_file():
        request.fulfill(body=path.read_bytes(), content_type=mimetypes.guess_type(path)[0])
    else:
        request.fulfill(status=404)


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium')
    for width, subject in [(390, 'EC'), (1366, 'RP')]:
        page = browser.new_page(viewport={'width':width, 'height':844}, reduced_motion='reduce')
        page.route('**/*', route)
        page.goto('https://local.test/daily.html')
        page.click('#subject' + subject)
        expect(page.locator('#subject' + subject)).to_have_class('subject-btn active')
        expect(page.locator('#status')).to_contain_text('SEASON')
        print('Catalog:', subject, page.locator('#status').inner_text(), flush=True)
        if page.locator('#start').is_disabled():
            # Do not bypass eligibility. Verify the gate first, then use an offline-only exercise set.
            expect(page.locator('#status')).to_contain_text('足りません')
            assert page.evaluate('reservations.length===0')
            name = '英C' if subject == 'EC' else '論表'
            season_id = '8' if subject == 'EC' else '17'
            group = dict(subject=name, id=season_id, name='2')
            words = [dict(word=k, meaning=v) for k,v in zip(
                ['read','look','study','listen','speak','write'], ['読む','見る','学ぶ','聞く','話す','書く'])]
            cards = [[f'I ({w["word"]}) every day.', '毎日'+w['meaning']] for w in words]
            page.route('**/'+('vocabulary.json' if subject=='EC' else 'ronpyo_vocab.json'),
                       lambda r:r.fulfill(json=[dict(group, words=words)]))
            page.route('**/'+('lessons.json' if subject=='EC' else 'ronpyo_text.json'),
                       lambda r:r.fulfill(json=[dict(group, cards=cards)]))
            page.reload()
            page.click('#subject' + subject)
            print('Testing with fixture vocabulary and text.', flush=True)
        page.click('#start')
        for index in range(10):
            expect(page.locator('#quiz .battle-track')).to_have_attribute('aria-valuenow', str(index+1))
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            if index in (0,3,6):
                page.screenshot(path=f'/tmp/daily-{width}-{index}.png', full_page=True)
            if index < 3:
                buttons = page.locator('#options button')
                expect(buttons).to_have_count(4)
                buttons.first.click()
            else:
                fields = page.locator('#typingInput:visible, .sentence-input:visible')
                assert fields.count() >= 1
                for field in fields.all():
                    field.fill('example')
                page.click('#typingSubmit')
            page.click('#next')
        expect(page.locator('#dailyResultOverlay')).to_be_visible()
        assert page.evaluate("reservations.length===1 && finishes.length===1 && finishes[0].id==='test-slot'")
        page.screenshot(path=f'/tmp/daily-{width}-result.png')
        page.click('#dailyShowReview')
        expect(page.locator('#result')).to_be_visible()
        print('PASS', width, subject, 'Daily choice, word, cloze, completion and review', flush=True)
        page.close()
    browser.close()
